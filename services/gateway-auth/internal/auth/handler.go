package auth

import (
	"bytes"
	"context"
	"crypto/rand"
	"crypto/subtle"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"os"
	"regexp"
	"strconv"
	"strings"
	"sync"
	"time"

	"gateways/gateway-auth/internal/config"
	"gateways/shared/auditclient"
	"gateways/shared/httpclient"
	"gateways/shared/logger"
	"github.com/gin-gonic/gin"
	"github.com/redis/go-redis/v9"
	"go.uber.org/zap"
)

const (
	secureRefreshCookieName    = "__Secure-k2net_refresh_token"
	refreshCookieName          = "k2net_refresh_token"
	realmCookieName            = "k2net_auth_realm"
	breakGlassCookieName       = "k2net_break_glass_session"
	breakGlassMaxAgeSeconds    = 3600 // 60 minutes strict maximum for Break-Glass sessions (Fase 7.4)
	breakGlassSessionRecordTTL = 72 * time.Hour
	preAuthMfaMaxFailures      = 5
	cookiePath                 = "/api/v1/auth"
)

var (
	validSlugRegex = regexp.MustCompile(`^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$`)
	validTOTPRegex = regexp.MustCompile(`^[0-9]{6,8}$`)
)

// Handler serves BFF authentication endpoints on gateway-auth (:5014).
type Handler struct {
	cfg               *config.Config
	repo              Repository
	auditClient       *auditclient.Client
	httpClient        *http.Client
	rdb               *redis.Client
	kcAdmin           *KeycloakAdminClient
	notifClient       *NotificationClient
	discChallenges    sync.Map
	sudoStore         sudoCacheStore
	userinfoVerifier  func(ctx context.Context, realm, bearerToken string) (*sudoUserInfo, error)
	totpConfigFetcher func(ctx context.Context, realm, userID string) (bool, string, bool, error)
	passwordVerifier  func(ctx context.Context, realm, identifier, password string) (bool, error)
}

// NewHandler creates a new BFF authentication HTTP handler.
func NewHandler(cfg *config.Config, repo Repository, auditClient *auditclient.Client, rdb *redis.Client) *Handler {
	notifURL := os.Getenv("NOTIFICATION_GATEWAY_URL")
	if notifURL == "" {
		notifURL = "http://ftth-notification-gateway:5001"
	}
	kcUser := strings.TrimSpace(os.Getenv("KC_BOOTSTRAP_ADMIN_USERNAME"))
	if kcUser == "" {
		kcUser = strings.TrimSpace(os.Getenv("KC_ADMIN_USER"))
	}
	kcPass := strings.TrimSpace(os.Getenv("KC_BOOTSTRAP_ADMIN_PASSWORD"))
	if kcPass == "" {
		kcPass = strings.TrimSpace(os.Getenv("KC_ADMIN_PASSWORD"))
	}
	if kcUser == "" || kcPass == "" {
		logger.Warn(context.Background(), "Keycloak admin credentials not set in environment; admin API operations disabled until KC_BOOTSTRAP_ADMIN_USERNAME/KC_BOOTSTRAP_ADMIN_PASSWORD are provided")
	}

	return &Handler{
		cfg:         cfg,
		repo:        repo,
		auditClient: auditClient,
		httpClient:  httpclient.NewClient(10 * time.Second),
		rdb:         rdb,
		kcAdmin:     NewKeycloakAdminClient(cfg.KeycloakInternalURL, kcUser, kcPass, rdb),
		notifClient: NewNotificationClient(notifURL, cfg.GatewayToken),
	}
}

// HealthCheck handles GET /health and GET /healthz.
func (h *Handler) HealthCheck(c *gin.Context) {
	c.JSON(http.StatusOK, gin.H{
		"status":    "UP",
		"service":   "gateway-auth",
		"version":   "1.0.0",
		"timestamp": time.Now().UTC().Format(time.RFC3339),
	})
}

// GetTenantContext handles GET /api/v1/auth/tenant-context?slug={slug}.
func (h *Handler) GetTenantContext(c *gin.Context) {
	rawSlug := strings.ToLower(strings.TrimSpace(c.Query("slug")))
	if rawSlug == "" || !validSlugRegex.MatchString(rawSlug) {
		c.JSON(http.StatusBadRequest, gin.H{
			"error":   "INVALID_SLUG",
			"message": "Format subdomain organisasi tidak valid.",
		})
		return
	}

	ctx, cancel := context.WithTimeout(c.Request.Context(), 3*time.Second)
	defer cancel()

	// Support ?live=1 to bypass Redis cache for atomic pre-redirect race-condition verification
	if liveParam := strings.ToLower(strings.TrimSpace(c.Query("live"))); (liveParam == "1" || liveParam == "true") && h.rdb != nil {
		_ = h.rdb.Del(ctx, "auth:tenant-ctx:"+rawSlug).Err()
	}

	tenantCtx, err := h.repo.ResolveTenantContext(ctx, rawSlug)
	if err != nil {
		if errors.Is(err, ErrTenantNotFound) {
			c.JSON(http.StatusNotFound, gin.H{
				"error":   "TENANT_NOT_FOUND",
				"message": "Workspace organisasi tidak ditemukan.",
			})
			return
		}
		logger.Error(c.Request.Context(), "Failed resolving tenant context", zap.String("slug", rawSlug), zap.Error(err))
		c.JSON(http.StatusInternalServerError, gin.H{
			"error":   "INTERNAL_ERROR",
			"message": "Gagal memuat profil autentikasi organisasi.",
		})
		return
	}

	c.JSON(http.StatusOK, tenantCtx.ToPublic())
}

// GetSsoDiscovery handles GET /api/v1/auth/sso-discovery?email={email}&tenant={tenant} (Domain-based HRD).
func (h *Handler) GetSsoDiscovery(c *gin.Context) {
	email := strings.TrimSpace(c.Query("email"))
	if email == "" || !strings.Contains(email, "@") {
		c.JSON(http.StatusBadRequest, gin.H{
			"error":   "INVALID_EMAIL",
			"message": "Parameter email wajib disertakan dengan format valid.",
		})
		return
	}

	slug := strings.ToLower(strings.TrimSpace(c.Query("tenant")))
	if slug == "" {
		slug = strings.ToLower(strings.TrimSpace(c.GetHeader("X-Tenant-Slug")))
	}
	if slug == "" {
		rawHost := strings.ToLower(strings.TrimSpace(c.GetHeader("X-Forwarded-Host")))
		if rawHost == "" {
			rawHost = strings.ToLower(strings.TrimSpace(c.Request.Host))
		}
		if idx := strings.IndexByte(rawHost, ':'); idx > 0 {
			rawHost = rawHost[:idx]
		}
		if parts := strings.Split(rawHost, "."); len(parts) >= 3 {
			slug = parts[0]
		}
	}

	parts := strings.Split(email, "@")
	domain := ""
	if len(parts) == 2 {
		domain = strings.ToLower(strings.TrimSpace(parts[1]))
	}

	// Without tenant context, do not perform global cross-tenant discovery (anti tenant-enumeration)
	if slug == "" || slug == "system" {
		c.JSON(http.StatusOK, gin.H{
			"ssoAvailable": false,
			"emailDomain":  domain,
		})
		return
	}

	ctx, cancel := context.WithTimeout(c.Request.Context(), 3*time.Second)
	defer cancel()

	resp, err := h.repo.DiscoverSsoByEmail(ctx, email, slug)
	if err != nil {
		logger.Error(c.Request.Context(), "Failed discovering SSO by email", zap.String("email", email), zap.String("tenant", slug), zap.Error(err))
		c.JSON(http.StatusInternalServerError, gin.H{
			"error":   "INTERNAL_ERROR",
			"message": "Gagal memeriksa ketersediaan SSO domain email.",
		})
		return
	}

	c.JSON(http.StatusOK, resp)
}

// isIPInCIDRList checks whether the client IP matches any allowed CIDRs (IPv4 and IPv6).
func isIPInCIDRList(clientIPStr string, cidrListStr string) bool {
	if strings.TrimSpace(cidrListStr) == "" {
		return true
	}
	return isIPInCIDRListStrict(clientIPStr, cidrListStr)
}

