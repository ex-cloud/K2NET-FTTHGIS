package delivery

import (
	"bytes"
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"os"
	"strings"
	"time"

	"gateways/gateway-whatsapp/internal/whatsapp"
	"gateways/shared/auditclient"
	"gateways/shared/logger"
	"github.com/gin-gonic/gin"
	"github.com/redis/go-redis/v9"
	"go.uber.org/zap"
)

type HTTPHandler struct {
	client            *whatsapp.Client
	sessionMgr        *whatsapp.SessionManager
	rdb               *redis.Client
	audit             *auditclient.Client
	springCallbackURL string
	gatewayToken      string
	httpClient        *http.Client
}

func NewHTTPHandler(client *whatsapp.Client, sessionMgr *whatsapp.SessionManager, rdb *redis.Client) *HTTPHandler {
	springURL := strings.TrimSpace(os.Getenv("SPRING_CALLBACK_URL"))
	if springURL == "" {
		springURL = "http://backend:9090"
	}
	return NewHTTPHandlerWithConfig(client, sessionMgr, rdb, springURL, strings.TrimSpace(os.Getenv("GATEWAY_TOKEN")))
}

func NewHTTPHandlerWithConfig(
	client *whatsapp.Client,
	sessionMgr *whatsapp.SessionManager,
	rdb *redis.Client,
	springCallbackURL string,
	gatewayToken string,
) *HTTPHandler {
	cleanURL := strings.TrimRight(strings.TrimSpace(springCallbackURL), "/")
	if cleanURL == "" {
		cleanURL = "http://backend:9090"
	}
	return &HTTPHandler{
		client:            client,
		sessionMgr:        sessionMgr,
		rdb:               rdb,
		audit:             auditclient.NewFromEnv(),
		springCallbackURL: cleanURL,
		gatewayToken:      strings.TrimSpace(gatewayToken),
		httpClient: &http.Client{
			Timeout: 12 * time.Second,
		},
	}
}

type SingleRequest struct {
	TenantSlug    string `json:"tenantSlug" binding:"required"`
	Phone         string `json:"phone" binding:"required"`
	Message       string `json:"message" binding:"required"`
	PhoneNumberID string `json:"phoneNumberId,omitempty"`
	AccessToken   string `json:"accessToken,omitempty"`
}

func (h *HTTPHandler) SendSingle(c *gin.Context) {
	ctx := c.Request.Context()
	var req SingleRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"success": false, "error": gin.H{"code": "BAD_REQUEST", "message": err.Error()}})
		return
	}

	var creds *whatsapp.CredentialsOverride
	if strings.TrimSpace(req.PhoneNumberID) != "" || strings.TrimSpace(req.AccessToken) != "" {
		creds = &whatsapp.CredentialsOverride{
			PhoneNumberID: req.PhoneNumberID,
			AccessToken:   req.AccessToken,
		}
	}

	delivered, err := h.client.SendTextWithCredsResult(ctx, req.Phone, req.Message, creds)
	if err != nil {
		h.audit.LogError(ctx,
			req.TenantSlug, "whatsapp-gateway",
			"WHATSAPP_SEND_FAILED", "WHATSAPP", req.Phone,
			auditclient.GroupMessaging, "gateway-whatsapp",
			err.Error(), map[string]any{"phone": req.Phone},
		)
		c.JSON(http.StatusInternalServerError, gin.H{"success": false, "error": gin.H{"code": "API_ERROR", "message": err.Error()}})
		return
	}

	status := "sent"
	auditAction := "WHATSAPP_MESSAGE_SENT"
	if !delivered {
		status = "skipped_unconfigured"
		auditAction = "WHATSAPP_SEND_SKIPPED_UNCONFIGURED"
	}

	// Audit: WhatsApp message result (distinguishes real delivery vs unconfigured skip)
	h.audit.LogSuccess(ctx,
		req.TenantSlug, "whatsapp-gateway",
		auditAction, "WHATSAPP", req.Phone,
		auditclient.GroupMessaging, "gateway-whatsapp",
		map[string]any{"phone": req.Phone, "type": "text", "delivered": delivered, "status": status},
	)

	c.JSON(http.StatusOK, gin.H{
		"success": true,
		"data": gin.H{
			"status":    status,
			"delivered": delivered,
		},
	})
}

