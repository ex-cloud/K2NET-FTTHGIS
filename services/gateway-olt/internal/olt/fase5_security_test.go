package olt

import (
	"encoding/json"
	"strings"
	"testing"
)

func TestValidateOLTTarget_BlocksInternalMeshAndAllowsISPMgmt(t *testing.T) {
	blocked := []struct {
		host string
		port int
	}{
		{"127.0.0.1", 161},
		{"::1", 161},
		{"169.254.169.254", 161},
		{"172.18.0.5", 161},
		{"172.17.0.1", 161},
		{"ftth-postgres", 5432},
		{"postgres", 5432},
		{"keycloak", 8081},
		{"kong", 8001},
		{"storage-gateway", 5004},
		{"localhost", 161},
		{"10.10.1.1", 0},
		{"10.10.1.1", 70000},
	}
	for _, tc := range blocked {
		if err := ValidateOLTTarget(tc.host, tc.port); err == nil {
			t.Errorf("expected ValidateOLTTarget(%q, %d) to be blocked, got nil", tc.host, tc.port)
		}
	}

	allowed := []struct {
		host string
		port int
	}{
		{"10.10.20.5", 161},
		{"192.168.100.2", 161},
		{"100.110.205.50", 161},
		{"8.8.8.8", 161},
	}
	for _, tc := range allowed {
		if err := ValidateOLTTarget(tc.host, tc.port); err != nil {
			t.Errorf("expected ValidateOLTTarget(%q, %d) to be allowed, got: %v", tc.host, tc.port, err)
		}
	}
}

func TestOLTModelRedactsCredentialsInJSON(t *testing.T) {
	o := OLT{
		ID:             "olt-1",
		TenantSlug:     "ops",
		Name:           "OLT-BDG-01",
		Host:           "10.10.1.2",
		Port:           161,
		Vendor:         "zte",
		Community:      "super-secret-ro",
		WriteCommunity: "super-secret-rw",
		Username:       "admin",
		Password:       "super-secret-pw",
	}
	raw, err := json.Marshal(o)
	if err != nil {
		t.Fatalf("marshal failed: %v", err)
	}
	s := string(raw)
	for _, leaked := range []string{"super-secret-ro", "super-secret-rw", "super-secret-pw"} {
		if strings.Contains(s, leaked) {
			t.Errorf("expected credential %q to be redacted from JSON, got %s", leaked, s)
		}
	}
}

func TestValidateSerialAndProvisionRequest(t *testing.T) {
	if err := ValidateSerial("ZTEGC0000001"); err != nil {
		t.Errorf("expected valid serial, got %v", err)
	}
	if err := ValidateSerial("ZTE; rm -rf /"); err == nil {
		t.Errorf("expected command-injection serial to fail")
	}
	if err := ValidateProvisionRequest(&ProvisionONTRequest{
		OltID:    "olt-1",
		PONPort:  "1/1/1",
		ONTIndex: "12",
		Serial:   "ZTEGC0000001",
		Profile:  "GPON-100M",
		VlanID:   100,
	}); err != nil {
		t.Errorf("expected valid provision request, got %v", err)
	}
	if err := ValidateProvisionRequest(&ProvisionONTRequest{
		OltID:    "olt-1",
		PONPort:  "1/1/1; reboot",
		ONTIndex: "12",
		Serial:   "ZTEGC0000001",
		Profile:  "GPON-100M",
		VlanID:   100,
	}); err == nil {
		t.Errorf("expected malformed PON port to fail")
	}
}
