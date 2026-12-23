package executor

import (
	"context"
	"crypto/md5"
	"crypto/rand"
	"encoding/json"
	"errors"
	"fmt"
	"net"
	"os"
	"runtime"
	"strconv"
	"strings"
	"time"
)

// JobRequest represents a claimed remote job from K2NET Cloud.
type JobRequest struct {
	JobID             string `json:"jobId"`
	JobType           string `json:"jobType"`
	TargetHost        string `json:"targetHost"`
	TargetPort        int    `json:"targetPort"`
	PayloadJSON       string `json:"payloadJson"`
	AllowedLocalCIDRs string `json:"allowedLocalCidrs"`
}

// JobOutcome is sent back to /api/v1/public/edge/jobs/{jobId}/result.
type JobOutcome struct {
	Success      bool   `json:"success"`
	ResultJSON   string `json:"resultJson,omitempty"`
	ErrorMessage string `json:"errorMessage,omitempty"`
	LatencyMs    int    `json:"latencyMs"`
}

// ValidateTargetIP ensures targetHost is a valid IPv4 within at least one allowed CIDR.
func ValidateTargetIP(targetHost string, allowedCSV string) error {
	ip := net.ParseIP(strings.TrimSpace(targetHost))
	if ip == nil || ip.To4() == nil {
		return fmt.Errorf("invalid IPv4 target host: %q", targetHost)
	}
	if strings.TrimSpace(allowedCSV) == "" {
		allowedCSV = "10.0.0.0/8,172.16.0.0/12,192.168.0.0/16"
	}
	for _, token := range strings.Split(allowedCSV, ",") {
		cidr := strings.TrimSpace(token)
		if cidr == "" {
			continue
		}
		_, network, err := net.ParseCIDR(cidr)
		if err != nil {
			continue
		}
		if network.Contains(ip) {
			return nil
		}
	}
	return fmt.Errorf("target IP %s is outside allowed local CIDRs (%s)", targetHost, allowedCSV)
}

// Execute runs a single claimed edge job against the local ISP POP network.
func Execute(ctx context.Context, req JobRequest) JobOutcome {
	start := time.Now()
	jobType := strings.ToUpper(strings.TrimSpace(req.JobType))

	if jobType == "HOST_DIAGNOSTIC" {
		return executeHostDiagnostic(start)
	}

	if err := ValidateTargetIP(req.TargetHost, req.AllowedLocalCIDRs); err != nil {
		return JobOutcome{
			Success:      false,
			ErrorMessage: err.Error(),
			LatencyMs:    int(time.Since(start).Milliseconds()),
		}
	}

	switch jobType {
	case "TCP_REACHABILITY_CHECK":
		return executeTCPProbe(ctx, req, start)
	case "SNMP_OLT_POLL":
		return executeSnmpV2cGetSysDescr(ctx, req, start)
	case "RADIUS_COA_BRIDGE":
		return executeRadiusCoA(ctx, req, start)
	default:
		return JobOutcome{
			Success:      false,
			ErrorMessage: fmt.Sprintf("unsupported job type: %s", jobType),
			LatencyMs:    int(time.Since(start).Milliseconds()),
		}
	}
}

func executeHostDiagnostic(start time.Time) JobOutcome {
	hostname, _ := os.Hostname()
	var mem runtime.MemStats
	runtime.ReadMemStats(&mem)
	localIP := DetectLocalIPv4()
	payload := map[string]any{
		"hostname":    hostname,
		"os":          runtime.GOOS,
		"arch":        runtime.GOARCH,
		"numCpu":      runtime.NumCPU(),
		"goroutines":  runtime.NumGoroutine(),
		"allocMb":     int(mem.Alloc / (1024 * 1024)),
		"localIp":     localIP,
		"checkedAtUtc": time.Now().UTC().Format(time.RFC3339),
	}
	raw, _ := json.Marshal(payload)
	return JobOutcome{
		Success:    true,
		ResultJSON: string(raw),
		LatencyMs:  int(time.Since(start).Milliseconds()),
	}
}

func executeTCPProbe(ctx context.Context, req JobRequest, start time.Time) JobOutcome {
	port := req.TargetPort
	if port <= 0 || port > 65535 {
		port = 22
	}
	addr := net.JoinHostPort(strings.TrimSpace(req.TargetHost), strconv.Itoa(port))
	dialer := &net.Dialer{Timeout: 4 * time.Second}
	conn, err := dialer.DialContext(ctx, "tcp", addr)
	latency := int(time.Since(start).Milliseconds())
	if err != nil {
		return JobOutcome{
			Success:      false,
			ErrorMessage: fmt.Sprintf("TCP probe failed for %s: %v", addr, err),
			LatencyMs:    latency,
		}
	}
	_ = conn.Close()
	raw, _ := json.Marshal(map[string]any{
		"reachable": true,
		"target":    addr,
		"rttMs":     latency,
	})
	return JobOutcome{Success: true, ResultJSON: string(raw), LatencyMs: latency}
}

