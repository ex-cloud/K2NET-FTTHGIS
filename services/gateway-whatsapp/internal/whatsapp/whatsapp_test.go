package whatsapp

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"
)

func TestWhatsAppClientUnconfigured(t *testing.T) {
	c := NewClient("https://graph.facebook.com/v19.0", "", "")

	// When token or phone ID is empty, SendTextWithCredsResult returns delivered=false without error
	delivered, err := c.SendTextWithCredsResult(context.Background(), "628123456789", "Halo pelanggan K2NET", nil)
	if err != nil || delivered {
		t.Fatalf("expected (delivered=false, nil) when unconfigured, got: delivered=%v err=%v", delivered, err)
	}

	// SendTemplate should also gracefully skip without error
	err2 := c.SendTemplate(context.Background(), "628123456789", "otp_notification", "id", nil)
	if err2 != nil {
		t.Fatalf("expected nil error when unconfigured, got: %v", err2)
	}
}

func TestWhatsAppPayloadStructures(t *testing.T) {
	textPayload := TextMessagePayload{
		MessagingProduct: "whatsapp",
		RecipientType:    "individual",
		To:               "628123456789",
		Type:             "text",
	}
	textPayload.Text.Body = "Test message"

	if textPayload.MessagingProduct != "whatsapp" || textPayload.Text.Body != "Test message" {
		t.Errorf("unexpected text payload structure: %+v", textPayload)
	}
}

func TestFetchTemplatesAndPerTenantCreds(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("Authorization") != "Bearer tenant_wa_tok" {
			w.WriteHeader(http.StatusUnauthorized)
			return
		}
		switch r.URL.Path {
		case "/waba_999/message_templates":
			_ = json.NewEncoder(w).Encode(map[string]any{
				"data": []map[string]any{
					{"name": "isp_invoice_due", "language": "id", "status": "APPROVED", "category": "UTILITY"},
				},
			})
		case "/phone_888/messages":
			w.WriteHeader(http.StatusOK)
			_, _ = w.Write([]byte(`{"messages":[{"id":"wamid.1"}]}`))
		default:
			w.WriteHeader(http.StatusNotFound)
		}
	}))
	defer srv.Close()

	c := NewClient(srv.URL, "", "")

	// Unconfigured returns empty slice & configured=false (zero hardcoded mock templates)
	empty, configured, err := c.FetchTemplates(context.Background(), nil)
	if err != nil || configured || len(empty) != 0 {
		t.Fatalf("expected unconfigured empty templates, got len=%d configured=%v err=%v", len(empty), configured, err)
	}

	// Real Meta Graph API fetch with tenant credentials
	list, configured, err := c.FetchTemplates(context.Background(), &CredentialsOverride{
		WabaID:      "waba_999",
		AccessToken: "tenant_wa_tok",
	})
	if err != nil || !configured || len(list) != 1 || list[0].Name != "isp_invoice_due" {
		t.Fatalf("expected real template sync, got list=%+v configured=%v err=%v", list, configured, err)
	}

	// Per-tenant SendTextWithCredsResult reports delivered=true on real Meta HTTP 2xx
	delivered, err := c.SendTextWithCredsResult(context.Background(), "6281234567890", "Tagihan ISP", &CredentialsOverride{
		PhoneNumberID: "phone_888",
		AccessToken:   "tenant_wa_tok",
	})
	if err != nil || !delivered {
		t.Fatalf("expected per-tenant send delivered=true, got delivered=%v err=%v", delivered, err)
	}
}
