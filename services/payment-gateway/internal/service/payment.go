package service

import (
	"bytes"
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"math"
	"net/http"
	"os"
	"regexp"
	"strings"
	"sync"
	"time"

	"gateways/shared/logger"
	"github.com/redis/go-redis/v9"
	"go.uber.org/zap"
)

var validXenditInvoiceIDRegex = regexp.MustCompile(`^[A-Za-z0-9_-]{6,128}$`)

type InvoicePayload struct {
	ExternalID  string  `json:"external_id" binding:"required"`
	Amount      float64 `json:"amount" binding:"required,gt=0"`
	Description string  `json:"description"`
	Email       string  `json:"email"`
}

func allowSimulatedPayment() bool {
	return strings.EqualFold(strings.TrimSpace(os.Getenv("ALLOW_SIMULATED_PAYMENT")), "true")
}

type PaymentService struct {
	apiKey     string
	webhookKey string
	coreURL    string
	httpClient *http.Client
}

func NewPaymentService(apiKey, webhookKey, coreURL string) *PaymentService {
	return &PaymentService{
		apiKey:     apiKey,
		webhookKey: webhookKey,
		coreURL:    coreURL,
		httpClient: &http.Client{Timeout: 10 * time.Second},
	}
}

func (s *PaymentService) CreateInvoice(ctx context.Context, p InvoicePayload) (string, string, error) {
	if strings.TrimSpace(p.ExternalID) == "" {
		return "", "", fmt.Errorf("external_id cannot be empty")
	}
	if p.Amount <= 0 || math.IsNaN(p.Amount) || math.IsInf(p.Amount, 0) {
		return "", "", fmt.Errorf("invoice amount must be strictly positive")
	}

	if s.apiKey == "" {
		if !allowSimulatedPayment() {
			return "", "", fmt.Errorf("xendit API key not configured (fail-closed in production)")
		}
		logger.Warn(ctx, "Xendit API Key not set (ALLOW_SIMULATED_PAYMENT=true). Simulating invoice creation!", zap.String("id", p.ExternalID))
		return "xen_invoice_id_12345", "https://checkout.xendit.co/v2/simulated", nil
	}

	apiURL := "https://api.xendit.co/v2/invoices"
	
	bodyData, err := json.Marshal(map[string]interface{}{
		"external_id":       p.ExternalID,
		"amount":            p.Amount,
		"description":       p.Description,
		"payer_email":       p.Email,
		"should_send_email": true,
	})
	if err != nil {
		return "", "", err
	}

	req, err := http.NewRequestWithContext(ctx, "POST", apiURL, bytes.NewBuffer(bodyData))
	if err != nil {
		return "", "", err
	}

	req.SetBasicAuth(s.apiKey, "")
	req.Header.Set("Content-Type", "application/json")

	resp, err := s.httpClient.Do(req)
	if err != nil {
		return "", "", err
	}
	defer resp.Body.Close()

	if resp.StatusCode != http.StatusOK && resp.StatusCode != http.StatusCreated {
		return "", "", fmt.Errorf("xendit returned HTTP %d", resp.StatusCode)
	}

	var result map[string]interface{}
	if err := json.NewDecoder(resp.Body).Decode(&result); err != nil {
		return "", "", err
	}

	id, _ := result["id"].(string)
	url, _ := result["invoice_url"].(string)
	return id, url, nil
}

func (s *PaymentService) VerifyWebhookToken(token string) bool {
	key := strings.TrimSpace(s.webhookKey)
	if key == "" || key == "CHANGE_ME_TO_A_STRONG_RANDOM_TOKEN" || token == "" {
		return false
	}
	return subtle.ConstantTimeCompare([]byte(token), []byte(key)) == 1
}

func (s *PaymentService) ReportPaymentToCore(ctx context.Context, extID, status string) error {
	return s.ReportPaymentToCoreWithAmount(ctx, extID, status, 0)
}

func (s *PaymentService) ReportPaymentToCoreWithAmount(ctx context.Context, extID, status string, amount float64) error {
	if s.coreURL == "" {
		logger.Warn(ctx, "Core System URL not set. Skipping payment reporting.")
		return nil
	}

	payload := map[string]interface{}{
		"external_id": extID,
		"status":      status,
		"timestamp":   time.Now().Format(time.RFC3339),
	}
	if amount > 0 {
		payload["amount"] = amount
	}

	bodyBytes, err := json.Marshal(payload)
	if err != nil {
		return err
	}

	req, err := http.NewRequestWithContext(ctx, "POST", s.coreURL+"/api/v1/payments/callback", bytes.NewBuffer(bodyBytes))
	if err != nil {
		return err
	}

	mac := hmac.New(sha256.New, []byte(strings.TrimSpace(s.webhookKey)))
	mac.Write(bodyBytes)
	signature := hex.EncodeToString(mac.Sum(nil))

	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("X-Signature", signature)

	resp, err := s.httpClient.Do(req)
	if err != nil {
		return err
	}
	defer resp.Body.Close()

	if resp.StatusCode != http.StatusOK {
		return fmt.Errorf("core system returned HTTP %d", resp.StatusCode)
	}

	return nil
}