// Login handles POST /api/v1/auth/login (Cloudflare-style native credentials + Turnstile + MFA + JIT Sync).
func (h *Handler) Login(c *gin.Context) {
	var req LoginRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{
			"error":   "INVALID_PAYLOAD",
			"message": "Permintaan login tidak valid.",
		})
		return
	}

	req.Username = strings.TrimSpace(req.Username)
	req.TOTP = strings.TrimSpace(req.TOTP)
	req.TenantSlug = strings.ToLower(strings.TrimSpace(req.TenantSlug))
	plane := strings.ToUpper(strings.TrimSpace(req.Plane))
	if plane == "" {
		if req.TenantSlug != "" && req.TenantSlug != "system" {
			plane = "TENANT"
		} else {
			plane = "PLATFORM"
		}
	}

	if req.Username == "" || len(req.Username) > 254 || req.Password == "" || len(req.Password) > 256 {
		c.JSON(http.StatusBadRequest, gin.H{
			"error":   "INVALID_CREDENTIALS_FORMAT",
			"message": "Email/username dan kata sandi wajib diisi.",
		})
		return
	}
	if req.TOTP != "" && !validTOTPRegex.MatchString(req.TOTP) {
		c.JSON(http.StatusBadRequest, gin.H{
			"error":       "INVALID_MFA_CODE",
			"mfaRequired": true,
			"message":     "Kode autentikator harus berupa 6 digit angka.",
		})
		return
	}

	clientIP := resolveClientIP(c)

	// 1. Verify Cloudflare Turnstile token unconditionally when configured (fail-close; MFA step 2 uses /mfa/verify).
	secretToUse := h.cfg.TurnstileSecretKey
	if plane == "TENANT" && h.cfg.TurnstileTenantSecretKey != "" {
		secretToUse = h.cfg.TurnstileTenantSecretKey
	}

	if secretToUse != "" {
		if !h.verifyTurnstile(c.Request.Context(), secretToUse, req.TurnstileToken, clientIP) {
			c.JSON(http.StatusForbidden, gin.H{
				"error":   "TURNSTILE_FAILED",
				"message": "Verifikasi keamanan anti-bot Cloudflare gagal. Silakan muat ulang dan coba lagi.",
			})
			return
		}
	}

	// 2. Determine target realm & validate tenant workspace status
	targetRealm := config.PlatformRealm
	auditSlug := "system"
	var tenantCtx *TenantContextResponse

	if plane == "TENANT" {
		targetRealm = config.TenantSharedRealm
		if req.TenantSlug == "" || !validSlugRegex.MatchString(req.TenantSlug) {
			c.JSON(http.StatusBadRequest, gin.H{
				"error":   "MISSING_TENANT_SLUG",
				"message": "Subdomain workspace ISP wajib disertakan.",
			})
			return
		}
		var err error
		tenantCtx, err = h.repo.ResolveTenantContext(c.Request.Context(), req.TenantSlug)
		if err != nil {
			if errors.Is(err, ErrTenantNotFound) {
				c.JSON(http.StatusNotFound, gin.H{
					"error":   "TENANT_NOT_FOUND",
					"message": "Workspace organisasi tidak ditemukan.",
				})
				return
			}
			logger.Error(c.Request.Context(), "Failed resolving tenant during login", zap.String("slug", req.TenantSlug), zap.Error(err))
			c.JSON(http.StatusInternalServerError, gin.H{
				"error":   "INTERNAL_ERROR",
				"message": "Gagal memverifikasi status organisasi.",
			})
			return
		}
		effectiveTenantSlug := tenantCtx.Slug
		if tenantCtx.TargetSlug != "" {
			effectiveTenantSlug = tenantCtx.TargetSlug
		}
		auditSlug = effectiveTenantSlug

		statusUpper := strings.ToUpper(strings.TrimSpace(tenantCtx.Status))
		if statusUpper == "SUSPENDED" || statusUpper == "DELETED" || statusUpper == "PENDING_APPROVAL" {
			h.emitAudit(c.Request.Context(), auditSlug, req.Username, "", clientIP, "AUTH_LOGIN_BLOCKED_STATUS", map[string]any{
				"status": statusUpper,
				"plane":  plane,
			})
			c.JSON(http.StatusForbidden, gin.H{
				"error":   "ORGANIZATION_SUSPENDED",
				"message": "Workspace organisasi Anda sedang ditangguhkan atau menunggu persetujuan aktivasi.",
			})
			return
		}

		// Enforce IP Allowlist & Country Geofencing (Dual-Layer Defense-in-Depth)
		if !h.enforceTenantIPAndGeofence(c, tenantCtx, req.Username, "", "login_password", req.IsBreakGlass, nil) {
			return
		}

		// Enforce SSO & Break-Glass Emergency Access
		if tenantCtx.EnforceSSO {
			if !req.IsBreakGlass {
				c.JSON(http.StatusForbidden, gin.H{
					"error":           "SSO_ENFORCED",
					"message":         "Organisasi ini mewajibkan masuk menggunakan Single Sign-On (SSO).",
					"ssoProviderType": tenantCtx.SSOProviderType,
					"ssoDisplayName":  tenantCtx.SSODisplayName,
				})
				return
			}
			if !tenantCtx.AllowBreakGlass {
				c.JSON(http.StatusForbidden, gin.H{
					"error":   "BREAK_GLASS_NOT_ALLOWED",
					"message": "Akses darurat Break-Glass dinonaktifkan oleh kebijakan organisasi.",
				})
				return
			}
		}
	}

	// 3. Exchange credentials internally with Keycloak OIDC Token Endpoint (Direct Grant)
	kcTokens, kcErr, statusCode := h.exchangePasswordGrant(c.Request.Context(), targetRealm, req.Username, req.Password, req.TOTP)
	if kcErr != nil || kcTokens == nil {
		errDescLower := ""
		if kcErr != nil {
			errDescLower = strings.ToLower(kcErr.ErrorDescription + " " + kcErr.Error)
		}

		// Detect MFA / TOTP requirement from Keycloak Direct Grant
		if strings.Contains(errDescLower, "totp") || strings.Contains(errDescLower, "otp") {
			if req.TOTP == "" {
				c.JSON(http.StatusOK, LoginResponse{
					MFARequired: true,
					Message:     "Masukkan 6 digit kode autentikator MFA Anda.",
				})
				return
			}
			h.emitAudit(c.Request.Context(), auditSlug, req.Username, "", clientIP, "AUTH_MFA_FAILED", map[string]any{
				"plane": plane,
				"realm": targetRealm,
			})
			c.JSON(http.StatusUnauthorized, gin.H{
				"error":       "INVALID_MFA_CODE",
				"mfaRequired": true,
				"message":     "Kode autentikator 6 digit tidak valid atau telah kedaluwarsa.",
			})
			return
		}

		// Detect required action / account not set up (MFA Enrollment Required)
		if strings.Contains(errDescLower, "not fully set up") ||
			strings.Contains(errDescLower, "required action") ||
			strings.Contains(errDescLower, "configure_totp") ||
			strings.Contains(errDescLower, "action required") {
			h.emitAudit(c.Request.Context(), auditSlug, req.Username, "", clientIP, "AUTH_MFA_ENROLLMENT_REQUIRED", map[string]any{
				"plane": plane,
				"realm": targetRealm,
			})
			c.JSON(http.StatusForbidden, gin.H{
				"error":       "MFA_ENROLLMENT_REQUIRED",
				"mfaRequired": true,
				"message":     "Organisasi Anda mewajibkan autentikasi 2-faktor (MFA). Silakan daftarkan metode MFA Anda terlebih dahulu.",
				"action":      "CONFIGURE_TOTP",
			})
			return
		}

		if statusCode == http.StatusBadGateway || statusCode == http.StatusGatewayTimeout || statusCode == http.StatusServiceUnavailable {
			logger.Warn(c.Request.Context(), "Keycloak upstream returned gateway error during login",
				zap.Int("status", statusCode),
				zap.String("realm", targetRealm),
			)
			c.JSON(http.StatusBadGateway, gin.H{
				"error":   "UPSTREAM_UNAVAILABLE",
				"message": "Authentication service is temporarily unavailable. Please try again.",
			})
			return
		}

		h.emitAudit(c.Request.Context(), auditSlug, req.Username, "", clientIP, "AUTH_LOGIN_FAILED", map[string]any{
			"plane":      plane,
			"realm":      targetRealm,
			"httpStatus": statusCode,
		})
		c.JSON(http.StatusUnauthorized, gin.H{
			"error":   "INVALID_CREDENTIALS",
			"message": "Email/username atau kata sandi tidak valid.",
		})
		return
	}

	// 4. Parse & Verify Multi-Tenant Claim Isolation
	claims, parseErr := ParseJWTClaimsFromInternalToken(kcTokens.AccessToken)
	if parseErr != nil {
		logger.Error(c.Request.Context(), "Failed parsing Keycloak JWT payload", zap.Error(parseErr))
		c.JSON(http.StatusInternalServerError, gin.H{
			"error":   "TOKEN_PARSE_ERROR",
			"message": "Gagal memproses sesi autentikasi.",
		})
		return
	}

	roles := claims.ExtractRoles(h.cfg.KeycloakClientID)
	resolvedOrgID := strings.TrimSpace(claims.OrganizationID)
	if resolvedOrgID == "" {
		resolvedOrgID = strings.TrimSpace(claims.TenantID)
	}
	resolvedTenantSlug := strings.ToLower(strings.TrimSpace(claims.TenantSlug))

	if plane == "TENANT" && tenantCtx != nil {
		expectedSlug := tenantCtx.Slug
		if tenantCtx.TargetSlug != "" {
			expectedSlug = tenantCtx.TargetSlug
		}

		matchesClaim := (resolvedOrgID != "" && strings.EqualFold(resolvedOrgID, tenantCtx.ID)) ||
			(resolvedTenantSlug != "" && strings.EqualFold(resolvedTenantSlug, expectedSlug))

		if !matchesClaim {
			// Secondary database check in case a legacy user lacks Keycloak attribute
			belongsInDB, _ := h.repo.VerifyUserBelongsToOrg(c.Request.Context(), claims.Sub, claims.Email, tenantCtx.ID)
			if !belongsInDB || (resolvedOrgID != "" && !strings.EqualFold(resolvedOrgID, tenantCtx.ID)) {
				// Immediately revoke the newly created Keycloak session so no orphan session survives!
				h.revokeKeycloakSession(c.Request.Context(), targetRealm, kcTokens.RefreshToken)
				h.emitAudit(c.Request.Context(), expectedSlug, claims.Sub, joinRoles(roles), clientIP, "AUTH_CROSS_TENANT_BLOCKED", map[string]any{
					"attemptedTenantId":   tenantCtx.ID,
					"attemptedTenantSlug": expectedSlug,
					"tokenOrgId":          resolvedOrgID,
					"tokenTenantSlug":     resolvedTenantSlug,
				})
				c.JSON(http.StatusForbidden, gin.H{
					"error":   "TENANT_ACCESS_DENIED",
					"message": "Akun Anda tidak terdaftar pada workspace organisasi ini.",
				})
				return
			}
		}

		resolvedOrgID = tenantCtx.ID
		resolvedTenantSlug = expectedSlug

		if req.IsBreakGlass {
			hasAdminRole := false
			for _, r := range roles {
				cleanRole := strings.ToLower(strings.TrimPrefix(r, "ROLE_"))
				if cleanRole == "admin" || cleanRole == "super_admin" {
					hasAdminRole = true
					break
				}
			}
			if !hasAdminRole {
				h.revokeKeycloakSession(c.Request.Context(), targetRealm, kcTokens.RefreshToken)
				h.emitAudit(c.Request.Context(), auditSlug, claims.Sub, joinRoles(roles), clientIP, "SECURITY_BREAK_GLASS_UNAUTHORIZED", map[string]any{
					"severity":       "CRITICAL",
					"actorEmail":     claims.Email,
					"actorName":      claims.Name,
					"organizationId": resolvedOrgID,
					"roles":          roles,
					"userAgent":      c.Request.UserAgent(),
				})
				c.JSON(http.StatusForbidden, gin.H{
					"error":   "BREAK_GLASS_UNAUTHORIZED",
					"message": "Akses darurat Break-Glass hanya diizinkan untuk Admin Organisasi.",
				})
				return
			}
			h.emitAudit(c.Request.Context(), auditSlug, claims.Sub, joinRoles(roles), clientIP, "AUTH_BREAK_GLASS_CHALLENGE_ISSUED", map[string]any{
				"severity":   "WARNING",
				"actorEmail": claims.Email,
				"actorName":  claims.Name,
				"roles":      roles,
			})
		}
	} else {
		// Platform Control Plane (ftth-realm): SYSTEM operators must NOT be bound to any tenant organization_id
		resolvedOrgID = ""
		if resolvedTenantSlug == "" {
			resolvedTenantSlug = "system"
		}
	}

	// 5. Multi-Factor Authentication (MFA) Evaluation & Step-Up Gate
	var mfaRequired bool
	var availableMethods []string

	totpEnabled := false
	totpSecret := ""
	emailOtpEnabled := false
	if h.kcAdmin != nil && claims.Sub != "" {
		if kcTotp, secret, kcEmailOtp, err := h.kcAdmin.GetUserMFAConfig(c.Request.Context(), targetRealm, claims.Sub); err == nil {
			if kcTotp && secret != "" {
				totpEnabled = true
				totpSecret = secret
			}
			emailOtpEnabled = kcEmailOtp
		}
	}

	webauthnCreds, _ := h.repo.GetUserWebauthnCredentials(c.Request.Context(), claims.Sub)
	if len(filterVerifiableWebauthnCredentials(webauthnCreds)) > 0 {
		availableMethods = append(availableMethods, "webauthn")
	}

	if totpEnabled {
		availableMethods = append(availableMethods, "totp")
	}

	if emailOtpEnabled && claims.Email != "" {
		availableMethods = append(availableMethods, "email_otp")
	}

	hasBackupCodes, _ := h.repo.HasActiveBackupCodes(c.Request.Context(), claims.Sub)
	if hasBackupCodes {
		availableMethods = append(availableMethods, "backup_code")
	}

	// Safe Fallback Anti-Lockout: if organization/platform enforces MFA or break-glass login is active,
	// but user has 0 methods configured, allow email_otp as emergency verification method so staff are never locked out.
	if ((tenantCtx != nil && tenantCtx.MFARequired) || req.IsBreakGlass) && len(availableMethods) == 0 && claims.Email != "" {
		availableMethods = append(availableMethods, "email_otp")
	}

	if len(availableMethods) > 0 || (tenantCtx != nil && tenantCtx.MFARequired) || req.IsBreakGlass {
		mfaRequired = true
	}

	displayName := strings.TrimSpace(claims.Name)
	if displayName == "" {
		displayName = strings.TrimSpace(claims.PreferredUsername)
	}

	preAuthSession := &PreAuthSession{
		UserID:           claims.Sub,
		Username:         claims.PreferredUsername,
		Email:            claims.Email,
		Name:             displayName,
		Roles:            roles,
		OrganizationID:   resolvedOrgID,
		TenantSlug:       resolvedTenantSlug,
		TargetRealm:      targetRealm,
		Plane:            plane,
		RememberMe:       req.RememberMe,
		AccessToken:      kcTokens.AccessToken,
		RefreshToken:     kcTokens.RefreshToken,
		IDToken:          kcTokens.IDToken,
		ExpiresIn:        kcTokens.ExpiresIn,
		RefreshExpiresIn: kcTokens.RefreshExpiresIn,
		AvailableMethods: availableMethods,
		IsBreakGlass:     req.IsBreakGlass,
	}

	if mfaRequired {
		if req.TOTP != "" && totpSecret != "" {
			// Direct TOTP verification from credentials submission
			if !VerifyTOTPCode(totpSecret, req.TOTP, time.Now()) {
				h.revokeKeycloakSession(c.Request.Context(), targetRealm, kcTokens.RefreshToken)
				h.emitAudit(c.Request.Context(), auditSlug, req.Username, "", clientIP, "AUTH_MFA_FAILED", map[string]any{
					"plane":  plane,
					"realm":  targetRealm,
					"method": "totp",
				})
				c.JSON(http.StatusUnauthorized, gin.H{
					"error":       "INVALID_MFA_CODE",
					"mfaRequired": true,
					"message":     "Kode autentikator 6 digit tidak valid atau telah kedaluwarsa.",
				})
				return
			}
			if !h.checkAndMarkTOTPUsed(c.Request.Context(), claims.Sub, req.TOTP) {
				h.revokeKeycloakSession(c.Request.Context(), targetRealm, kcTokens.RefreshToken)
				h.emitAudit(c.Request.Context(), auditSlug, req.Username, "", clientIP, "AUTH_MFA_REPLAY_BLOCKED", map[string]any{
					"plane":  plane,
					"realm":  targetRealm,
					"method": "totp",
				})
				c.JSON(http.StatusUnauthorized, gin.H{
					"error":       "TOTP_REPLAY_DETECTED",
					"mfaRequired": true,
					"message":     "Kode autentikator ini sudah pernah digunakan. Tunggu kode berikutnya.",
				})
				return
			}
			h.completeLoginSession(c, preAuthSession, clientIP, "totp")
			return
		}

		// Step-Up Required: Store PreAuthSession in Redis (TTL 5 minutes)
		preAuthToken := generateSecureToken(32)
		if store := h.getSudoStore(); store != nil {
			if raw, err := json.Marshal(preAuthSession); err == nil {
				_ = store.Set(c.Request.Context(), "auth:pre-auth:"+preAuthToken, string(raw), 5*time.Minute)
			}
		}

		stepUpMessage := "Silakan verifikasi faktor kedua Anda untuk melanjutkan."
		if req.IsBreakGlass {
			stepUpMessage = "Akses darurat Break-Glass mewajibkan verifikasi faktor kedua Anda."
		}

		c.JSON(http.StatusOK, LoginResponse{
			MFARequired:      true,
			AvailableMethods: availableMethods,
			PreAuthToken:     preAuthToken,
			MaskedEmail:      maskEmail(claims.Email),
			Message:          stepUpMessage,
		})
		return
	}

	// No MFA required: complete login session directly
	h.completeLoginSession(c, preAuthSession, clientIP, "")
}

func (h *Handler) completeLoginSession(c *gin.Context, session *PreAuthSession, clientIP string, mfaMethodUsed string) {
	// R3 TOCTOU defense: re-verify tenant membership at single completion point (fail-closed via is_platform_root)
	platformRootID := h.repo.ResolvePlatformRootOrgID(c.Request.Context())
	if session.Plane == "TENANT" && session.OrganizationID != "" && (platformRootID == "" || session.OrganizationID != platformRootID) {
		isMember, err := h.repo.VerifyUserBelongsToOrg(c.Request.Context(), session.UserID, session.Email, session.OrganizationID)
		if err != nil || !isMember {
			h.revokeKeycloakSession(c.Request.Context(), session.TargetRealm, session.RefreshToken)
			h.clearSessionCookies(c)
			c.JSON(http.StatusForbidden, gin.H{
				"error":   "TENANT_ACCESS_DENIED",
				"message": "Keanggotaan Anda pada workspace ini telah dinonaktifkan atau dihapus.",
			})
			return
		}
	}

	// 1. Parameterized JIT User Sync & Device Session Fingerprinting to PostgreSQL ftth_gis
	sessionID := ""
	if claims, err := ParseJWTClaimsFromInternalToken(session.AccessToken); err == nil && claims != nil {
		if claims.Sid != "" {
			sessionID = claims.Sid
		} else if claims.SessionState != "" {
			sessionID = claims.SessionState
		}
	}
	if syncErr := h.repo.SyncUserJIT(c.Request.Context(), JITUserSyncInput{
		UserID:         session.UserID,
		Email:          session.Email,
		Username:       session.Username,
		FullName:       session.Name,
		OrganizationID: session.OrganizationID,
		Roles:          session.Roles,
		MFAUsed:        mfaMethodUsed != "",
		ClientIP:       clientIP,
		UserAgent:      c.Request.UserAgent(),
		SessionID:      sessionID,
	}); syncErr != nil {
		logger.Warn(c.Request.Context(), "Non-fatal JIT user sync warning", zap.String("userId", session.UserID), zap.Error(syncErr))
	}

	// 2. Set HttpOnly; Secure; SameSite=Strict refresh token & realm cookies
	// Fase 7.4: Break-Glass Emergency Sessions enforce an aggressive 60-minute (3600s) hard ceiling
	maxAge := 86400 // 24 hours default
	if session.IsBreakGlass {
		maxAge = breakGlassMaxAgeSeconds
	} else if session.RememberMe {
		maxAge = 2592000 // 30 days
	} else if session.RefreshExpiresIn > 0 {
		maxAge = session.RefreshExpiresIn
	}
	h.setSessionCookies(c, session.RefreshToken, session.TargetRealm, maxAge)
	h.setBreakGlassCookieAndState(c, session.UserID, sessionID, session.IsBreakGlass)
	h.issueNetworkBinding(c, session.UserID, sessionID, maxAge)
	if store := h.getSudoStore(); store != nil && strings.TrimSpace(session.UserID) != "" {
		freshKey := loginFreshRedisKey(session.UserID, sessionID)
		if session.IsBreakGlass {
			// Fase 7.11: Break-Glass sessions NEVER receive fresh-login grace window
			_ = store.Del(c.Request.Context(), freshKey, sudoRedisKey(session.UserID, sessionID))
		} else {
			_ = store.Set(c.Request.Context(), freshKey, "1", loginFreshGraceTTL)
		}
	}

	// 3. Async Audit Log to gateway-audit (:5009)
	auditSlug := session.TenantSlug
	if auditSlug == "" {
		if session.TargetRealm == config.PlatformRealm {
			auditSlug = "system"
		} else {
			auditSlug = "tenant"
		}
	}
	displayName := session.Name
	if displayName == "" {
		displayName = session.Username
	}

	h.emitAudit(c.Request.Context(), auditSlug, session.UserID, joinRoles(session.Roles), clientIP, "AUTH_LOGIN_SUCCESS", map[string]any{
		"plane":        session.Plane,
		"realm":        session.TargetRealm,
		"mfaUsed":      mfaMethodUsed != "",
		"mfaMethod":    mfaMethodUsed,
		"rememberMe":   session.RememberMe,
		"isBreakGlass": session.IsBreakGlass,
	})

	if session.IsBreakGlass {
		h.emitAudit(c.Request.Context(), auditSlug, session.UserID, joinRoles(session.Roles), clientIP, "SECURITY_BREAK_GLASS_LOGIN", map[string]any{
			"severity":       "CRITICAL",
			"plane":          session.Plane,
			"realm":          session.TargetRealm,
			"actorEmail":     session.Email,
			"actorName":      displayName,
			"organizationId": session.OrganizationID,
			"mfaUsed":        mfaMethodUsed != "",
			"mfaMethod":      mfaMethodUsed,
			"rememberMe":     session.RememberMe,
			"isBreakGlass":   true,
			"userAgent":      c.Request.UserAgent(),
		})
	}

	c.JSON(http.StatusOK, LoginResponse{
		AccessToken:      session.AccessToken,
		RefreshToken:     session.RefreshToken,
		IDToken:          session.IDToken,
		TokenType:        "Bearer",
		ExpiresIn:        session.ExpiresIn,
		RefreshExpiresIn: session.RefreshExpiresIn,
		SessionMaxAge:    maxAge,
		IsBreakGlass:     session.IsBreakGlass,
		Realm:            session.TargetRealm,
		User: &AuthenticatedUser{
			ID:             session.UserID,
			Username:       session.Username,
			Email:          session.Email,
			Name:           displayName,
			Roles:          session.Roles,
			OrganizationID: session.OrganizationID,
			TenantID:       session.OrganizationID,
			TenantSlug:     session.TenantSlug,
			Realm:          session.TargetRealm,
		},
	})
}

