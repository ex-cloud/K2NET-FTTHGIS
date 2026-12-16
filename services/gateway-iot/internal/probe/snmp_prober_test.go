package probe

import "testing"

func TestEvaluateTelemetryReading_AlarmAndNormal(t *testing.T) {
	tTrue := true
	tFalse := false
	vLow := 43.8
	vOk := 53.5
	socOk := 98.0
	tempOk := 29.0

	evNormal := EvaluateTelemetryReading(TelemetryReadingInput{
		AcPowerPresent: &tTrue,
		DcVoltageV:     &vOk,
		BatterySocPct:  &socOk,
		TemperatureC:   &tempOk,
		DoorOpen:       &tFalse,
	})
	if evNormal.Status != "ONLINE" || evNormal.Severity != "NORMAL" {
		t.Fatalf("expected ONLINE/NORMAL, got %+v", evNormal)
	}

	evCrit := EvaluateTelemetryReading(TelemetryReadingInput{
		AcPowerPresent: &tFalse,
		DcVoltageV:     &vLow,
		DoorOpen:       &tTrue,
	})
	if evCrit.Status != "ALARM" || evCrit.Severity != "CRITICAL" || evCrit.AlarmMessage == "" {
		t.Fatalf("expected ALARM/CRITICAL with message, got %+v", evCrit)
	}
}

func TestValidateTargetHost_BlocksLoopbackAndMetadata(t *testing.T) {
	blocked := []string{"127.0.0.1", "localhost", "169.254.169.254", "::1", ""}
	for _, host := range blocked {
		if err := ValidateTargetHost(host); err == nil {
			t.Fatalf("expected host %q to be blocked", host)
		}
	}
	if err := ValidateTargetHost("10.10.20.1"); err != nil {
		t.Fatalf("expected valid RFC1918 router IP to pass, got %v", err)
	}
}

func TestMapBgpPeerState(t *testing.T) {
	if got := MapBgpPeerState(6); got != "ESTABLISHED" {
		t.Fatalf("expected ESTABLISHED for 6, got %s", got)
	}
	if got := MapBgpPeerState(1); got != "IDLE" {
		t.Fatalf("expected IDLE for 1, got %s", got)
	}
	if got := MapBgpPeerState(3); got != "ACTIVE" {
		t.Fatalf("expected ACTIVE for 3, got %s", got)
	}
}
