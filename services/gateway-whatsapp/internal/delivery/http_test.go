package delivery

import (
	"bytes"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"testing"

	"gateways/gateway-whatsapp/internal/whatsapp"
	"github.com/gin-gonic/gin"
)

func TestGetWebhook_Success(t *testing.T) {
	gin.SetMode(gin.TestMode)
	router := gin.New()
	handler := &HTTPHandler{}
	router.GET("/wa/webhook", handler.GetWebhook)

	os.Setenv("WA_VERIFY_TOKEN", "test_verify_token")
	defer os.Unsetenv("WA_VERIFY_TOKEN")

	req, _ := http.NewRequest("GET", "/wa/webhook?hub.verify_token=test_verify_token&hub.challenge=test_challenge_id", nil)
	resp := httptest.NewRecorder()
	router.ServeHTTP(resp, req)

	if resp.Code != http.StatusOK {
		t.Errorf("Expected status OK, got %d", resp.Code)
	}

	if resp.Body.String() != "test_challenge_id" {
		t.Errorf("Expected body 'test_challenge_id', got '%s'", resp.Body.String())
	}
}

func TestGetWebhook_Mismatch(t *testing.T) {
	gin.SetMode(gin.TestMode)
	router := gin.New()
	handler := &HTTPHandler{}
	router.GET("/wa/webhook", handler.GetWebhook)

	os.Setenv("WA_VERIFY_TOKEN", "test_verify_token")
	defer os.Unsetenv("WA_VERIFY_TOKEN")

	req, _ := http.NewRequest("GET", "/wa/webhook?hub.verify_token=wrong_token&hub.challenge=test_challenge_id", nil)
	resp := httptest.NewRecorder()
	router.ServeHTTP(resp, req)

	if resp.Code != http.StatusForbidden {
		t.Errorf("Expected status Forbidden, got %d", resp.Code)
	}
}

func TestValidateSignature(t *testing.T) {
	secret := "my_app_secret"
	body := []byte(`{"object":"whatsapp_business_account"}`)

	expectedSig := "sha256=031229137e6e501e64fd10b6a74f06e9c4fc7e22654da45de78cf2299122487a"

	if !validateSignature(body, secret, expectedSig) {
		t.Errorf("Expected signature validation to succeed")
	}

	if validateSignature(body, secret, "sha256=wrong") {
		t.Errorf("Expected signature validation to fail for wrong signature")
	}

	if validateSignature(body, "wrong_secret", expectedSig) {
		t.Errorf("Expected signature validation to fail for wrong secret")
	}
}

func signPayload(body []byte, secret string) string {
	mac := hmac.New(sha256.New, []byte(secret))
	mac.Write(body)
	return "sha256=" + hex.EncodeToString(mac.Sum(nil))
}