func hasAuthMethod(methods []string, target string) bool {
	for _, m := range methods {
		if strings.EqualFold(strings.TrimSpace(m), target) {
			return true
		}
	}
	return false
}

func (h *Handler) checkAndMarkTOTPUsed(ctx context.Context, userID, code string) bool {
	store := h.getSudoStore()
	if store == nil || strings.TrimSpace(userID) == "" || strings.TrimSpace(code) == "" {
		return true
	}
	replayKey := "auth:totp-used:" + strings.TrimSpace(userID) + ":" + strings.TrimSpace(code)
	fresh, err := store.SetNX(ctx, replayKey, "1", 90*time.Second)
	if err == nil && !fresh {
		return false
	}
	return true
}

func (h *Handler) recordPreAuthMfaFailure(ctx context.Context, store sudoCacheStore, preAuthToken string, session *PreAuthSession, clientIP, method string) bool {
	if store == nil {
		return false
	}
	failKey := "auth:pre-auth-fail:" + preAuthToken
	fails, err := store.Incr(ctx, failKey)
	if err == nil && fails == 1 {
		_ = store.Expire(ctx, failKey, 5*time.Minute)
	}
	if err == nil && fails >= preAuthMfaMaxFailures {
		_ = store.Del(ctx,
			"auth:pre-auth:"+preAuthToken,
			"auth:email-otp:"+preAuthToken,
			"auth:webauthn-challenge:"+preAuthToken,
			failKey,
		)
		if session != nil {
			h.revokeKeycloakSession(ctx, session.TargetRealm, session.RefreshToken)
			h.emitAudit(ctx, session.TenantSlug, session.UserID, joinRoles(session.Roles), clientIP, "AUTH_MFA_LOCKED_OUT", map[string]any{
				"plane":    session.Plane,
				"realm":    session.TargetRealm,
				"method":   method,
				"attempts": fails,
			})
		}
		return true
	}
	return false
}

// SendMfaEmailOTP handles POST /api/v1/auth/mfa/email/send
func (h *Handler) SendMfaEmailOTP(c *gin.Context) {
	var req MfaEmailSendRequest
	if err := c.ShouldBindJSON(&req); err != nil || strings.TrimSpace(req.PreAuthToken) == "" {
		c.JSON(http.StatusBadRequest, gin.H{
			"error":   "INVALID_PAYLOAD",
			"message": "Token pra-autentikasi wajib disertakan.",
		})
		return
	}

	store := h.getSudoStore()
	if store == nil {
		c.JSON(http.StatusServiceUnavailable, gin.H{
			"error":   "CACHE_UNAVAILABLE",
			"message": "Layanan verifikasi sedang tidak tersedia sementara.",
		})
		return
	}

	ctx := c.Request.Context()
	preAuthKey := "auth:pre-auth:" + req.PreAuthToken
	rawSession, err := store.Get(ctx, preAuthKey)
	if err != nil || rawSession == "" {
		c.JSON(http.StatusUnauthorized, gin.H{
			"error":   "SESSION_EXPIRED",
			"message": "Sesi verifikasi Anda telah kedaluwarsa. Silakan login kembali.",
		})
		return
	}

	var session PreAuthSession
	if err := json.Unmarshal([]byte(rawSession), &session); err != nil || session.Email == "" {
		c.JSON(http.StatusInternalServerError, gin.H{
			"error":   "SESSION_INVALID",
			"message": "Data sesi pra-autentikasi tidak valid.",
		})
		return
	}

	// Enforce server-side authorized MFA methods (prevent downgrade to email_otp when disabled)
	if !hasAuthMethod(session.AvailableMethods, "email_otp") {
		c.JSON(http.StatusForbidden, gin.H{
			"error":   "MFA_METHOD_NOT_ALLOWED",
			"message": "Metode verifikasi Email OTP tidak diaktifkan pada sesi autentikasi ini.",
		})
		return
	}

	// Rate limiting: Max 3 sends per 10 minutes per email
	rateKey := "auth:email-otp-rate:" + strings.ToLower(session.Email)
	count, _ := store.Incr(ctx, rateKey)
	if count == 1 {
		_ = store.Expire(ctx, rateKey, 10*time.Minute)
	}
	if count > 3 {
		c.JSON(http.StatusTooManyRequests, gin.H{
			"error":   "TOO_MANY_REQUESTS",
			"message": "Terlalu banyak permintaan kode verifikasi. Harap tunggu beberapa saat.",
		})
		return
	}

	otpCode := generateSecureNumericOTP(6)
	otpKey := "auth:email-otp:" + req.PreAuthToken
	_ = store.Set(ctx, otpKey, otpCode, 5*time.Minute)

	clientIP := resolveClientIP(c)
	go func() {
		bgCtx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
		defer cancel()
		if h.notifClient != nil {
			_ = h.notifClient.DispatchMfaOtpEmail(bgCtx, session.Email, session.Name, otpCode, "5 menit", clientIP, "id")
		}
	}()

	c.JSON(http.StatusOK, gin.H{
		"success":     true,
		"message":     "Kode verifikasi 6 digit telah dikirim ke email " + maskEmail(session.Email),
		"maskedEmail": maskEmail(session.Email),
		"expiresIn":   300,
	})
}

// VerifyMfaEmailOTP handles POST /api/v1/auth/mfa/email/verify
func (h *Handler) VerifyMfaEmailOTP(c *gin.Context) {
	var req MfaEmailVerifyRequest
	if err := c.ShouldBindJSON(&req); err != nil || strings.TrimSpace(req.PreAuthToken) == "" || strings.TrimSpace(req.Code) == "" {
		c.JSON(http.StatusBadRequest, gin.H{
			"error":   "INVALID_PAYLOAD",
			"message": "Token pra-autentikasi dan kode OTP 6 digit wajib diisi.",
		})
		return
	}

	store := h.getSudoStore()
	if store == nil {
		c.JSON(http.StatusServiceUnavailable, gin.H{
			"error":   "CACHE_UNAVAILABLE",
			"message": "Layanan verifikasi sedang tidak tersedia sementara.",
		})
		return
	}

	ctx := c.Request.Context()
	preAuthKey := "auth:pre-auth:" + req.PreAuthToken
	rawSession, err := store.Get(ctx, preAuthKey)
	if err != nil || rawSession == "" {
		c.JSON(http.StatusUnauthorized, gin.H{
			"error":   "SESSION_EXPIRED",
			"message": "Sesi verifikasi Anda telah kedaluwarsa. Silakan login kembali.",
		})
		return
	}

	var session PreAuthSession
	if err := json.Unmarshal([]byte(rawSession), &session); err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{
			"error":   "SESSION_INVALID",
			"message": "Data sesi pra-autentikasi tidak valid.",
		})
		return
	}

	if !hasAuthMethod(session.AvailableMethods, "email_otp") {
		c.JSON(http.StatusForbidden, gin.H{
			"error":   "MFA_METHOD_NOT_ALLOWED",
			"message": "Metode verifikasi Email OTP tidak diaktifkan pada sesi autentikasi ini.",
		})
		return
	}

	clientIP := resolveClientIP(c)
	otpKey := "auth:email-otp:" + req.PreAuthToken
	storedCode, err := store.Get(ctx, otpKey)
	submitted := strings.TrimSpace(req.Code)
	if err != nil || storedCode == "" || len(submitted) != len(storedCode) || subtle.ConstantTimeCompare([]byte(submitted), []byte(storedCode)) != 1 {
		h.emitAudit(ctx, session.TenantSlug, session.UserID, joinRoles(session.Roles), clientIP, "AUTH_MFA_FAILED", map[string]any{
			"method": "email_otp",
		})
		if h.recordPreAuthMfaFailure(ctx, store, req.PreAuthToken, &session, clientIP, "email_otp") {
			c.JSON(http.StatusTooManyRequests, gin.H{
				"error":   "MFA_MAX_ATTEMPTS_EXCEEDED",
				"message": "Terlalu banyak percobaan verifikasi gagal. Sesi dibatalkan, silakan login kembali.",
			})
			return
		}
		c.JSON(http.StatusUnauthorized, gin.H{
			"error":   "INVALID_CODE",
			"message": "Kode verifikasi email salah atau telah kedaluwarsa.",
		})
		return
	}

	// Atomically burn OTP and pre-auth token to prevent replay (R4 single-use defense)
	_ = store.Del(ctx, otpKey, "auth:pre-auth-fail:"+req.PreAuthToken)
	burned, burnErr := store.GetDel(ctx, preAuthKey)
	if burnErr != nil || burned == "" {
		c.JSON(http.StatusUnauthorized, gin.H{
			"error":   "SESSION_ALREADY_USED",
			"message": "Sesi verifikasi telah digunakan.",
		})
		return
	}

	h.completeLoginSession(c, &session, clientIP, "email_otp")
}

// GetWebauthnLoginChallenge handles POST /api/v1/auth/webauthn/login/challenge
func (h *Handler) GetWebauthnLoginChallenge(c *gin.Context) {
	var req WebauthnLoginChallengeRequest
	if err := c.ShouldBindJSON(&req); err != nil || strings.TrimSpace(req.PreAuthToken) == "" {
		c.JSON(http.StatusBadRequest, gin.H{
			"error":   "INVALID_PAYLOAD",
			"message": "Token pra-autentikasi wajib disertakan.",
		})
		return
	}

	store := h.getSudoStore()
	if store == nil {
		c.JSON(http.StatusServiceUnavailable, gin.H{
			"error":   "CACHE_UNAVAILABLE",
			"message": "Layanan autentikasi sedang tidak tersedia.",
		})
		return
	}

	ctx := c.Request.Context()
	preAuthKey := "auth:pre-auth:" + req.PreAuthToken
	rawSession, err := store.Get(ctx, preAuthKey)
	if err != nil || rawSession == "" {
		c.JSON(http.StatusUnauthorized, gin.H{
			"error":   "SESSION_EXPIRED",
			"message": "Sesi verifikasi Anda telah kedaluwarsa. Silakan login kembali.",
		})
		return
	}

	var session PreAuthSession
	_ = json.Unmarshal([]byte(rawSession), &session)

	// Fetch verifiable registered passkeys (with stored SPKI PublicKeyPEM) for user
	creds, _ := h.repo.GetUserWebauthnCredentials(ctx, session.UserID)
	creds = filterVerifiableWebauthnCredentials(creds)
	type allowCred struct {
		Type string `json:"type"`
		ID   string `json:"id"`
	}
	var allowCredentials []allowCred
	for _, cr := range creds {
		allowCredentials = append(allowCredentials, allowCred{
			Type: "public-key",
			ID:   cr.CredentialID,
		})
	}

	challengeBytes := make([]byte, 32)
	_, _ = rand.Read(challengeBytes)
	challengeStr := base64.RawURLEncoding.EncodeToString(challengeBytes)

	challengeKey := "auth:webauthn-challenge:" + req.PreAuthToken
	_ = store.Set(ctx, challengeKey, challengeStr, 2*time.Minute)

	rpId := resolveExpectedWebauthnRpID(c)

	c.JSON(http.StatusOK, gin.H{
		"challenge":        challengeStr,
		"rpId":             rpId,
		"allowCredentials": allowCredentials,
		"timeout":          60000,
		"userVerification": "preferred",
	})
}

// VerifyWebauthnLogin handles POST /api/v1/auth/webauthn/login/verify
func (h *Handler) VerifyWebauthnLogin(c *gin.Context) {
	var req WebauthnLoginVerifyRequest
	if err := c.ShouldBindJSON(&req); err != nil || strings.TrimSpace(req.PreAuthToken) == "" || strings.TrimSpace(req.CredentialID) == "" {
		c.JSON(http.StatusBadRequest, gin.H{
			"error":   "INVALID_PAYLOAD",
			"message": "Payload verifikasi WebAuthn tidak lengkap.",
		})
		return
	}

	store := h.getSudoStore()
	if store == nil {
		c.JSON(http.StatusServiceUnavailable, gin.H{
			"error":   "CACHE_UNAVAILABLE",
			"message": "Layanan verifikasi sedang tidak tersedia.",
		})
		return
	}

	ctx := c.Request.Context()
	preAuthKey := "auth:pre-auth:" + req.PreAuthToken
	rawSession, err := store.Get(ctx, preAuthKey)
	if err != nil || rawSession == "" {
		c.JSON(http.StatusUnauthorized, gin.H{
			"error":   "SESSION_EXPIRED",
			"message": "Sesi verifikasi Anda telah kedaluwarsa. Silakan login kembali.",
		})
		return
	}

	var session PreAuthSession
	_ = json.Unmarshal([]byte(rawSession), &session)

	challengeKey := "auth:webauthn-challenge:" + req.PreAuthToken
	expectedChallenge, err := store.GetDel(ctx, challengeKey)
	if err != nil || expectedChallenge == "" {
		c.JSON(http.StatusUnauthorized, gin.H{
			"error":   "CHALLENGE_EXPIRED",
			"message": "Challenge biometrik telah kedaluwarsa. Silakan coba lagi.",
		})
		return
	}

	// Lookup stored credential in DB
	creds, _ := h.repo.GetUserWebauthnCredentials(ctx, session.UserID)
	var matchedCred *WebauthnCredentialModel
	for _, cr := range creds {
		if cr.CredentialID == req.CredentialID {
			matchedCred = &cr
			break
		}
	}

	clientIP := resolveClientIP(c)
	if matchedCred == nil {
		if h.recordPreAuthMfaFailure(ctx, store, req.PreAuthToken, &session, clientIP, "webauthn") {
			c.JSON(http.StatusTooManyRequests, gin.H{
				"error":   "MFA_MAX_ATTEMPTS_EXCEEDED",
				"message": "Terlalu banyak percobaan verifikasi gagal. Sesi dibatalkan, silakan login kembali.",
			})
			return
		}
		c.JSON(http.StatusUnauthorized, gin.H{"error": "CREDENTIAL_NOT_FOUND", "message": "Kredensial biometrik tidak terdaftar pada akun ini."})
		return
	}

	counter, httpStatus, errCode, errMsg := verifyWebauthnAssertionCrypto(
		expectedChallenge,
		resolveExpectedWebauthnRpID(c),
		req.ClientDataJSON,
		req.AuthenticatorData,
		req.Signature,
		matchedCred.PublicKeyPEM,
		matchedCred.SignCounter,
	)
	if errCode != "" {
		h.emitAudit(ctx, session.TenantSlug, session.UserID, joinRoles(session.Roles), clientIP, "AUTH_MFA_FAILED", map[string]any{
			"plane":  session.Plane,
			"realm":  session.TargetRealm,
			"method": "webauthn",
			"reason": errCode,
		})
		if errCode != "PASSKEY_REREGISTRATION_REQUIRED" && h.recordPreAuthMfaFailure(ctx, store, req.PreAuthToken, &session, clientIP, "webauthn") {
			c.JSON(http.StatusTooManyRequests, gin.H{
				"error":   "MFA_MAX_ATTEMPTS_EXCEEDED",
				"message": "Terlalu banyak percobaan verifikasi gagal. Sesi dibatalkan, silakan login kembali.",
			})
			return
		}
		c.JSON(httpStatus, gin.H{"error": errCode, "message": errMsg})
		return
	}

	// Atomically burn pre-auth token (R4 single-use defense)
	_ = store.Del(ctx, "auth:pre-auth-fail:"+req.PreAuthToken)
	burned, burnErr := store.GetDel(ctx, preAuthKey)
	if burnErr != nil || burned == "" {
		c.JSON(http.StatusUnauthorized, gin.H{
			"error":   "SESSION_ALREADY_USED",
			"message": "Sesi verifikasi telah digunakan.",
		})
		return
	}

	// Update counter
	_ = h.repo.UpdateWebauthnSignCounter(ctx, matchedCred.CredentialID, counter)

	h.completeLoginSession(c, &session, clientIP, "webauthn")
}

