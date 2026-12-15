package service

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"
)

func TestCustomerBillingRouter_MultiProviderStrategies(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		switch r.URL.Path {
		case "/v2/invoices":
			user, _, ok := r.BasicAuth()
			if !ok || user != "xnd_test_key" {
				w.WriteHeader(http.StatusUnauthorized)
				return
			}
			_ = json.NewEncoder(w).Encode(map[string]any{"id": "xen_123", "invoice_url": "https://checkout.xendit.co/inv/123"})
		case "/snap/v1/transactions":
			user, _, ok := r.BasicAuth()
			if !ok || user != "SB-Mid-server-xyz" {
				w.WriteHeader(http.StatusUnauthorized)
				return
			}
			_ = json.NewEncoder(w).Encode(map[string]any{"token": "snap_tok", "redirect_url": "https://app.sandbox.midtrans.com/snap/v3/123"})
		case "/transaction/create":
			if r.Header.Get("Authorization") != "Bearer trp_key" {
				w.WriteHeader(http.StatusUnauthorized)
				return
			}
			_ = json.NewEncoder(w).Encode(map[string]any{
				"success": true,
				"data":    map[string]any{"reference": "T-999", "checkout_url": "https://tripay.co.id/checkout/T-999"},
			})
		case "/webapi/api/merchant/v2/inquiry":
			_ = json.NewEncoder(w).Encode(map[string]any{"reference": "D-888", "paymentUrl": "https://sandbox.duitku.com/pay/D-888"})
		default:
			w.WriteHeader(http.StatusNotFound)
		}
	}))
	defer srv.Close()

	router := NewCustomerBillingRouter()
	router.xenditBaseURL = srv.URL
	router.midtransSandboxURL = srv.URL
	router.tripaySandboxURL = srv.URL
	router.duitkuSandboxURL = srv.URL

	// 1. Xendit
	res, err := router.CreateCheckout(context.Background(), CustomerCheckoutRequest{
		Provider: "XENDIT", APIKey: "xnd_test_key", ExternalID: "INV-001", Amount: 277500, Description: "Home 30M",
	})
	if err != nil || res.CheckoutURL != "https://checkout.xendit.co/inv/123" {
		t.Fatalf("expected xendit success, got res=%+v err=%v", res, err)
	}

	// 2. Midtrans
	res, err = router.CreateCheckout(context.Background(), CustomerCheckoutRequest{
		Provider: "MIDTRANS", IsSandbox: true, APIKey: "SB-Mid-server-xyz", ExternalID: "INV-002", Amount: 277500,
	})
	if err != nil || res.CheckoutURL != "https://app.sandbox.midtrans.com/snap/v3/123" {
		t.Fatalf("expected midtrans success, got res=%+v err=%v", res, err)
	}

	// 3. Tripay
	res, err = router.CreateCheckout(context.Background(), CustomerCheckoutRequest{
		Provider: "TRIPAY", IsSandbox: true, MerchantCode: "T1234", APIKey: "trp_key", PrivateKey: "trp_priv", ExternalID: "INV-003", Amount: 277500,
	})
	if err != nil || res.CheckoutURL != "https://tripay.co.id/checkout/T-999" {
		t.Fatalf("expected tripay success, got res=%+v err=%v", res, err)
	}

	// 4. Duitku
	res, err = router.CreateCheckout(context.Background(), CustomerCheckoutRequest{
		Provider: "DUITKU", IsSandbox: true, MerchantCode: "DS123", APIKey: "dtk_key", ExternalID: "INV-004", Amount: 277500,
	})
	if err != nil || res.CheckoutURL != "https://sandbox.duitku.com/pay/D-888" {
		t.Fatalf("expected duitku success, got res=%+v err=%v", res, err)
	}

	// 5. Fail-closed missing API key
	if _, err := router.CreateCheckout(context.Background(), CustomerCheckoutRequest{
		Provider: "XENDIT", ExternalID: "INV-005", Amount: 277500,
	}); err == nil {
		t.Fatal("expected fail-closed error when API key is missing")
	}
}
