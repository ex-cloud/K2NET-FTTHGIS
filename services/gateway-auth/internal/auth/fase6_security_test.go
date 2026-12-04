package auth

import "testing"

func TestFase6GatewayAuthOriginValidation(t *testing.T) {
	t.Setenv("ENV", "production")
	t.Setenv("APP_ENV", "production")
	t.Setenv("ALLOW_LOCALHOST_ORIGINS", "")

	// Production must reject localhost & HTTP downgrade on kdua.net
	if isTrustedOrigin("http://localhost:3001", "system-gis.kdua.net") {
		t.Fatalf("expected localhost origin to be rejected in production")
	}
	if isTrustedOrigin("http://127.0.0.1:3002", "ops.kdua.net") {
		t.Fatalf("expected 127.0.0.1 origin to be rejected in production")
	}
	if isTrustedOrigin("http://ops.kdua.net", "ops.kdua.net") {
		t.Fatalf("expected plaintext http://kdua.net origin to be rejected in production")
	}

	// Production must reject comma-spoofed X-Forwarded-Host chains
	if isTrustedOrigin("https://evil.com", "ftth-auth-gateway:5014", "ops.kdua.net, evil.com") {
		t.Fatalf("expected comma-separated X-Forwarded-Host spoof to be rejected")
	}

	// Legitimate HTTPS kdua.net and HTTPS custom domain must pass
	if !isTrustedOrigin("https://ops.kdua.net", "ops.kdua.net") {
		t.Fatalf("expected https://ops.kdua.net to be trusted")
	}
	if !isTrustedOrigin("https://gis.partnerisp.net", "ftth-auth-gateway:5014", "gis.partnerisp.net") {
		t.Fatalf("expected verified HTTPS custom domain to be trusted")
	}
}