// GetDiscoverableWebauthnChallenge handles POST /api/v1/auth/webauthn/discoverable/challenge
// Issues a single-use cryptographic challenge for 0-click passwordless passkey or Conditional UI autofill login.
func (h *Handler) GetDiscoverableWebauthnChallenge(c *gin.Context) {
	var req WebauthnDiscoverableChallengeRequest
	if c.Request.ContentLength > 0 {
		_ = c.ShouldBindJSON(&req)
	}

	type allowCred struct {
		Type string `json:"type"`
		ID   string `json:"id"`
	}
	// Always return empty allowCredentials for unauthenticated discoverable passkey challenges
	// to prevent cross-tenant/account credentialId enumeration (W3C WebAuthn resident key standard).
	allowCredentials := make([]allowCred, 0)

	challengeID := generateSecureToken(24)
	challengeBytes := make([]byte, 32)
	_, _ = rand.Read(challengeBytes)
	challengeStr := base64.RawURLEncoding.EncodeToString(challengeBytes)

	challengeKey := "auth:webauthn-disc-challenge:" + challengeID
	if store := h.getSudoStore(); store != nil {
		_ = store.Set(c.Request.Context(), challengeKey, challengeStr, 2*time.Minute)
	} else {
		h.discChallenges.Store(challengeKey, challengeStr)
	}

	rpId := resolveExpectedWebauthnRpID(c)

	c.JSON(http.StatusOK, gin.H{
		"challengeId":      challengeID,
		"challenge":        challengeStr,
		"rpId":             rpId,
		"allowCredentials": allowCredentials,
		"timeout":          60000,
		"userVerification": "preferred",
	})
}

// VerifyDiscoverableWebauthnLogin handles POST /api/v1/auth/webauthn/discoverable/verify
// Validates a passwordless or Conditional UI WebAuthn assertion and issues a full OIDC session.
func (h *Handler) VerifyDiscoverableWebauthnLogin(c *gin.Context) {
	var req WebauthnDiscoverableVerifyRequest
	if err := c.ShouldBindJSON(&req); err != nil ||
		strings.TrimSpace(req.ChallengeID) == "" ||
		strings.TrimSpace(req.CredentialID) == "" ||
		strings.TrimSpace(req.ClientDataJSON) == "" ||
		strings.TrimSpace(req.AuthenticatorData) == "" ||
		strings.TrimSpace(req.Signature) == "" {
		c.JSON(http.StatusBadRequest, gin.H{
			"error":   "INVALID_PAYLOAD",
			"message": "Payload verifikasi Passkey tidak lengkap.",
		})
		return
	}

	ctx := c.Request.Context()
	challengeKey := "auth:webauthn-disc-challenge:" + strings.TrimSpace(req.ChallengeID)
	var expectedChallenge string
	if store := h.getSudoStore(); store != nil {
		if val, err := store.GetDel(ctx, challengeKey); err == nil {
			expectedChallenge = val
		}
	} else {
		if val, ok := h.discChallenges.LoadAndDelete(challengeKey); ok {
			expectedChallenge, _ = val.(string)
		}
	}

	if expectedChallenge == "" {
		c.JSON(http.StatusUnauthorized, gin.H{
			"error":   "CHALLENGE_EXPIRED",
			"message": "Sesi challenge Passkey telah kedaluwarsa. Silakan coba lagi.",
		})
		return
	}

	// 1. Lookup credential and owning user in PostgreSQL
	owner, err := h.repo.GetWebauthnCredentialByCredentialID(ctx, strings.TrimSpace(req.CredentialID))
	if err != nil || owner == nil || owner.UserID == "" {
		c.JSON(http.StatusUnauthorized, gin.H{
			"error":   "PASSKEY_NOT_RECOGNIZED",
			"message": "Passkey ini tidak terdaftar atau telah dihapus dari sistem.",
		})
		return
	}

	// Optional userHandle consistency check when provided by resident key
	if cleanHandle := strings.TrimSpace(req.UserHandle); cleanHandle != "" {
		if handleBytes, decErr := base64.RawURLEncoding.DecodeString(cleanHandle); decErr == nil && len(handleBytes) > 0 {
			decodedHandle := strings.TrimSpace(string(handleBytes))
			if len(decodedHandle) == 36 && strings.Count(decodedHandle, "-") == 4 && !strings.EqualFold(decodedHandle, owner.UserID) {
				c.JSON(http.StatusUnauthorized, gin.H{
					"error":   "PASSKEY_USER_MISMATCH",
					"message": "Identitas pengguna pada Passkey tidak cocok.",
				})
				return
			}
		}
	}

	// 2. Strict fail-close cryptographic assertion verification (origin, rpIdHash, UP bit, SPKI PEM, signature, monotonic counter)
	counter, httpStatus, errCode, errMsg := verifyWebauthnAssertionCrypto(
		expectedChallenge,
		resolveExpectedWebauthnRpID(c),
		req.ClientDataJSON,
		req.AuthenticatorData,
		req.Signature,
		owner.PublicKeyPEM,
		owner.SignCounter,
	)
	if errCode != "" {
		c.JSON(httpStatus, gin.H{"error": errCode, "message": errMsg})
		return
	}

	// 5. Check user account status
	userStatusUpper := strings.ToUpper(strings.TrimSpace(owner.UserStatus))
	if userStatusUpper == "SUSPENDED" || userStatusUpper == "DELETED" || userStatusUpper == "PENDING_ACTIVATION" {
		c.JSON(http.StatusForbidden, gin.H{
			"error":   "ACCOUNT_SUSPENDED",
			"message": "Akun Anda sedang ditangguhkan atau belum diaktifkan.",
		})
		return
	}

	// 6. Validate plane & multi-tenant isolation
	clientIP := resolveClientIP(c)
	req.TenantSlug = strings.ToLower(strings.TrimSpace(req.TenantSlug))
	plane := strings.ToUpper(strings.TrimSpace(req.Plane))
	if plane == "" {
		if req.TenantSlug != "" && req.TenantSlug != "system" {
			plane = "TENANT"
		} else {
			plane = "PLATFORM"
		}
	}

	targetRealm := config.PlatformRealm
	auditSlug := "system"
	resolvedOrgID := ""
	resolvedTenantSlug := "system"
	var tenantCtx *TenantContextResponse

	if plane == "TENANT" {
		targetRealm = config.TenantSharedRealm
		if req.TenantSlug == "" || !validSlugRegex.MatchString(req.TenantSlug) {
			c.JSON(http.StatusBadRequest, gin.H{
				"error":   "MISSING_TENANT_SLUG",
				"message": "Subdomain workspace ISP wajib disertakan.",
			})
			return
		}
		tenantCtx, err = h.repo.ResolveTenantContext(ctx, req.TenantSlug)
		if err != nil {
			if errors.Is(err, ErrTenantNotFound) {
				c.JSON(http.StatusNotFound, gin.H{
					"error":   "TENANT_NOT_FOUND",
					"message": "Workspace organisasi tidak ditemukan.",
				})
				return
			}
			c.JSON(http.StatusInternalServerError, gin.H{
				"error":   "INTERNAL_ERROR",
				"message": "Gagal memverifikasi status organisasi.",
			})
			return
		}
		effectiveTenantSlug := tenantCtx.Slug
		if tenantCtx.TargetSlug != "" {
			effectiveTenantSlug = tenantCtx.TargetSlug
		}
		auditSlug = effectiveTenantSlug
		resolvedOrgID = tenantCtx.ID
		resolvedTenantSlug = effectiveTenantSlug

		statusUpper := strings.ToUpper(strings.TrimSpace(tenantCtx.Status))
		if statusUpper == "SUSPENDED" || statusUpper == "DELETED" || statusUpper == "PENDING_APPROVAL" {
			h.emitAudit(ctx, auditSlug, owner.UserID, owner.RoleName, clientIP, "AUTH_LOGIN_BLOCKED_STATUS", map[string]any{
				"status": statusUpper,
				"plane":  plane,
				"method": "webauthn_passwordless",
			})
			c.JSON(http.StatusForbidden, gin.H{
				"error":   "ORGANIZATION_SUSPENDED",
				"message": "Workspace organisasi Anda sedang ditangguhkan atau menunggu persetujuan aktivasi.",
			})
			return
		}

		if !h.enforceTenantIPAndGeofence(c, tenantCtx, owner.UserID, owner.RoleName, "webauthn_passwordless", req.IsBreakGlass, nil) {
			return
		}

		if tenantCtx.EnforceSSO {
			if !req.IsBreakGlass {
				c.JSON(http.StatusForbidden, gin.H{
					"error":           "SSO_ENFORCED",
					"message":         "Organisasi ini mewajibkan masuk menggunakan Single Sign-On (SSO).",
					"ssoProviderType": tenantCtx.SSOProviderType,
					"ssoDisplayName":  tenantCtx.SSODisplayName,
				})
				return
			}
			if !tenantCtx.AllowBreakGlass {
				c.JSON(http.StatusForbidden, gin.H{
					"error":   "BREAK_GLASS_NOT_ALLOWED",
					"message": "Akses darurat Break-Glass dinonaktifkan oleh kebijakan organisasi.",
				})
				return
			}
		}

		belongs, bErr := h.repo.VerifyUserBelongsToOrg(ctx, owner.UserID, owner.Email, tenantCtx.ID)
		if bErr != nil || !belongs {
			h.emitAudit(ctx, auditSlug, owner.UserID, owner.RoleName, clientIP, "AUTH_CROSS_TENANT_BLOCKED", map[string]any{
				"attemptedTenantId":   tenantCtx.ID,
				"attemptedTenantSlug": effectiveTenantSlug,
				"method":              "webauthn_passwordless",
			})
			c.JSON(http.StatusForbidden, gin.H{
				"error":   "TENANT_ACCESS_DENIED",
				"message": "Akun Passkey Anda tidak terdaftar pada workspace organisasi ini.",
			})
			return
		}
	} else {
		// Platform Control Plane (ftth-realm): enforce Scope Air-Gap (must be SYSTEM scope operator)
		if strings.EqualFold(owner.RoleScope, "TENANT") && owner.OrganizationID != "" {
			h.emitAudit(ctx, "system", owner.UserID, owner.RoleName, clientIP, "AUTH_CROSS_TENANT_BLOCKED", map[string]any{
				"attemptedPlane": "PLATFORM",
				"userRoleScope":  owner.RoleScope,
				"method":         "webauthn_passwordless",
			})
			c.JSON(http.StatusForbidden, gin.H{
				"error":   "TENANT_ACCESS_DENIED",
				"message": "Passkey ini terdaftar untuk akun workspace Tenant, bukan Control Plane Platform.",
			})
			return
		}
	}

	// 7. Update FIDO2 sign counter
	_ = h.repo.UpdateWebauthnSignCounter(ctx, owner.CredentialID, counter)

	// 8. Mint genuine Keycloak OIDC session via internal Passkey broker client
	kcTokens, kcErr, statusCode := h.exchangePasskeyGrant(ctx, targetRealm, owner.Username, owner.Email)
	if kcErr != nil || kcTokens == nil {
		if statusCode == http.StatusBadGateway || statusCode == http.StatusGatewayTimeout || statusCode == http.StatusServiceUnavailable {
			c.JSON(http.StatusBadGateway, gin.H{
				"error":   "UPSTREAM_UNAVAILABLE",
				"message": "Layanan autentikasi sedang tidak tersedia sementara. Silakan coba lagi.",
			})
			return
		}
		logger.Warn(ctx, "Failed exchanging passkey grant in Keycloak",
			zap.String("realm", targetRealm),
			zap.String("userId", owner.UserID),
			zap.String("username", owner.Username),
			zap.Int("status", statusCode))
		c.JSON(http.StatusUnauthorized, gin.H{
			"error":   "PASSKEY_AUTH_FAILED",
			"message": "Gagal menerbitkan sesi autentikasi Passkey.",
		})
		return
	}

	claims, parseErr := ParseJWTClaimsFromInternalToken(kcTokens.AccessToken)
	if parseErr != nil {
		c.JSON(http.StatusInternalServerError, gin.H{
			"error":   "TOKEN_PARSE_ERROR",
			"message": "Gagal memproses sesi autentikasi Passkey.",
		})
		return
	}

	roles := claims.ExtractRoles(h.cfg.KeycloakClientID)
	if len(roles) == 0 && owner.RoleName != "" {
		roles = []string{owner.RoleName}
	}

	if plane == "TENANT" && req.IsBreakGlass {
		hasAdminRole := false
		for _, r := range roles {
			cleanRole := strings.ToLower(strings.TrimPrefix(r, "ROLE_"))
			if cleanRole == "admin" || cleanRole == "super_admin" {
				hasAdminRole = true
				break
			}
		}
		if !hasAdminRole {
			h.revokeKeycloakSession(ctx, targetRealm, kcTokens.RefreshToken)
			h.emitAudit(ctx, auditSlug, claims.Sub, joinRoles(roles), clientIP, "SECURITY_BREAK_GLASS_UNAUTHORIZED", map[string]any{
				"severity":       "CRITICAL",
				"actorEmail":     claims.Email,
				"actorName":      claims.Name,
				"organizationId": resolvedOrgID,
				"roles":          roles,
				"method":         "webauthn_passwordless",
				"userAgent":      c.Request.UserAgent(),
			})
			c.JSON(http.StatusForbidden, gin.H{
				"error":   "BREAK_GLASS_UNAUTHORIZED",
				"message": "Akses darurat Break-Glass hanya diizinkan untuk Admin Organisasi.",
			})
			return
		}
	}

	displayName := strings.TrimSpace(claims.Name)
	if displayName == "" {
		displayName = strings.TrimSpace(owner.FullName)
	}
	if displayName == "" {
		displayName = strings.TrimSpace(claims.PreferredUsername)
	}

	session := &PreAuthSession{
		UserID:           claims.Sub,
		Username:         claims.PreferredUsername,
		Email:            claims.Email,
		Name:             displayName,
		Roles:            roles,
		OrganizationID:   resolvedOrgID,
		TenantSlug:       resolvedTenantSlug,
		TargetRealm:      targetRealm,
		Plane:            plane,
		RememberMe:       req.RememberMe,
		AccessToken:      kcTokens.AccessToken,
		RefreshToken:     kcTokens.RefreshToken,
		IDToken:          kcTokens.IDToken,
		ExpiresIn:        kcTokens.ExpiresIn,
		RefreshExpiresIn: kcTokens.RefreshExpiresIn,
		IsBreakGlass:     req.IsBreakGlass,
	}

	h.emitAudit(ctx, auditSlug, session.UserID, joinRoles(session.Roles), clientIP, "AUTH_PASSKEY_PASSWORDLESS_LOGIN", map[string]any{
		"plane":        plane,
		"realm":        targetRealm,
		"deviceName":   owner.DeviceName,
		"credentialId": owner.CredentialID,
		"isBreakGlass": req.IsBreakGlass,
	})

	h.completeLoginSession(c, session, clientIP, "webauthn_passwordless")
}

