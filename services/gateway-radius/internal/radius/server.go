package radius

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"fmt"
	"net"
	"strings"
	"sync/atomic"
	"time"

	"gateways/shared/logger"
	"github.com/jackc/pgx/v5/pgxpool"
	"go.uber.org/zap"
)

type NASRecord struct {
	ID              string
	OrganizationID  string
	ProjectID       string
	Name            string
	WireGuardIP     string
	SharedSecretEnc string
}

type ServerStats struct {
	AuthRequests   int64 `json:"authRequests"`
	AuthAccepts    int64 `json:"authAccepts"`
	AuthRejects    int64 `json:"authRejects"`
	AcctRequests   int64 `json:"acctRequests"`
	UnknownNASDrop int64 `json:"unknownNasDropped"`
	AuthPort       int   `json:"authPort"`
	AcctPort       int   `json:"acctPort"`
}

// Server runs RFC 2865 Auth (UDP :1812) and RFC 2866 Accounting (UDP :1813)
// with strict per-NAS WireGuard IP -> organization_id multi-tenant isolation.
type Server struct {
	db        *pgxpool.Pool
	masterKey string
	authPort  int
	acctPort  int

	authReqCount atomic.Int64
	authAccept   atomic.Int64
	authReject   atomic.Int64
	acctReqCount atomic.Int64
	unknownDrop  atomic.Int64
}

func NewServer(db *pgxpool.Pool, masterKey string, authPort, acctPort int) *Server {
	return &Server{
		db:        db,
		masterKey: masterKey,
		authPort:  authPort,
		acctPort:  acctPort,
	}
}

func (s *Server) Stats() ServerStats {
	return ServerStats{
		AuthRequests:   s.authReqCount.Load(),
		AuthAccepts:    s.authAccept.Load(),
		AuthRejects:    s.authReject.Load(),
		AcctRequests:   s.acctReqCount.Load(),
		UnknownNASDrop: s.unknownDrop.Load(),
		AuthPort:       s.authPort,
		AcctPort:       s.acctPort,
	}
}

func (s *Server) Start(ctx context.Context) error {
	if err := s.listenUDP(ctx, s.authPort, s.handleAuthPacket); err != nil {
		return fmt.Errorf("failed to start RADIUS auth UDP listener on :%d: %w", s.authPort, err)
	}
	if err := s.listenUDP(ctx, s.acctPort, s.handleAcctPacket); err != nil {
		return fmt.Errorf("failed to start RADIUS acct UDP listener on :%d: %w", s.acctPort, err)
	}
	return nil
}

func (s *Server) listenUDP(ctx context.Context, port int, handler func(context.Context, *net.UDPConn, *net.UDPAddr, []byte)) error {
	addr := &net.UDPAddr{IP: net.IPv4zero, Port: port}
	conn, err := net.ListenUDP("udp", addr)
	if err != nil {
		return err
	}
	logger.Info(ctx, "RADIUS UDP listener started", zap.Int("port", port))

	go func() {
		<-ctx.Done()
		_ = conn.Close()
	}()

	go func() {
		buf := make([]byte, 4096)
		for {
			n, remoteAddr, err := conn.ReadFromUDP(buf)
			if err != nil {
				if ctx.Err() != nil {
					return
				}
				continue
			}
			raw := make([]byte, n)
			copy(raw, buf[:n])
			go handler(ctx, conn, remoteAddr, raw)
		}
	}()
	return nil
}

func (s *Server) lookupNAS(ctx context.Context, sourceIP string) (*NASRecord, string, error) {
	if s.db == nil {
		return nil, "", fmt.Errorf("database pool not initialized")
	}
	var nas NASRecord
	err := s.db.QueryRow(ctx, `
		SELECT id::text, organization_id::text, project_id::text, name, wireguard_ip, shared_secret_enc
		FROM radius_nas_devices
		WHERE (wireguard_ip = $1 OR nas_ip = $1)
		  AND is_active = TRUE
		  AND deleted_at IS NULL
		LIMIT 1
	`, sourceIP).Scan(&nas.ID, &nas.OrganizationID, &nas.ProjectID, &nas.Name, &nas.WireGuardIP, &nas.SharedSecretEnc)
	if err != nil {
		return nil, "", err
	}
	secret, err := DecryptAESGCMWithAAD(s.masterKey, nas.SharedSecretEnc, nas.OrganizationID)
	if err != nil {
		return nil, "", fmt.Errorf("failed to decrypt NAS shared secret: %w", err)
	}
	go func(id string) {
		uCtx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
		defer cancel()
		_, _ = s.db.Exec(uCtx, `UPDATE radius_nas_devices SET last_seen_at = NOW() WHERE id = $1::uuid`, id)
	}(nas.ID)
	return &nas, secret, nil
}

