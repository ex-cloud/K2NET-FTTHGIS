package service

import (
	"bytes"
	"context"
	"crypto/hmac"
	"crypto/md5"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"math"
	"net/http"
	"strconv"
	"strings"
	"time"
)

// CustomerCheckoutRequest carries per-tenant decrypted BYO PG credentials over the internal
// X-Gateway-Token authenticated mesh. Credentials are never persisted on disk or in memory.
type CustomerCheckoutRequest struct {
	Provider      string  `json:"provider" binding:"required"`
	IsSandbox     bool    `json:"is_sandbox"`
	MerchantCode  string  `json:"merchant_code"`
	APIKey        string  `json:"api_key" binding:"required"`
	PrivateKey    string  `json:"private_key"`
	ExternalID    string  `json:"external_id" binding:"required"`
	Amount        float64 `json:"amount" binding:"required,gt=0"`
	Description   string  `json:"description"`
	CustomerName  string  `json:"customer_name"`
	CustomerPhone string  `json:"customer_phone"`
	ReturnURL     string  `json:"return_url"`
	CallbackURL   string  `json:"callback_url"`
}

type CustomerCheckoutResult struct {
	ExternalID  string `json:"external_id"`
	CheckoutURL string `json:"checkout_url"`
}

// CustomerBillingRouter dispatches multi-tenant BYO PG checkout creation using the Strategy pattern.
type CustomerBillingRouter struct {
	httpClient         *http.Client
	xenditBaseURL      string
	midtransSandboxURL string
	midtransProdURL    string
	tripaySandboxURL   string
	tripayProdURL      string
	duitkuSandboxURL   string
	duitkuProdURL      string
}

func NewCustomerBillingRouter() *CustomerBillingRouter {
	return &CustomerBillingRouter{
		httpClient:         &http.Client{Timeout: 15 * time.Second},
		xenditBaseURL:      "https://api.xendit.co",
		midtransSandboxURL: "https://app.sandbox.midtrans.com",
		midtransProdURL:    "https://app.midtrans.com",
		tripaySandboxURL:   "https://tripay.co.id/api-sandbox",
		tripayProdURL:      "https://tripay.co.id/api",
		duitkuSandboxURL:   "https://sandbox.duitku.com",
		duitkuProdURL:      "https://passport.duitku.com",
	}
}

func (r *CustomerBillingRouter) CreateCheckout(ctx context.Context, req CustomerCheckoutRequest) (*CustomerCheckoutResult, error) {
	if strings.TrimSpace(req.APIKey) == "" {
		return nil, fmt.Errorf("payment gateway API key is required (fail-closed)")
	}
	if strings.TrimSpace(req.ExternalID) == "" {
		return nil, fmt.Errorf("external_id is required")
	}
	if req.Amount <= 0 || math.IsNaN(req.Amount) || math.IsInf(req.Amount, 0) {
		return nil, fmt.Errorf("amount must be strictly positive")
	}

	switch strings.ToUpper(strings.TrimSpace(req.Provider)) {
	case "XENDIT":
		return r.createXenditCheckout(ctx, req)
	case "MIDTRANS":
		return r.createMidtransCheckout(ctx, req)
	case "TRIPAY":
		return r.createTripayCheckout(ctx, req)
	case "DUITKU":
		return r.createDuitkuCheckout(ctx, req)
	default:
		return nil, fmt.Errorf("unsupported customer billing provider: %s", req.Provider)
	}
}

