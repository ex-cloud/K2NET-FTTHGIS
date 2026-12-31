package provider

import (
	"bytes"
	"context"
	"crypto"
	"crypto/ecdsa"
	"crypto/rand"
	"crypto/rsa"
	"crypto/sha256"
	"crypto/x509"
	"encoding/base64"
	"encoding/json"
	"encoding/pem"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strings"
	"sync"
	"time"
)

// PushTarget identifies a single registered mobile device push token.
type PushTarget struct {
	Platform string `json:"platform" binding:"required"` // ANDROID | IOS
	Token    string `json:"token" binding:"required"`
}

// PushSendRequest represents a Zero-PII mobile push notification batch request.
type PushSendRequest struct {
	TenantSlug string            `json:"tenantSlug"`
	Title      string            `json:"title"`
	Body       string            `json:"body"`
	Silent     bool              `json:"silent"`
	Priority   string            `json:"priority"` // HIGH | NORMAL
	ChannelID  string            `json:"channelId"`
	DeepLink   string            `json:"deepLink"`
	Data       map[string]string `json:"data"`
	Targets    []PushTarget      `json:"targets" binding:"required,min=1,max=100"`
}

type PushTargetResult struct {
	Platform     string `json:"platform"`
	TokenPreview string `json:"tokenPreview"`
	Status       string `json:"status"` // DELIVERED | DRY_RUN | FAILED | UNREGISTERED
	Provider     string `json:"provider"`
	Error        string `json:"error,omitempty"`
}

type PushSendResponse struct {
	Mode           string             `json:"mode"`
	DeliveredCount int                `json:"deliveredCount"`
	FailedCount    int                `json:"failedCount"`
	InvalidTokens  []string           `json:"invalidTokens"`
	Results        []PushTargetResult `json:"results"`
}

type PushProviderStatus struct {
	Mode           string `json:"mode"`
	FCMConfigured  bool   `json:"fcmConfigured"`
	APNSConfigured bool   `json:"apnsConfigured"`
	APNSBundleID   string `json:"apnsBundleId"`
	APNSSandbox    bool   `json:"apnsSandbox"`
}

type PushConfig struct {
	Mode                  string
	FCMProjectID          string
	FCMClientEmail        string
	FCMPrivateKey         string
	FCMServiceAccountJSON string
	APNSKeyID             string
	APNSTeamID            string
	APNSBundleID          string
	APNSPrivateKeyP8      string
	APNSUseSandbox        bool
	// Optional endpoint overrides for unit tests
	FCMBaseURL  string
	OAuthURL    string
	APNSBaseURL string
}

// PushDispatcher delivers mobile pushes to FCM HTTP v1 (Android) & APNs HTTP/2 .p8 (iOS)
// using 100% Go standard library crypto/http with automatic dry-run safety when credentials are absent.
type PushDispatcher struct {
	cfg        PushConfig
	httpClient *http.Client

	mu               sync.Mutex
	fcmAccessToken   string
	fcmTokenExpiry   time.Time
	apnsJWT          string
	apnsJWTIssuedAt  time.Time
	parsedFCMKey     *rsa.PrivateKey
	parsedAPNSKey    *ecdsa.PrivateKey
	resolvedFCMProj  string
	resolvedFCMEmail string
}

type fcmServiceAccount struct {
	ProjectID   string `json:"project_id"`
	ClientEmail string `json:"client_email"`
	PrivateKey  string `json:"private_key"`
}

