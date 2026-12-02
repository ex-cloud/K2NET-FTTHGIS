package auth

import (
	"crypto"
	"crypto/ecdsa"
	"crypto/rsa"
	"crypto/sha256"
	"crypto/subtle"
	"crypto/x509"
	"encoding/base64"
	"encoding/json"
	"encoding/pem"
	"net/http"
	"net/url"
	"strings"

	"github.com/gin-gonic/gin"
)

// filterVerifiableWebauthnCredentials returns only credentials that have a valid non-empty PKIX PublicKeyPEM
// so legacy credentials without stored public keys never trap users in Step-Up MFA or Sudo Mode prompts.
func filterVerifiableWebauthnCredentials(creds []WebauthnCredentialModel) []WebauthnCredentialModel {
	out := make([]WebauthnCredentialModel, 0, len(creds))
	for _, cr := range creds {
		if strings.TrimSpace(cr.PublicKeyPEM) != "" {
			out = append(out, cr)
		}
	}
	return out
}

// resolveExpectedWebauthnRpID determines the canonical Relying Party ID from the request host.
func resolveExpectedWebauthnRpID(c *gin.Context) string {
	rawHost := ""
	if c != nil {
		rawHost = strings.TrimSpace(c.GetHeader("X-Forwarded-Host"))
		if rawHost == "" && c.Request != nil {
			rawHost = strings.TrimSpace(c.Request.Host)
		}
	}
	rawHost = strings.ToLower(rawHost)
	if idx := strings.IndexByte(rawHost, ':'); idx > 0 {
		rawHost = rawHost[:idx]
	}
	if rawHost == "localhost" || rawHost == "127.0.0.1" {
		return "localhost"
	}
	return "kdua.net"
}

// isTrustedWebauthnOrigin validates clientDataJSON.origin against the expected RP ID.
func isTrustedWebauthnOrigin(rawOrigin, expectedRpID string) bool {
	trimmed := strings.TrimSpace(rawOrigin)
	if trimmed == "" {
		return false
	}
	parsed, err := url.Parse(trimmed)
	if err != nil || parsed == nil {
		return false
	}
	if parsed.Path != "" || parsed.RawQuery != "" || parsed.Fragment != "" || parsed.User != nil {
		return false
	}
	scheme := strings.ToLower(parsed.Scheme)
	host := strings.ToLower(parsed.Hostname())
	if host == "" {
		return false
	}
	if expectedRpID == "localhost" {
		if scheme != "http" && scheme != "https" {
			return false
		}
		return host == "localhost" || host == "127.0.0.1"
	}
	if scheme != "https" {
		return false
	}
	return host == expectedRpID || strings.HasSuffix(host, "."+expectedRpID)
}

func decodeBase64Flexible(raw string) ([]byte, error) {
	trimmed := strings.TrimSpace(raw)
	if trimmed == "" {
		return nil, base64.CorruptInputError(0)
	}
	if decoded, err := base64.RawURLEncoding.DecodeString(trimmed); err == nil {
		return decoded, nil
	}
	if decoded, err := base64.URLEncoding.DecodeString(trimmed); err == nil {
		return decoded, nil
	}
	return base64.StdEncoding.DecodeString(trimmed)
}