// executeSnmpV2cGetSysDescr sends a standards-compliant RFC 1157/3416 SNMPv2c GET for OID 1.3.6.1.2.1.1.1.0 (sysDescr.0).
func executeSnmpV2cGetSysDescr(ctx context.Context, req JobRequest, start time.Time) JobOutcome {
	port := req.TargetPort
	if port <= 0 || port > 65535 {
		port = 161
	}
	community := "public"
	if strings.TrimSpace(req.PayloadJSON) != "" {
		var meta map[string]any
		if err := json.Unmarshal([]byte(req.PayloadJSON), &meta); err == nil {
			if c, ok := meta["community"].(string); ok && strings.TrimSpace(c) != "" {
				community = strings.TrimSpace(c)
			}
		}
	}

	addr := net.JoinHostPort(strings.TrimSpace(req.TargetHost), strconv.Itoa(port))
	pkt := BuildSnmpV2cGetPacket(community, 1)
	dialer := &net.Dialer{Timeout: 4 * time.Second}
	conn, err := dialer.DialContext(ctx, "udp", addr)
	if err != nil {
		return JobOutcome{
			Success:      false,
			ErrorMessage: fmt.Sprintf("SNMP UDP dial failed for %s: %v", addr, err),
			LatencyMs:    int(time.Since(start).Milliseconds()),
		}
	}
	defer func() { _ = conn.Close() }()
	_ = conn.SetDeadline(time.Now().Add(4 * time.Second))

	if _, err := conn.Write(pkt); err != nil {
		return JobOutcome{
			Success:      false,
			ErrorMessage: fmt.Sprintf("SNMP UDP write failed: %v", err),
			LatencyMs:    int(time.Since(start).Milliseconds()),
		}
	}

	buf := make([]byte, 2048)
	n, err := conn.Read(buf)
	latency := int(time.Since(start).Milliseconds())
	if err != nil {
		return JobOutcome{
			Success:      false,
			ErrorMessage: fmt.Sprintf("SNMP target %s did not respond within timeout: %v", addr, err),
			LatencyMs:    latency,
		}
	}

	sysDescr := extractPrintableSnmpString(buf[:n])
	raw, _ := json.Marshal(map[string]any{
		"target":        addr,
		"oid":           "1.3.6.1.2.1.1.1.0",
		"responseBytes": n,
		"sysDescr":      sysDescr,
		"rttMs":         latency,
	})
	return JobOutcome{Success: true, ResultJSON: string(raw), LatencyMs: latency}
}

// BuildSnmpV2cGetPacket encodes a minimal SNMPv2c GetRequest for sysDescr.0 (1.3.6.1.2.1.1.1.0).
func BuildSnmpV2cGetPacket(community string, requestID byte) []byte {
	// OID 1.3.6.1.2.1.1.1.0 BER-encoded: 2b 06 01 02 01 01 01 00
	oid := []byte{0x06, 0x08, 0x2b, 0x06, 0x01, 0x02, 0x01, 0x01, 0x01, 0x00}
	nullVal := []byte{0x05, 0x00}
	varBind := wrapTLV(0x30, append(oid, nullVal...))
	varBindList := wrapTLV(0x30, varBind)

	reqID := []byte{0x02, 0x01, requestID}
	errStatus := []byte{0x02, 0x01, 0x00}
	errIndex := []byte{0x02, 0x01, 0x00}
	pduBody := append(append(append(reqID, errStatus...), errIndex...), varBindList...)
	pdu := wrapTLV(0xa0, pduBody) // GetRequest-PDU

	version := []byte{0x02, 0x01, 0x01} // SNMPv2c = 1
	commBytes := wrapTLV(0x04, []byte(community))
	msgBody := append(append(version, commBytes...), pdu...)
	return wrapTLV(0x30, msgBody)
}

func wrapTLV(tag byte, val []byte) []byte {
	out := make([]byte, 0, len(val)+4)
	out = append(out, tag)
	if len(val) < 128 {
		out = append(out, byte(len(val)))
	} else {
		out = append(out, 0x82, byte(len(val)>>8), byte(len(val)&0xff))
	}
	return append(out, val...)
}