func NewPushDispatcher(cfg PushConfig) *PushDispatcher {
	if strings.ToLower(strings.TrimSpace(cfg.Mode)) != "live" {
		cfg.Mode = "dry-run"
	} else {
		cfg.Mode = "live"
	}
	if strings.TrimSpace(cfg.APNSBundleID) == "" {
		cfg.APNSBundleID = "net.kdua.field"
	}
	d := &PushDispatcher{
		cfg: cfg,
		httpClient: &http.Client{
			Timeout: 8 * time.Second,
		},
		resolvedFCMProj:  cfg.FCMProjectID,
		resolvedFCMEmail: cfg.FCMClientEmail,
	}

	rawFCMKey := cfg.FCMPrivateKey
	if cfg.FCMServiceAccountJSON != "" {
		var sa fcmServiceAccount
		if err := json.Unmarshal([]byte(cfg.FCMServiceAccountJSON), &sa); err == nil {
			if d.resolvedFCMProj == "" {
				d.resolvedFCMProj = sa.ProjectID
			}
			if d.resolvedFCMEmail == "" {
				d.resolvedFCMEmail = sa.ClientEmail
			}
			if rawFCMKey == "" {
				rawFCMKey = sa.PrivateKey
			}
		}
	}
	if rawFCMKey != "" {
		if k, err := parseRSAPrivateKey(rawFCMKey); err == nil {
			d.parsedFCMKey = k
		}
	}
	if cfg.APNSPrivateKeyP8 != "" {
		if k, err := parseECDSAPrivateKey(cfg.APNSPrivateKeyP8); err == nil {
			d.parsedAPNSKey = k
		}
	}
	return d
}

func (d *PushDispatcher) Status() PushProviderStatus {
	return PushProviderStatus{
		Mode:           d.cfg.Mode,
		FCMConfigured:  d.isFCMReady(),
		APNSConfigured: d.isAPNSReady(),
		APNSBundleID:   d.cfg.APNSBundleID,
		APNSSandbox:    d.cfg.APNSUseSandbox,
	}
}

func (d *PushDispatcher) isFCMReady() bool {
	return d.resolvedFCMProj != "" && d.resolvedFCMEmail != "" && d.parsedFCMKey != nil
}

func (d *PushDispatcher) isAPNSReady() bool {
	return d.cfg.APNSKeyID != "" && d.cfg.APNSTeamID != "" && d.cfg.APNSBundleID != "" && d.parsedAPNSKey != nil
}

func (d *PushDispatcher) SendBatch(ctx context.Context, req *PushSendRequest) PushSendResponse {
	resp := PushSendResponse{
		Mode:          d.cfg.Mode,
		InvalidTokens: make([]string, 0),
		Results:       make([]PushTargetResult, 0, len(req.Targets)),
	}

	title := truncatePushText(req.Title, 120)
	body := truncatePushText(req.Body, 240)
	dataMap := sanitizePushData(req.Data, req.DeepLink, req.Silent)
	channelID := strings.TrimSpace(req.ChannelID)
	if channelID == "" {
		channelID = "k2net_field_urgent"
	}

	for _, t := range req.Targets {
		platform := strings.ToUpper(strings.TrimSpace(t.Platform))
		token := strings.TrimSpace(t.Token)
		if token == "" {
			resp.FailedCount++
			resp.Results = append(resp.Results, PushTargetResult{
				Platform: platform,
				Status:   "FAILED",
				Provider: "VALIDATION",
				Error:    "empty push token",
			})
			continue
		}

		preview := maskPushToken(token)
		if platform == "ANDROID" {
			if d.cfg.Mode != "live" || !d.isFCMReady() {
				resp.DeliveredCount++
				resp.Results = append(resp.Results, PushTargetResult{
					Platform:     "ANDROID",
					TokenPreview: preview,
					Status:       "DRY_RUN",
					Provider:     "FCM_V1_DRY_RUN",
				})
				continue
			}
			status, err := d.sendFCM(ctx, token, title, body, req.Silent, channelID, dataMap)
			if err != nil {
				resp.FailedCount++
				if status == "UNREGISTERED" {
					resp.InvalidTokens = append(resp.InvalidTokens, token)
				}
				resp.Results = append(resp.Results, PushTargetResult{
					Platform:     "ANDROID",
					TokenPreview: preview,
					Status:       status,
					Provider:     "FCM_V1",
					Error:        err.Error(),
				})
			} else {
				resp.DeliveredCount++
				resp.Results = append(resp.Results, PushTargetResult{
					Platform:     "ANDROID",
					TokenPreview: preview,
					Status:       "DELIVERED",
					Provider:     "FCM_V1",
				})
			}
		} else if platform == "IOS" {
			if d.cfg.Mode != "live" || !d.isAPNSReady() {
				resp.DeliveredCount++
				resp.Results = append(resp.Results, PushTargetResult{
					Platform:     "IOS",
					TokenPreview: preview,
					Status:       "DRY_RUN",
					Provider:     "APNS_DRY_RUN",
				})
				continue
			}
			status, err := d.sendAPNS(ctx, token, title, body, req.Silent, dataMap)
			if err != nil {
				resp.FailedCount++
				if status == "UNREGISTERED" {
					resp.InvalidTokens = append(resp.InvalidTokens, token)
				}
				resp.Results = append(resp.Results, PushTargetResult{
					Platform:     "IOS",
					TokenPreview: preview,
					Status:       status,
					Provider:     "APNS_HTTP2",
					Error:        err.Error(),
				})
			} else {
				resp.DeliveredCount++
				resp.Results = append(resp.Results, PushTargetResult{
					Platform:     "IOS",
					TokenPreview: preview,
					Status:       "DELIVERED",
					Provider:     "APNS_HTTP2",
				})
			}
		} else {
			resp.FailedCount++
			resp.Results = append(resp.Results, PushTargetResult{
				Platform:     platform,
				TokenPreview: preview,
				Status:       "FAILED",
				Provider:     "UNSUPPORTED",
				Error:        "unsupported push platform",
			})
		}
	}
	return resp
}