func (r *CustomerBillingRouter) createXenditCheckout(ctx context.Context, req CustomerCheckoutRequest) (*CustomerCheckoutResult, error) {
	payload := map[string]any{
		"external_id": req.ExternalID,
		"amount":      math.Round(req.Amount),
		"description": req.Description,
		"currency":    "IDR",
	}
	if strings.TrimSpace(req.ReturnURL) != "" {
		payload["success_redirect_url"] = req.ReturnURL
		payload["failure_redirect_url"] = req.ReturnURL
	}
	raw, err := json.Marshal(payload)
	if err != nil {
		return nil, err
	}

	httpReq, err := http.NewRequestWithContext(ctx, http.MethodPost, r.xenditBaseURL+"/v2/invoices", bytes.NewReader(raw))
	if err != nil {
		return nil, err
	}
	httpReq.SetBasicAuth(strings.TrimSpace(req.APIKey), "")
	httpReq.Header.Set("Content-Type", "application/json")

	resp, err := r.httpClient.Do(httpReq)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()

	if resp.StatusCode != http.StatusOK && resp.StatusCode != http.StatusCreated {
		return nil, fmt.Errorf("xendit API returned HTTP %d", resp.StatusCode)
	}
	var out map[string]any
	if err := json.NewDecoder(resp.Body).Decode(&out); err != nil {
		return nil, err
	}
	extID, _ := out["id"].(string)
	checkoutURL, _ := out["invoice_url"].(string)
	if strings.TrimSpace(checkoutURL) == "" {
		return nil, fmt.Errorf("xendit did not return invoice_url")
	}
	if extID == "" {
		extID = req.ExternalID
	}
	return &CustomerCheckoutResult{ExternalID: extID, CheckoutURL: checkoutURL}, nil
}

func (r *CustomerBillingRouter) createMidtransCheckout(ctx context.Context, req CustomerCheckoutRequest) (*CustomerCheckoutResult, error) {
	base := r.midtransProdURL
	if req.IsSandbox {
		base = r.midtransSandboxURL
	}
	payload := map[string]any{
		"transaction_details": map[string]any{
			"order_id":     req.ExternalID,
			"gross_amount": int64(math.Round(req.Amount)),
		},
		"customer_details": map[string]any{
			"first_name": req.CustomerName,
			"phone":      req.CustomerPhone,
		},
	}
	if strings.TrimSpace(req.ReturnURL) != "" {
		payload["callbacks"] = map[string]any{"finish": req.ReturnURL}
	}
	raw, err := json.Marshal(payload)
	if err != nil {
		return nil, err
	}

	httpReq, err := http.NewRequestWithContext(ctx, http.MethodPost, base+"/snap/v1/transactions", bytes.NewReader(raw))
	if err != nil {
		return nil, err
	}
	httpReq.SetBasicAuth(strings.TrimSpace(req.APIKey), "")
	httpReq.Header.Set("Content-Type", "application/json")
	httpReq.Header.Set("Accept", "application/json")

	resp, err := r.httpClient.Do(httpReq)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()

	if resp.StatusCode != http.StatusOK && resp.StatusCode != http.StatusCreated {
		return nil, fmt.Errorf("midtrans snap API returned HTTP %d", resp.StatusCode)
	}
	var out map[string]any
	if err := json.NewDecoder(resp.Body).Decode(&out); err != nil {
		return nil, err
	}
	checkoutURL, _ := out["redirect_url"].(string)
	if strings.TrimSpace(checkoutURL) == "" {
		return nil, fmt.Errorf("midtrans did not return redirect_url")
	}
	return &CustomerCheckoutResult{ExternalID: req.ExternalID, CheckoutURL: checkoutURL}, nil
}