type OTPRequest struct {
	TenantSlug   string `json:"tenantSlug" binding:"required"`
	Phone        string `json:"phone" binding:"required"`
	TemplateName string `json:"templateName" binding:"required"`
	Language     string `json:"language" binding:"required"`
	Code         string `json:"code" binding:"required"`
}

func (h *HTTPHandler) SendOTP(c *gin.Context) {
	ctx := c.Request.Context()
	var req OTPRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"success": false, "error": gin.H{"code": "BAD_REQUEST", "message": err.Error()}})
		return
	}

	// Construct standard Meta template OTP components (body parameter and optional button parameter)
	components := []any{
		map[string]any{
			"type": "body",
			"parameters": []any{
				map[string]any{
					"type": "text",
					"text": req.Code,
				},
			},
		},
		map[string]any{
			"type": "button",
			"index": "0",
			"sub_type": "url",
			"parameters": []any{
				map[string]any{
					"type": "text",
					"text": req.Code,
				},
			},
		},
	}

	err := h.client.SendTemplate(ctx, req.Phone, req.TemplateName, req.Language, components)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"success": false, "error": gin.H{"code": "API_ERROR", "message": err.Error()}})
		return
	}

	c.JSON(http.StatusOK, gin.H{
		"success": true,
		"data": gin.H{
			"status": "sent",
		},
	})
}

type BlastRequest struct {
	TenantSlug    string                  `json:"tenantSlug" binding:"required"`
	Messages      []whatsapp.BlastPayload `json:"messages" binding:"required"`
	PhoneNumberID string                  `json:"phoneNumberId,omitempty"`
	AccessToken   string                  `json:"accessToken,omitempty"`
}

func (h *HTTPHandler) SendBlast(c *gin.Context) {
	ctx := c.Request.Context()
	var req BlastRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"success": false, "error": gin.H{"code": "BAD_REQUEST", "message": err.Error()}})
		return
	}

	var creds *whatsapp.CredentialsOverride
	if strings.TrimSpace(req.PhoneNumberID) != "" || strings.TrimSpace(req.AccessToken) != "" {
		creds = &whatsapp.CredentialsOverride{
			PhoneNumberID: strings.TrimSpace(req.PhoneNumberID),
			AccessToken:   strings.TrimSpace(req.AccessToken),
		}
	}

	if !h.client.HasCredentials(creds) {
		h.audit.LogSuccess(ctx,
			req.TenantSlug, "whatsapp-gateway",
			"WHATSAPP_BLAST_SKIPPED_UNCONFIGURED", "WHATSAPP", req.TenantSlug,
			auditclient.GroupMessaging, "gateway-whatsapp",
			map[string]any{"attemptedCount": len(req.Messages), "status": "skipped_unconfigured"},
		)
		c.JSON(http.StatusOK, gin.H{
			"success": true,
			"data": gin.H{
				"status": "skipped_unconfigured",
				"count":  0,
			},
		})
		return
	}

	queueKey := "wa:blast:" + req.TenantSlug
	pipe := h.rdb.Pipeline()
	for _, msg := range req.Messages {
		if creds != nil {
			if msg.PhoneNumberID == "" {
				msg.PhoneNumberID = creds.PhoneNumberID
			}
			if msg.AccessToken == "" {
				msg.AccessToken = creds.AccessToken
			}
		}
		jsonData, err := json.Marshal(msg)
		if err != nil {
			c.JSON(http.StatusInternalServerError, gin.H{"success": false, "error": gin.H{"code": "INTERNAL_ERROR", "message": "Failed to marshal message payload"}})
			return
		}
		pipe.RPush(ctx, queueKey, jsonData)
	}

	_, err := pipe.Exec(ctx)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"success": false, "error": gin.H{"code": "REDIS_ERROR", "message": err.Error()}})
		return
	}

	c.JSON(http.StatusAccepted, gin.H{
		"success": true,
		"data": gin.H{
			"status": "queued",
			"count":  len(req.Messages),
		},
	})
}