func (s *Server) handleAuthPacket(ctx context.Context, conn *net.UDPConn, remote *net.UDPAddr, raw []byte) {
	s.authReqCount.Add(1)
	pkt, err := ParsePacket(raw)
	if err != nil || pkt.Code != CodeAccessRequest {
		return
	}

	srcIP := remote.IP.String()
	nas, secret, err := s.lookupNAS(ctx, srcIP)
	if err != nil {
		s.unknownDrop.Add(1)
		logger.Warn(ctx, "Dropped RADIUS Access-Request from unregistered NAS IP", zap.String("source_ip", srcIP))
		return
	}

	username := strings.TrimSpace(pkt.GetString(AttrUserName))
	if username == "" {
		s.sendReject(conn, remote, pkt, secret, "Missing User-Name")
		return
	}

	// Strictly tenant-isolated radcheck lookup (Org A 'budi01' never sees Org B 'budi01')
	rows, err := s.db.Query(ctx, `
		SELECT attribute, value
		FROM radcheck
		WHERE organization_id = $1::uuid AND LOWER(username) = LOWER($2)
	`, nas.OrganizationID, username)
	if err != nil {
		s.sendReject(conn, remote, pkt, secret, "Internal AAA store error")
		return
	}
	defer rows.Close()

	var cleartextPass string
	var authType string
	for rows.Next() {
		var attr, val string
		if err := rows.Scan(&attr, &val); err == nil {
			switch strings.ToLower(strings.TrimSpace(attr)) {
			case "cleartext-password":
				cleartextPass = val
			case "auth-type":
				authType = strings.ToLower(strings.TrimSpace(val))
			}
		}
	}

	if authType == "reject" {
		s.sendReject(conn, remote, pkt, secret, "Account suspended or terminated")
		return
	}
	if cleartextPass == "" {
		s.sendReject(conn, remote, pkt, secret, "Unknown PPPoE subscriber")
		return
	}

	// Verify PAP or CHAP credentials
	authenticated := false
	if papEnc, ok := pkt.GetAttr(AttrUserPassword); ok {
		if plain, err := DecryptPAPPassword(papEnc, pkt.Authenticator, secret); err == nil && plain == cleartextPass {
			authenticated = true
		}
	} else if chapAttr, ok := pkt.GetAttr(AttrCHAPPassword); ok {
		chal, _ := pkt.GetAttr(AttrCHAPChallenge)
		if VerifyCHAPPassword(chapAttr, chal, pkt.Authenticator, cleartextPass) {
			authenticated = true
		}
	}

	if !authenticated {
		s.sendReject(conn, remote, pkt, secret, "Invalid PPPoE credentials")
		return
	}

	// Build Access-Accept with group replies (rate-limit/isolir) + user-specific overrides (static IP)
	resp := &Packet{
		Code:       CodeAccessAccept,
		Identifier: pkt.Identifier,
	}
	resp.AddUint32(AttrServiceType, 2)    // Framed-User
	resp.AddUint32(AttrFramedProtocol, 1) // PPP

	// 1. Group replies (radusergroup JOIN radgroupreply) scoped to organization_id
	gRows, err := s.db.Query(ctx, `
		SELECT gr.attribute, gr.value
		FROM radusergroup ug
		JOIN radgroupreply gr
		  ON gr.organization_id = ug.organization_id AND gr.groupname = ug.groupname
		WHERE ug.organization_id = $1::uuid AND LOWER(ug.username) = LOWER($2)
		ORDER BY ug.priority ASC
	`, nas.OrganizationID, username)
	if err == nil {
		defer gRows.Close()
		for gRows.Next() {
			var attr, val string
			if err := gRows.Scan(&attr, &val); err == nil {
				resp.ApplyReplyAttribute(attr, val)
			}
		}
	}

	// 2. Per-subscriber replies (radreply) scoped to organization_id
	rRows, err := s.db.Query(ctx, `
		SELECT attribute, value
		FROM radreply
		WHERE organization_id = $1::uuid AND LOWER(username) = LOWER($2)
	`, nas.OrganizationID, username)
	if err == nil {
		defer rRows.Close()
		for rRows.Next() {
			var attr, val string
			if err := rRows.Scan(&attr, &val); err == nil {
				resp.ApplyReplyAttribute(attr, val)
			}
		}
	}

	s.authAccept.Add(1)
	wire := resp.EncodeResponse(pkt.Authenticator, secret)
	_, _ = conn.WriteToUDP(wire, remote)
}

func (s *Server) sendReject(conn *net.UDPConn, remote *net.UDPAddr, req *Packet, secret, msg string) {
	s.authReject.Add(1)
	resp := &Packet{
		Code:       CodeAccessReject,
		Identifier: req.Identifier,
	}
	resp.AddString(AttrReplyMessage, msg)
	_, _ = conn.WriteToUDP(resp.EncodeResponse(req.Authenticator, secret), remote)
}

