package radius

import (
	"context"
	"crypto/hmac"
	"crypto/md5"
	"encoding/binary"
	"fmt"
	"net"
	"strconv"
	"strings"
	"time"
)

// Standard RADIUS Packet Codes (RFC 2865, RFC 2866, RFC 5176)
const (
	CodeAccessRequest      uint8 = 1
	CodeAccessAccept       uint8 = 2
	CodeAccessReject       uint8 = 3
	CodeAccountingRequest  uint8 = 4
	CodeAccountingResponse uint8 = 5
	CodeDisconnectRequest  uint8 = 40
	CodeDisconnectACK      uint8 = 41
	CodeDisconnectNAK      uint8 = 42
	CodeCoARequest         uint8 = 43
	CodeCoAACK             uint8 = 44
	CodeCoANAK             uint8 = 45
)

// Standard RADIUS Attribute Types
const (
	AttrUserName           uint8 = 1
	AttrUserPassword       uint8 = 2
	AttrCHAPPassword       uint8 = 3
	AttrNASIPAddress       uint8 = 4
	AttrNASPort            uint8 = 5
	AttrServiceType        uint8 = 6
	AttrFramedProtocol     uint8 = 7
	AttrFramedIPAddress    uint8 = 8
	AttrReplyMessage       uint8 = 18
	AttrVendorSpecific     uint8 = 26
	AttrSessionTimeout     uint8 = 27
	AttrCalledStationID    uint8 = 30
	AttrCallingStationID   uint8 = 31
	AttrNASIdentifier      uint8 = 32
	AttrAcctStatusType     uint8 = 40
	AttrAcctInputOctets    uint8 = 42
	AttrAcctOutputOctets   uint8 = 43
	AttrAcctSessionID      uint8 = 44
	AttrAcctSessionTime    uint8 = 46
	AttrAcctTerminateCause uint8 = 49
	AttrCHAPChallenge      uint8 = 60
	AttrNASPortType        uint8 = 61
	AttrNASPortID          uint8 = 87
	AttrFramedPool         uint8 = 88
)

// MikroTik Enterprise VSA (RFC 2865 Vendor ID 14988)
const (
	VendorIDMikroTik          uint32 = 14988
	MikroTikAttrGroup         uint8  = 3
	MikroTikAttrRateLimit     uint8  = 8
	MikroTikAttrAddressList   uint8  = 19
)

type Attribute struct {
	Type  uint8
	Value []byte
}

type Packet struct {
	Code          uint8
	Identifier    uint8
	Authenticator [16]byte
	Attributes    []Attribute
}

func ParsePacket(raw []byte) (*Packet, error) {
	if len(raw) < 20 {
		return nil, fmt.Errorf("radius packet too short: %d bytes", len(raw))
	}
	pktLen := int(binary.BigEndian.Uint16(raw[2:4]))
	if pktLen < 20 || pktLen > len(raw) {
		return nil, fmt.Errorf("invalid radius packet length %d (buffer=%d)", pktLen, len(raw))
	}
	pkt := &Packet{
		Code:       raw[0],
		Identifier: raw[1],
	}
	copy(pkt.Authenticator[:], raw[4:20])

	offset := 20
	for offset < pktLen {
		if offset+2 > pktLen {
			return nil, fmt.Errorf("truncated radius attribute header at offset %d", offset)
		}
		attrType := raw[offset]
		attrLen := int(raw[offset+1])
		if attrLen < 2 || offset+attrLen > pktLen {
			return nil, fmt.Errorf("invalid radius attribute length %d at offset %d", attrLen, offset)
		}
		val := make([]byte, attrLen-2)
		copy(val, raw[offset+2:offset+attrLen])
		pkt.Attributes = append(pkt.Attributes, Attribute{Type: attrType, Value: val})
		offset += attrLen
	}
	return pkt, nil
}

func (p *Packet) GetAttr(attrType uint8) ([]byte, bool) {
	for _, a := range p.Attributes {
		if a.Type == attrType {
			return a.Value, true
		}
	}
	return nil, false
}

func (p *Packet) GetString(attrType uint8) string {
	v, ok := p.GetAttr(attrType)
	if !ok {
		return ""
	}
	return string(v)
}

