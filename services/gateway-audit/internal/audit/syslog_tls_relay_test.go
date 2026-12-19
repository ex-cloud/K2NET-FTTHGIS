package audit

import (
	"bufio"
	"context"
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/rand"
	"crypto/tls"
	"crypto/x509"
	"crypto/x509/pkix"
	"io"
	"math/big"
	"net"
	"strings"
	"testing"
	"time"
)

func TestValidateSyslogTLSURL_BlocksSSRF(t *testing.T) {
	relay := NewSyslogTLSRelay()
	ctx := context.Background()

	blocked := []string{
		"",
		"http://siem.example.com:6514",
		"https://siem.example.com:6514",
		"tls://user:pass@siem.example.com:6514",
		"tls://127.0.0.1:6514",
		"tls://169.254.169.254:6514",
		"tls://10.0.0.5:6514",
		"tls://172.18.0.5:6514",
		"tls://192.168.1.10:6514",
		"tls://100.64.0.10:6514",
		"tls://localhost:6514",
		"tls://ftth-postgres:5432",
		"tls://backend:9090",
		"tls://audit-gateway:5009",
		"tls://internal-host:6514",
		"tls://siem.local:6514",
		"tls://siem.example.com:99999",
		"tls://siem.example.com:6514/evil-path",
	}

	for _, target := range blocked {
		if _, _, _, err := relay.ValidateSyslogTLSURL(ctx, target); err == nil {
			t.Errorf("expected ValidateSyslogTLSURL(%q) to fail SSRF validation, but succeeded", target)
		}
	}
}

func TestValidateSyslogTLSURL_BlocksDNSRebindingToPrivateIP(t *testing.T) {
	relay := NewSyslogTLSRelay()
	relay.lookupIP = func(ctx context.Context, host string) ([]net.IP, error) {
		return []net.IP{net.ParseIP("198.51.100.10"), net.ParseIP("10.10.0.5")}, nil
	}

	if _, _, _, err := relay.ValidateSyslogTLSURL(context.Background(), "tls://siem.example.com:6514"); err == nil {
		t.Fatalf("expected DNS resolution containing private IP 10.10.0.5 to be rejected")
	}
}

func TestFrameSyslogPayload_SanitizesNewlinesAndFrames(t *testing.T) {
	raw := "<82>1 2026-12-19T06:00:00Z k2net-ftth-gis k2net-siem - TEST -\nINJECTED"

	octetFrame, err := FrameSyslogPayload(raw, true)
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if strings.Contains(string(octetFrame), "\n") {
		t.Fatalf("expected embedded newline to be sanitized, got %q", string(octetFrame))
	}
	if !strings.HasPrefix(string(octetFrame), "70 <82>1 ") {
		t.Fatalf("expected RFC-6587 octet-counted prefix '70 <82>1 ', got %q", string(octetFrame))
	}

	nlFrame, err := FrameSyslogPayload("CEF:0|K2NET|FTTH-GIS|1.0|TEST|TEST|5|src=1.2.3.4", false)
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if !strings.HasSuffix(string(nlFrame), "\n") {
		t.Fatalf("expected newline framing for CEF, got %q", string(nlFrame))
	}
}

func TestSyslogTLSRelay_SendOverRealTLS12(t *testing.T) {
	// Generate ephemeral self-signed certificate for local TLS server test
	priv, err := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	if err != nil {
		t.Fatalf("key gen failed: %v", err)
	}
	tmpl := x509.Certificate{
		SerialNumber: big.NewInt(1),
		Subject:      pkix.Name{CommonName: "siem.test.example"},
		NotBefore:    time.Now().Add(-time.Hour),
		NotAfter:     time.Now().Add(time.Hour),
		KeyUsage:     x509.KeyUsageKeyEncipherment | x509.KeyUsageDigitalSignature,
		ExtKeyUsage:  []x509.ExtKeyUsage{x509.ExtKeyUsageServerAuth},
		DNSNames:     []string{"siem.test.example"},
		IPAddresses:  []net.IP{net.ParseIP("127.0.0.1")},
	}
	derBytes, err := x509.CreateCertificate(rand.Reader, &tmpl, &tmpl, &priv.PublicKey, priv)
	if err != nil {
		t.Fatalf("cert gen failed: %v", err)
	}
	cert := tls.Certificate{
		Certificate: [][]byte{derBytes},
		PrivateKey:  priv,
	}
	pool := x509.NewCertPool()
	parsedCert, _ := x509.ParseCertificate(derBytes)
	pool.AddCert(parsedCert)

	ln, err := tls.Listen("tcp", "127.0.0.1:0", &tls.Config{
		MinVersion:   tls.VersionTLS12,
		Certificates: []tls.Certificate{cert},
	})
	if err != nil {
		t.Fatalf("tls listen failed: %v", err)
	}
	defer ln.Close()

	receivedCh := make(chan string, 1)
	go func() {
		conn, acceptErr := ln.Accept()
		if acceptErr != nil {
			return
		}
		defer conn.Close()
		data, _ := io.ReadAll(bufio.NewReader(conn))
		receivedCh <- string(data)
	}()

	relay := NewSyslogTLSRelay()
	// Mock DNS to return a public RFC-5737 test IP so SSRF check passes,
	// while test dialer connects to our ephemeral local TLS server with strict cert verification.
	relay.lookupIP = func(ctx context.Context, host string) ([]net.IP, error) {
		return []net.IP{net.ParseIP("203.0.113.55")}, nil
	}
	relay.dialTLS = func(ctx context.Context, ip net.IP, port, serverName string) (net.Conn, string, error) {
		d := &tls.Dialer{
			Config: &tls.Config{
				MinVersion: tls.VersionTLS12,
				ServerName: serverName,
				RootCAs:    pool,
			},
		}
		c, dialErr := d.DialContext(ctx, "tcp", ln.Addr().String())
		if dialErr != nil {
			return nil, "", dialErr
		}
		return c, "TLS1.3", nil
	}

	payload := "<82>1 2026-12-19T06:00:00Z k2net-ftth-gis k2net-siem - SECURITY_TEST - ok"
	res := relay.Send(context.Background(), SyslogTLSRelayRequest{
		TargetURL:     "tls://siem.test.example:6514",
		Payload:       payload,
		Format:        "SYSLOG_RFC5424",
		TenantSlug:    "ops",
		OctetCounting: true,
	})
	if !res.Success {
		t.Fatalf("expected TLS send to succeed, got error: %s", res.Error)
	}
	if res.BytesSent <= len(payload) {
		t.Fatalf("expected octet-counted bytes > %d, got %d", len(payload), res.BytesSent)
	}

	select {
	case got := <-receivedCh:
		if !strings.HasSuffix(got, " "+payload) {
			t.Fatalf("unexpected received syslog frame: %q", got)
		}
	case <-time.After(2 * time.Second):
		t.Fatalf("timed out waiting for TLS syslog frame")
	}
}