func (r *CustomerBillingRouter) createTripayCheckout(ctx context.Context, req CustomerCheckoutRequest) (*CustomerCheckoutResult, error) {
	if strings.TrimSpace(req.MerchantCode) == "" || strings.TrimSpace(req.PrivateKey) == "" {
		return nil, fmt.Errorf("tripay requires merchant_code and private_key")
	}
	base := r.tripayProdURL
	if req.IsSandbox {
		base = r.tripaySandboxURL
	}
	amtInt := int64(math.Round(req.Amount))
	mac := hmac.New(sha256.New, []byte(strings.TrimSpace(req.PrivateKey)))
	mac.Write([]byte(strings.TrimSpace(req.MerchantCode) + req.ExternalID + strconv.FormatInt(amtInt, 10)))
	signature := hex.EncodeToString(mac.Sum(nil))

	payload := map[string]any{
		"method":        "QRIS",
		"merchant_ref":  req.ExternalID,
		"amount":        amtInt,
		"customer_name": req.CustomerName,
		"order_items": []map[string]any{
			{
				"name":     req.Description,
				"price":    amtInt,
				"quantity": 1,
			},
		},
		"return_url":   req.ReturnURL,
		"callback_url": req.CallbackURL,
		"signature":    signature,
	}
	raw, err := json.Marshal(payload)
	if err != nil {
		return nil, err
	}

	httpReq, err := http.NewRequestWithContext(ctx, http.MethodPost, base+"/transaction/create", bytes.NewReader(raw))
	if err != nil {
		return nil, err
	}
	httpReq.Header.Set("Authorization", "Bearer "+strings.TrimSpace(req.APIKey))
	httpReq.Header.Set("Content-Type", "application/json")

	resp, err := r.httpClient.Do(httpReq)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()

	if resp.StatusCode != http.StatusOK && resp.StatusCode != http.StatusCreated {
		return nil, fmt.Errorf("tripay API returned HTTP %d", resp.StatusCode)
	}
	var out struct {
		Success bool `json:"success"`
		Data    struct {
			Reference   string `json:"reference"`
			CheckoutURL string `json:"checkout_url"`
		} `json:"data"`
	}
	if err := json.NewDecoder(resp.Body).Decode(&out); err != nil {
		return nil, err
	}
	if strings.TrimSpace(out.Data.CheckoutURL) == "" {
		return nil, fmt.Errorf("tripay did not return checkout_url")
	}
	extID := out.Data.Reference
	if extID == "" {
		extID = req.ExternalID
	}
	return &CustomerCheckoutResult{ExternalID: extID, CheckoutURL: out.Data.CheckoutURL}, nil
}

func (r *CustomerBillingRouter) createDuitkuCheckout(ctx context.Context, req CustomerCheckoutRequest) (*CustomerCheckoutResult, error) {
	if strings.TrimSpace(req.MerchantCode) == "" {
		return nil, fmt.Errorf("duitku requires merchant_code")
	}
	base := r.duitkuProdURL
	if req.IsSandbox {
		base = r.duitkuSandboxURL
	}
	amtInt := int64(math.Round(req.Amount))
	sum := md5.Sum([]byte(strings.TrimSpace(req.MerchantCode) + req.ExternalID + strconv.FormatInt(amtInt, 10) + strings.TrimSpace(req.APIKey)))
	sig := hex.EncodeToString(sum[:])

	payload := map[string]any{
		"merchantCode":    strings.TrimSpace(req.MerchantCode),
		"paymentAmount":   amtInt,
		"paymentMethod":   "SP",
		"merchantOrderId": req.ExternalID,
		"productDetails":  req.Description,
		"customerVaName":  req.CustomerName,
		"phoneNumber":     req.CustomerPhone,
		"callbackUrl":     req.CallbackURL,
		"returnUrl":       req.ReturnURL,
		"signature":       sig,
	}
	raw, err := json.Marshal(payload)
	if err != nil {
		return nil, err
	}

	httpReq, err := http.NewRequestWithContext(ctx, http.MethodPost, base+"/webapi/api/merchant/v2/inquiry", bytes.NewReader(raw))
	if err != nil {
		return nil, err
	}
	httpReq.Header.Set("Content-Type", "application/json")

	resp, err := r.httpClient.Do(httpReq)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()

	if resp.StatusCode != http.StatusOK && resp.StatusCode != http.StatusCreated {
		return nil, fmt.Errorf("duitku API returned HTTP %d", resp.StatusCode)
	}
	var out struct {
		Reference  string `json:"reference"`
		PaymentURL string `json:"paymentUrl"`
	}
	if err := json.NewDecoder(resp.Body).Decode(&out); err != nil {
		return nil, err
	}
	if strings.TrimSpace(out.PaymentURL) == "" {
		return nil, fmt.Errorf("duitku did not return paymentUrl")
	}
	extID := out.Reference
	if extID == "" {
		extID = req.ExternalID
	}
	return &CustomerCheckoutResult{ExternalID: extID, CheckoutURL: out.PaymentURL}, nil
}
