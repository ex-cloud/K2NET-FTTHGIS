package service

import "testing"

func TestSanitizeUploadFilenameBlocksTraversal(t *testing.T) {
	if got := sanitizeUploadFilename("../../tenants/victim/logo.png"); got != "logo.png" {
		t.Errorf("expected 'logo.png', got %q", got)
	}
	if got := sanitizeUploadFilename(`..\..\secret.svg`); got != "secret.svg" {
		t.Errorf("expected 'secret.svg', got %q", got)
	}
}

func TestValidatePublicUploadContentBlocksXSSAndHTML(t *testing.T) {
	if err := validatePublicUploadContent("public-contents", "evil.html", "text/html", []byte("<html><script>alert(1)</script></html>")); err == nil {
		t.Errorf("expected HTML upload to public-contents to be blocked")
	}
	if err := validatePublicUploadContent("public-contents", "logo.svg", "image/svg+xml", []byte(`<svg onload="alert(1)"></svg>`)); err == nil {
		t.Errorf("expected SVG with onload handler to be blocked")
	}
	if err := validatePublicUploadContent("public-contents", "logo.svg", "image/svg+xml", []byte(`<svg><script>alert(1)</script></svg>`)); err == nil {
		t.Errorf("expected SVG with script tag to be blocked")
	}
	if err := validatePublicUploadContent("public-contents", "logo.svg", "image/svg+xml", []byte(`<svg xmlns="http://www.w3.org/2000/svg"><circle r="10"/></svg>`)); err != nil {
		t.Errorf("expected clean static SVG to be allowed, got: %v", err)
	}
}