func generateSecureNumericOTP(length int) string {
	b := make([]byte, length)
	_, _ = rand.Read(b)
	for i := range b {
		b[i] = '0' + (b[i] % 10)
	}
	return string(b)
}

func generateSecureToken(byteLen int) string {
	b := make([]byte, byteLen)
	_, _ = rand.Read(b)
	return hex.EncodeToString(b)
}

// VerifyMFA handles POST /api/v1/auth/mfa/verify.
// If preAuthToken is provided, it validates the TOTP or emergency backup code against the pre-authenticated user session.
// Otherwise, it falls back to credentials Login for backwards compatibility.
func (h *Handler) VerifyMFA(c *gin.Context) {
	var req MfaTotpVerifyRequest
	if err := c.ShouldBindBodyWithJSON(&req); err == nil && strings.TrimSpace(req.PreAuthToken) != "" {
		code := strings.TrimSpace(req.Code)
		isBackupCode := strings.EqualFold(strings.TrimSpace(req.Method), "backup_code")

		if isBackupCode {
			cleanCode := strings.ReplaceAll(code, " ", "")
			if cleanCode == "" || len(cleanCode) < 8 {
				c.JSON(http.StatusBadRequest, gin.H{
					"error":   "INVALID_CODE",
					"message": "Kode pemulihan darurat minimal 8 karakter alfanumerik.",
				})
				return
			}
		} else {
			if code == "" || len(code) != 6 {
				c.JSON(http.StatusBadRequest, gin.H{
					"error":   "INVALID_CODE",
					"message": "Kode autentikator 6 digit wajib diisi.",
				})
				return
			}
		}

		store := h.getSudoStore()
		if store == nil {
			c.JSON(http.StatusServiceUnavailable, gin.H{
				"error":   "CACHE_UNAVAILABLE",
				"message": "Layanan verifikasi sedang tidak tersedia sementara.",
			})
			return
		}

		ctx := c.Request.Context()
		preAuthKey := "auth:pre-auth:" + req.PreAuthToken
		rawSession, err := store.Get(ctx, preAuthKey)
		if err != nil || rawSession == "" {
			c.JSON(http.StatusUnauthorized, gin.H{
				"error":   "SESSION_EXPIRED",
				"message": "Sesi verifikasi Anda telah kedaluwarsa. Silakan login kembali.",
			})
			return
		}

		var session PreAuthSession
		if err := json.Unmarshal([]byte(rawSession), &session); err != nil {
			c.JSON(http.StatusInternalServerError, gin.H{
				"error":   "SESSION_INVALID",
				"message": "Data sesi pra-autentikasi tidak valid.",
			})
			return
		}

		clientIP := resolveClientIP(c)

		if isBackupCode {
			if len(session.AvailableMethods) > 0 && !hasAuthMethod(session.AvailableMethods, "backup_code") {
				c.JSON(http.StatusForbidden, gin.H{
					"error":   "MFA_METHOD_NOT_ALLOWED",
					"message": "Metode kode pemulihan darurat tidak diaktifkan pada sesi autentikasi ini.",
				})
				return
			}
			valid, err := h.repo.VerifyAndBurnBackupCode(ctx, session.UserID, code, clientIP)
			if err != nil || !valid {
				h.emitAudit(ctx, session.TenantSlug, session.UserID, joinRoles(session.Roles), clientIP, "AUTH_MFA_FAILED", map[string]any{
					"plane":  session.Plane,
					"realm":  session.TargetRealm,
					"method": "backup_code",
				})
				if h.recordPreAuthMfaFailure(ctx, store, req.PreAuthToken, &session, clientIP, "backup_code") {
					c.JSON(http.StatusTooManyRequests, gin.H{
						"error":   "MFA_MAX_ATTEMPTS_EXCEEDED",
						"message": "Terlalu banyak percobaan verifikasi gagal. Sesi dibatalkan, silakan login kembali.",
					})
					return
				}
				c.JSON(http.StatusUnauthorized, gin.H{
					"error":       "INVALID_BACKUP_CODE",
					"mfaRequired": true,
					"message":     "Kode pemulihan darurat tidak valid atau sudah pernah digunakan.",
				})
				return
			}

			// Atomically burn pre-auth session (R4 single-use defense)
			_ = store.Del(ctx, "auth:pre-auth-fail:"+req.PreAuthToken)
			burned, burnErr := store.GetDel(ctx, preAuthKey)
			if burnErr != nil || burned == "" {
				c.JSON(http.StatusUnauthorized, gin.H{
					"error":   "SESSION_ALREADY_USED",
					"message": "Sesi verifikasi telah digunakan.",
				})
				return
			}

			h.emitAudit(ctx, session.TenantSlug, session.UserID, joinRoles(session.Roles), clientIP, "AUTH_MFA_SUCCESS", map[string]any{
				"plane":  session.Plane,
				"realm":  session.TargetRealm,
				"method": "backup_code",
			})
			h.completeLoginSession(c, &session, clientIP, "backup_code")
			return
		}

		if len(session.AvailableMethods) > 0 && !hasAuthMethod(session.AvailableMethods, "totp") {
			c.JSON(http.StatusForbidden, gin.H{
				"error":   "MFA_METHOD_NOT_ALLOWED",
				"message": "Metode autentikator TOTP tidak diaktifkan pada sesi autentikasi ini.",
			})
			return
		}

		totpSecret := ""
		if h.totpConfigFetcher != nil && session.UserID != "" {
			if enabled, secret, _, err := h.totpConfigFetcher(ctx, session.TargetRealm, session.UserID); err == nil && enabled && secret != "" {
				totpSecret = secret
			}
		} else if h.kcAdmin != nil && session.UserID != "" {
			if _, secret, err := h.kcAdmin.GetUserTOTPConfig(ctx, session.TargetRealm, session.UserID); err == nil && secret != "" {
				totpSecret = secret
			}
		}

		if totpSecret == "" || !VerifyTOTPCode(totpSecret, code, time.Now()) {
			h.emitAudit(ctx, session.TenantSlug, session.UserID, joinRoles(session.Roles), clientIP, "AUTH_MFA_FAILED", map[string]any{
				"plane":  session.Plane,
				"realm":  session.TargetRealm,
				"method": "totp",
			})
			if h.recordPreAuthMfaFailure(ctx, store, req.PreAuthToken, &session, clientIP, "totp") {
				c.JSON(http.StatusTooManyRequests, gin.H{
					"error":   "MFA_MAX_ATTEMPTS_EXCEEDED",
					"message": "Terlalu banyak percobaan verifikasi gagal. Sesi dibatalkan, silakan login kembali.",
				})
				return
			}
			c.JSON(http.StatusUnauthorized, gin.H{
				"error":       "INVALID_MFA_CODE",
				"mfaRequired": true,
				"message":     "Kode autentikator 6 digit tidak valid atau telah kedaluwarsa.",
			})
			return
		}

		if !h.checkAndMarkTOTPUsed(ctx, session.UserID, code) {
			h.emitAudit(ctx, session.TenantSlug, session.UserID, joinRoles(session.Roles), clientIP, "AUTH_MFA_REPLAY_BLOCKED", map[string]any{
				"plane":  session.Plane,
				"realm":  session.TargetRealm,
				"method": "totp",
			})
			c.JSON(http.StatusUnauthorized, gin.H{
				"error":       "TOTP_REPLAY_DETECTED",
				"mfaRequired": true,
				"message":     "Kode autentikator ini sudah pernah digunakan. Tunggu kode berikutnya.",
			})
			return
		}

		// Atomically burn pre-auth session (R4 single-use defense)
		_ = store.Del(ctx, "auth:pre-auth-fail:"+req.PreAuthToken)
		burned, burnErr := store.GetDel(ctx, preAuthKey)
		if burnErr != nil || burned == "" {
			c.JSON(http.StatusUnauthorized, gin.H{
				"error":   "SESSION_ALREADY_USED",
				"message": "Sesi verifikasi telah digunakan.",
			})
			return
		}

		h.completeLoginSession(c, &session, clientIP, "totp")
		return
	}

	h.Login(c)
}

// VerifyMfaBackupCode handles POST /api/v1/auth/mfa/backup-code/verify.
func (h *Handler) VerifyMfaBackupCode(c *gin.Context) {
	var req MfaBackupCodeVerifyRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{
			"error":   "INVALID_PAYLOAD",
			"message": "Payload verifikasi kode cadangan tidak valid.",
		})
		return
	}

	code := strings.TrimSpace(req.Code)
	cleanCode := strings.ReplaceAll(code, " ", "")
	if cleanCode == "" || len(cleanCode) < 8 {
		c.JSON(http.StatusBadRequest, gin.H{
			"error":   "INVALID_CODE",
			"message": "Kode pemulihan darurat minimal 8 karakter alfanumerik.",
		})
		return
	}

	store := h.getSudoStore()
	if store == nil {
		c.JSON(http.StatusServiceUnavailable, gin.H{
			"error":   "CACHE_UNAVAILABLE",
			"message": "Layanan verifikasi sedang tidak tersedia sementara.",
		})
		return
	}

	ctx := c.Request.Context()
	preAuthKey := "auth:pre-auth:" + req.PreAuthToken
	rawSession, err := store.Get(ctx, preAuthKey)
	if err != nil || rawSession == "" {
		c.JSON(http.StatusUnauthorized, gin.H{
			"error":   "SESSION_EXPIRED",
			"message": "Sesi verifikasi Anda telah kedaluwarsa. Silakan login kembali.",
		})
		return
	}

	var session PreAuthSession
	if err := json.Unmarshal([]byte(rawSession), &session); err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{
			"error":   "SESSION_INVALID",
			"message": "Data sesi pra-autentikasi tidak valid.",
		})
		return
	}

	if len(session.AvailableMethods) > 0 && !hasAuthMethod(session.AvailableMethods, "backup_code") {
		c.JSON(http.StatusForbidden, gin.H{
			"error":   "MFA_METHOD_NOT_ALLOWED",
			"message": "Metode kode pemulihan darurat tidak diaktifkan pada sesi autentikasi ini.",
		})
		return
	}

	clientIP := resolveClientIP(c)
	valid, err := h.repo.VerifyAndBurnBackupCode(ctx, session.UserID, code, clientIP)
	if err != nil || !valid {
		h.emitAudit(ctx, session.TenantSlug, session.UserID, joinRoles(session.Roles), clientIP, "AUTH_MFA_FAILED", map[string]any{
			"plane":  session.Plane,
			"realm":  session.TargetRealm,
			"method": "backup_code",
		})
		if h.recordPreAuthMfaFailure(ctx, store, req.PreAuthToken, &session, clientIP, "backup_code") {
			c.JSON(http.StatusTooManyRequests, gin.H{
				"error":   "MFA_MAX_ATTEMPTS_EXCEEDED",
				"message": "Terlalu banyak percobaan verifikasi gagal. Sesi dibatalkan, silakan login kembali.",
			})
			return
		}
		c.JSON(http.StatusUnauthorized, gin.H{
			"error":       "INVALID_BACKUP_CODE",
			"mfaRequired": true,
			"message":     "Kode pemulihan darurat tidak valid atau sudah pernah digunakan.",
		})
		return
	}

	_ = store.Del(ctx, "auth:pre-auth-fail:"+req.PreAuthToken)
	burned, burnErr := store.GetDel(ctx, preAuthKey)
	if burnErr != nil || burned == "" {
		c.JSON(http.StatusUnauthorized, gin.H{
			"error":   "SESSION_ALREADY_USED",
			"message": "Sesi verifikasi telah digunakan.",
		})
		return
	}

	h.emitAudit(ctx, session.TenantSlug, session.UserID, joinRoles(session.Roles), clientIP, "AUTH_MFA_SUCCESS", map[string]any{
		"plane":  session.Plane,
		"realm":  session.TargetRealm,
		"method": "backup_code",
	})
	h.completeLoginSession(c, &session, clientIP, "backup_code")
}