func (h *HTTPHandler) GetTemplates(c *gin.Context) {
	ctx := c.Request.Context()
	wabaID := strings.TrimSpace(c.Query("wabaId"))
	if wabaID == "" {
		wabaID = strings.TrimSpace(os.Getenv("WA_WABA_ID"))
	}
	accessToken := strings.TrimSpace(c.GetHeader("X-WA-Access-Token"))

	templates, configured, err := h.client.FetchTemplates(ctx, &whatsapp.CredentialsOverride{
		WabaID:      wabaID,
		AccessToken: accessToken,
	})
	if err != nil {
		c.JSON(http.StatusBadGateway, gin.H{
			"success":    false,
			"configured": configured,
			"error":      gin.H{"code": "META_API_ERROR", "message": err.Error()},
		})
		return
	}
	c.JSON(http.StatusOK, gin.H{
		"success":    true,
		"configured": configured,
		"data":       templates,
	})
}

func (h *HTTPHandler) GetSessionStatus(c *gin.Context) {
	ctx := c.Request.Context()
	phone := c.Param("phone")
	tenant := c.Query("tenantSlug")
	if tenant == "" {
		c.JSON(http.StatusBadRequest, gin.H{"success": false, "error": gin.H{"code": "BAD_REQUEST", "message": "tenantSlug query param is required"}})
		return
	}

	state, ticketID, err := h.sessionMgr.GetSessionState(ctx, tenant, phone)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"success": false, "error": gin.H{"code": "REDIS_ERROR", "message": err.Error()}})
		return
	}

	c.JSON(http.StatusOK, gin.H{
		"success": true,
		"data": gin.H{
			"state":    state,
			"ticketId": ticketID,
		},
	})
}

func (h *HTTPHandler) GetWebhook(c *gin.Context) {
	verifyToken := c.Query("hub.verify_token")
	challenge := c.Query("hub.challenge")

	expectedToken := os.Getenv("WA_VERIFY_TOKEN")
	if expectedToken == "" {
		expectedToken = "ftth-wa-verify-2026"
	}

	if verifyToken != "" && subtle.ConstantTimeCompare([]byte(verifyToken), []byte(expectedToken)) == 1 {
		c.String(http.StatusOK, challenge)
		return
	}

	c.JSON(http.StatusForbidden, gin.H{"error": "Verification token mismatch"})
}

// Meta Webhook Payload structures
type MetaWebhookBody struct {
	Object string `json:"object"`
	Entry  []struct {
		ID      string `json:"id"`
		Changes []struct {
			Value struct {
				MessagingProduct string `json:"messaging_product"`
				Metadata         struct {
					DisplayPhoneNumber string `json:"display_phone_number"`
					PhoneNumberID      string `json:"phone_number_id"`
				} `json:"metadata"`
				Contacts []struct {
					Profile struct {
						Name string `json:"name"`
					} `json:"profile"`
					WaID string `json:"wa_id"`
				} `json:"contacts"`
				Messages []struct {
					From      string `json:"from"`
					ID        string `json:"id"`
					Timestamp string `json:"timestamp"`
					Type      string `json:"type"`
					Text      struct {
						Body string `json:"body"`
					} `json:"text"`
				} `json:"messages"`
			} `json:"value"`
			Field string `json:"field"`
		} `json:"changes"`
	} `json:"entry"`
}