// InquireInvoiceStatus performs an active inquiry against Xendit API to verify actual invoice status.
func (s *PaymentService) InquireInvoiceStatus(ctx context.Context, invoiceID string) (string, error) {
	status, _, err := s.InquireInvoiceDetails(ctx, invoiceID)
	return status, err
}

// InquireInvoiceDetails verifies invoice status and paid amount directly against Xendit API (fail-closed BUG-SEC-F6-02).
func (s *PaymentService) InquireInvoiceDetails(ctx context.Context, invoiceID string) (string, float64, error) {
	cleanID := strings.TrimSpace(invoiceID)
	if cleanID == "" || !validXenditInvoiceIDRegex.MatchString(cleanID) {
		return "", 0, fmt.Errorf("invalid xendit invoice ID format")
	}

	if s.apiKey == "" {
		if !allowSimulatedPayment() {
			return "", 0, fmt.Errorf("xendit API key not configured for active inquiry (fail-closed)")
		}
		logger.Info(ctx, "Xendit API Key not set (ALLOW_SIMULATED_PAYMENT=true). Simulating active invoice inquiry", zap.String("invoice_id", cleanID))
		return "PAID", 0, nil
	}

	apiURL := "https://api.xendit.co/v2/invoices/" + cleanID
	req, err := http.NewRequestWithContext(ctx, "GET", apiURL, nil)
	if err != nil {
		return "", 0, err
	}

	req.SetBasicAuth(s.apiKey, "")
	req.Header.Set("Content-Type", "application/json")

	resp, err := s.httpClient.Do(req)
	if err != nil {
		return "", 0, err
	}
	defer resp.Body.Close()

	if resp.StatusCode != http.StatusOK {
		return "", 0, fmt.Errorf("xendit inquiry returned HTTP %d", resp.StatusCode)
	}

	var result map[string]interface{}
	if err := json.NewDecoder(resp.Body).Decode(&result); err != nil {
		return "", 0, err
	}

	status, _ := result["status"].(string)
	var amount float64
	if paidAmt, ok := result["paid_amount"].(float64); ok && paidAmt > 0 {
		amount = paidAmt
	} else if invAmt, ok := result["amount"].(float64); ok && invAmt > 0 {
		amount = invAmt
	}
	return status, amount, nil
}

// IdempotencyStore provides distributed (Redis) and fallback (in-memory) replay protection.
type IdempotencyStore struct {
	rdb        *redis.Client
	localCache map[string]time.Time
	mu         sync.RWMutex
}

func NewIdempotencyStore(rdb *redis.Client) *IdempotencyStore {
	return &IdempotencyStore{
		rdb:        rdb,
		localCache: make(map[string]time.Time),
	}
}

// IsDuplicateOrMark checks if the specified key has already been processed within the given TTL window.
// Returns true if duplicate, false if first time seen (and marks it atomically).
func (s *IdempotencyStore) IsDuplicateOrMark(ctx context.Context, key string, ttl time.Duration) (bool, error) {
	if s == nil {
		return false, nil
	}

	if s.rdb != nil {
		ok, err := s.rdb.SetNX(ctx, "payment:idempotency:"+key, "1", ttl).Result()
		if err == nil {
			return !ok, nil
		}
		logger.Warn(ctx, "Redis error during idempotency check, falling back to local memory", zap.Error(err))
	}

	s.mu.Lock()
	defer s.mu.Unlock()

	now := time.Now()
	// Periodic garbage collection if cache grows
	if len(s.localCache) > 1000 {
		for k, exp := range s.localCache {
			if now.After(exp) {
				delete(s.localCache, k)
			}
		}
	}

	if exp, exists := s.localCache[key]; exists && now.Before(exp) {
		return true, nil
	}

	s.localCache[key] = now.Add(ttl)
	return false, nil
}

// Release removes an idempotency key when downstream processing fails so Xendit retries can succeed.
func (s *IdempotencyStore) Release(ctx context.Context, key string) {
	if s == nil {
		return
	}
	if s.rdb != nil {
		_ = s.rdb.Del(ctx, "payment:idempotency:"+key).Err()
	}
	s.mu.Lock()
	delete(s.localCache, key)
	s.mu.Unlock()
}