func (p *Packet) GetUint32(attrType uint8) uint32 {
	v, ok := p.GetAttr(attrType)
	if !ok || len(v) != 4 {
		return 0
	}
	return binary.BigEndian.Uint32(v)
}

func (p *Packet) GetIPv4(attrType uint8) string {
	v, ok := p.GetAttr(attrType)
	if !ok || len(v) != 4 {
		return ""
	}
	return net.IP(v).String()
}

func (p *Packet) AddString(attrType uint8, value string) {
	if value == "" {
		return
	}
	b := []byte(value)
	if len(b) > 253 {
		b = b[:253]
	}
	p.Attributes = append(p.Attributes, Attribute{Type: attrType, Value: b})
}

func (p *Packet) AddUint32(attrType uint8, value uint32) {
	buf := make([]byte, 4)
	binary.BigEndian.PutUint32(buf, value)
	p.Attributes = append(p.Attributes, Attribute{Type: attrType, Value: buf})
}

func (p *Packet) AddIPv4(attrType uint8, ipStr string) {
	ip := net.ParseIP(strings.TrimSpace(ipStr))
	if ip == nil {
		return
	}
	ip4 := ip.To4()
	if ip4 == nil {
		return
	}
	p.Attributes = append(p.Attributes, Attribute{Type: attrType, Value: append([]byte(nil), ip4...)})
}

func (p *Packet) AddVendorString(vendorID uint32, vendorType uint8, value string) {
	if value == "" {
		return
	}
	vb := []byte(value)
	if len(vb) > 247 {
		vb = vb[:247]
	}
	buf := make([]byte, 4+2+len(vb))
	binary.BigEndian.PutUint32(buf[0:4], vendorID)
	buf[4] = vendorType
	buf[5] = uint8(2 + len(vb))
	copy(buf[6:], vb)
	p.Attributes = append(p.Attributes, Attribute{Type: AttrVendorSpecific, Value: buf})
}

func (p *Packet) encodeAttributes() []byte {
	var out []byte
	for _, a := range p.Attributes {
		if len(a.Value) > 253 {
			continue
		}
		out = append(out, a.Type, uint8(2+len(a.Value)))
		out = append(out, a.Value...)
	}
	return out
}

// EncodeResponse encodes Access-Accept/Reject or Accounting-Response using the RequestAuthenticator.
func (p *Packet) EncodeResponse(reqAuth [16]byte, secret string) []byte {
	attrBytes := p.encodeAttributes()
	totalLen := 20 + len(attrBytes)
	buf := make([]byte, totalLen)
	buf[0] = p.Code
	buf[1] = p.Identifier
	binary.BigEndian.PutUint16(buf[2:4], uint16(totalLen))
	copy(buf[4:20], reqAuth[:])
	copy(buf[20:], attrBytes)

	h := md5.New()
	h.Write(buf)
	h.Write([]byte(secret))
	copy(buf[4:20], h.Sum(nil))
	return buf
}

// EncodeZeroAuthRequest encodes Accounting-Request or RFC 5176 CoA/Disconnect-Request.
func (p *Packet) EncodeZeroAuthRequest(secret string) ([]byte, [16]byte) {
	attrBytes := p.encodeAttributes()
	totalLen := 20 + len(attrBytes)
	buf := make([]byte, totalLen)
	buf[0] = p.Code
	buf[1] = p.Identifier
	binary.BigEndian.PutUint16(buf[2:4], uint16(totalLen))
	// Bytes 4..19 stay zeroed during MD5 calculation per RFC 2866 / RFC 5176
	copy(buf[20:], attrBytes)

	h := md5.New()
	h.Write(buf)
	h.Write([]byte(secret))
	var auth [16]byte
	copy(auth[:], h.Sum(nil))
	copy(buf[4:20], auth[:])
	return buf, auth
}

// VerifyAccountingRequest checks RFC 2866 Accounting-Request Authenticator.
func VerifyAccountingRequest(raw []byte, secret string) bool {
	if len(raw) < 20 {
		return false
	}
	pktLen := int(binary.BigEndian.Uint16(raw[2:4]))
	if pktLen < 20 || pktLen > len(raw) {
		return false
	}
	h := md5.New()
	h.Write(raw[0:4])
	h.Write(make([]byte, 16))
	h.Write(raw[20:pktLen])
	h.Write([]byte(secret))
	expected := h.Sum(nil)
	return hmac.Equal(raw[4:20], expected)
}