func (h *HTTPHandler) PostWebhook(c *gin.Context) {
	ctx := c.Request.Context()

	// Read raw request body for signature verification
	bodyBytes, err := io.ReadAll(c.Request.Body)
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "failed to read body"})
		return
	}

	// Validate Meta Webhook Signature
	appSecret := os.Getenv("WA_APP_SECRET")
	if appSecret != "" {
		signatureHeader := c.GetHeader("X-Hub-Signature-256")
		if !validateSignature(bodyBytes, appSecret, signatureHeader) {
			logger.Warn(ctx, "Meta webhook signature verification failed")
			c.JSON(http.StatusForbidden, gin.H{"error": "signature verification failed"})
			return
		}
	} else if gin.Mode() == gin.ReleaseMode {
		logger.Error(ctx, "WA_APP_SECRET is not configured in production mode; rejecting webhook callback")
		c.JSON(http.StatusUnauthorized, gin.H{"error": "webhook secret not configured"})
		return
	}

	var webhookBody MetaWebhookBody
	if err := json.Unmarshal(bodyBytes, &webhookBody); err != nil {
		logger.Error(ctx, "Failed to unmarshal Meta webhook body", zap.Error(err))
		c.JSON(http.StatusOK, gin.H{"status": "ignored"})
		return
	}

	// Process incoming message events via synchronous Internal Mesh Self-Care Bot (ADR-0043)
	for _, entry := range webhookBody.Entry {
		for _, change := range entry.Changes {
			if change.Field != "messages" {
				continue
			}

			val := change.Value
			phoneNumberID := strings.TrimSpace(val.Metadata.PhoneNumberID)
			if phoneNumberID == "" {
				logger.Warn(ctx, "Ignoring Meta webhook event with empty phone_number_id (fail-close)")
				continue
			}

			// Optional warm hint from Redis (authoritative fail-close lookup happens in Spring Boot)
			hintTenantSlug, _ := h.resolveTenant(ctx, phoneNumberID)

			for _, msg := range val.Messages {
				if msg.Type != "text" {
					continue
				}

				// Idempotency guard against Meta webhook retries (wamid dedup TTL 24h)
				if msg.ID != "" && h.rdb != nil {
					dedupKey := "wa:msg:dedup:" + msg.ID
					acquired, dedupErr := h.rdb.SetNX(ctx, dedupKey, "1", 24*time.Hour).Result()
					if dedupErr == nil && !acquired {
						logger.Info(ctx, "Skipping duplicate Meta webhook message", zap.String("wamid", msg.ID))
						continue
					}
				}

				senderPhone := strings.TrimSpace(msg.From)
				body := strings.TrimSpace(msg.Text.Body)
				if senderPhone == "" || body == "" {
					continue
				}
				contactName := ""
				if len(val.Contacts) > 0 {
					contactName = val.Contacts[0].Profile.Name
				}

				logger.Info(ctx, "Received WhatsApp message for self-care bot relay",
					zap.String("phone_number_id", phoneNumberID),
					zap.String("hint_tenant", hintTenantSlug),
					zap.String("from", senderPhone),
					zap.String("wamid", msg.ID),
				)

				botResp, relayErr := h.relayToSelfCareBot(ctx, waBotInboundRequest{
					PhoneNumberID: phoneNumberID,
					TenantSlug:    hintTenantSlug,
					WaMessageID:   msg.ID,
					SenderPhone:   senderPhone,
					ContactName:   contactName,
					Message:       body,
				})
				if relayErr != nil {
					logger.Error(ctx, "Failed relaying inbound WhatsApp message to Spring self-care bot",
						zap.String("phone_number_id", phoneNumberID),
						zap.Error(relayErr),
					)
					continue
				}

				if !botResp.Handled || botResp.Duplicate || strings.TrimSpace(botResp.ReplyText) == "" {
					logger.Info(ctx, "Inbound WhatsApp message not replied by bot",
						zap.String("status", botResp.Status),
						zap.Bool("handled", botResp.Handled),
						zap.Bool("duplicate", botResp.Duplicate),
					)
					continue
				}

				var creds *whatsapp.CredentialsOverride
				if strings.TrimSpace(botResp.PhoneNumberID) != "" || strings.TrimSpace(botResp.AccessToken) != "" {
					creds = &whatsapp.CredentialsOverride{
						PhoneNumberID: strings.TrimSpace(botResp.PhoneNumberID),
						AccessToken:   strings.TrimSpace(botResp.AccessToken),
					}
				}

				if h.client != nil {
					delivered, sendErr := h.client.SendTextWithCredsResult(ctx, senderPhone, botResp.ReplyText, creds)
					if sendErr != nil {
						logger.Error(ctx, "Failed sending WhatsApp bot reply",
							zap.String("tenant", botResp.TenantSlug),
							zap.String("command", botResp.CommandKey),
							zap.Error(sendErr),
						)
						if h.audit != nil {
							h.audit.LogError(ctx, botResp.TenantSlug, "whatsapp-bot",
								"WA_BOT_REPLY_FAILED", "WHATSAPP", senderPhone,
								auditclient.GroupMessaging, "gateway-whatsapp",
								sendErr.Error(), map[string]any{"command": botResp.CommandKey},
							)
						}
					} else if h.audit != nil {
						h.audit.LogSuccess(ctx, botResp.TenantSlug, "whatsapp-bot",
							"WA_BOT_REPLIED", "WHATSAPP", senderPhone,
							auditclient.GroupMessaging, "gateway-whatsapp",
							map[string]any{
								"command":   botResp.CommandKey,
								"delivered": delivered,
								"status":    botResp.Status,
							},
						)
					}
				}
			}
		}
	}

	c.JSON(http.StatusOK, gin.H{
		"success": true,
		"message": "events processed",
	})
}