func extractPrintableSnmpString(pkt []byte) string {
	// Walk backwards or scan for last OctetString (tag 0x04) after GetResponse (0xa2)
	for i := 0; i < len(pkt)-2; i++ {
		if pkt[i] == 0xa2 {
			// Scan remaining bytes for OctetString
			for j := i + 2; j < len(pkt)-2; j++ {
				if pkt[j] == 0x04 {
					length := int(pkt[j+1])
					if length > 0 && j+2+length <= len(pkt) {
						return strings.TrimSpace(string(pkt[j+2 : j+2+length]))
					}
				}
			}
		}
	}
	return "SNMPv2c response received"
}

// executeRadiusCoA sends an RFC 5176 Disconnect-Request (code 40) to a local BNG/MikroTik router.
func executeRadiusCoA(ctx context.Context, req JobRequest, start time.Time) JobOutcome {
	port := req.TargetPort
	if port <= 0 || port > 65535 {
		port = 3799
	}
	var payload struct {
		SharedSecret string `json:"sharedSecret"`
		Username     string `json:"username"`
	}
	_ = json.Unmarshal([]byte(req.PayloadJSON), &payload)
	if strings.TrimSpace(payload.SharedSecret) == "" || strings.TrimSpace(payload.Username) == "" {
		return JobOutcome{
			Success:      false,
			ErrorMessage: "RADIUS_COA_BRIDGE requires payloadJson with non-empty sharedSecret and username",
			LatencyMs:    int(time.Since(start).Milliseconds()),
		}
	}

	pkt, err := buildRadiusDisconnectPacket(payload.Username, payload.SharedSecret)
	if err != nil {
		return JobOutcome{Success: false, ErrorMessage: err.Error(), LatencyMs: int(time.Since(start).Milliseconds())}
	}
	addr := net.JoinHostPort(strings.TrimSpace(req.TargetHost), strconv.Itoa(port))
	dialer := &net.Dialer{Timeout: 4 * time.Second}
	conn, err := dialer.DialContext(ctx, "udp", addr)
	if err != nil {
		return JobOutcome{
			Success:      false,
			ErrorMessage: fmt.Sprintf("RADIUS CoA dial failed for %s: %v", addr, err),
			LatencyMs:    int(time.Since(start).Milliseconds()),
		}
	}
	defer func() { _ = conn.Close() }()
	_ = conn.SetDeadline(time.Now().Add(4 * time.Second))

	if _, err := conn.Write(pkt); err != nil {
		return JobOutcome{Success: false, ErrorMessage: err.Error(), LatencyMs: int(time.Since(start).Milliseconds())}
	}
	resp := make([]byte, 512)
	n, err := conn.Read(resp)
	latency := int(time.Since(start).Milliseconds())
	if err != nil || n < 20 {
		return JobOutcome{
			Success:      false,
			ErrorMessage: fmt.Sprintf("RADIUS CoA target %s did not acknowledge: %v", addr, err),
			LatencyMs:    latency,
		}
	}
	code := int(resp[0])
	ack := code == 41 // Disconnect-ACK
	raw, _ := json.Marshal(map[string]any{
		"target":       addr,
		"username":     payload.Username,
		"responseCode": code,
		"status":       map[bool]string{true: "DISCONNECT_ACK", false: "DISCONNECT_NAK"}[ack],
		"rttMs":        latency,
	})
	return JobOutcome{Success: ack, ResultJSON: string(raw), LatencyMs: latency}
}

func buildRadiusDisconnectPacket(username, secret string) ([]byte, error) {
	if len(username) > 250 {
		return nil, errors.New("RADIUS username too long")
	}
	attrLen := 2 + len(username)
	totalLen := 20 + attrLen
	pkt := make([]byte, totalLen)
	pkt[0] = 40 // Disconnect-Request (RFC 5176)
	var idByte [1]byte
	_, _ = rand.Read(idByte[:])
	pkt[1] = idByte[0]
	pkt[2] = byte(totalLen >> 8)
	pkt[3] = byte(totalLen & 0xff)
	// Attribute 1 = User-Name
	pkt[20] = 1
	pkt[21] = byte(attrLen)
	copy(pkt[22:], []byte(username))

	// Request Authenticator = MD5(Code + ID + Length + 16 zero octets + Attributes + Secret)
	h := md5.New()
	h.Write(pkt)
	h.Write([]byte(secret))
	sum := h.Sum(nil)
	copy(pkt[4:20], sum)
	return pkt, nil
}

// DetectLocalIPv4 returns the first non-loopback IPv4 address of the POP host.
func DetectLocalIPv4() string {
	addrs, err := net.InterfaceAddrs()
	if err != nil {
		return "127.0.0.1"
	}
	for _, a := range addrs {
		if ipNet, ok := a.(*net.IPNet); ok && !ipNet.IP.IsLoopback() && ipNet.IP.To4() != nil {
			return ipNet.IP.String()
		}
	}
	return "127.0.0.1"
}