// Refresh handles POST /api/v1/auth/refresh using HttpOnly cookie (or JSON fallback).
func (h *Handler) Refresh(c *gin.Context) {
	var body RefreshRequest
	if c.Request.ContentLength > 0 {
		_ = c.ShouldBindJSON(&body)
	}

	refreshToken := h.readRefreshCookie(c)
	if strings.TrimSpace(refreshToken) == "" {
		refreshToken = strings.TrimSpace(body.RefreshToken)
	}
	if refreshToken == "" {
		c.JSON(http.StatusUnauthorized, gin.H{
			"error":   "MISSING_REFRESH_TOKEN",
			"message": "Sesi login tidak ditemukan atau telah berakhir.",
		})
		return
	}

	targetRealm := h.resolveRealmFromCookieOrBody(c, body.Realm, body.Plane)

	kcTokens, kcErr, statusCode := h.exchangeRefreshToken(c.Request.Context(), targetRealm, refreshToken)
	if kcErr != nil || kcTokens == nil {
		if statusCode == http.StatusBadGateway || statusCode == http.StatusGatewayTimeout || statusCode == http.StatusServiceUnavailable {
			c.JSON(http.StatusBadGateway, gin.H{
				"status":  http.StatusBadGateway,
				"error":   "UPSTREAM_UNAVAILABLE",
				"message": "Layanan autentikasi sedang tidak tersedia sementara. Silakan coba lagi.",
			})
			return
		}
		h.clearSessionCookies(c)
		c.JSON(419, gin.H{
			"status":  419,
			"error":   "SESSION_TERMINATED",
			"code":    "SESSION_EXPIRED",
			"message": "Sesi login Anda telah berakhir demi keamanan. Silakan masuk kembali.",
		})
		return
	}

	claims, parseErr := ParseJWTClaimsFromInternalToken(kcTokens.AccessToken)
	if parseErr != nil {
		h.clearSessionCookies(c)
		c.JSON(http.StatusUnauthorized, gin.H{
			"error":   "INVALID_SESSION_TOKEN",
			"message": "Token sesi tidak valid.",
		})
		return
	}

	maxAge := 86400
	if kcTokens.RefreshExpiresIn > 0 {
		maxAge = kcTokens.RefreshExpiresIn
	}
	sid := strings.TrimSpace(claims.Sid)
	if sid == "" {
		sid = strings.TrimSpace(claims.SessionState)
	}
	isBreakGlass := false
	if bgVal, bgErr := c.Cookie(breakGlassCookieName); bgErr == nil && strings.TrimSpace(bgVal) == "1" {
		isBreakGlass = true
	}
	if store := h.getSudoStore(); store != nil {
		// Authoritative server-side Break-Glass session deadline bound to Keycloak sid (survives cookie removal and 60m TTL expiry)
		if sid != "" {
			bgSidKey := "auth:break-glass-sid:" + sid
			if expRaw, expErr := store.Get(c.Request.Context(), bgSidKey); expErr == nil && strings.TrimSpace(expRaw) != "" {
				isBreakGlass = true
				expUnix, parseNumErr := strconv.ParseInt(strings.TrimSpace(expRaw), 10, 64)
				if parseNumErr != nil || time.Now().Unix() >= expUnix {
					h.revokeKeycloakSession(c.Request.Context(), targetRealm, kcTokens.RefreshToken)
					h.clearSessionCookies(c)
					h.emitAudit(c.Request.Context(), targetRealm, claims.Sub, "", resolveClientIP(c), "SECURITY_BREAK_GLASS_EXPIRED", map[string]any{
						"sid":   sid,
						"realm": targetRealm,
					})
					c.JSON(419, gin.H{
						"status":  419,
						"error":   "SESSION_TERMINATED",
						"code":    "BREAK_GLASS_EXPIRED",
						"message": "Sesi darurat Break-Glass (batas 60 menit) telah berakhir. Silakan autentikasi ulang.",
					})
					return
				}
				rem := int(expUnix - time.Now().Unix())
				if rem < maxAge {
					maxAge = rem
				}
			}
		}
		if claims.Sub != "" {
			bgKey := "auth:break-glass-exp:" + claims.Sub
			if ttl, ttlErr := store.TTL(c.Request.Context(), bgKey); ttlErr == nil {
				if ttl > 0 {
					isBreakGlass = true
					rem := int(ttl.Seconds())
					if rem < maxAge {
						maxAge = rem
					}
				} else if isBreakGlass {
					// Hard 60-minute Break-Glass session window has expired
					h.revokeKeycloakSession(c.Request.Context(), targetRealm, kcTokens.RefreshToken)
					h.clearSessionCookies(c)
					c.JSON(419, gin.H{
						"status":  419,
						"error":   "SESSION_TERMINATED",
						"code":    "BREAK_GLASS_EXPIRED",
						"message": "Sesi darurat Break-Glass (batas 60 menit) telah berakhir. Silakan autentikasi ulang.",
					})
					return
				}
			}
		}
	}
	if isBreakGlass && maxAge > breakGlassMaxAgeSeconds {
		maxAge = breakGlassMaxAgeSeconds
	}
	if targetRealm != config.PlatformRealm {
		refreshSlug := strings.ToLower(strings.TrimSpace(claims.TenantSlug))
		if refreshSlug == "" {
			rawHost := strings.ToLower(strings.TrimSpace(c.GetHeader("X-Forwarded-Host")))
			if rawHost == "" {
				rawHost = strings.ToLower(strings.TrimSpace(c.Request.Host))
			}
			if idx := strings.IndexByte(rawHost, ':'); idx > 0 {
				rawHost = rawHost[:idx]
			}
			if parts := strings.Split(rawHost, "."); len(parts) >= 3 {
				cand := parts[0]
				if cand != "system-gis" && cand != "auth-gis" && cand != "www" {
					refreshSlug = cand
				}
			}
		}
		if refreshSlug != "" && validSlugRegex.MatchString(refreshSlug) {
			if refreshTenantCtx, ctxErr := h.repo.ResolveTenantContext(c.Request.Context(), refreshSlug); ctxErr == nil && refreshTenantCtx != nil {
				rolesJoined := joinRoles(claims.ExtractRoles(h.cfg.KeycloakClientID))
				if !h.enforceTenantIPAndGeofence(c, refreshTenantCtx, claims.Sub, rolesJoined, "token_refresh", isBreakGlass, func() {
					h.revokeKeycloakSession(c.Request.Context(), targetRealm, kcTokens.RefreshToken)
					h.clearSessionCookies(c)
				}) {
					return
				}
			}
		}
	}
	if !h.enforceNetworkBindingOnRefresh(c, targetRealm, claims, sid, kcTokens.RefreshToken, maxAge) {
		return
	}
	h.setSessionCookies(c, kcTokens.RefreshToken, targetRealm, maxAge)

	roles := claims.ExtractRoles(h.cfg.KeycloakClientID)
	resolvedOrgID := strings.TrimSpace(claims.OrganizationID)
	if resolvedOrgID == "" {
		resolvedOrgID = strings.TrimSpace(claims.TenantID)
	}
	displayName := strings.TrimSpace(claims.Name)
	if displayName == "" {
		displayName = strings.TrimSpace(claims.PreferredUsername)
	}

	c.JSON(http.StatusOK, LoginResponse{
		AccessToken:      kcTokens.AccessToken,
		RefreshToken:     kcTokens.RefreshToken,
		IDToken:          kcTokens.IDToken,
		TokenType:        "Bearer",
		ExpiresIn:        kcTokens.ExpiresIn,
		RefreshExpiresIn: kcTokens.RefreshExpiresIn,
		SessionMaxAge:    maxAge,
		IsBreakGlass:     isBreakGlass,
		Realm:            targetRealm,
		User: &AuthenticatedUser{
			ID:             claims.Sub,
			Username:       claims.PreferredUsername,
			Email:          claims.Email,
			Name:           displayName,
			Roles:          roles,
			OrganizationID: resolvedOrgID,
			TenantID:       resolvedOrgID,
			TenantSlug:     claims.TenantSlug,
			Realm:          targetRealm,
		},
	})
}

// SsoExchangeRequest represents the payload sent after a browser OIDC redirect (?code=...&state=...)
// to exchange/validate the Keycloak refresh token, establish the HttpOnly BFF session cookies,
// and run JIT user synchronization.
type SsoExchangeRequest struct {
	RefreshToken string `json:"refreshToken"`
	Realm        string `json:"realm,omitempty"`
	Plane        string `json:"plane,omitempty"`
	TenantSlug   string `json:"tenantSlug,omitempty"`
}

// SsoExchange handles POST /api/v1/auth/login/sso-exchange.
func (h *Handler) SsoExchange(c *gin.Context) {
	var body SsoExchangeRequest
	if err := c.ShouldBindJSON(&body); err != nil || strings.TrimSpace(body.RefreshToken) == "" {
		c.JSON(http.StatusBadRequest, gin.H{
			"error":   "MISSING_REFRESH_TOKEN",
			"message": "Token sesi SSO wajib disertakan.",
		})
		return
	}

	clientIP := resolveClientIP(c)
	targetRealm := h.resolveRealmFromCookieOrBody(c, body.Realm, body.Plane)
	plane := strings.ToUpper(strings.TrimSpace(body.Plane))
	if plane == "" {
		if targetRealm == config.PlatformRealm {
			plane = "PLATFORM"
		} else {
			plane = "TENANT"
		}
	}

	var tenantCtx *TenantContextResponse
	slug := strings.ToLower(strings.TrimSpace(body.TenantSlug))
	if slug == "" {
		rawHost := strings.ToLower(strings.TrimSpace(c.GetHeader("X-Forwarded-Host")))
		if rawHost == "" {
			rawHost = strings.ToLower(strings.TrimSpace(c.Request.Host))
		}
		if idx := strings.IndexByte(rawHost, ':'); idx > 0 {
			rawHost = rawHost[:idx]
		}
		if parts := strings.Split(rawHost, "."); len(parts) >= 3 {
			slug = parts[0]
		}
	}
	if plane == "TENANT" {
		if slug == "" || slug == "system" || !validSlugRegex.MatchString(slug) {
			h.revokeKeycloakSession(c.Request.Context(), targetRealm, strings.TrimSpace(body.RefreshToken))
			c.JSON(http.StatusNotFound, gin.H{
				"error":   "TENANT_NOT_FOUND",
				"message": "Workspace organisasi tidak ditemukan.",
			})
			return
		}
		ctxResp, err := h.repo.ResolveTenantContext(c.Request.Context(), slug)
		if err != nil || ctxResp == nil {
			h.revokeKeycloakSession(c.Request.Context(), targetRealm, strings.TrimSpace(body.RefreshToken))
			c.JSON(http.StatusNotFound, gin.H{
				"error":   "TENANT_NOT_FOUND",
				"message": "Workspace organisasi tidak ditemukan.",
			})
			return
		}
		tenantCtx = ctxResp
		if ctxResp.RealmKey != "" {
			targetRealm = ctxResp.RealmKey
		}
		// Gate 1 (Fase 6.7 / BUG-AUDIT-03): Reject SUSPENDED or DELETED tenant fail-close
		if strings.EqualFold(tenantCtx.Status, "SUSPENDED") || strings.EqualFold(tenantCtx.Status, "DELETED") {
			h.revokeKeycloakSession(c.Request.Context(), targetRealm, strings.TrimSpace(body.RefreshToken))
			c.JSON(http.StatusForbidden, gin.H{
				"error":   "ORGANIZATION_SUSPENDED",
				"message": "Workspace organisasi ini sedang ditangguhkan. Silakan hubungi administrator platform.",
			})
			return
		}
	}

	kcTokens, kcErr, statusCode := h.exchangeRefreshToken(c.Request.Context(), targetRealm, strings.TrimSpace(body.RefreshToken))
	if kcErr != nil || kcTokens == nil {
		if statusCode == http.StatusBadGateway || statusCode == http.StatusGatewayTimeout || statusCode == http.StatusServiceUnavailable {
			c.JSON(http.StatusBadGateway, gin.H{
				"error":   "UPSTREAM_UNAVAILABLE",
				"message": "Layanan autentikasi SSO sedang tidak tersedia sementara.",
			})
			return
		}
		c.JSON(http.StatusUnauthorized, gin.H{
			"error":   "INVALID_SSO_SESSION",
			"message": "Sesi SSO tidak valid atau telah berakhir.",
		})
		return
	}

	claims, parseErr := ParseJWTClaimsFromInternalToken(kcTokens.AccessToken)
	if parseErr != nil {
		c.JSON(http.StatusUnauthorized, gin.H{
			"error":   "INVALID_SESSION_TOKEN",
			"message": "Token sesi SSO tidak dapat diverifikasi.",
		})
		return
	}

	if kcTokens.IDToken != "" {
		if idClaims, err := ParseJWTClaimsFromInternalToken(kcTokens.IDToken); err == nil && idClaims != nil {
			if claims.EmailVerified == nil && idClaims.EmailVerified != nil {
				claims.EmailVerified = idClaims.EmailVerified
			}
			if claims.IdentityProvider == "" && idClaims.IdentityProvider != "" {
				claims.IdentityProvider = idClaims.IdentityProvider
			}
			if claims.Email == "" && idClaims.Email != "" {
				claims.Email = idClaims.Email
			}
		}
	}

	idp := strings.ToLower(strings.TrimSpace(claims.IdentityProvider))
	isSocialIdp := idp == "google" || idp == "github"

	// Gate 2 (R8 / BUG-AUDIT-03): Email must be verified by IdP (fail-close on nil for social IdPs)
	if (claims.EmailVerified != nil && !*claims.EmailVerified) || (isSocialIdp && claims.EmailVerified == nil) {
		h.revokeKeycloakSession(c.Request.Context(), targetRealm, kcTokens.RefreshToken)
		c.JSON(http.StatusForbidden, gin.H{
			"error":   "EMAIL_NOT_VERIFIED",
			"message": "Email akun sosial Anda belum terverifikasi oleh penyedia identitas.",
		})
		return
	}

	if plane == "TENANT" && tenantCtx != nil {
		if !h.enforceTenantIPAndGeofence(c, tenantCtx, claims.Sub, "", "sso_exchange", false, func() {
			h.revokeKeycloakSession(c.Request.Context(), targetRealm, kcTokens.RefreshToken)
		}) {
			return
		}
	}

	// Gate 3 (R7 + Fase 3 F3-07): Social Login Tenant Policy & Enterprise EnforceSSO Check
	if plane == "TENANT" && tenantCtx != nil && isSocialIdp && tenantCtx.EnforceSSO {
		h.revokeKeycloakSession(c.Request.Context(), targetRealm, kcTokens.RefreshToken)
		h.emitAudit(c.Request.Context(), tenantCtx.Slug, "auth", claims.Sub, clientIP, "AUTH_SOCIAL_LOGIN_DENIED", map[string]any{
			"provider": idp,
			"reason":   "SSO_ENFORCED",
		})
		c.JSON(http.StatusForbidden, gin.H{
			"error":           "SSO_ENFORCED",
			"message":         "Organisasi ini mewajibkan masuk menggunakan Single Sign-On (SSO) korporat.",
			"ssoProviderType": tenantCtx.SSOProviderType,
			"ssoDisplayName":  tenantCtx.SSODisplayName,
		})
		return
	}
	if plane == "TENANT" && tenantCtx != nil && isSocialIdp && !tenantCtx.AllowSocialLogin {
		h.revokeKeycloakSession(c.Request.Context(), targetRealm, kcTokens.RefreshToken)
		h.emitAudit(c.Request.Context(), tenantCtx.Slug, "auth", claims.Sub, clientIP, "AUTH_SOCIAL_LOGIN_DENIED", map[string]any{
			"provider": idp,
			"reason":   "ALLOW_SOCIAL_LOGIN_DISABLED",
		})
		c.JSON(http.StatusForbidden, gin.H{
			"error":   "SSO_NOT_AVAILABLE",
			"message": "Metode login sosial (Google/GitHub) dinonaktifkan untuk organisasi ini.",
		})
		return
	}

	// Gate 3c (Fase 6.6.3 Kondisi E / BUG-AUDIT-03): Corporate SSO entitlement check (plan downgrade fail-close)
	if plane == "TENANT" && tenantCtx != nil && strings.HasPrefix(idp, "sso-") && !tenantCtx.HasSSO {
		h.revokeKeycloakSession(c.Request.Context(), targetRealm, kcTokens.RefreshToken)
		h.emitAudit(c.Request.Context(), tenantCtx.Slug, "auth", claims.Sub, clientIP, "AUTH_SSO_LOGIN_DENIED", map[string]any{
			"provider": idp,
			"reason":   "SSO_ENTITLEMENT_UNAVAILABLE",
		})
		c.JSON(http.StatusForbidden, gin.H{
			"error":   "SSO_NOT_AVAILABLE",
			"message": "Enterprise SSO tidak tersedia pada paket langganan aktif organisasi ini.",
		})
		return
	}

	// Gate 3b (Fase 7.7 / ADR-0023): Google Workspace Hosted Domain (hd) Anti-Bypass Enforcement
	if plane == "TENANT" && tenantCtx != nil && idp == "google" {
		expectedHD := strings.ToLower(strings.TrimSpace(tenantCtx.GoogleHostedDomain))
		if expectedHD != "" {
			emailParts := strings.Split(strings.ToLower(strings.TrimSpace(claims.Email)), "@")
			actualDomain := ""
			if len(emailParts) == 2 {
				actualDomain = strings.TrimSpace(emailParts[1])
			}
			if actualDomain == "" || actualDomain != expectedHD {
				h.revokeKeycloakSession(c.Request.Context(), targetRealm, kcTokens.RefreshToken)
				h.emitAudit(c.Request.Context(), tenantCtx.Slug, "auth", claims.Sub, clientIP, "AUTH_SOCIAL_LOGIN_DENIED", map[string]any{
					"email":                  claims.Email,
					"provider":               idp,
					"expected_hosted_domain": expectedHD,
					"actual_domain":          actualDomain,
					"reason":                 "GOOGLE_HOSTED_DOMAIN_MISMATCH",
				})
				c.JSON(http.StatusForbidden, gin.H{
					"error":   "GOOGLE_DOMAIN_RESTRICTED",
					"message": fmt.Sprintf("Login Google untuk organisasi ini dibatasi khusus akun Google Workspace @%s.", expectedHD),
				})
				return
			}
		}
	}

	roles := claims.ExtractRoles(h.cfg.KeycloakClientID)
	resolvedOrgID := strings.TrimSpace(claims.OrganizationID)
	if resolvedOrgID == "" {
		resolvedOrgID = strings.TrimSpace(claims.TenantID)
	}
	resolvedTenantSlug := strings.ToLower(strings.TrimSpace(claims.TenantSlug))

	if plane == "TENANT" && tenantCtx != nil {
		expectedSlug := tenantCtx.Slug
		if tenantCtx.TargetSlug != "" {
			expectedSlug = tenantCtx.TargetSlug
		}

		membershipStatus, _ := h.repo.CheckMembershipStatus(c.Request.Context(), claims.Sub, claims.Email, tenantCtx.ID)

		if membershipStatus == "INVITED" {
			// Gate 5: Atomically accept invitation in Spring Boot
			if err := h.acceptInvitationInBackend(c.Request.Context(), tenantCtx.ID, claims.Email); err != nil {
				logger.Warn(c.Request.Context(), "Failed accepting invited membership via internal API", zap.Error(err))
				h.revokeKeycloakSession(c.Request.Context(), targetRealm, kcTokens.RefreshToken)
				c.JSON(http.StatusForbidden, gin.H{
					"error":   "INVITATION_ACCEPTANCE_FAILED",
					"message": "Undangan Anda tidak valid atau telah kedaluwarsa.",
				})
				return
			}
			h.emitAudit(c.Request.Context(), tenantCtx.Slug, "member", claims.Sub, clientIP, "AUTH_INVITE_ACCEPTED_VIA_SOCIAL", map[string]any{
				"email":    claims.Email,
				"provider": idp,
			})
			membershipStatus = "ACTIVE"
		}

		matchesClaim := (resolvedOrgID != "" && strings.EqualFold(resolvedOrgID, tenantCtx.ID)) ||
			(resolvedTenantSlug != "" && strings.EqualFold(resolvedTenantSlug, expectedSlug))
		belongsInDB := membershipStatus == "ACTIVE"

		// Gate 4: Invite-First Governance: User must carry valid organization claims or be an active member in DB
		if !matchesClaim && !belongsInDB {
			h.revokeKeycloakSession(c.Request.Context(), targetRealm, kcTokens.RefreshToken)
			h.emitAudit(c.Request.Context(), tenantCtx.Slug, "auth", claims.Sub, clientIP, "AUTH_SOCIAL_LOGIN_DENIED", map[string]any{
				"email":    claims.Email,
				"provider": idp,
				"reason":   "NOT_A_MEMBER",
			})
			c.JSON(http.StatusForbidden, gin.H{
				"error":   "TENANT_ACCESS_DENIED",
				"message": "Akun SSO Anda belum terdaftar sebagai anggota pada workspace organisasi ini. Silakan hubungi administrator organisasi untuk mendapatkan undangan.",
			})
			return
		}

		resolvedOrgID = tenantCtx.ID
		resolvedTenantSlug = expectedSlug
		if len(roles) == 0 {
			roles = []string{"viewer"}
		}
	}

	// 5. Evaluate Multi-Factor Authentication (MFA) Policy & Configured Methods
	totpEnabled := false
	emailOtpEnabled := false
	if h.kcAdmin != nil && claims.Sub != "" {
		if kcTotp, secret, kcEmailOtp, err := h.kcAdmin.GetUserMFAConfig(c.Request.Context(), targetRealm, claims.Sub); err == nil {
			if kcTotp && secret != "" {
				totpEnabled = true
			}
			emailOtpEnabled = kcEmailOtp
		}
	}

	var availableMethods []string
	webauthnCreds, _ := h.repo.GetUserWebauthnCredentials(c.Request.Context(), claims.Sub)
	if len(filterVerifiableWebauthnCredentials(webauthnCreds)) > 0 {
		availableMethods = append(availableMethods, "webauthn")
	}
	if totpEnabled {
		availableMethods = append(availableMethods, "totp")
	}
	if emailOtpEnabled && claims.Email != "" {
		availableMethods = append(availableMethods, "email_otp")
	}

	hasBackupCodes, _ := h.repo.HasActiveBackupCodes(c.Request.Context(), claims.Sub)
	if hasBackupCodes {
		availableMethods = append(availableMethods, "backup_code")
	}

	mfaRequired := false
	if (tenantCtx != nil && tenantCtx.MFARequired) && len(availableMethods) == 0 && claims.Email != "" {
		availableMethods = append(availableMethods, "email_otp")
	}
	if len(availableMethods) > 0 || (tenantCtx != nil && tenantCtx.MFARequired) {
		mfaRequired = true
	}

	displayName := strings.TrimSpace(claims.Name)
	if displayName == "" {
		displayName = strings.TrimSpace(claims.PreferredUsername)
	}

	session := &PreAuthSession{
		UserID:           claims.Sub,
		Username:         claims.PreferredUsername,
		Email:            claims.Email,
		Name:             displayName,
		Roles:            roles,
		OrganizationID:   resolvedOrgID,
		TenantSlug:       resolvedTenantSlug,
		TargetRealm:      targetRealm,
		Plane:            plane,
		RememberMe:       true,
		AccessToken:      kcTokens.AccessToken,
		RefreshToken:     kcTokens.RefreshToken,
		IDToken:          kcTokens.IDToken,
		ExpiresIn:        kcTokens.ExpiresIn,
		RefreshExpiresIn: kcTokens.RefreshExpiresIn,
		AvailableMethods: availableMethods,
	}

	if mfaRequired {
		preAuthToken := generateSecureToken(32)
		if store := h.getSudoStore(); store != nil {
			if raw, err := json.Marshal(session); err == nil {
				_ = store.Set(c.Request.Context(), "auth:pre-auth:"+preAuthToken, string(raw), 5*time.Minute)
			}
		}

		c.JSON(http.StatusOK, LoginResponse{
			MFARequired:      true,
			AvailableMethods: availableMethods,
			PreAuthToken:     preAuthToken,
			MaskedEmail:      maskEmail(claims.Email),
			Message:          "Silakan verifikasi faktor kedua Anda untuk melanjutkan.",
		})
		return
	}

	h.completeLoginSession(c, session, clientIP, "sso_oidc")
}