type waBotInboundRequest struct {
	PhoneNumberID string `json:"phoneNumberId"`
	TenantSlug    string `json:"tenantSlug,omitempty"`
	WaMessageID   string `json:"waMessageId,omitempty"`
	SenderPhone   string `json:"senderPhone"`
	ContactName   string `json:"contactName,omitempty"`
	Message       string `json:"message"`
}

type waBotInboundResponse struct {
	Handled       bool   `json:"handled"`
	Duplicate     bool   `json:"duplicate"`
	TenantSlug    string `json:"tenantSlug"`
	CommandKey    string `json:"commandKey"`
	ReplyText     string `json:"replyText"`
	PhoneNumberID string `json:"phoneNumberId"`
	AccessToken   string `json:"accessToken"`
	Status        string `json:"status"`
}

func (h *HTTPHandler) relayToSelfCareBot(ctx context.Context, payload waBotInboundRequest) (*waBotInboundResponse, error) {
	if h.springCallbackURL == "" {
		return nil, fmt.Errorf("springCallbackURL is not configured")
	}
	raw, err := json.Marshal(payload)
	if err != nil {
		return nil, err
	}

	endpoint := h.springCallbackURL + "/api/v1/internal/self-care/wa-bot/inbound"
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, endpoint, bytes.NewReader(raw))
	if err != nil {
		return nil, err
	}
	req.Header.Set("Content-Type", "application/json")
	if h.gatewayToken != "" {
		req.Header.Set("X-Gateway-Token", h.gatewayToken)
	}

	httpClient := h.httpClient
	if httpClient == nil {
		httpClient = &http.Client{Timeout: 12 * time.Second}
	}
	resp, err := httpClient.Do(req)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()

	respBody, err := io.ReadAll(io.LimitReader(resp.Body, 1<<20))
	if err != nil {
		return nil, err
	}
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		return nil, fmt.Errorf("backend returned HTTP %d: %s", resp.StatusCode, string(respBody))
	}

	var out waBotInboundResponse
	if err := json.Unmarshal(respBody, &out); err != nil {
		return nil, err
	}
	return &out, nil
}

// validateSignature checks Meta's HMAC SHA256 signature
func validateSignature(body []byte, secret, signatureHeader string) bool {
	if !strings.HasPrefix(signatureHeader, "sha256=") {
		return false
	}
	actualSignature := strings.TrimPrefix(signatureHeader, "sha256=")

	mac := hmac.New(sha256.New, []byte(secret))
	mac.Write(body)
	expectedSignature := hex.EncodeToString(mac.Sum(nil))

	return hmac.Equal([]byte(actualSignature), []byte(expectedSignature))
}

// resolveTenant looks up cached mapping from Redis key wa:tenant:mapping:{phoneNumberID}.
// Fail-close: NEVER falls back to "ops" when mapping is absent.
func (h *HTTPHandler) resolveTenant(ctx context.Context, phoneNumberID string) (string, error) {
	if h.rdb == nil || strings.TrimSpace(phoneNumberID) == "" {
		return "", redis.Nil
	}
	key := "wa:tenant:mapping:" + strings.TrimSpace(phoneNumberID)
	val, err := h.rdb.Get(ctx, key).Result()
	if err != nil {
		return "", err
	}
	return strings.TrimSpace(val), nil
}
