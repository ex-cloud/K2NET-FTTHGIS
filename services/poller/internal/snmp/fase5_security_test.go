package snmp

import "testing"

func TestValidateSNMPTarget_Fase5Policy(t *testing.T) {
	blocked := []string{
		"127.0.0.1",
		"::1",
		"169.254.169.254",
		"172.18.0.2",
		"ftth-postgres",
		"keycloak",
		"kong",
		"localhost",
	}
	for _, target := range blocked {
		if err := ValidateSNMPTarget(target); err == nil {
			t.Errorf("expected SNMP target %q to be blocked, got nil", target)
		}
	}

	allowed := []string{
		"10.20.30.40",
		"192.168.88.1",
		"100.110.205.50",
		"8.8.4.4",
	}
	for _, target := range allowed {
		if err := ValidateSNMPTarget(target); err != nil {
			t.Errorf("expected ISP OLT IP %q to be allowed, got: %v", target, err)
		}
	}
}
