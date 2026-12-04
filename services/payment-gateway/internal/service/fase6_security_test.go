package service

import (
	"context"
	"testing"
	"time"
)

func TestFase6PaymentSecurity_FailClosedWithoutApiKeyAndNegativeAmount(t *testing.T) {
	t.Setenv("ALLOW_SIMULATED_PAYMENT", "")
	svc := NewPaymentService("", "strong-random-webhook-secret", "http://localhost:9090")

	// BUG-SEC-F6-02: Negative or zero invoice amounts must be rejected
	for _, badAmount := range []float64{0, -1, -500000} {
		if _, _, err := svc.CreateInvoice(context.Background(), InvoicePayload{
			ExternalID: "org:PRO:123",
			Amount:     badAmount,
		}); err == nil {
			t.Fatalf("expected error for non-positive amount %v", badAmount)
		}
	}

	// BUG-SEC-F6-02: Missing Xendit API key must fail-closed (never auto-simulate PAID in prod)
	if _, _, err := svc.CreateInvoice(context.Background(), InvoicePayload{
		ExternalID: "org:PRO:123",
		Amount:     100000,
	}); err == nil {
		t.Fatalf("expected fail-closed error when Xendit API key is missing in production")
	}

	if _, _, err := svc.InquireInvoiceDetails(context.Background(), "xen_inv_123456"); err == nil {
		t.Fatalf("expected fail-closed error on active inquiry when Xendit API key is missing")
	}

	// BUG-SEC-F6-02: Path traversal / query injection in invoiceID must be rejected
	for _, badID := range []string{"../admin", "inv123?foo=bar", "inv 123", "short"} {
		if _, _, err := svc.InquireInvoiceDetails(context.Background(), badID); err == nil {
			t.Fatalf("expected invalid invoiceID %q to be rejected", badID)
		}
	}

	// BUG-SEC-F6-02: Placeholder webhook key must fail-closed
	svcPlaceholder := NewPaymentService("key", "CHANGE_ME_TO_A_STRONG_RANDOM_TOKEN", "http://localhost:9090")
	if svcPlaceholder.VerifyWebhookToken("CHANGE_ME_TO_A_STRONG_RANDOM_TOKEN") {
		t.Fatalf("expected placeholder webhook key to be rejected")
	}

	// BUG-SEC-F6-02: IdempotencyStore.Release allows retries after downstream error
	store := NewIdempotencyStore(nil)
	dup, _ := store.IsDuplicateOrMark(context.Background(), "ext1:PAID", time.Minute)
	if dup {
		t.Fatalf("first mark should not be duplicate")
	}
	store.Release(context.Background(), "ext1:PAID")
	dupAfterRelease, _ := store.IsDuplicateOrMark(context.Background(), "ext1:PAID", time.Minute)
	if dupAfterRelease {
		t.Fatalf("after Release(), retry must be accepted")
	}
}
