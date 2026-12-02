package auth

import (
	"bytes"
	"context"
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/rand"
	"crypto/sha256"
	"crypto/x509"
	"encoding/base64"
	"encoding/json"
	"encoding/pem"
	"net/http"
	"net/http/httptest"
	"strconv"
	"strings"
	"testing"
	"time"

	"gateways/gateway-auth/internal/config"
	"gateways/shared/logger"
	"github.com/gin-gonic/gin"
)

func TestFase3_WebauthnStrictFailClose(t *testing.T) {
	privKey, err := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	if err != nil {
		t.Fatalf("generate key: %v", err)
	}
	spki, _ := x509.MarshalPKIXPublicKey(&privKey.PublicKey)
	pubPEM := string(pem.EncodeToMemory(&pem.Block{Type: "PUBLIC KEY", Bytes: spki}))

	challenge := "test-challenge-fase3"
	makeAssertion := func(origin, rpID string, counter uint32, tamperSig bool) (string, string, string) {
		cd, _ := json.Marshal(map[string]any{
			"type":      "webauthn.get",
			"challenge": challenge,
			"origin":    origin,
		})
		rpHash := sha256.Sum256([]byte(rpID))
		ad := make([]byte, 37)
		copy(ad[:32], rpHash[:])
		ad[32] = 0x05
		ad[33] = byte(counter >> 24)
		ad[34] = byte(counter >> 16)
		ad[35] = byte(counter >> 8)
		ad[36] = byte(counter)

		cdHash := sha256.Sum256(cd)
		msg := append(append([]byte{}, ad...), cdHash[:]...)
		digest := sha256.Sum256(msg)
		sig, _ := ecdsa.SignASN1(rand.Reader, privKey, digest[:])
		if tamperSig {
			sig[len(sig)-1] ^= 0xff
		}
		return base64.RawURLEncoding.EncodeToString(cd),
			base64.RawURLEncoding.EncodeToString(ad),
			base64.RawURLEncoding.EncodeToString(sig)
	}

	t.Run("rejects empty PublicKeyPEM fail-close with PASSKEY_REREGISTRATION_REQUIRED", func(t *testing.T) {
		cd, ad, sig := makeAssertion("https://ops.kdua.net", "kdua.net", 1, false)
		_, code, errCode, _ := verifyWebauthnAssertionCrypto(challenge, "kdua.net", cd, ad, sig, "", 0)
		if code != http.StatusUnauthorized || errCode != "PASSKEY_REREGISTRATION_REQUIRED" {
			t.Fatalf("expected 401 PASSKEY_REREGISTRATION_REQUIRED, got %d %s", code, errCode)
		}
	})

	t.Run("rejects untrusted origin with ORIGIN_MISMATCH", func(t *testing.T) {
		cd, ad, sig := makeAssertion("https://evil.example.com", "kdua.net", 1, false)
		_, code, errCode, _ := verifyWebauthnAssertionCrypto(challenge, "kdua.net", cd, ad, sig, pubPEM, 0)
		if code != http.StatusUnauthorized || errCode != "ORIGIN_MISMATCH" {
			t.Fatalf("expected 401 ORIGIN_MISMATCH, got %d %s", code, errCode)
		}
	})

	t.Run("rejects mismatched rpIdHash with RP_ID_MISMATCH", func(t *testing.T) {
		cd, ad, sig := makeAssertion("https://ops.kdua.net", "evil.net", 1, false)
		_, code, errCode, _ := verifyWebauthnAssertionCrypto(challenge, "kdua.net", cd, ad, sig, pubPEM, 0)
		if code != http.StatusUnauthorized || errCode != "RP_ID_MISMATCH" {
			t.Fatalf("expected 401 RP_ID_MISMATCH, got %d %s", code, errCode)
		}
	})

	t.Run("rejects invalid signature with SIGNATURE_INVALID", func(t *testing.T) {
		cd, ad, sig := makeAssertion("https://ops.kdua.net", "kdua.net", 5, true)
		_, code, errCode, _ := verifyWebauthnAssertionCrypto(challenge, "kdua.net", cd, ad, sig, pubPEM, 0)
		if code != http.StatusUnauthorized || errCode != "SIGNATURE_INVALID" {
			t.Fatalf("expected 401 SIGNATURE_INVALID, got %d %s", code, errCode)
		}
	})

	t.Run("rejects sign counter rollback with PASSKEY_CLONE_DETECTED", func(t *testing.T) {
		cd, ad, sig := makeAssertion("https://ops.kdua.net", "kdua.net", 10, false)
		_, code, errCode, _ := verifyWebauthnAssertionCrypto(challenge, "kdua.net", cd, ad, sig, pubPEM, 10)
		if code != http.StatusUnauthorized || errCode != "PASSKEY_CLONE_DETECTED" {
			t.Fatalf("expected 401 PASSKEY_CLONE_DETECTED, got %d %s", code, errCode)
		}
	})

	t.Run("accepts valid assertion with increasing counter and synced zero-counter authenticators", func(t *testing.T) {
		cd1, ad1, sig1 := makeAssertion("https://ops.kdua.net", "kdua.net", 11, false)
		cnt, code, errCode, _ := verifyWebauthnAssertionCrypto(challenge, "kdua.net", cd1, ad1, sig1, pubPEM, 10)
		if code != http.StatusOK || errCode != "" || cnt != 11 {
			t.Fatalf("expected valid assertion counter=11, got %d %s cnt=%d", code, errCode, cnt)
		}
		cd2, ad2, sig2 := makeAssertion("https://ops.kdua.net", "kdua.net", 0, false)
		cnt0, code0, errCode0, _ := verifyWebauthnAssertionCrypto(challenge, "kdua.net", cd2, ad2, sig2, pubPEM, 0)
		if code0 != http.StatusOK || errCode0 != "" || cnt0 != 0 {
			t.Fatalf("expected valid zero-counter synced passkey, got %d %s cnt=%d", code0, errCode0, cnt0)
		}
	})

	t.Run("filterVerifiableWebauthnCredentials excludes legacy empty-PEM rows so Step-Up MFA never traps users", func(t *testing.T) {
		filtered := filterVerifiableWebauthnCredentials([]WebauthnCredentialModel{
			{CredentialID: "legacy-empty", PublicKeyPEM: ""},
			{CredentialID: "legacy-ws", PublicKeyPEM: "   "},
			{CredentialID: "valid-spki", PublicKeyPEM: pubPEM},
		})
		if len(filtered) != 1 || filtered[0].CredentialID != "valid-spki" {
			t.Fatalf("expected only valid-spki credential, got %+v", filtered)
		}
	})
}