// Logout handles POST /api/v1/auth/logout, revoking the Keycloak session and clearing HttpOnly cookies.
func (h *Handler) Logout(c *gin.Context) {
	var body LogoutRequest
	if c.Request.ContentLength > 0 {
		_ = c.ShouldBindJSON(&body)
	}

	refreshToken := h.readRefreshCookie(c)
	if strings.TrimSpace(refreshToken) == "" {
		refreshToken = strings.TrimSpace(body.RefreshToken)
	}
	targetRealm := h.resolveRealmFromCookieOrBody(c, body.Realm, body.Plane)

	if refreshToken != "" {
		h.revokeKeycloakSession(c.Request.Context(), targetRealm, refreshToken)
	}

	// Fase 7.11: Purge session-bound Sudo Mode & Fresh-Login grace keys on logout
	if store := h.getSudoStore(); store != nil {
		rawAuth := strings.TrimSpace(c.GetHeader("Authorization"))
		bearerToken := ""
		if len(rawAuth) > 7 && strings.EqualFold(rawAuth[:7], "Bearer ") {
			bearerToken = strings.TrimSpace(rawAuth[7:])
		}
		var userID, sid string
		if bearerToken != "" {
			if claims, err := ParseJWTClaimsFromInternalToken(bearerToken); err == nil && claims != nil {
				userID = strings.TrimSpace(claims.Sub)
				sid = strings.TrimSpace(claims.Sid)
				if sid == "" {
					sid = strings.TrimSpace(claims.SessionState)
				}
			}
		}
		if userID == "" && refreshToken != "" {
			if claims, err := ParseJWTClaimsFromInternalToken(refreshToken); err == nil && claims != nil {
				userID = strings.TrimSpace(claims.Sub)
				if sid == "" {
					sid = strings.TrimSpace(claims.Sid)
					if sid == "" {
						sid = strings.TrimSpace(claims.SessionState)
					}
				}
			}
		}
		if userID != "" {
			delKeys := []string{
				netBindRedisKey(userID, sid),
				sudoRedisKey(userID, sid),
				loginFreshRedisKey(userID, sid),
				"auth:net-bind:" + userID,
				"auth:sudo:" + userID,
				"auth:login-fresh:" + userID,
			}
			if sid != "" {
				delKeys = append(delKeys, "auth:break-glass-sid:"+sid)
			}
			_ = store.Del(c.Request.Context(), delKeys...)
		}
	}

	h.clearSessionCookies(c)

	auditSlug := strings.TrimSpace(body.TenantSlug)
	if auditSlug == "" {
		if targetRealm == config.PlatformRealm {
			auditSlug = "system"
		} else {
			auditSlug = "tenant"
		}
	}
	h.emitAudit(c.Request.Context(), auditSlug, "session", "", resolveClientIP(c), "AUTH_LOGOUT", map[string]any{
		"realm": targetRealm,
	})

	c.JSON(http.StatusOK, gin.H{
		"status":  "LOGGED_OUT",
		"message": "Sesi berhasil diakhiri.",
	})
}

// Register handles POST /api/v1/auth/register (Turnstile-protected self-service signup proxy).
func (h *Handler) Register(c *gin.Context) {
	rawBody, err := io.ReadAll(io.LimitReader(c.Request.Body, 1<<20))
	if err != nil || len(rawBody) == 0 {
		c.JSON(http.StatusBadRequest, gin.H{
			"error":   "INVALID_PAYLOAD",
			"message": "Payload pendaftaran tidak valid.",
		})
		return
	}

	var payload map[string]any
	if err := json.Unmarshal(rawBody, &payload); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{
			"error":   "INVALID_JSON",
			"message": "Format JSON pendaftaran tidak valid.",
		})
		return
	}

	turnstileToken, _ := payload["turnstileToken"].(string)
	delete(payload, "turnstileToken")

	registerSecret := h.cfg.TurnstileSecretKey
	if h.cfg.TurnstileTenantSecretKey != "" {
		registerSecret = h.cfg.TurnstileTenantSecretKey
	}
	if registerSecret != "" {
		if !h.verifyTurnstile(c.Request.Context(), registerSecret, turnstileToken, resolveClientIP(c)) {
			c.JSON(http.StatusForbidden, gin.H{
				"error":   "TURNSTILE_FAILED",
				"message": "Verifikasi keamanan anti-bot Cloudflare gagal. Silakan coba lagi.",
			})
			return
		}
	}

	forwardBytes, err := json.Marshal(payload)
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{
			"error":   "SERIALIZATION_ERROR",
			"message": "Gagal memproses data pendaftaran.",
		})
		return
	}

	req, err := http.NewRequestWithContext(
		c.Request.Context(),
		http.MethodPost,
		h.cfg.BackendInternalURL+"/api/v1/organizations/register",
		bytes.NewReader(forwardBytes),
	)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{
			"error":   "UPSTREAM_ERROR",
			"message": "Gagal menghubungi layanan pendaftaran.",
		})
		return
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("X-Forwarded-For", resolveClientIP(c))

	resp, err := h.httpClient.Do(req)
	if err != nil {
		logger.Error(c.Request.Context(), "Failed forwarding self-service registration to backend", zap.Error(err))
		c.JSON(http.StatusBadGateway, gin.H{
			"error":   "UPSTREAM_UNAVAILABLE",
			"message": "Layanan pendaftaran sedang tidak tersedia.",
		})
		return
	}
	defer resp.Body.Close()

	respBody, _ := io.ReadAll(io.LimitReader(resp.Body, 1<<20))
	c.Data(resp.StatusCode, "application/json; charset=utf-8", respBody)
}

func (h *Handler) exchangePasswordGrant(
	ctx context.Context,
	realm string,
	username string,
	password string,
	totp string,
) (*KeycloakTokenResponse, *KeycloakErrorResponse, int) {
	form := url.Values{}
	form.Set("grant_type", "password")
	form.Set("client_id", h.cfg.KeycloakClientID)
	if h.cfg.KeycloakClientSecret != "" {
		form.Set("client_secret", h.cfg.KeycloakClientSecret)
	}
	form.Set("username", username)
	form.Set("password", password)
	form.Set("scope", "openid profile email")
	if totp != "" {
		form.Set("totp", totp)
	}
	return h.postKeycloakToken(ctx, realm, form)
}

func (h *Handler) exchangePasskeyGrant(
	ctx context.Context,
	realm string,
	username string,
	email string,
) (*KeycloakTokenResponse, *KeycloakErrorResponse, int) {
	if h.kcAdmin != nil {
		if err := h.kcAdmin.EnsurePasskeyBrokerSetup(ctx, realm); err != nil {
			logger.Warn(ctx, "EnsurePasskeyBrokerSetup warning", zap.String("realm", realm), zap.Error(err))
		}
	}

	tryGrant := func(identifier string) (*KeycloakTokenResponse, *KeycloakErrorResponse, int) {
		form := url.Values{}
		form.Set("grant_type", "password")
		form.Set("client_id", PasskeyBrokerClientID)
		if h.kcAdmin != nil {
			form.Set("client_secret", h.kcAdmin.PasskeyBrokerSecret())
		}
		form.Set("username", identifier)
		form.Set("scope", "openid profile email")
		return h.postKeycloakToken(ctx, realm, form)
	}

	primary := strings.TrimSpace(username)
	secondary := strings.TrimSpace(email)
	if primary == "" {
		primary = secondary
	}

	tokens, kcErr, status := tryGrant(primary)
	if (kcErr != nil || tokens == nil) && secondary != "" && !strings.EqualFold(primary, secondary) {
		tokens, kcErr, status = tryGrant(secondary)
	}
	return tokens, kcErr, status
}

func (h *Handler) exchangeRefreshToken(
	ctx context.Context,
	realm string,
	refreshToken string,
) (*KeycloakTokenResponse, *KeycloakErrorResponse, int) {
	clientID := h.cfg.KeycloakClientID
	clientSecret := h.cfg.KeycloakClientSecret
	if claims, err := ParseJWTClaimsFromInternalToken(refreshToken); err == nil && claims != nil && claims.Azp == PasskeyBrokerClientID {
		clientID = PasskeyBrokerClientID
		if h.kcAdmin != nil {
			clientSecret = h.kcAdmin.PasskeyBrokerSecret()
		}
	}

	form := url.Values{}
	form.Set("grant_type", "refresh_token")
	form.Set("client_id", clientID)
	if clientSecret != "" {
		form.Set("client_secret", clientSecret)
	}
	form.Set("refresh_token", refreshToken)
	return h.postKeycloakToken(ctx, realm, form)
}

func (h *Handler) postKeycloakToken(
	ctx context.Context,
	realm string,
	form url.Values,
) (*KeycloakTokenResponse, *KeycloakErrorResponse, int) {
	tokenURL := h.cfg.KeycloakInternalURL + "/realms/" + url.PathEscape(realm) + "/protocol/openid-connect/token"
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, tokenURL, strings.NewReader(form.Encode()))
	if err != nil {
		return nil, &KeycloakErrorResponse{Error: "request_build_error"}, http.StatusInternalServerError
	}
	req.Header.Set("Content-Type", "application/x-www-form-urlencoded")

	resp, err := h.httpClient.Do(req)
	if err != nil {
		logger.Error(ctx, "Keycloak internal token endpoint unreachable", zap.String("realm", realm), zap.Error(err))
		return nil, &KeycloakErrorResponse{Error: "upstream_unreachable"}, http.StatusBadGateway
	}
	defer resp.Body.Close()

	raw, _ := io.ReadAll(io.LimitReader(resp.Body, 1<<20))
	if resp.StatusCode != http.StatusOK {
		var kcErr KeycloakErrorResponse
		if jsonErr := json.Unmarshal(raw, &kcErr); jsonErr != nil || kcErr.Error == "" {
			kcErr.Error = "invalid_grant"
		}
		return nil, &kcErr, resp.StatusCode
	}

	var tokens KeycloakTokenResponse
	if err := json.Unmarshal(raw, &tokens); err != nil {
		return nil, &KeycloakErrorResponse{Error: "invalid_token_payload"}, http.StatusBadGateway
	}
	return &tokens, nil, http.StatusOK
}