// DecryptPAPPassword decodes RFC 2865 User-Password attribute (type 2).
func DecryptPAPPassword(enc []byte, reqAuth [16]byte, secret string) (string, error) {
	if len(enc) == 0 || len(enc)%16 != 0 {
		return "", fmt.Errorf("invalid PAP password length: %d", len(enc))
	}
	out := make([]byte, len(enc))
	prev := reqAuth[:]
	for i := 0; i < len(enc); i += 16 {
		h := md5.New()
		h.Write([]byte(secret))
		h.Write(prev)
		b := h.Sum(nil)
		for j := 0; j < 16; j++ {
			out[i+j] = enc[i+j] ^ b[j]
		}
		prev = enc[i : i+16]
	}
	return strings.TrimRight(string(out), "\x00"), nil
}

// EncryptPAPPassword encodes RFC 2865 User-Password attribute (used in tests & PAP clients).
func EncryptPAPPassword(plain string, reqAuth [16]byte, secret string) []byte {
	paddedLen := ((len(plain) + 15) / 16) * 16
	if paddedLen == 0 {
		paddedLen = 16
	}
	padded := make([]byte, paddedLen)
	copy(padded, []byte(plain))

	out := make([]byte, paddedLen)
	prev := reqAuth[:]
	for i := 0; i < paddedLen; i += 16 {
		h := md5.New()
		h.Write([]byte(secret))
		h.Write(prev)
		b := h.Sum(nil)
		for j := 0; j < 16; j++ {
			out[i+j] = padded[i+j] ^ b[j]
		}
		prev = out[i : i+16]
	}
	return out
}

// VerifyCHAPPassword checks RFC 2865 CHAP-Password (type 3) against Cleartext-Password.
func VerifyCHAPPassword(chapAttr, challenge []byte, reqAuth [16]byte, cleartext string) bool {
	if len(chapAttr) != 17 {
		return false
	}
	chapID := chapAttr[0]
	givenHash := chapAttr[1:17]
	chal := challenge
	if len(chal) == 0 {
		chal = reqAuth[:]
	}
	h := md5.New()
	h.Write([]byte{chapID})
	h.Write([]byte(cleartext))
	h.Write(chal)
	expected := h.Sum(nil)
	return hmac.Equal(givenHash, expected)
}

// ApplyReplyAttribute maps standard FreeRADIUS & MikroTik attributes into wire attributes.
func (p *Packet) ApplyReplyAttribute(attrName, value string) {
	val := strings.TrimSpace(value)
	if val == "" {
		return
	}
	switch strings.ToLower(strings.TrimSpace(attrName)) {
	case "framed-ip-address":
		p.AddIPv4(AttrFramedIPAddress, val)
	case "framed-pool":
		p.AddString(AttrFramedPool, val)
	case "reply-message":
		p.AddString(AttrReplyMessage, val)
	case "session-timeout":
		if n, err := strconv.ParseUint(val, 10, 32); err == nil {
			p.AddUint32(AttrSessionTimeout, uint32(n))
		}
	case "mikrotik-rate-limit":
		p.AddVendorString(VendorIDMikroTik, MikroTikAttrRateLimit, val)
	case "mikrotik-address-list":
		p.AddVendorString(VendorIDMikroTik, MikroTikAttrAddressList, val)
	case "mikrotik-group":
		p.AddVendorString(VendorIDMikroTik, MikroTikAttrGroup, val)
	}
}

type CoARequestParams struct {
	TargetIP      string `json:"targetIp" binding:"required"`
	CoAPort       int    `json:"coaPort"`
	SharedSecret  string `json:"sharedSecret" binding:"required"`
	Action        string `json:"action"` // DISCONNECT or COA
	Username      string `json:"username" binding:"required"`
	AcctSessionID string `json:"acctSessionId,omitempty"`
	FramedIP      string `json:"framedIp,omitempty"`
	RateLimit     string `json:"rateLimit,omitempty"`
	AddressList   string `json:"addressList,omitempty"`
}

type CoAResult struct {
	Status          string `json:"status"` // ACK, NAK, UNREACHABLE
	ResponseCode    uint8  `json:"responseCode"`
	ResponseMessage string `json:"responseMessage"`
	LatencyMs       int64  `json:"latencyMs"`
}