func TestFase3_MfaHardeningAndLockoutAndTurnstile(t *testing.T) {
	logger.InitLogger()
	gin.SetMode(gin.TestMode)

	store := newMemorySudoStore()
	repo := &mockRepo{
		tenants: map[string]*TenantContextResponse{
			"ops": {ID: "org-1", Slug: "ops", Name: "Ops", Status: "ACTIVE", RealmKey: config.TenantSharedRealm},
		},
		userOrgMatch: map[string]bool{"user-1:org-1": true},
	}

	turnstileServer := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{"success":false,"error-codes":["invalid-input-response"]}`))
	}))
	defer turnstileServer.Close()

	cfg := &config.Config{
		Port:                     "5014",
		TurnstileSecretKey:       "platform-turnstile-secret",
		TurnstileTenantSecretKey: "tenant-turnstile-secret",
		TurnstileVerifyURL:       turnstileServer.URL,
		CookieSecure:             false,
	}
	h := NewHandler(cfg, repo, nil, nil)
	h.sudoStore = store
	totpSecret := "JBSWY3DPEHPK3PXP"
	h.totpConfigFetcher = func(_ context.Context, _, _ string) (bool, string, bool, error) {
		return true, totpSecret, false, nil
	}

	r := setupTestRouter(h)
	r.POST("/api/v1/auth/mfa/email/send", h.SendMfaEmailOTP)
	r.POST("/api/v1/auth/mfa/email/verify", h.VerifyMfaEmailOTP)
	r.POST("/api/v1/auth/forgot-password", h.ForgotPassword)

	t.Run("Login with totp field cannot bypass Turnstile enforcement (F3-04)", func(t *testing.T) {
		body, _ := json.Marshal(LoginRequest{
			Username:   "admin@kdua.net",
			Password:   "SomePassword1!",
			TOTP:       "123456",
			Plane:      "TENANT",
			TenantSlug: "ops",
		})
		req := httptest.NewRequest(http.MethodPost, "/api/v1/auth/login", bytes.NewReader(body))
		req.Header.Set("Content-Type", "application/json")
		req.Header.Set("X-Requested-With", "K2NET-BFF")
		w := httptest.NewRecorder()
		r.ServeHTTP(w, req)
		if w.Code != http.StatusForbidden || !strings.Contains(w.Body.String(), "TURNSTILE_FAILED") {
			t.Fatalf("expected 403 TURNSTILE_FAILED even when totp is provided, got %d: %s", w.Code, w.Body.String())
		}
	})

	t.Run("ForgotPassword enforces Turnstile when token is omitted (F3-04)", func(t *testing.T) {
		body, _ := json.Marshal(ForgotPasswordRequest{
			Username:   "admin@kdua.net",
			Plane:      "TENANT",
			TenantSlug: "ops",
		})
		req := httptest.NewRequest(http.MethodPost, "/api/v1/auth/forgot-password", bytes.NewReader(body))
		req.Header.Set("Content-Type", "application/json")
		w := httptest.NewRecorder()
		r.ServeHTTP(w, req)
		if w.Code != http.StatusForbidden || !strings.Contains(w.Body.String(), "TURNSTILE_FAILED") {
			t.Fatalf("expected 403 TURNSTILE_FAILED on ForgotPassword without token, got %d: %s", w.Code, w.Body.String())
		}
	})

	t.Run("SendMfaEmailOTP blocks downgrade when email_otp is not in AvailableMethods (F3-04)", func(t *testing.T) {
		sessBytes, _ := json.Marshal(PreAuthSession{
			UserID:           "user-1",
			Email:            "admin@kdua.net",
			TargetRealm:      config.TenantSharedRealm,
			Plane:            "TENANT",
			OrganizationID:   "org-1",
			TenantSlug:       "ops",
			AvailableMethods: []string{"totp"},
		})
		_ = store.Set(context.Background(), "auth:pre-auth:tok-no-email", string(sessBytes), 5*time.Minute)

		body, _ := json.Marshal(MfaEmailSendRequest{PreAuthToken: "tok-no-email"})
		req := httptest.NewRequest(http.MethodPost, "/api/v1/auth/mfa/email/send", bytes.NewReader(body))
		req.Header.Set("Content-Type", "application/json")
		w := httptest.NewRecorder()
		r.ServeHTTP(w, req)
		if w.Code != http.StatusForbidden || !strings.Contains(w.Body.String(), "MFA_METHOD_NOT_ALLOWED") {
			t.Fatalf("expected 403 MFA_METHOD_NOT_ALLOWED, got %d: %s", w.Code, w.Body.String())
		}
	})

	t.Run("VerifyMfaEmailOTP locks out and deletes preAuthToken after 5 failures (F3-04)", func(t *testing.T) {
		sessBytes, _ := json.Marshal(PreAuthSession{
			UserID:           "user-1",
			Email:            "admin@kdua.net",
			TargetRealm:      config.TenantSharedRealm,
			Plane:            "TENANT",
			OrganizationID:   "org-1",
			TenantSlug:       "ops",
			AvailableMethods: []string{"email_otp"},
		})
		_ = store.Set(context.Background(), "auth:pre-auth:tok-lockout", string(sessBytes), 5*time.Minute)
		_ = store.Set(context.Background(), "auth:email-otp:tok-lockout", "654321", 5*time.Minute)

		badBody, _ := json.Marshal(MfaEmailVerifyRequest{PreAuthToken: "tok-lockout", Code: "000000"})
		for i := 1; i <= preAuthMfaMaxFailures; i++ {
			req := httptest.NewRequest(http.MethodPost, "/api/v1/auth/mfa/email/verify", bytes.NewReader(badBody))
			req.Header.Set("Content-Type", "application/json")
			w := httptest.NewRecorder()
			r.ServeHTTP(w, req)
			if i < preAuthMfaMaxFailures && w.Code != http.StatusUnauthorized {
				t.Fatalf("attempt %d: expected 401, got %d", i, w.Code)
			}
			if i == preAuthMfaMaxFailures && (w.Code != http.StatusTooManyRequests || !strings.Contains(w.Body.String(), "MFA_MAX_ATTEMPTS_EXCEEDED")) {
				t.Fatalf("attempt %d: expected 429 MFA_MAX_ATTEMPTS_EXCEEDED, got %d: %s", i, w.Code, w.Body.String())
			}
		}
		if exists, _ := store.Exists(context.Background(), "auth:pre-auth:tok-lockout"); exists {
			t.Fatalf("expected preAuthToken to be deleted after 5 failed attempts")
		}
	})

	t.Run("VerifyMFA TOTP enforces anti-replay guard across sessions (F3-04)", func(t *testing.T) {
		code := generateTestTOTPCode(totpSecret, time.Now())
		mkSess := func(tok string) {
			sessBytes, _ := json.Marshal(PreAuthSession{
				UserID:           "user-1",
				Email:            "admin@kdua.net",
				Username:         "admin",
				TargetRealm:      config.TenantSharedRealm,
				Plane:            "TENANT",
				OrganizationID:   "org-1",
				TenantSlug:       "ops",
				AccessToken:      buildTestJWT(map[string]any{"sub": "user-1", "sid": "s1"}),
				RefreshToken:     "ref-1",
				AvailableMethods: []string{"totp"},
			})
			_ = store.Set(context.Background(), "auth:pre-auth:"+tok, string(sessBytes), 5*time.Minute)
		}

		mkSess("tok-totp-1")
		b1, _ := json.Marshal(MfaTotpVerifyRequest{PreAuthToken: "tok-totp-1", Code: code})
		req1 := httptest.NewRequest(http.MethodPost, "/api/v1/auth/mfa/verify", bytes.NewReader(b1))
		req1.Header.Set("Content-Type", "application/json")
		req1.Header.Set("X-Requested-With", "K2NET-BFF")
		w1 := httptest.NewRecorder()
		r.ServeHTTP(w1, req1)
		if w1.Code != http.StatusOK {
			t.Fatalf("expected 200 on first TOTP use, got %d: %s", w1.Code, w1.Body.String())
		}

		mkSess("tok-totp-2")
		b2, _ := json.Marshal(MfaTotpVerifyRequest{PreAuthToken: "tok-totp-2", Code: code})
		req2 := httptest.NewRequest(http.MethodPost, "/api/v1/auth/mfa/verify", bytes.NewReader(b2))
		req2.Header.Set("Content-Type", "application/json")
		req2.Header.Set("X-Requested-With", "K2NET-BFF")
		w2 := httptest.NewRecorder()
		r.ServeHTTP(w2, req2)
		if w2.Code != http.StatusUnauthorized || !strings.Contains(w2.Body.String(), "TOTP_REPLAY_DETECTED") {
			t.Fatalf("expected 401 TOTP_REPLAY_DETECTED on TOTP replay, got %d: %s", w2.Code, w2.Body.String())
		}
	})
}

func TestFase3_BreakGlassHardExpiryAndSsoEnforceSocialBlock(t *testing.T) {
	logger.InitLogger()
	gin.SetMode(gin.TestMode)

	emailVerified := true
	mockKC := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if strings.Contains(r.URL.Path, "/protocol/openid-connect/token") {
			_ = r.ParseForm()
			rt := r.FormValue("refresh_token")
			var jwt string
			if rt == "rt-breakglass" {
				jwt = buildTestJWT(map[string]any{
					"sub": "user-bg",
					"sid": "sid-bg-expired",
				})
			} else {
				jwt = buildTestJWT(map[string]any{
					"sub":               "user-social",
					"email":             "user@corp.id",
					"email_verified":    emailVerified,
					"identity_provider": "google",
				})
			}
			w.Header().Set("Content-Type", "application/json")
			_ = json.NewEncoder(w).Encode(KeycloakTokenResponse{
				AccessToken:      jwt,
				RefreshToken:     rt,
				ExpiresIn:        300,
				RefreshExpiresIn: 86400,
			})
			return
		}
		w.WriteHeader(http.StatusNoContent)
	}))
	defer mockKC.Close()

	store := newMemorySudoStore()
	repo := &mockRepo{
		tenants: map[string]*TenantContextResponse{
			"corp": {
				ID:               "org-corp",
				Slug:             "corp",
				Name:             "Corp ISP",
				Status:           "ACTIVE",
				RealmKey:         config.TenantSharedRealm,
				EnforceSSO:       true,
				AllowSocialLogin: true,
				SSOProviderType:  "SAML",
				SSODisplayName:   "Okta Corporate",
			},
		},
		userOrgMatch: map[string]bool{"user-social:org-corp": true},
	}

	cfg := &config.Config{
		Port:                "5014",
		KeycloakInternalURL: mockKC.URL,
		KeycloakClientID:    "ftth-gis-frontend",
		CookieSecure:        false,
	}
	h := NewHandler(cfg, repo, nil, nil)
	h.sudoStore = store
	r := setupTestRouter(h)
	r.POST("/api/v1/auth/login/sso-exchange", h.SsoExchange)

	t.Run("Break-Glass Refresh fails with 419 BREAK_GLASS_EXPIRED even when cookie is stripped (F3-06)", func(t *testing.T) {
		// Simulate expired server-side sid deadline (expired 60 seconds ago) with NO break-glass cookie sent
		pastUnix := strconv.FormatInt(time.Now().Add(-60*time.Second).Unix(), 10)
		_ = store.Set(context.Background(), "auth:break-glass-sid:sid-bg-expired", pastUnix, breakGlassSessionRecordTTL)

		body, _ := json.Marshal(RefreshRequest{
			RefreshToken: "rt-breakglass",
			Realm:        config.TenantSharedRealm,
		})
		req := httptest.NewRequest(http.MethodPost, "/api/v1/auth/refresh", bytes.NewReader(body))
		req.Header.Set("Content-Type", "application/json")
		req.Header.Set("X-Requested-With", "K2NET-BFF")
		w := httptest.NewRecorder()
		r.ServeHTTP(w, req)
		if w.Code != 419 || !strings.Contains(w.Body.String(), "BREAK_GLASS_EXPIRED") {
			t.Fatalf("expected 419 BREAK_GLASS_EXPIRED even without break-glass cookie, got %d: %s", w.Code, w.Body.String())
		}
	})

	t.Run("SsoExchange blocks Google social login when tenant EnforceSSO is enabled (F3-07)", func(t *testing.T) {
		body, _ := json.Marshal(SsoExchangeRequest{
			RefreshToken: "rt-social",
			Plane:        "TENANT",
			TenantSlug:   "corp",
		})
		req := httptest.NewRequest(http.MethodPost, "/api/v1/auth/login/sso-exchange", bytes.NewReader(body))
		req.Header.Set("Content-Type", "application/json")
		w := httptest.NewRecorder()
		r.ServeHTTP(w, req)
		if w.Code != http.StatusForbidden || !strings.Contains(w.Body.String(), "SSO_ENFORCED") {
			t.Fatalf("expected 403 SSO_ENFORCED when EnforceSSO=true and IdP=google, got %d: %s", w.Code, w.Body.String())
		}
	})
}
