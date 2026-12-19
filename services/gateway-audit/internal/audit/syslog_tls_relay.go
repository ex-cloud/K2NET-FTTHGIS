package audit

import (
	"context"
	"crypto/tls"
	"errors"
	"fmt"
	"net"
	"net/url"
	"strconv"
	"strings"
	"time"
)

const (
	defaultSyslogTLSPort = "6514"
	maxSyslogPayloadSize = 65536
)

// SyslogTLSRelayRequest represents an internal mesh request from ftth-backend
// to dispatch an RFC-5424 Syslog or CEF record over TLS (RFC 5425 / RFC 6587).
type SyslogTLSRelayRequest struct {
	TargetURL     string `json:"targetUrl" binding:"required"`
	Payload       string `json:"payload" binding:"required"`
	Format        string `json:"format"`
	TenantSlug    string `json:"tenantSlug"`
	DeliveryID    string `json:"deliveryId"`
	OctetCounting bool   `json:"octetCounting"`
}

// SyslogTLSRelayResult captures delivery outcome and latency metrics.
type SyslogTLSRelayResult struct {
	Success    bool   `json:"success"`
	BytesSent  int    `json:"bytesSent"`
	LatencyMs  int64  `json:"latencyMs"`
	TargetHost string `json:"targetHost"`
	TLSVersion string `json:"tlsVersion,omitempty"`
	Error      string `json:"error,omitempty"`
}

// SyslogTLSRelay handles SSRF-hardened outbound TLS syslog delivery.
type SyslogTLSRelay struct {
	ConnectTimeout time.Duration
	WriteTimeout   time.Duration
	lookupIP       func(ctx context.Context, host string) ([]net.IP, error)
	dialTLS        func(ctx context.Context, ip net.IP, port, serverName string) (net.Conn, string, error)
}

// NewSyslogTLSRelay builds a production relay enforcing TLS 1.2+ and DNS-rebinding defense.
func NewSyslogTLSRelay() *SyslogTLSRelay {
	r := &SyslogTLSRelay{
		ConnectTimeout: 5 * time.Second,
		WriteTimeout:   5 * time.Second,
	}
	r.lookupIP = func(ctx context.Context, host string) ([]net.IP, error) {
		return net.DefaultResolver.LookupIP(ctx, "ip", host)
	}
	r.dialTLS = func(ctx context.Context, ip net.IP, port, serverName string) (net.Conn, string, error) {
		dialer := &tls.Dialer{
			NetDialer: &net.Dialer{
				Timeout:   r.ConnectTimeout,
				KeepAlive: 15 * time.Second,
			},
			Config: &tls.Config{
				MinVersion: tls.VersionTLS12,
				ServerName: serverName,
			},
		}
		conn, err := dialer.DialContext(ctx, "tcp", net.JoinHostPort(ip.String(), port))
		if err != nil {
			return nil, "", err
		}
		tlsVer := "TLS1.2+"
		if tc, ok := conn.(*tls.Conn); ok {
			switch tc.ConnectionState().Version {
			case tls.VersionTLS13:
				tlsVer = "TLS1.3"
			case tls.VersionTLS12:
				tlsVer = "TLS1.2"
			}
		}
		return conn, tlsVer, nil
	}
	return r
}