// verifyWebauthnAssertionCrypto performs strict fail-close W3C WebAuthn assertion verification:
//   - clientDataJSON type ("webauthn.get"), constant-time challenge match, and trusted origin match
//   - authenticatorData length >= 37, rpIdHash == SHA-256(expectedRpID), and UP (User Present) flag bit
//   - mandatory non-empty PKIX SPKI PublicKeyPEM (fail-close with PASSKEY_REREGISTRATION_REQUIRED)
//   - cryptographic ECDSA ASN.1 or RSA PKCS1v15 signature verification over authData || SHA-256(clientDataJSON)
//   - monotonic FIDO2 sign-counter anti-cloning check
func verifyWebauthnAssertionCrypto(
	expectedChallenge string,
	expectedRpID string,
	clientDataJSONB64 string,
	authDataB64 string,
	signatureB64 string,
	publicKeyPEM string,
	storedSignCounter int64,
) (int64, int, string, string) {
	clientDataBytes, err := decodeBase64Flexible(clientDataJSONB64)
	if err != nil || len(clientDataBytes) == 0 {
		return 0, http.StatusBadRequest, "INVALID_CLIENT_DATA", "Format clientDataJSON tidak valid."
	}

	var clientData struct {
		Type      string `json:"type"`
		Challenge string `json:"challenge"`
		Origin    string `json:"origin"`
	}
	if err := json.Unmarshal(clientDataBytes, &clientData); err != nil {
		return 0, http.StatusBadRequest, "MALFORMED_CLIENT_DATA", "Gagal membaca clientDataJSON."
	}
	if clientData.Type != "webauthn.get" ||
		len(clientData.Challenge) != len(expectedChallenge) ||
		subtle.ConstantTimeCompare([]byte(clientData.Challenge), []byte(expectedChallenge)) != 1 {
		return 0, http.StatusUnauthorized, "CHALLENGE_MISMATCH", "Challenge verifikasi Passkey tidak cocok."
	}
	if !isTrustedWebauthnOrigin(clientData.Origin, expectedRpID) {
		return 0, http.StatusUnauthorized, "ORIGIN_MISMATCH", "Origin verifikasi Passkey tidak diizinkan."
	}

	authDataBytes, err := decodeBase64Flexible(authDataB64)
	if err != nil || len(authDataBytes) < 37 {
		return 0, http.StatusBadRequest, "INVALID_AUTH_DATA", "authenticatorData tidak valid atau terlalu pendek."
	}

	expectedRpHash := sha256.Sum256([]byte(expectedRpID))
	if subtle.ConstantTimeCompare(authDataBytes[:32], expectedRpHash[:]) != 1 {
		return 0, http.StatusUnauthorized, "RP_ID_MISMATCH", "Relying Party ID Passkey tidak cocok dengan domain aktif."
	}

	// User Present (UP) flag bit 0 must be set
	if (authDataBytes[32] & 0x01) == 0 {
		return 0, http.StatusBadRequest, "INVALID_AUTH_DATA", "Flag kehadiran pengguna (UP) pada autentikator tidak aktif."
	}

	trimmedPEM := strings.TrimSpace(publicKeyPEM)
	if trimmedPEM == "" {
		return 0, http.StatusUnauthorized, "PASSKEY_REREGISTRATION_REQUIRED", "Passkey lama ini belum memiliki kunci publik kriptografis yang valid. Silakan masuk dengan kata sandi/MFA lalu daftarkan ulang Passkey di Account Preferences."
	}

	sigBytes, err := decodeBase64Flexible(signatureB64)
	if err != nil || len(sigBytes) == 0 {
		return 0, http.StatusUnauthorized, "SIGNATURE_INVALID", "Tanda tangan kriptografis biometrik kosong atau tidak valid."
	}

	block, _ := pem.Decode([]byte(trimmedPEM))
	if block == nil {
		return 0, http.StatusUnauthorized, "SIGNATURE_INVALID", "Format kunci publik Passkey tidak valid."
	}
	pubKey, parseErr := x509.ParsePKIXPublicKey(block.Bytes)
	if parseErr != nil {
		return 0, http.StatusUnauthorized, "SIGNATURE_INVALID", "Gagal memproses kunci publik Passkey."
	}

	clientDataHash := sha256.Sum256(clientDataBytes)
	verificationData := make([]byte, len(authDataBytes)+len(clientDataHash))
	copy(verificationData, authDataBytes)
	copy(verificationData[len(authDataBytes):], clientDataHash[:])
	digest := sha256.Sum256(verificationData)

	sigValid := false
	switch pk := pubKey.(type) {
	case *ecdsa.PublicKey:
		sigValid = ecdsa.VerifyASN1(pk, digest[:], sigBytes)
	case *rsa.PublicKey:
		sigValid = rsa.VerifyPKCS1v15(pk, crypto.SHA256, digest[:], sigBytes) == nil
	}
	if !sigValid {
		return 0, http.StatusUnauthorized, "SIGNATURE_INVALID", "Tanda tangan kriptografis biometrik tidak valid."
	}

	counter := int64(authDataBytes[33])<<24 | int64(authDataBytes[34])<<16 | int64(authDataBytes[35])<<8 | int64(authDataBytes[36])
	if (storedSignCounter > 0 || counter > 0) && counter <= storedSignCounter {
		return 0, http.StatusUnauthorized, "PASSKEY_CLONE_DETECTED", "Anomali sign-counter Passkey terdeteksi. Kredensial ditolak demi keamanan."
	}

	return counter, http.StatusOK, "", ""
}