// ── FCM HTTP v1 (Pure Go RS256 OAuth2) ──────────────────────────────────────

func (d *PushDispatcher) sendFCM(
	ctx context.Context,
	token, title, body string,
	silent bool,
	channelID string,
	data map[string]string,
) (string, error) {
	accessToken, err := d.getFCMAccessToken(ctx)
	if err != nil {
		return "FAILED", fmt.Errorf("fcm oauth failed: %w", err)
	}

	msg := map[string]any{
		"token": token,
		"data":  data,
		"android": map[string]any{
			"priority": "HIGH",
		},
	}
	if !silent {
		msg["notification"] = map[string]string{
			"title": title,
			"body":  body,
		}
		msg["android"] = map[string]any{
			"priority": "HIGH",
			"notification": map[string]string{
				"channel_id": channelID,
			},
		}
	}

	payloadBytes, err := json.Marshal(map[string]any{"message": msg})
	if err != nil {
		return "FAILED", err
	}

	baseURL := d.cfg.FCMBaseURL
	if baseURL == "" {
		baseURL = "https://fcm.googleapis.com"
	}
	endpoint := fmt.Sprintf("%s/v1/projects/%s/messages:send", strings.TrimRight(baseURL, "/"), d.resolvedFCMProj)
	httpReq, err := http.NewRequestWithContext(ctx, http.MethodPost, endpoint, bytes.NewReader(payloadBytes))
	if err != nil {
		return "FAILED", err
	}
	httpReq.Header.Set("Authorization", "Bearer "+accessToken)
	httpReq.Header.Set("Content-Type", "application/json")

	res, err := d.httpClient.Do(httpReq)
	if err != nil {
		return "FAILED", err
	}
	defer res.Body.Close()

	respBody, _ := io.ReadAll(io.LimitReader(res.Body, 4096))
	if res.StatusCode >= 200 && res.StatusCode < 300 {
		return "DELIVERED", nil
	}
	bodyStr := string(respBody)
	if res.StatusCode == http.StatusNotFound || strings.Contains(bodyStr, "UNREGISTERED") {
		return "UNREGISTERED", fmt.Errorf("fcm token unregistered (HTTP %d)", res.StatusCode)
	}
	return "FAILED", fmt.Errorf("fcm error HTTP %d: %s", res.StatusCode, truncatePushText(bodyStr, 180))
}