func TestPostWebhook_RelaysToInternalBotAndReplies(t *testing.T) {
	gin.SetMode(gin.TestMode)

	var receivedToken string
	var receivedReq waBotInboundRequest
	backendSrv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/api/v1/internal/self-care/wa-bot/inbound" {
			t.Errorf("unexpected backend path: %s", r.URL.Path)
			w.WriteHeader(http.StatusNotFound)
			return
		}
		receivedToken = r.Header.Get("X-Gateway-Token")
		_ = json.NewDecoder(r.Body).Decode(&receivedReq)
		w.Header().Set("Content-Type", "application/json")
		_ = json.NewEncoder(w).Encode(waBotInboundResponse{
			Handled:       true,
			Duplicate:     false,
			TenantSlug:    "k2net-demo",
			CommandKey:    "TAGIHAN",
			ReplyText:     "Tagihan Anda Rp 250.000",
			PhoneNumberID: "123456789",
			AccessToken:   "tenant-wa-token",
			Status:        "REPLIED",
		})
	}))
	defer backendSrv.Close()

	var metaSentCount int
	metaSrv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		metaSentCount++
		if r.Header.Get("Authorization") != "Bearer tenant-wa-token" {
			t.Errorf("expected tenant WA access token override, got %q", r.Header.Get("Authorization"))
		}
		w.WriteHeader(http.StatusOK)
		_, _ = w.Write([]byte(`{"messages":[{"id":"wamid.reply.1"}]}`))
	}))
	defer metaSrv.Close()

	os.Setenv("WA_APP_SECRET", "test-secret")
	defer os.Unsetenv("WA_APP_SECRET")

	waClient := whatsapp.NewClient(metaSrv.URL, "", "")
	handler := NewHTTPHandlerWithConfig(waClient, nil, nil, backendSrv.URL, "mesh-secret-token")

	router := gin.New()
	router.POST("/wa/webhook", handler.PostWebhook)

	body := []byte(`{"object":"whatsapp_business_account","entry":[{"id":"e1","changes":[{"field":"messages","value":{"messaging_product":"whatsapp","metadata":{"phone_number_id":"123456789"},"contacts":[{"profile":{"name":"Budi"},"wa_id":"6281234567890"}],"messages":[{"from":"6281234567890","id":"wamid.in.1","timestamp":"1700000000","type":"text","text":{"body":"TAGIHAN"}}]}}]}]}`)
	req, _ := http.NewRequest("POST", "/wa/webhook", bytes.NewReader(body))
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("X-Hub-Signature-256", signPayload(body, "test-secret"))

	resp := httptest.NewRecorder()
	router.ServeHTTP(resp, req)

	if resp.Code != http.StatusOK {
		t.Fatalf("expected 200 OK, got %d (%s)", resp.Code, resp.Body.String())
	}
	if receivedToken != "mesh-secret-token" {
		t.Errorf("expected X-Gateway-Token=mesh-secret-token, got %q", receivedToken)
	}
	if receivedReq.PhoneNumberID != "123456789" || receivedReq.Message != "TAGIHAN" || receivedReq.WaMessageID != "wamid.in.1" {
		t.Errorf("unexpected forwarded payload: %+v", receivedReq)
	}
	if metaSentCount != 1 {
		t.Errorf("expected 1 outbound WA reply, got %d", metaSentCount)
	}
}

func TestPostWebhook_FailCloseUnregisteredTenantDoesNotReply(t *testing.T) {
	gin.SetMode(gin.TestMode)

	backendSrv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		_ = json.NewEncoder(w).Encode(waBotInboundResponse{
			Handled: false,
			Status:  "UNKNOWN_TENANT",
		})
	}))
	defer backendSrv.Close()

	metaSentCount := 0
	metaSrv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		metaSentCount++
		w.WriteHeader(http.StatusOK)
	}))
	defer metaSrv.Close()

	os.Setenv("WA_APP_SECRET", "test-secret")
	defer os.Unsetenv("WA_APP_SECRET")

	waClient := whatsapp.NewClient(metaSrv.URL, "", "")
	handler := NewHTTPHandlerWithConfig(waClient, nil, nil, backendSrv.URL, "mesh-secret-token")

	router := gin.New()
	router.POST("/wa/webhook", handler.PostWebhook)

	body := []byte(`{"object":"whatsapp_business_account","entry":[{"id":"e1","changes":[{"field":"messages","value":{"messaging_product":"whatsapp","metadata":{"phone_number_id":"999999999"},"messages":[{"from":"6281234567890","id":"wamid.in.2","timestamp":"1700000000","type":"text","text":{"body":"MENU"}}]}}]}]}`)
	req, _ := http.NewRequest("POST", "/wa/webhook", bytes.NewReader(body))
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("X-Hub-Signature-256", signPayload(body, "test-secret"))

	resp := httptest.NewRecorder()
	router.ServeHTTP(resp, req)

	if resp.Code != http.StatusOK {
		t.Fatalf("expected 200 OK, got %d", resp.Code)
	}
	if metaSentCount != 0 {
		t.Errorf("expected 0 replies on fail-close unknown tenant, got %d", metaSentCount)
	}
}

