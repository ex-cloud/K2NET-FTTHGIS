package provider

import (
	"context"
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/rand"
	"crypto/rsa"
	"crypto/x509"
	"encoding/json"
	"encoding/pem"
	"net/http"
	"net/http/httptest"
	"testing"
)

func generateTestRSAPEM(t *testing.T) string {
	t.Helper()
	key, err := rsa.GenerateKey(rand.Reader, 2048)
	if err != nil {
		t.Fatalf("failed to generate RSA key: %v", err)
	}
	der, err := x509.MarshalPKCS8PrivateKey(key)
	if err != nil {
		t.Fatalf("failed to marshal RSA key: %v", err)
	}
	return string(pem.EncodeToMemory(&pem.Block{Type: "PRIVATE KEY", Bytes: der}))
}

func generateTestECDSAPEM(t *testing.T) string {
	t.Helper()
	key, err := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	if err != nil {
		t.Fatalf("failed to generate ECDSA key: %v", err)
	}
	der, err := x509.MarshalPKCS8PrivateKey(key)
	if err != nil {
		t.Fatalf("failed to marshal ECDSA key: %v", err)
	}
	return string(pem.EncodeToMemory(&pem.Block{Type: "PRIVATE KEY", Bytes: der}))
}

func TestPushDispatcher_DryRunAndroidAndIos(t *testing.T) {
	d := NewPushDispatcher(PushConfig{Mode: "dry-run"})
	status := d.Status()
	if status.Mode != "dry-run" || status.FCMConfigured || status.APNSConfigured {
		t.Fatalf("unexpected dry-run status: %+v", status)
	}

	res := d.SendBatch(context.Background(), &PushSendRequest{
		TenantSlug: "ops",
		Title:      "WO #D539DD0A [URGENT]",
		Body:       "FTTH GIS PROJECT — New work order assigned",
		DeepLink:   "k2netfield://field?tab=work-orders&taskId=123",
		Targets: []PushTarget{
			{Platform: "ANDROID", Token: "fcm-token-android-1234567890"},
			{Platform: "IOS", Token: "apns-token-ios-abcdef123456"},
		},
	})

	if res.Mode != "dry-run" || res.DeliveredCount != 2 || res.FailedCount != 0 || len(res.InvalidTokens) != 0 {
		t.Fatalf("unexpected dry-run batch result: %+v", res)
	}
}

func TestPushDispatcher_LiveFCMDetectsUnregisteredToken(t *testing.T) {
	oauthSrv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		_ = json.NewEncoder(w).Encode(map[string]any{
			"access_token": "mock-google-access-token",
			"expires_in":   3600,
		})
	}))
	defer oauthSrv.Close()

	fcmSrv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var body struct {
			Message struct {
				Token string `json:"token"`
			} `json:"message"`
		}
		_ = json.NewDecoder(r.Body).Decode(&body)
		if body.Message.Token == "stale-token-999999" {
			w.WriteHeader(http.StatusNotFound)
			_, _ = w.Write([]byte(`{"error":{"code":404,"status":"NOT_FOUND","details":[{"errorCode":"UNREGISTERED"}]}}`))
			return
		}
		w.WriteHeader(http.StatusOK)
		_, _ = w.Write([]byte(`{"name":"projects/k2net-test/messages/0:1234"}`))
	}))
	defer fcmSrv.Close()

	d := NewPushDispatcher(PushConfig{
		Mode:           "live",
		FCMProjectID:   "k2net-test",
		FCMClientEmail: "push@k2net-test.iam.gserviceaccount.com",
		FCMPrivateKey:  generateTestRSAPEM(t),
		OAuthURL:       oauthSrv.URL,
		FCMBaseURL:     fcmSrv.URL,
	})

	res := d.SendBatch(context.Background(), &PushSendRequest{
		TenantSlug: "ops",
		Title:      "WO #11223344 [HIGH]",
		Body:       "Cluster Sukarajin — Assigned",
		Targets: []PushTarget{
			{Platform: "ANDROID", Token: "valid-token-111111"},
			{Platform: "ANDROID", Token: "stale-token-999999"},
		},
	})

	if res.DeliveredCount != 1 || res.FailedCount != 1 {
		t.Fatalf("expected 1 delivered and 1 failed, got %+v", res)
	}
	if len(res.InvalidTokens) != 1 || res.InvalidTokens[0] != "stale-token-999999" {
		t.Fatalf("expected stale token in invalidTokens, got %+v", res.InvalidTokens)
	}
}

func TestPushDispatcher_LiveAPNsSilentRemoteWipeAndGoneDetection(t *testing.T) {
	apnsSrv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("apns-push-type") != "background" {
			t.Errorf("expected background apns-push-type for silent wipe, got %q", r.Header.Get("apns-push-type"))
		}
		if r.URL.Path == "/3/device/dead-ios-token-0000" {
			w.WriteHeader(http.StatusGone)
			_, _ = w.Write([]byte(`{"reason":"Unregistered"}`))
			return
		}
		w.WriteHeader(http.StatusOK)
	}))
	defer apnsSrv.Close()

	d := NewPushDispatcher(PushConfig{
		Mode:             "live",
		APNSKeyID:        "KEY1234567",
		APNSTeamID:       "TEAM123456",
		APNSBundleID:     "net.kdua.field",
		APNSPrivateKeyP8: generateTestECDSAPEM(t),
		APNSBaseURL:      apnsSrv.URL,
	})

	res := d.SendBatch(context.Background(), &PushSendRequest{
		TenantSlug: "ops",
		Silent:     true,
		Data:       map[string]string{"type": "DEVICE_REVOKED_WIPE"},
		Targets: []PushTarget{
			{Platform: "IOS", Token: "active-ios-token-1234"},
			{Platform: "IOS", Token: "dead-ios-token-0000"},
		},
	})

	if res.DeliveredCount != 1 || res.FailedCount != 1 {
		t.Fatalf("expected 1 delivered and 1 failed, got %+v", res)
	}
	if len(res.InvalidTokens) != 1 || res.InvalidTokens[0] != "dead-ios-token-0000" {
		t.Fatalf("expected dead iOS token in invalidTokens, got %+v", res.InvalidTokens)
	}
}