func (s *Server) handleAcctPacket(ctx context.Context, conn *net.UDPConn, remote *net.UDPAddr, raw []byte) {
	s.acctReqCount.Add(1)
	pkt, err := ParsePacket(raw)
	if err != nil || pkt.Code != CodeAccountingRequest {
		return
	}

	srcIP := remote.IP.String()
	nas, secret, err := s.lookupNAS(ctx, srcIP)
	if err != nil {
		s.unknownDrop.Add(1)
		return
	}
	if !VerifyAccountingRequest(raw, secret) {
		logger.Warn(ctx, "Invalid RADIUS Accounting-Request authenticator", zap.String("nas", nas.Name))
		return
	}

	statusType := pkt.GetUint32(AttrAcctStatusType)
	username := strings.TrimSpace(pkt.GetString(AttrUserName))
	sessionID := strings.TrimSpace(pkt.GetString(AttrAcctSessionID))
	nasIP := pkt.GetIPv4(AttrNASIPAddress)
	if nasIP == "" {
		nasIP = srcIP
	}
	framedIP := pkt.GetIPv4(AttrFramedIPAddress)
	nasPortID := pkt.GetString(AttrNASPortID)
	calledStation := pkt.GetString(AttrCalledStationID)
	callingStation := pkt.GetString(AttrCallingStationID)
	sessionTime := int64(pkt.GetUint32(AttrAcctSessionTime))
	inOctets := int64(pkt.GetUint32(AttrAcctInputOctets))
	outOctets := int64(pkt.GetUint32(AttrAcctOutputOctets))
	termCause := fmt.Sprintf("%d", pkt.GetUint32(AttrAcctTerminateCause))

	if sessionID != "" && username != "" {
		sum := sha256.Sum256([]byte(nas.OrganizationID + "|" + nas.ID + "|" + username + "|" + sessionID))
		uniqueID := hex.EncodeToString(sum[:16])

		switch statusType {
		case 1: // Start
			_, _ = s.db.Exec(ctx, `
				INSERT INTO radacct (
					organization_id, project_id, nas_device_id, acctsessionid, acctuniqueid,
					username, nasipaddress, nasportid, acctstarttime, acctupdatetime,
					calledstationid, callingstationid, framedipaddress, framedprotocol
				) VALUES (
					$1::uuid, $2::uuid, $3::uuid, $4, $5,
					$6, $7, $8, NOW(), NOW(),
					$9, $10, $11, 'PPP'
				)
				ON CONFLICT (organization_id, acctuniqueid) DO UPDATE
				SET acctupdatetime = NOW(),
				    framedipaddress = COALESCE(NULLIF(EXCLUDED.framedipaddress, ''), radacct.framedipaddress),
				    acctstoptime = NULL
			`, nas.OrganizationID, nas.ProjectID, nas.ID, sessionID, uniqueID,
				username, nasIP, nasPortID, calledStation, callingStation, framedIP)
		case 3: // Interim-Update
			_, _ = s.db.Exec(ctx, `
				INSERT INTO radacct (
					organization_id, project_id, nas_device_id, acctsessionid, acctuniqueid,
					username, nasipaddress, nasportid, acctstarttime, acctupdatetime,
					acctsessiontime, acctinputoctets, acctoutputoctets,
					calledstationid, callingstationid, framedipaddress, framedprotocol
				) VALUES (
					$1::uuid, $2::uuid, $3::uuid, $4, $5,
					$6, $7, $8, NOW(), NOW(),
					$9, $10, $11,
					$12, $13, $14, 'PPP'
				)
				ON CONFLICT (organization_id, acctuniqueid) DO UPDATE
				SET acctupdatetime = NOW(),
				    acctsessiontime = EXCLUDED.acctsessiontime,
				    acctinputoctets = EXCLUDED.acctinputoctets,
				    acctoutputoctets = EXCLUDED.acctoutputoctets,
				    framedipaddress = COALESCE(NULLIF(EXCLUDED.framedipaddress, ''), radacct.framedipaddress)
			`, nas.OrganizationID, nas.ProjectID, nas.ID, sessionID, uniqueID,
				username, nasIP, nasPortID, sessionTime, inOctets, outOctets,
				calledStation, callingStation, framedIP)
		case 2: // Stop
			_, _ = s.db.Exec(ctx, `
				UPDATE radacct
				SET acctstoptime = NOW(),
				    acctupdatetime = NOW(),
				    acctsessiontime = GREATEST(acctsessiontime, $3),
				    acctinputoctets = GREATEST(acctinputoctets, $4),
				    acctoutputoctets = GREATEST(acctoutputoctets, $5),
				    acctterminatecause = $6
				WHERE organization_id = $1::uuid AND acctuniqueid = $2
			`, nas.OrganizationID, uniqueID, sessionTime, inOctets, outOctets, termCause)
		}
	}

	resp := &Packet{
		Code:       CodeAccountingResponse,
		Identifier: pkt.Identifier,
	}
	_, _ = conn.WriteToUDP(resp.EncodeResponse(pkt.Authenticator, secret), remote)
}