func (h *Handler) revokeKeycloakSession(ctx context.Context, realm, refreshToken string) {
	if strings.TrimSpace(refreshToken) == "" {
		return
	}
	clientID := h.cfg.KeycloakClientID
	clientSecret := h.cfg.KeycloakClientSecret
	if claims, err := ParseJWTClaimsFromInternalToken(refreshToken); err == nil && claims != nil && claims.Azp == PasskeyBrokerClientID {
		clientID = PasskeyBrokerClientID
		if h.kcAdmin != nil {
			clientSecret = h.kcAdmin.PasskeyBrokerSecret()
		}
	}

	logoutURL := h.cfg.KeycloakInternalURL + "/realms/" + url.PathEscape(realm) + "/protocol/openid-connect/logout"
	form := url.Values{}
	form.Set("client_id", clientID)
	if clientSecret != "" {
		form.Set("client_secret", clientSecret)
	}
	form.Set("refresh_token", refreshToken)

	req, err := http.NewRequestWithContext(ctx, http.MethodPost, logoutURL, strings.NewReader(form.Encode()))
	if err != nil {
		return
	}
	req.Header.Set("Content-Type", "application/x-www-form-urlencoded")

	if h.httpClient == nil {
		return
	}
	resp, err := h.httpClient.Do(req)
	if err != nil {
		logger.Warn(ctx, "Non-fatal: failed calling Keycloak logout endpoint", zap.String("realm", realm), zap.Error(err))
		return
	}
	_ = resp.Body.Close()
}

func (h *Handler) verifyTurnstile(ctx context.Context, secret, token, remoteIP string) bool {
	cleanToken := strings.TrimSpace(token)
	if cleanToken == "" || len(cleanToken) > 2048 {
		logger.Warn(ctx, "Turnstile token rejected: empty or exceeds maximum size")
		return false
	}
	form := url.Values{}
	form.Set("secret", secret)
	form.Set("response", cleanToken)
	if remoteIP != "" {
		form.Set("remoteip", remoteIP)
	}

	req, err := http.NewRequestWithContext(ctx, http.MethodPost, h.cfg.TurnstileVerifyURL, strings.NewReader(form.Encode()))
	if err != nil {
		logger.Error(ctx, "Failed creating Turnstile siteverify request", zap.Error(err))
		return false
	}
	req.Header.Set("Content-Type", "application/x-www-form-urlencoded")

	resp, err := h.httpClient.Do(req)
	if err != nil {
		logger.Warn(ctx, "Turnstile siteverify endpoint communication error", zap.Error(err))
		return false
	}
	defer resp.Body.Close()

	var parsed struct {
		Success    bool     `json:"success"`
		ErrorCodes []string `json:"error-codes"`
		Action     string   `json:"action"`
		Hostname   string   `json:"hostname"`
	}
	if err := json.NewDecoder(io.LimitReader(resp.Body, 65536)).Decode(&parsed); err != nil {
		logger.Warn(ctx, "Failed decoding Turnstile siteverify response JSON", zap.Error(err))
		return false
	}

	if !parsed.Success {
		logger.Warn(ctx, "Cloudflare Turnstile verification rejected",
			zap.Strings("error_codes", parsed.ErrorCodes),
			zap.String("hostname", parsed.Hostname),
			zap.String("action", parsed.Action),
		)
		return false
	}

	logger.Info(ctx, "Cloudflare Turnstile token verified successfully",
		zap.String("hostname", parsed.Hostname),
		zap.String("action", parsed.Action),
	)
	return true
}

func (h *Handler) readRefreshCookie(c *gin.Context) string {
	if val, err := c.Cookie(secureRefreshCookieName); err == nil && strings.TrimSpace(val) != "" {
		return strings.TrimSpace(val)
	}
	if val, err := c.Cookie(refreshCookieName); err == nil && strings.TrimSpace(val) != "" {
		return strings.TrimSpace(val)
	}
	return ""
}

func (h *Handler) setSessionCookies(c *gin.Context, refreshToken, realm string, maxAge int) {
	secure := h.isSecureCookie(c)
	if secure {
		http.SetCookie(c.Writer, &http.Cookie{
			Name:     secureRefreshCookieName,
			Value:    refreshToken,
			Path:     cookiePath,
			MaxAge:   maxAge,
			HttpOnly: true,
			Secure:   true,
			SameSite: http.SameSiteStrictMode,
		})
	}
	http.SetCookie(c.Writer, &http.Cookie{
		Name:     refreshCookieName,
		Value:    refreshToken,
		Path:     cookiePath,
		MaxAge:   maxAge,
		HttpOnly: true,
		Secure:   secure,
		SameSite: http.SameSiteStrictMode,
	})
	http.SetCookie(c.Writer, &http.Cookie{
		Name:     realmCookieName,
		Value:    realm,
		Path:     cookiePath,
		MaxAge:   maxAge,
		HttpOnly: true,
		Secure:   secure,
		SameSite: http.SameSiteStrictMode,
	})
}

func (h *Handler) clearSessionCookies(c *gin.Context) {
	secure := h.isSecureCookie(c)
	if secure {
		http.SetCookie(c.Writer, &http.Cookie{
			Name:     secureRefreshCookieName,
			Value:    "",
			Path:     cookiePath,
			MaxAge:   -1,
			HttpOnly: true,
			Secure:   true,
			SameSite: http.SameSiteStrictMode,
		})
	}
	http.SetCookie(c.Writer, &http.Cookie{
		Name:     refreshCookieName,
		Value:    "",
		Path:     cookiePath,
		MaxAge:   -1,
		HttpOnly: true,
		Secure:   secure,
		SameSite: http.SameSiteStrictMode,
	})
	http.SetCookie(c.Writer, &http.Cookie{
		Name:     realmCookieName,
		Value:    "",
		Path:     cookiePath,
		MaxAge:   -1,
		HttpOnly: true,
		Secure:   secure,
		SameSite: http.SameSiteStrictMode,
	})
	http.SetCookie(c.Writer, &http.Cookie{
		Name:     breakGlassCookieName,
		Value:    "",
		Path:     cookiePath,
		MaxAge:   -1,
		HttpOnly: true,
		Secure:   secure,
		SameSite: http.SameSiteStrictMode,
	})
	http.SetCookie(c.Writer, &http.Cookie{
		Name:     networkBindCookieName,
		Value:    "",
		Path:     cookiePath,
		MaxAge:   -1,
		HttpOnly: true,
		Secure:   secure,
		SameSite: http.SameSiteStrictMode,
	})
}

func (h *Handler) setBreakGlassCookieAndState(c *gin.Context, userID, sid string, isBreakGlass bool) {
	secure := h.isSecureCookie(c)
	cleanUserID := strings.TrimSpace(userID)
	cleanSID := strings.TrimSpace(sid)
	bgKey := "auth:break-glass-exp:" + cleanUserID
	bgSidKey := "auth:break-glass-sid:" + cleanSID
	store := h.getSudoStore()
	if isBreakGlass {
		http.SetCookie(c.Writer, &http.Cookie{
			Name:     breakGlassCookieName,
			Value:    "1",
			Path:     cookiePath,
			MaxAge:   breakGlassMaxAgeSeconds,
			HttpOnly: true,
			Secure:   secure,
			SameSite: http.SameSiteStrictMode,
		})
		if store != nil {
			if cleanUserID != "" {
				_ = store.Set(c.Request.Context(), bgKey, "1", time.Duration(breakGlassMaxAgeSeconds)*time.Second)
			}
			if cleanSID != "" {
				hardExpiry := strconv.FormatInt(time.Now().Add(time.Duration(breakGlassMaxAgeSeconds)*time.Second).Unix(), 10)
				_ = store.Set(c.Request.Context(), bgSidKey, hardExpiry, breakGlassSessionRecordTTL)
			}
		}
	} else {
		http.SetCookie(c.Writer, &http.Cookie{
			Name:     breakGlassCookieName,
			Value:    "",
			Path:     cookiePath,
			MaxAge:   -1,
			HttpOnly: true,
			Secure:   secure,
			SameSite: http.SameSiteStrictMode,
		})
		if store != nil {
			if cleanUserID != "" {
				_ = store.Del(c.Request.Context(), bgKey)
			}
			if cleanSID != "" {
				_ = store.Del(c.Request.Context(), bgSidKey)
			}
		}
	}
}

func (h *Handler) isSecureCookie(c *gin.Context) bool {
	if !h.cfg.CookieSecure {
		return false
	}
	if proto := strings.ToLower(strings.TrimSpace(c.GetHeader("X-Forwarded-Proto"))); proto == "http" {
		host := strings.ToLower(c.Request.Host)
		if strings.HasPrefix(host, "localhost") || strings.HasPrefix(host, "127.0.0.1") {
			return false
		}
	}
	return true
}

func (h *Handler) resolveRealmFromCookieOrBody(c *gin.Context, bodyRealm, bodyPlane string) string {
	if cookieRealm, err := c.Cookie(realmCookieName); err == nil {
		clean := strings.TrimSpace(cookieRealm)
		if clean == config.PlatformRealm || clean == config.TenantSharedRealm {
			return clean
		}
	}
	if clean := strings.TrimSpace(bodyRealm); clean == config.PlatformRealm || clean == config.TenantSharedRealm {
		return clean
	}
	if strings.EqualFold(strings.TrimSpace(bodyPlane), "PLATFORM") {
		return config.PlatformRealm
	}
	host := strings.ToLower(c.Request.Host)
	if strings.HasPrefix(host, "system-gis.") || strings.HasPrefix(host, "system.gis.") || strings.Contains(host, ":3001") {
		return config.PlatformRealm
	}
	return config.TenantSharedRealm
}

func (h *Handler) emitAudit(
	ctx context.Context,
	tenantSlug string,
	actorID string,
	actorRole string,
	actorIP string,
	action string,
	metadata map[string]any,
) {
	if h.auditClient == nil {
		return
	}
	h.auditClient.Log(ctx, auditclient.Event{
		TenantSlug:   tenantSlug,
		ActorID:      actorID,
		ActorRole:    actorRole,
		ActorIP:      actorIP,
		Action:       action,
		ResourceType: "AUTH_SESSION",
		ResourceID:   actorID,
		Metadata:     metadata,
	}, auditclient.GroupCore, "gateway-auth")
}

func resolveClientIP(c *gin.Context) string {
	if cfIP := strings.TrimSpace(c.GetHeader("CF-Connecting-IP")); cfIP != "" {
		return cfIP
	}
	if xff := strings.TrimSpace(c.GetHeader("X-Forwarded-For")); xff != "" {
		parts := strings.Split(xff, ",")
		if len(parts) > 0 && strings.TrimSpace(parts[0]) != "" {
			return strings.TrimSpace(parts[0])
		}
	}
	return c.ClientIP()
}

func joinRoles(roles []string) string {
	return strings.Join(roles, ",")
}

// ListWorkspaces handles GET /api/v1/auth/workspaces.
// Returns list of tenant workspaces associated with the Keycloak-verified authenticated user.
func (h *Handler) ListWorkspaces(c *gin.Context) {
	caller, status, errCode, errMsg := h.resolveVerifiedSudoCaller(c)
	if caller == nil {
		c.JSON(status, gin.H{"error": errCode, "message": errMsg})
		return
	}

	workspaces, err := h.repo.GetUserWorkspaces(c.Request.Context(), caller.UserID, caller.Email)
	if err != nil {
		logger.Error(c.Request.Context(), "failed to retrieve workspaces", zap.Error(err), zap.String("userId", caller.UserID))
		c.JSON(http.StatusInternalServerError, gin.H{"error": "internal_error", "message": "Failed to retrieve user workspaces"})
		return
	}

	if workspaces == nil {
		workspaces = []UserWorkspace{}
	}

	c.JSON(http.StatusOK, workspaces)
}

// SwitchContext handles POST /api/v1/auth/switch-context.
// Authoritatively verifies the caller via Keycloak userinfo, enforces target tenant IP/geofence
// policies BEFORE mutating active workspace context, and returns the resolved context.
func (h *Handler) SwitchContext(c *gin.Context) {
	caller, status, errCode, errMsg := h.resolveVerifiedSudoCaller(c)
	if caller == nil {
		c.JSON(status, gin.H{"error": errCode, "message": errMsg})
		return
	}

	var req SwitchContextRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "bad_request", "message": "Target organization ID is required"})
		return
	}

	// Pre-check target workspace membership and enforce IP/Geofence BEFORE mutating active context in DB
	resolvedRoleName := "member"
	if workspaces, wsErr := h.repo.GetUserWorkspaces(c.Request.Context(), caller.UserID, caller.Email); wsErr == nil {
		for _, ws := range workspaces {
			if strings.EqualFold(ws.OrganizationID, req.TargetOrganizationID) {
				if strings.TrimSpace(ws.RoleName) != "" {
					resolvedRoleName = ws.RoleName
				}
				if ws.OrganizationSlug != "" {
					if fullTenantCtx, ctxErr := h.repo.ResolveTenantContext(c.Request.Context(), ws.OrganizationSlug); ctxErr == nil && fullTenantCtx != nil {
						if !h.enforceTenantIPAndGeofence(c, fullTenantCtx, caller.UserID, resolvedRoleName, "switch_context", false, nil) {
							return
						}
					}
				}
				break
			}
		}
	}

	tenantCtx, err := h.repo.SwitchUserContext(c.Request.Context(), caller.UserID, req.TargetOrganizationID)
	if err != nil {
		logger.Warn(c.Request.Context(), "context switch rejected", zap.Error(err), zap.String("userId", caller.UserID), zap.String("targetOrgId", req.TargetOrganizationID))
		c.JSON(http.StatusForbidden, gin.H{"error": "forbidden", "message": err.Error()})
		return
	}

	redirectURL := fmt.Sprintf("https://%s.kdua.net", tenantCtx.Slug)

	c.JSON(http.StatusOK, SwitchContextResponse{
		OrganizationID:   tenantCtx.ID,
		OrganizationName: tenantCtx.Name,
		OrganizationSlug: tenantCtx.Slug,
		CanonicalDomain:  tenantCtx.Slug + ".kdua.net",
		RoleName:         resolvedRoleName,
		RedirectURL:      redirectURL,
	})
}

func (h *Handler) acceptInvitationInBackend(ctx context.Context, orgID, email string) error {
	backendURL := h.cfg.BackendInternalURL + "/api/v1/internal/organizations/" + url.PathEscape(orgID) + "/members/accept-by-email"
	payload, _ := json.Marshal(map[string]string{
		"email": email,
	})

	req, err := http.NewRequestWithContext(ctx, http.MethodPost, backendURL, bytes.NewReader(payload))
	if err != nil {
		return err
	}
	req.Header.Set("Content-Type", "application/json")
	if h.cfg.GatewayToken != "" {
		req.Header.Set("X-Gateway-Token", h.cfg.GatewayToken)
	}

	resp, err := h.httpClient.Do(req)
	if err != nil {
		return fmt.Errorf("failed calling backend internal accept: %w", err)
	}
	defer resp.Body.Close()

	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		respBody, _ := io.ReadAll(io.LimitReader(resp.Body, 1024))
		return fmt.Errorf("backend rejected invitation acceptance (%d): %s", resp.StatusCode, string(respBody))
	}

	return nil
}

