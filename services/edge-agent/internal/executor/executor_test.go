package executor

import (
	"context"
	"net"
	"strconv"
	"strings"
	"testing"
)

func TestValidateTargetIP(t *testing.T) {
	if err := ValidateTargetIP("192.168.88.2", "192.168.88.0/24"); err != nil {
		t.Fatalf("expected 192.168.88.2 to be allowed, got: %v", err)
	}
	if err := ValidateTargetIP("8.8.8.8", "192.168.88.0/24,10.0.0.0/8"); err == nil {
		t.Fatal("expected public IP 8.8.8.8 to be blocked by CIDR guard")
	}
	if err := ValidateTargetIP("not-an-ip", "192.168.88.0/24"); err == nil {
		t.Fatal("expected malformed IP to be rejected")
	}
}

func TestExecuteHostDiagnostic(t *testing.T) {
	out := Execute(context.Background(), JobRequest{
		JobID:   "job-diag-1",
		JobType: "HOST_DIAGNOSTIC",
	})
	if !out.Success {
		t.Fatalf("expected HOST_DIAGNOSTIC success, got error: %s", out.ErrorMessage)
	}
	if !strings.Contains(out.ResultJSON, "numCpu") {
		t.Fatalf("expected numCpu in result JSON, got: %s", out.ResultJSON)
	}
}

func TestExecuteTCPProbeAgainstLocalListener(t *testing.T) {
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatalf("failed starting local TCP listener: %v", err)
	}
	defer func() { _ = ln.Close() }()

	_, portStr, _ := net.SplitHostPort(ln.Addr().String())
	port, _ := strconv.Atoi(portStr)

	out := Execute(context.Background(), JobRequest{
		JobID:             "job-tcp-1",
		JobType:           "TCP_REACHABILITY_CHECK",
		TargetHost:        "127.0.0.1",
		TargetPort:        port,
		AllowedLocalCIDRs: "127.0.0.0/8",
	})
	if !out.Success {
		t.Fatalf("expected TCP probe success, got error: %s", out.ErrorMessage)
	}
	if !strings.Contains(out.ResultJSON, `"reachable":true`) {
		t.Fatalf("expected reachable=true, got: %s", out.ResultJSON)
	}
}

func TestBuildSnmpV2cGetPacket(t *testing.T) {
	pkt := BuildSnmpV2cGetPacket("public", 42)
	if len(pkt) < 30 || pkt[0] != 0x30 {
		t.Fatalf("invalid SNMPv2c BER packet: len=%d", len(pkt))
	}
}

func TestHostMetricsAndReachableTargets(t *testing.T) {
	if mem := CurrentMemoryMB(); mem < 1 {
		t.Fatalf("expected positive memory MB, got %d", mem)
	}
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatalf("listen failed: %v", err)
	}
	defer func() { _ = ln.Close() }()

	// Real listener in 127.0.0.0/8 should count as 1; blocked public 8.8.8.8:53 must count as 0
	cnt := CountReachableLocalTargets(context.Background(), ln.Addr().String()+",8.8.8.8:53", "127.0.0.0/8")
	if cnt != 1 {
		t.Fatalf("expected exactly 1 reachable allowed local target, got %d", cnt)
	}
}