// ValidateSyslogTLSURL enforces tls://fqdn[:port] and rejects internal/private/metadata targets.
func (r *SyslogTLSRelay) ValidateSyslogTLSURL(ctx context.Context, rawURL string) (host, port string, resolvedIP net.IP, err error) {
	trimmed := strings.TrimSpace(rawURL)
	if trimmed == "" {
		return "", "", nil, errors.New("SSRF guard: targetUrl cannot be empty")
	}

	parsed, err := url.Parse(trimmed)
	if err != nil {
		return "", "", nil, fmt.Errorf("SSRF guard: invalid syslog TLS URL: %w", err)
	}

	if !strings.EqualFold(parsed.Scheme, "tls") {
		return "", "", nil, fmt.Errorf("SSRF guard: only tls:// scheme is permitted for syslog relay (got %q)", parsed.Scheme)
	}

	if parsed.User != nil {
		return "", "", nil, errors.New("SSRF guard: credentials inside syslog URL are not permitted")
	}

	if parsed.Path != "" && parsed.Path != "/" {
		return "", "", nil, errors.New("SSRF guard: syslog tls:// URL must not contain a path")
	}

	host = strings.ToLower(strings.TrimSpace(parsed.Hostname()))
	if host == "" {
		return "", "", nil, errors.New("SSRF guard: empty hostname in syslog URL")
	}

	port = parsed.Port()
	if port == "" {
		port = defaultSyslogTLSPort
	} else {
		pNum, convErr := strconv.Atoi(port)
		if convErr != nil || pNum < 1 || pNum > 65535 {
			return "", "", nil, fmt.Errorf("SSRF guard: invalid port %q", port)
		}
	}

	if blockedInternalHosts[host] || strings.HasSuffix(host, ".local") || strings.HasSuffix(host, ".internal") {
		return "", "", nil, fmt.Errorf("SSRF guard: internal host %q is forbidden", host)
	}
	for _, pat := range blockedHostPatterns {
		if strings.Contains(host, pat) {
			return "", "", nil, fmt.Errorf("SSRF guard: internal service host %q is forbidden", host)
		}
	}

	if literalIP := net.ParseIP(host); literalIP != nil {
		if isRestrictedIP(literalIP) {
			return "", "", nil, fmt.Errorf("SSRF guard: restricted IP %q is forbidden", literalIP.String())
		}
		return host, port, literalIP, nil
	}

	if !strings.Contains(host, ".") {
		return "", "", nil, fmt.Errorf("SSRF guard: single-label hostname %q is not a valid FQDN", host)
	}

	lookupCtx, cancel := context.WithTimeout(ctx, 3*time.Second)
	defer cancel()
	ips, err := r.lookupIP(lookupCtx, host)
	if err != nil {
		return "", "", nil, fmt.Errorf("DNS lookup failed for %q: %w", host, err)
	}
	if len(ips) == 0 {
		return "", "", nil, fmt.Errorf("DNS lookup returned no IP addresses for %q", host)
	}
	for _, ip := range ips {
		if isRestrictedIP(ip) {
			return "", "", nil, fmt.Errorf("SSRF guard: host %q resolved to restricted IP %s", host, ip.String())
		}
	}
	return host, port, ips[0], nil
}

// FrameSyslogPayload sanitizes line breaks and applies RFC-6587 octet-counting or newline framing.
func FrameSyslogPayload(payload string, octetCounting bool) ([]byte, error) {
	cleaned := strings.ReplaceAll(strings.ReplaceAll(payload, "\r", " "), "\n", " ")
	cleaned = strings.TrimSpace(cleaned)
	if cleaned == "" {
		return nil, errors.New("syslog payload cannot be empty")
	}
	if len(cleaned) > maxSyslogPayloadSize {
		return nil, fmt.Errorf("syslog payload exceeds maximum length (%d bytes)", maxSyslogPayloadSize)
	}
	if octetCounting {
		return []byte(fmt.Sprintf("%d %s", len(cleaned), cleaned)), nil
	}
	return []byte(cleaned + "\n"), nil
}

// Send validates the destination against SSRF rules, establishes a TLS 1.2+ connection
// directly to the validated IP (anti-DNS-rebinding), and writes the framed syslog record.
func (r *SyslogTLSRelay) Send(ctx context.Context, req SyslogTLSRelayRequest) SyslogTLSRelayResult {
	start := time.Now()
	host, port, ip, err := r.ValidateSyslogTLSURL(ctx, req.TargetURL)
	if err != nil {
		return SyslogTLSRelayResult{
			Success:   false,
			LatencyMs: time.Since(start).Milliseconds(),
			Error:     err.Error(),
		}
	}

	frame, err := FrameSyslogPayload(req.Payload, req.OctetCounting)
	if err != nil {
		return SyslogTLSRelayResult{
			Success:    false,
			LatencyMs:  time.Since(start).Milliseconds(),
			TargetHost: net.JoinHostPort(host, port),
			Error:      err.Error(),
		}
	}

	dialCtx, cancel := context.WithTimeout(ctx, r.ConnectTimeout)
	defer cancel()
	conn, tlsVer, err := r.dialTLS(dialCtx, ip, port, host)
	if err != nil {
		return SyslogTLSRelayResult{
			Success:    false,
			LatencyMs:  time.Since(start).Milliseconds(),
			TargetHost: net.JoinHostPort(host, port),
			Error:      fmt.Sprintf("TLS connect failed: %v", err),
		}
	}
	defer conn.Close()

	_ = conn.SetWriteDeadline(time.Now().Add(r.WriteTimeout))
	n, err := conn.Write(frame)
	if err != nil {
		return SyslogTLSRelayResult{
			Success:    false,
			BytesSent:  n,
			LatencyMs:  time.Since(start).Milliseconds(),
			TargetHost: net.JoinHostPort(host, port),
			TLSVersion: tlsVer,
			Error:      fmt.Sprintf("TLS write failed: %v", err),
		}
	}

	return SyslogTLSRelayResult{
		Success:    true,
		BytesSent:  n,
		LatencyMs:  time.Since(start).Milliseconds(),
		TargetHost: net.JoinHostPort(host, port),
		TLSVersion: tlsVer,
	}
}