func (d *PushDispatcher) getFCMAccessToken(ctx context.Context) (string, error) {
	d.mu.Lock()
	if d.fcmAccessToken != "" && time.Now().Before(d.fcmTokenExpiry) {
		tok := d.fcmAccessToken
		d.mu.Unlock()
		return tok, nil
	}
	d.mu.Unlock()

	oauthURL := d.cfg.OAuthURL
	if oauthURL == "" {
		oauthURL = "https://oauth2.googleapis.com/token"
	}

	now := time.Now().UTC()
	assertion, err := signRS256JWT(d.parsedFCMKey, map[string]any{
		"iss":   d.resolvedFCMEmail,
		"scope": "https://www.googleapis.com/auth/firebase.messaging",
		"aud":   oauthURL,
		"iat":   now.Unix(),
		"exp":   now.Add(55 * time.Minute).Unix(),
	})
	if err != nil {
		return "", err
	}

	form := url.Values{}
	form.Set("grant_type", "urn:ietf:params:oauth:grant-type:jwt-bearer")
	form.Set("assertion", assertion)

	req, err := http.NewRequestWithContext(ctx, http.MethodPost, oauthURL, strings.NewReader(form.Encode()))
	if err != nil {
		return "", err
	}
	req.Header.Set("Content-Type", "application/x-www-form-urlencoded")

	res, err := d.httpClient.Do(req)
	if err != nil {
		return "", err
	}
	defer res.Body.Close()

	var tokenResp struct {
		AccessToken string `json:"access_token"`
		ExpiresIn   int    `json:"expires_in"`
	}
	if err := json.NewDecoder(io.LimitReader(res.Body, 8192)).Decode(&tokenResp); err != nil {
		return "", err
	}
	if res.StatusCode < 200 || res.StatusCode >= 300 || tokenResp.AccessToken == "" {
		return "", fmt.Errorf("oauth token exchange failed (HTTP %d)", res.StatusCode)
	}

	ttl := time.Duration(max(300, tokenResp.ExpiresIn-300)) * time.Second
	d.mu.Lock()
	d.fcmAccessToken = tokenResp.AccessToken
	d.fcmTokenExpiry = time.Now().Add(ttl)
	d.mu.Unlock()
	return tokenResp.AccessToken, nil
}

// ── APNs HTTP/2 .p8 (Pure Go ES256) ─────────────────────────────────────────

func (d *PushDispatcher) sendAPNS(
	ctx context.Context,
	token, title, body string,
	silent bool,
	data map[string]string,
) (string, error) {
	jwtToken, err := d.getAPNSJWT()
	if err != nil {
		return "FAILED", fmt.Errorf("apns jwt failed: %w", err)
	}

	aps := map[string]any{}
	pushType := "alert"
	apnsPriority := "10"
	if silent {
		aps["content-available"] = 1
		pushType = "background"
		apnsPriority = "5"
	} else {
		aps["alert"] = map[string]string{
			"title": title,
			"body":  body,
		}
		aps["sound"] = "default"
	}

	payload := map[string]any{"aps": aps}
	for k, v := range data {
		payload[k] = v
	}
	payloadBytes, err := json.Marshal(payload)
	if err != nil {
		return "FAILED", err
	}

	baseURL := d.cfg.APNSBaseURL
	if baseURL == "" {
		if d.cfg.APNSUseSandbox {
			baseURL = "https://api.sandbox.push.apple.com"
		} else {
			baseURL = "https://api.push.apple.com"
		}
	}

	endpoint := fmt.Sprintf("%s/3/device/%s", strings.TrimRight(baseURL, "/"), url.PathEscape(token))
	httpReq, err := http.NewRequestWithContext(ctx, http.MethodPost, endpoint, bytes.NewReader(payloadBytes))
	if err != nil {
		return "FAILED", err
	}
	httpReq.Header.Set("authorization", "bearer "+jwtToken)
	httpReq.Header.Set("apns-topic", d.cfg.APNSBundleID)
	httpReq.Header.Set("apns-push-type", pushType)
	httpReq.Header.Set("apns-priority", apnsPriority)
	httpReq.Header.Set("Content-Type", "application/json")

	res, err := d.httpClient.Do(httpReq)
	if err != nil {
		return "FAILED", err
	}
	defer res.Body.Close()

	respBody, _ := io.ReadAll(io.LimitReader(res.Body, 4096))
	if res.StatusCode == http.StatusOK {
		return "DELIVERED", nil
	}
	bodyStr := string(respBody)
	if res.StatusCode == http.StatusGone || strings.Contains(bodyStr, "Unregistered") || strings.Contains(bodyStr, "BadDeviceToken") {
		return "UNREGISTERED", fmt.Errorf("apns token invalid/unregistered (HTTP %d)", res.StatusCode)
	}
	return "FAILED", fmt.Errorf("apns error HTTP %d: %s", res.StatusCode, truncatePushText(bodyStr, 180))
}