// SendCoAOrDisconnect transmits an authentic RFC 5176 UDP Disconnect-Request or CoA-Request to NAS.
func SendCoAOrDisconnect(ctx context.Context, params CoARequestParams) *CoAResult {
	port := params.CoAPort
	if port <= 0 {
		port = 3799
	}
	code := CodeDisconnectRequest
	if strings.EqualFold(params.Action, "COA") {
		code = CodeCoARequest
	}

	pkt := &Packet{
		Code:       code,
		Identifier: uint8(time.Now().UnixNano() & 0xFF),
	}
	pkt.AddString(AttrUserName, params.Username)
	if params.AcctSessionID != "" {
		pkt.AddString(AttrAcctSessionID, params.AcctSessionID)
	}
	if params.FramedIP != "" {
		pkt.AddIPv4(AttrFramedIPAddress, params.FramedIP)
	}
	if code == CodeCoARequest {
		if params.RateLimit != "" {
			pkt.AddVendorString(VendorIDMikroTik, MikroTikAttrRateLimit, params.RateLimit)
		}
		if params.AddressList != "" {
			pkt.AddVendorString(VendorIDMikroTik, MikroTikAttrAddressList, params.AddressList)
		}
	}

	wire, reqAuth := pkt.EncodeZeroAuthRequest(params.SharedSecret)
	addr := net.JoinHostPort(strings.TrimSpace(params.TargetIP), strconv.Itoa(port))

	start := time.Now()
	dialer := &net.Dialer{Timeout: 3 * time.Second}
	conn, err := dialer.DialContext(ctx, "udp", addr)
	if err != nil {
		return &CoAResult{
			Status:          "UNREACHABLE",
			ResponseMessage: fmt.Sprintf("UDP dial failed to %s: %v", addr, err),
			LatencyMs:       time.Since(start).Milliseconds(),
		}
	}
	defer conn.Close()

	_ = conn.SetDeadline(time.Now().Add(3 * time.Second))
	if _, err := conn.Write(wire); err != nil {
		return &CoAResult{
			Status:          "UNREACHABLE",
			ResponseMessage: fmt.Sprintf("UDP write failed to %s: %v", addr, err),
			LatencyMs:       time.Since(start).Milliseconds(),
		}
	}

	respBuf := make([]byte, 4096)
	n, err := conn.Read(respBuf)
	latency := time.Since(start).Milliseconds()
	if err != nil {
		return &CoAResult{
			Status:          "UNREACHABLE",
			ResponseMessage: fmt.Sprintf("No CoA response from NAS %s within 3s (verify WireGuard tunnel & /radius/incoming accept=yes port=%d): %v", addr, port, err),
			LatencyMs:       latency,
		}
	}

	resp, err := ParsePacket(respBuf[:n])
	if err != nil {
		return &CoAResult{
			Status:          "UNREACHABLE",
			ResponseMessage: fmt.Sprintf("Malformed RADIUS CoA reply from %s: %v", addr, err),
			LatencyMs:       latency,
		}
	}

	// Verify RFC 5176 Response Authenticator
	h := md5.New()
	h.Write(respBuf[0:4])
	h.Write(reqAuth[:])
	h.Write(respBuf[20:n])
	h.Write([]byte(params.SharedSecret))
	if !hmac.Equal(respBuf[4:20], h.Sum(nil)) {
		return &CoAResult{
			Status:          "NAK",
			ResponseCode:    resp.Code,
			ResponseMessage: "NAS CoA response authenticator mismatch (check shared secret)",
			LatencyMs:       latency,
		}
	}

	replyMsg := resp.GetString(AttrReplyMessage)
	switch resp.Code {
	case CodeDisconnectACK, CodeCoAACK:
		if replyMsg == "" {
			replyMsg = "NAS acknowledged CoA/Disconnect request"
		}
		return &CoAResult{Status: "ACK", ResponseCode: resp.Code, ResponseMessage: replyMsg, LatencyMs: latency}
	default:
		if replyMsg == "" {
			replyMsg = fmt.Sprintf("NAS rejected CoA/Disconnect (code=%d)", resp.Code)
		}
		return &CoAResult{Status: "NAK", ResponseCode: resp.Code, ResponseMessage: replyMsg, LatencyMs: latency}
	}
}
