package whatsapp

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"strings"
	"time"

	"gateways/shared/logger"
	"go.uber.org/zap"
)

type Client struct {
	apiURL        string
	accessToken   string
	phoneNumberID string
	httpClient    *http.Client
}

func NewClient(apiURL, accessToken, phoneNumberID string) *Client {
	return &Client{
		apiURL:        apiURL,
		accessToken:   accessToken,
		phoneNumberID: phoneNumberID,
		httpClient: &http.Client{
			Timeout: 10 * time.Second,
		},
	}
}

type TextMessagePayload struct {
	MessagingProduct string `json:"messaging_product"`
	RecipientType    string `json:"recipient_type"`
	To               string `json:"to"`
	Type             string `json:"type"`
	Text             struct {
		PreviewURL bool   `json:"preview_url"`
		Body       string `json:"body"`
	} `json:"text"`
}

type TemplateMessagePayload struct {
	MessagingProduct string `json:"messaging_product"`
	RecipientType    string `json:"recipient_type"`
	To               string `json:"to"`
	Type             string `json:"type"`
	Template         struct {
		Name     string         `json:"name"`
		Language struct {
			Code string `json:"code"`
		} `json:"language"`
		Components []any `json:"components,omitempty"`
	} `json:"template"`
}

// CredentialsOverride allows per-tenant WhatsApp Cloud API delivery without storing tenant secrets in Go.
type CredentialsOverride struct {
	PhoneNumberID string
	AccessToken   string
	WabaID        string
}

type MessageTemplateInfo struct {
	Name     string `json:"name"`
	Language string `json:"language"`
	Status   string `json:"status"`
	Category string `json:"category"`
}

func (c *Client) SendText(ctx context.Context, to, body string) error {
	return c.SendTextWithCreds(ctx, to, body, nil)
}

func (c *Client) SendTextWithCreds(ctx context.Context, to, body string, creds *CredentialsOverride) error {
	_, err := c.SendTextWithCredsResult(ctx, to, body, creds)
	return err
}

// SendTextWithCredsResult returns (delivered=true, nil) only when the Meta Graph API HTTP 2xx succeeded.
// When credentials are missing/unconfigured, it returns (delivered=false, nil) so callers never misreport delivery.
func (c *Client) SendTextWithCredsResult(ctx context.Context, to, body string, creds *CredentialsOverride) (bool, error) {
	payload := TextMessagePayload{
		MessagingProduct: "whatsapp",
		RecipientType:    "individual",
		To:               to,
		Type:             "text",
	}
	payload.Text.PreviewURL = false
	payload.Text.Body = body

	return c.sendWithCreds(ctx, payload, creds)
}

func (c *Client) HasCredentials(creds *CredentialsOverride) bool {
	token := strings.TrimSpace(c.accessToken)
	phoneID := strings.TrimSpace(c.phoneNumberID)
	if creds != nil {
		if strings.TrimSpace(creds.AccessToken) != "" {
			token = strings.TrimSpace(creds.AccessToken)
		}
		if strings.TrimSpace(creds.PhoneNumberID) != "" {
			phoneID = strings.TrimSpace(creds.PhoneNumberID)
		}
	}
	return token != "" && phoneID != ""
}

func (c *Client) SendTemplate(ctx context.Context, to, name, langCode string, components []any) error {
	return c.SendTemplateWithCreds(ctx, to, name, langCode, components, nil)
}

func (c *Client) SendTemplateWithCreds(ctx context.Context, to, name, langCode string, components []any, creds *CredentialsOverride) error {
	payload := TemplateMessagePayload{
		MessagingProduct: "whatsapp",
		RecipientType:    "individual",
		To:               to,
		Type:             "template",
	}
	payload.Template.Name = name
	payload.Template.Language.Code = langCode
	payload.Template.Components = components

	_, err := c.sendWithCreds(ctx, payload, creds)
	return err
}

// FetchTemplates queries Meta Graph API /{wabaID}/message_templates with zero hardcoded mock entries.
func (c *Client) FetchTemplates(ctx context.Context, creds *CredentialsOverride) ([]MessageTemplateInfo, bool, error) {
	token := c.accessToken
	wabaID := ""
	if creds != nil {
		if strings.TrimSpace(creds.AccessToken) != "" {
			token = strings.TrimSpace(creds.AccessToken)
		}
		wabaID = strings.TrimSpace(creds.WabaID)
	}
	if token == "" || wabaID == "" {
		return []MessageTemplateInfo{}, false, nil
	}

	url := fmt.Sprintf("%s/%s/message_templates?limit=50", strings.TrimRight(c.apiURL, "/"), wabaID)
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, url, nil)
	if err != nil {
		return nil, true, fmt.Errorf("failed to create template sync request: %w", err)
	}
	req.Header.Set("Authorization", "Bearer "+token)

	resp, err := c.httpClient.Do(req)
	if err != nil {
		return nil, true, fmt.Errorf("meta template sync request failed: %w", err)
	}
	defer resp.Body.Close()

	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		return nil, true, fmt.Errorf("meta template sync returned HTTP %d", resp.StatusCode)
	}

	var parsed struct {
		Data []MessageTemplateInfo `json:"data"`
	}
	if err := json.NewDecoder(resp.Body).Decode(&parsed); err != nil {
		return nil, true, fmt.Errorf("failed to parse meta template response: %w", err)
	}
	if parsed.Data == nil {
		return []MessageTemplateInfo{}, true, nil
	}
	return parsed.Data, true, nil
}

func (c *Client) sendWithCreds(ctx context.Context, payload any, creds *CredentialsOverride) (bool, error) {
	token := c.accessToken
	phoneID := c.phoneNumberID
	if creds != nil {
		if strings.TrimSpace(creds.AccessToken) != "" {
			token = strings.TrimSpace(creds.AccessToken)
		}
		if strings.TrimSpace(creds.PhoneNumberID) != "" {
			phoneID = strings.TrimSpace(creds.PhoneNumberID)
		}
	}
	if token == "" || phoneID == "" {
		logger.Warn(ctx, "WhatsApp integration is not fully configured (token or phone ID missing). Skipping real API call.")
		return false, nil
	}

	url := fmt.Sprintf("%s/%s/messages", strings.TrimRight(c.apiURL, "/"), phoneID)
	jsonData, err := json.Marshal(payload)
	if err != nil {
		return false, fmt.Errorf("failed to marshal whatsapp payload: %w", err)
	}

	req, err := http.NewRequestWithContext(ctx, "POST", url, bytes.NewBuffer(jsonData))
	if err != nil {
		return false, fmt.Errorf("failed to create http request: %w", err)
	}

	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Authorization", "Bearer "+token)

	resp, err := c.httpClient.Do(req)
	if err != nil {
		return false, fmt.Errorf("whatsapp API request failed: %w", err)
	}
	defer resp.Body.Close()

	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		var errResponse map[string]any
		_ = json.NewDecoder(resp.Body).Decode(&errResponse)
		logger.Error(ctx, "WhatsApp Cloud API returned error status code",
			zap.Int("status_code", resp.StatusCode),
			zap.Any("error_response", errResponse),
		)
		return false, fmt.Errorf("whatsapp API returned status: %d", resp.StatusCode)
	}

	return true, nil
}