func (d *PushDispatcher) getAPNSJWT() (string, error) {
	d.mu.Lock()
	defer d.mu.Unlock()
	if d.apnsJWT != "" && time.Since(d.apnsJWTIssuedAt) < 45*time.Minute {
		return d.apnsJWT, nil
	}
	now := time.Now().UTC()
	tok, err := signES256JWT(d.parsedAPNSKey, d.cfg.APNSKeyID, map[string]any{
		"iss": d.cfg.APNSTeamID,
		"iat": now.Unix(),
	})
	if err != nil {
		return "", err
	}
	d.apnsJWT = tok
	d.apnsJWTIssuedAt = now
	return tok, nil
}

// ── Pure-Go Crypto & Sanitization Helpers ───────────────────────────────────

func parseRSAPrivateKey(pemStr string) (*rsa.PrivateKey, error) {
	block, _ := pem.Decode([]byte(pemStr))
	if block == nil {
		return nil, errors.New("invalid PEM block for RSA private key")
	}
	if k, err := x509.ParsePKCS8PrivateKey(block.Bytes); err == nil {
		if rsaKey, ok := k.(*rsa.PrivateKey); ok {
			return rsaKey, nil
		}
	}
	return x509.ParsePKCS1PrivateKey(block.Bytes)
}

func parseECDSAPrivateKey(pemStr string) (*ecdsa.PrivateKey, error) {
	block, _ := pem.Decode([]byte(pemStr))
	if block == nil {
		return nil, errors.New("invalid PEM block for ECDSA private key")
	}
	if k, err := x509.ParsePKCS8PrivateKey(block.Bytes); err == nil {
		if ecKey, ok := k.(*ecdsa.PrivateKey); ok {
			return ecKey, nil
		}
	}
	return x509.ParseECPrivateKey(block.Bytes)
}

func signRS256JWT(key *rsa.PrivateKey, claims map[string]any) (string, error) {
	headerJSON, _ := json.Marshal(map[string]string{"alg": "RS256", "typ": "JWT"})
	claimsJSON, err := json.Marshal(claims)
	if err != nil {
		return "", err
	}
	unsigned := base64.RawURLEncoding.EncodeToString(headerJSON) + "." + base64.RawURLEncoding.EncodeToString(claimsJSON)
	sum := sha256.Sum256([]byte(unsigned))
	sig, err := rsa.SignPKCS1v15(rand.Reader, key, crypto.SHA256, sum[:])
	if err != nil {
		return "", err
	}
	return unsigned + "." + base64.RawURLEncoding.EncodeToString(sig), nil
}

func signES256JWT(key *ecdsa.PrivateKey, keyID string, claims map[string]any) (string, error) {
	headerJSON, _ := json.Marshal(map[string]string{"alg": "ES256", "kid": keyID})
	claimsJSON, err := json.Marshal(claims)
	if err != nil {
		return "", err
	}
	unsigned := base64.RawURLEncoding.EncodeToString(headerJSON) + "." + base64.RawURLEncoding.EncodeToString(claimsJSON)
	sum := sha256.Sum256([]byte(unsigned))
	r, s, err := ecdsa.Sign(rand.Reader, key, sum[:])
	if err != nil {
		return "", err
	}
	// Fixed 64-byte IEEE P1363 signature (r || s) required by JWS ES256
	rawSig := make([]byte, 64)
	r.FillBytes(rawSig[:32])
	s.FillBytes(rawSig[32:])
	return unsigned + "." + base64.RawURLEncoding.EncodeToString(rawSig), nil
}

func sanitizePushData(raw map[string]string, deepLink string, silent bool) map[string]string {
	out := make(map[string]string, len(raw)+2)
	for k, v := range raw {
		cleanKey := strings.TrimSpace(k)
		if cleanKey == "" || len(cleanKey) > 64 {
			continue
		}
		out[cleanKey] = truncatePushText(v, 256)
	}
	if strings.TrimSpace(deepLink) != "" {
		out["deepLink"] = truncatePushText(deepLink, 256)
	}
	if silent {
		out["silent"] = "true"
	}
	return out
}

func truncatePushText(raw string, maxLen int) string {
	clean := strings.TrimSpace(raw)
	if len(clean) <= maxLen {
		return clean
	}
	return clean[:maxLen]
}

func maskPushToken(token string) string {
	if len(token) <= 10 {
		return "***"
	}
	return token[:6] + "..." + token[len(token)-4:]
}
