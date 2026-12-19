package auth

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"strings"
	"sync"
	"time"

	"gateways/gateway-auth/internal/config"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/redis/go-redis/v9"
	"golang.org/x/crypto/bcrypt"
)

// ErrTenantNotFound indicates the requested tenant slug or alias does not exist.
var ErrTenantNotFound = errors.New("tenant organization not found")

// JITUserSyncInput encapsulates parameterized fields for JIT user synchronization in PostgreSQL.
type JITUserSyncInput struct {
	UserID         string
	Email          string
	Username       string
	FullName       string
	OrganizationID string
	Roles          []string
	MFAUsed        bool
	ClientIP       string
	UserAgent      string
	SessionID      string
}

// Repository abstracts PostgreSQL + Redis lookups for tenant context resolution and JIT user sync.
type Repository interface {
	ResolvePlatformRootOrgID(ctx context.Context) string
	ResolveTenantContext(ctx context.Context, slug string) (*TenantContextResponse, error)
	VerifyUserBelongsToOrg(ctx context.Context, userID, email, organizationID string) (bool, error)
	CheckMembershipStatus(ctx context.Context, userID, email, organizationID string) (string, error)
	SyncUserJIT(ctx context.Context, in JITUserSyncInput) error
	FindUserForPasswordReset(ctx context.Context, identifier, tenantSlug, plane string) (*ResetTokenData, error)
	CompleteAccountActivation(ctx context.Context, userID, orgID string) error
	GetUserWorkspaces(ctx context.Context, userID, email string) ([]UserWorkspace, error)
	SwitchUserContext(ctx context.Context, userID, targetOrgID string) (*TenantContextResponse, error)
	DiscoverSsoByEmail(ctx context.Context, email string, tenantSlug string) (*SsoDiscoveryResponse, error)
	GetUserWebauthnCredentials(ctx context.Context, userID string) ([]WebauthnCredentialModel, error)
	GetDiscoverableWebauthnCredentials(ctx context.Context, plane, tenantSlug, username string) ([]WebauthnCredentialModel, error)
	GetWebauthnCredentialByCredentialID(ctx context.Context, credentialID string) (*WebauthnCredentialOwner, error)
	UpdateWebauthnSignCounter(ctx context.Context, credentialID string, newCounter int64) error
	IsUserMfaEnabled(ctx context.Context, userID string) (bool, error)
	HasActiveBackupCodes(ctx context.Context, userID string) (bool, error)
	VerifyAndBurnBackupCode(ctx context.Context, userID string, rawCode string, clientIP string) (bool, error)
}

// WebauthnCredentialModel encapsulates a stored FIDO2 public key credential.
type WebauthnCredentialModel struct {
	ID           string `json:"id"`
	UserID       string `json:"userId"`
	CredentialID string `json:"credentialId"`
	PublicKeyPEM string `json:"publicKeyPem"`
	Algorithm    int    `json:"algorithm"`
	SignCounter  int64  `json:"signCounter"`
	DeviceName   string `json:"deviceName"`
}

// PostgresRepository implements Repository backed by pgxpool and optional Redis cache.
type PostgresRepository struct {
	db                  *pgxpool.Pool
	rdb                 *redis.Client
	rootOrgMu           sync.RWMutex
	cachedPlatformOrgID string
}

// NewPostgresRepository creates a new Postgres + Redis repository.
func NewPostgresRepository(db *pgxpool.Pool, rdb *redis.Client) *PostgresRepository {
	return &PostgresRepository{
		db:  db,
		rdb: rdb,
	}
}

// ResolvePlatformRootOrgID dynamically fetches organizations.id where is_platform_root = true
// (SEC-HYGIENE-2026-12-08 / BE-04). Returns "" (fail-closed, zero hardcoded sentinel UUID) when DB is nil or unseeded.
func (r *PostgresRepository) ResolvePlatformRootOrgID(ctx context.Context) string {
	if r == nil {
		return ""
	}
	r.rootOrgMu.RLock()
	cached := r.cachedPlatformOrgID
	r.rootOrgMu.RUnlock()
	if cached != "" {
		return cached
	}
	if r.db == nil {
		return ""
	}
	var rootID string
	if err := r.db.QueryRow(ctx, `SELECT id::text FROM organizations WHERE is_platform_root = true LIMIT 1`).Scan(&rootID); err == nil && strings.TrimSpace(rootID) != "" {
		resolved := strings.TrimSpace(rootID)
		r.rootOrgMu.Lock()
		r.cachedPlatformOrgID = resolved
		r.rootOrgMu.Unlock()
		return resolved
	}
	return ""
}

// ResolveTenantContext fetches tenant login card metadata with 60s Redis cache.
func (r *PostgresRepository) ResolveTenantContext(ctx context.Context, rawSlug string) (*TenantContextResponse, error) {
	slug := strings.ToLower(strings.TrimSpace(rawSlug))
	if slug == "" {
		return nil, ErrTenantNotFound
	}

	// Special sentinel / platform plane check (strictly "system" control plane only)
	if slug == "system" {
		return &TenantContextResponse{
			ID:              r.ResolvePlatformRootOrgID(ctx),
			Name:            "K2NET Platform Admin",
			Slug:            "system",
			IsAlias:         false,
			RealmKey:        config.PlatformRealm,
			Plan:            "INTERNAL",
			PlanDisplayName: "SYSTEM ADMIN",
			AuthMode:        "PASSWORD_MFA",
			Status:          "ACTIVE",
			HasSSO:          false,
			AllowedMethods:  []string{"password"},
			MFARequired:     true, // Tier 0 PAM Platform Mandatory MFA
		}, nil
	}

	cacheKey := "auth:tenant-ctx:" + slug
	if r.rdb != nil {
		if cached, err := r.rdb.Get(ctx, cacheKey).Result(); err == nil && cached != "" {
			var out TenantContextResponse
			if jsonErr := json.Unmarshal([]byte(cached), &out); jsonErr == nil {
				return &out, nil
			}
		}
	}

	if r.db == nil {
		return nil, ErrTenantNotFound
	}

	const directSQL = `
		SELECT
			o.id::text,
			COALESCE(NULLIF(TRIM(tb.company_name), ''), o.name) AS display_name,
			o.slug,
			COALESCE(NULLIF(TRIM(o.realm_key), ''), 'k2net-tenants') AS realm_key,
			COALESCE(NULLIF(TRIM(tb.logo_url), ''), COALESCE(o.logo_url, '')) AS logo_url,
			UPPER(COALESCE(sp.name, 'FREE')) AS plan_code,
			(
				COALESCE(o.is_platform_root, false) = true
				OR UPPER(COALESCE(sp.name, 'FREE')) = 'ENTERPRISE'
				OR (
					COALESCE(sp.has_sso, false) = true
					AND (lic.id IS NULL OR COALESCE(lic.feature_sso_enabled, true) = true)
				)
				OR (
					lic.id IS NOT NULL
					AND COALESCE(lic.feature_sso_enabled, false) = true
					AND UPPER(COALESCE(lic.activation_type, 'ONLINE')) <> 'ONLINE'
				)
			) AS has_sso,
			COALESCE(o.status, 'ACTIVE') AS org_status,
			(COALESCE(ss.config_value, 'false') = 'true' OR COALESCE(tsp.mfa_enforced, false)) AS effective_mfa_required,
			COALESCE(osc.enforce_sso, false) AS enforce_sso,
			COALESCE(osc.allow_break_glass_bypass, true) AS allow_break_glass,
			COALESCE(osc.provider_type, '') AS sso_provider_type,
			COALESCE(osc.display_name, '') AS sso_display_name,
			COALESCE(tsp.ip_allowlist_cidrs, '') AS ip_allowlist_cidrs,
			COALESCE(tsp.allowed_countries, '') AS allowed_countries,
			COALESCE(NULLIF(UPPER(TRIM(tsp.ip_policy_mode)), ''), 'ENFORCE') AS ip_policy_mode,
			COALESCE(tsp.allow_break_glass_ip_bypass, true) AS allow_break_glass_ip_bypass,
			(COALESCE((SELECT config_value FROM system_settings WHERE config_key = 'security.ip_allowlist.tenant_allowed' LIMIT 1), 'true') = 'true') AS ip_allowlist_platform_allowed,
			COALESCE(tsp.allow_social_login, false) AS allow_social_login,
			COALESCE(NULLIF(TRIM(tsp.google_hosted_domain), ''), '') AS google_hosted_domain
		FROM organizations o
		LEFT JOIN subscription_plans sp ON o.plan_id = sp.id
		LEFT JOIN LATERAL (
			SELECT tl.id, tl.feature_sso_enabled, tl.activation_type
			FROM tenant_licenses tl
			WHERE tl.organization_id = o.id
			  AND tl.status IN ('ACTIVE', 'GRACE_PERIOD')
			  AND (tl.valid_until IS NULL OR tl.valid_until > NOW() OR (tl.grace_period_until IS NOT NULL AND tl.grace_period_until > NOW()))
			ORDER BY tl.created_at DESC
			LIMIT 1
		) lic ON true
		LEFT JOIN tenant_branding tb ON tb.organization_id = o.id
		LEFT JOIN tenant_security_policies tsp ON tsp.organization_id = o.id
		LEFT JOIN organization_sso_configs osc
			ON osc.organization_id = o.id
		   AND osc.status = 'ACTIVE'
		   AND UPPER(COALESCE(osc.last_test_status, '')) = 'SUCCESS'
		   AND TRIM(COALESCE(osc.provider_type, '')) <> ''
		   AND (TRIM(COALESCE(osc.client_id, '')) <> '' OR TRIM(COALESCE(osc.single_sign_on_url, '')) <> '')
		LEFT JOIN system_settings ss ON ss.config_key = 'enforce_mfa'
		WHERE o.slug = $1
		  AND o.deleted_at IS NULL
		LIMIT 1
	`

	resp, err := r.scanTenantRow(ctx, directSQL, slug, slug, false)
	if errors.Is(err, pgx.ErrNoRows) {
		const aliasSQL = `
			SELECT
				o.id::text,
				COALESCE(NULLIF(TRIM(tb.company_name), ''), o.name) AS display_name,
				o.slug,
				COALESCE(NULLIF(TRIM(o.realm_key), ''), 'k2net-tenants') AS realm_key,
				COALESCE(NULLIF(TRIM(tb.logo_url), ''), COALESCE(o.logo_url, '')) AS logo_url,
				UPPER(COALESCE(sp.name, 'FREE')) AS plan_code,
				(
					COALESCE(o.is_platform_root, false) = true
					OR UPPER(COALESCE(sp.name, 'FREE')) = 'ENTERPRISE'
					OR (
						COALESCE(sp.has_sso, false) = true
						AND (lic.id IS NULL OR COALESCE(lic.feature_sso_enabled, true) = true)
					)
					OR (
						lic.id IS NOT NULL
						AND COALESCE(lic.feature_sso_enabled, false) = true
						AND UPPER(COALESCE(lic.activation_type, 'ONLINE')) <> 'ONLINE'
					)
				) AS has_sso,
				COALESCE(o.status, 'ACTIVE') AS org_status,
				(COALESCE(ss.config_value, 'false') = 'true' OR COALESCE(tsp.mfa_enforced, false)) AS effective_mfa_required,
				COALESCE(osc.enforce_sso, false) AS enforce_sso,
				COALESCE(osc.allow_break_glass_bypass, true) AS allow_break_glass,
				COALESCE(osc.provider_type, '') AS sso_provider_type,
				COALESCE(osc.display_name, '') AS sso_display_name,
				COALESCE(tsp.ip_allowlist_cidrs, '') AS ip_allowlist_cidrs,
				COALESCE(tsp.allowed_countries, '') AS allowed_countries,
				COALESCE(NULLIF(UPPER(TRIM(tsp.ip_policy_mode)), ''), 'ENFORCE') AS ip_policy_mode,
				COALESCE(tsp.allow_break_glass_ip_bypass, true) AS allow_break_glass_ip_bypass,
				(COALESCE((SELECT config_value FROM system_settings WHERE config_key = 'security.ip_allowlist.tenant_allowed' LIMIT 1), 'true') = 'true') AS ip_allowlist_platform_allowed,
				COALESCE(tsp.allow_social_login, false) AS allow_social_login,
				COALESCE(NULLIF(TRIM(tsp.google_hosted_domain), ''), '') AS google_hosted_domain
			FROM organization_slug_aliases osa
			JOIN organizations o ON osa.organization_id = o.id
			LEFT JOIN subscription_plans sp ON o.plan_id = sp.id
			LEFT JOIN LATERAL (
				SELECT tl.id, tl.feature_sso_enabled, tl.activation_type
				FROM tenant_licenses tl
				WHERE tl.organization_id = o.id
				  AND tl.status IN ('ACTIVE', 'GRACE_PERIOD')
				  AND (tl.valid_until IS NULL OR tl.valid_until > NOW() OR (tl.grace_period_until IS NOT NULL AND tl.grace_period_until > NOW()))
				ORDER BY tl.created_at DESC
				LIMIT 1
			) lic ON true
			LEFT JOIN tenant_branding tb ON tb.organization_id = o.id
			LEFT JOIN tenant_security_policies tsp ON tsp.organization_id = o.id
			LEFT JOIN organization_sso_configs osc
				ON osc.organization_id = o.id
			   AND osc.status = 'ACTIVE'
			   AND UPPER(COALESCE(osc.last_test_status, '')) = 'SUCCESS'
			   AND TRIM(COALESCE(osc.provider_type, '')) <> ''
			   AND (TRIM(COALESCE(osc.client_id, '')) <> '' OR TRIM(COALESCE(osc.single_sign_on_url, '')) <> '')
			LEFT JOIN system_settings ss ON ss.config_key = 'enforce_mfa'
			WHERE osa.old_slug = $1
			  AND o.deleted_at IS NULL
			LIMIT 1
		`
		resp, err = r.scanTenantRow(ctx, aliasSQL, slug, slug, true)
		if errors.Is(err, pgx.ErrNoRows) {
			return nil, ErrTenantNotFound
		}
	}
	if err != nil {
		return nil, err
	}

	if r.rdb != nil {
		if raw, mErr := json.Marshal(resp); mErr == nil {
			_ = r.rdb.Set(ctx, cacheKey, string(raw), 15*time.Second).Err()
		}
	}

	return resp, nil
}

func (r *PostgresRepository) scanTenantRow(
	ctx context.Context,
	query string,
	querySlug string,
	requestedSlug string,
	isAlias bool,
) (*TenantContextResponse, error) {
	var (
		id                   string
		name                 string
		activeSlg            string
		realmKey             string
		logoURL              string
		planCode             string
		hasSSO               bool
		status               string
		effectiveMfaRequired bool
		enforceSso           bool
		allowBreakGlass      bool
		ssoProviderType            string
		ssoDisplayName             string
		ipAllowlistCidrs           string
		allowedCountries           string
		ipPolicyMode               string
		allowBreakGlassIPBypass    bool
		ipAllowlistPlatformAllowed bool
		allowSocialLogin           bool
		googleHostedDomain         string
	)
	err := r.db.QueryRow(ctx, query, querySlug).Scan(
		&id,
		&name,
		&activeSlg,
		&realmKey,
		&logoURL,
		&planCode,
		&hasSSO,
		&status,
		&effectiveMfaRequired,
		&enforceSso,
		&allowBreakGlass,
		&ssoProviderType,
		&ssoDisplayName,
		&ipAllowlistCidrs,
		&allowedCountries,
		&ipPolicyMode,
		&allowBreakGlassIPBypass,
		&ipAllowlistPlatformAllowed,
		&allowSocialLogin,
		&googleHostedDomain,
	)
	if err != nil {
		return nil, err
	}

	// Strict 3-Gate Evaluation:
	// 1. Subscription Plan & Active License Entitlement (hasSSO)
	// 2. Tenant Admin Explicit Activation & Verified Connection Probe (ssoProviderType != "")
	cleanProviderType := strings.TrimSpace(ssoProviderType)
	cleanDisplayName := strings.TrimSpace(ssoDisplayName)
	effectiveSSO := hasSSO && cleanProviderType != ""
	allowedMethods := []string{"password"}
	authMode := "PASSWORD_ONLY"
	if effectiveSSO {
		idpAlias := "sso-" + strings.ToLower(strings.TrimSpace(activeSlg))
		allowedMethods = append(allowedMethods, idpAlias)
		authMode = "HYBRID_SSO"
		if enforceSso {
			authMode = "SSO_ENFORCED"
		}
	} else {
		cleanProviderType = ""
		cleanDisplayName = ""
	}
	if allowSocialLogin {
		allowedMethods = append(allowedMethods, "google", "github")
	}

	out := &TenantContextResponse{
		ID:                 id,
		Name:               name,
		Slug:               requestedSlug,
		IsAlias:            isAlias,
		RealmKey:           realmKey,
		LogoURL:            logoURL,
		Plan:               planCode,
		PlanDisplayName:    mapPlanDisplayName(planCode),
		AuthMode:           authMode,
		Status:             status,
		HasSSO:             effectiveSSO,
		AllowSocialLogin:   allowSocialLogin,
		GoogleHostedDomain: strings.ToLower(strings.TrimSpace(googleHostedDomain)),
		AllowedMethods:     allowedMethods,
		MFARequired:        effectiveMfaRequired,
		EnforceSSO:         enforceSso && effectiveSSO,
		AllowBreakGlass:    allowBreakGlass,
		SSOProviderType:            cleanProviderType,
		SSODisplayName:             cleanDisplayName,
		IPAllowlistCIDRs:           ipAllowlistCidrs,
		AllowedCountries:           allowedCountries,
		IPPolicyMode:               ipPolicyMode,
		AllowBreakGlassIPBypass:    allowBreakGlassIPBypass,
		IPAllowlistPlatformAllowed: ipAllowlistPlatformAllowed,
	}
	if isAlias && activeSlg != requestedSlug {
		out.TargetSlug = activeSlg
	} else {
		out.Slug = activeSlg
	}
	return out, nil
}

func mapPlanDisplayName(planCode string) string {
	switch strings.ToUpper(strings.TrimSpace(planCode)) {
	case "FREE":
		return "STARTER TRIAL"
	case "STARTER", "BASIC":
		return "STARTER ISP"
	case "PRO", "PROFESSIONAL":
		return "PROFESSIONAL ISP"
	case "ENTERPRISE":
		return "ENTERPRISE"
	case "INTERNAL":
		return "SYSTEM ADMIN"
	default:
		return strings.ToUpper(strings.TrimSpace(planCode))
	}
}

// VerifyUserBelongsToOrg checks organization_members and legacy users table as secondary defense.
func (r *PostgresRepository) VerifyUserBelongsToOrg(ctx context.Context, userID, email, organizationID string) (bool, error) {
	if r.db == nil || organizationID == "" {
		return false, nil
	}
	const q = `
		SELECT EXISTS (
			SELECT 1
			FROM organization_members om
			JOIN users u ON u.id = om.user_id
			WHERE om.organization_id = $1::uuid
			  AND om.status = 'ACTIVE'
			  AND (u.id::text = $2 OR LOWER(u.email) = LOWER($3))
		) OR EXISTS (
			SELECT 1
			FROM users
			WHERE organization_id = $1::uuid
			  AND (id::text = $2 OR LOWER(email) = LOWER($3))
		)
	`
	var ok bool
	err := r.db.QueryRow(ctx, q, organizationID, userID, email).Scan(&ok)
	return ok, err
}

// CheckMembershipStatus returns the membership status ("ACTIVE", "INVITED", etc.) or empty string if not found.
func (r *PostgresRepository) CheckMembershipStatus(ctx context.Context, userID, email, organizationID string) (string, error) {
	if r.db == nil || organizationID == "" {
		return "", nil
	}
	const q = `
		SELECT om.status
		FROM organization_members om
		JOIN users u ON u.id = om.user_id
		WHERE om.organization_id = $1::uuid
		  AND (u.id::text = $2 OR LOWER(u.email) = LOWER($3))
		  AND (om.status = 'ACTIVE' OR (om.status = 'INVITED' AND (om.invitation_expires_at IS NULL OR om.invitation_expires_at > NOW())))
		ORDER BY CASE WHEN om.status = 'ACTIVE' THEN 1 ELSE 2 END
		LIMIT 1
	`
	var status string
	err := r.db.QueryRow(ctx, q, organizationID, userID, email).Scan(&status)
	if errors.Is(err, pgx.ErrNoRows) {
		const userQ = `
			SELECT status FROM users
			WHERE organization_id = $1::uuid
			  AND (id::text = $2 OR LOWER(email) = LOWER($3))
			LIMIT 1
		`
		var userStatus string
		if uErr := r.db.QueryRow(ctx, userQ, organizationID, userID, email).Scan(&userStatus); uErr == nil {
			return userStatus, nil
		}
		return "", nil
	}
	return status, err
}

// SyncUserJIT performs parameterized JIT upsert of authenticated user metadata into ftth_gis.users.
func (r *PostgresRepository) SyncUserJIT(ctx context.Context, in JITUserSyncInput) error {
	if r.db == nil || strings.TrimSpace(in.UserID) == "" || strings.TrimSpace(in.Email) == "" {
		return nil
	}

	var orgIDPtr *string
	if cleanOrgID := strings.TrimSpace(in.OrganizationID); cleanOrgID != "" {
		orgIDPtr = &cleanOrgID
	}

	targetRoleName := resolveCanonicalRoleName(in.Roles)
	var roleID int64
	err := r.db.QueryRow(
		ctx,
		`SELECT id FROM roles WHERE LOWER(name) = LOWER($1) ORDER BY is_system_role DESC, id ASC LIMIT 1`,
		targetRoleName,
	).Scan(&roleID)
	if err != nil {
		// Fallback to viewer role if specific role was not found
		if fbErr := r.db.QueryRow(
			ctx,
			`SELECT id FROM roles WHERE LOWER(name) = 'viewer' ORDER BY is_system_role DESC, id ASC LIMIT 1`,
		).Scan(&roleID); fbErr != nil {
			return nil
		}
	}

	username := strings.TrimSpace(in.Username)
	if username == "" {
		username = strings.TrimSpace(in.Email)
	}
	fullName := strings.TrimSpace(in.FullName)
	if fullName == "" {
		fullName = username
	}
	clientIP := strings.TrimSpace(in.ClientIP)
	if len(clientIP) > 45 {
		clientIP = clientIP[:45]
	}

	// First try updating existing user matched by ID or email to avoid unique email constraint conflicts
	const updateExistingSQL = `
		UPDATE users
		SET last_login_at = NOW(),
		    last_login_ip = $3,
		    mfa_enabled = CASE WHEN $4 THEN TRUE ELSE mfa_enabled END,
		    updated_at = NOW()
		WHERE id = $1::uuid OR LOWER(email) = LOWER($2)
	`
	tag, err := r.db.Exec(ctx, updateExistingSQL, in.UserID, in.Email, clientIP, in.MFAUsed)
	if err == nil && tag.RowsAffected() > 0 {
		r.upsertUserDeviceSession(ctx, in.UserID, in.SessionID, in.UserAgent, clientIP)
		return nil
	}

	const insertSQL = `
		INSERT INTO users (
			id, email, username, full_name, organization_id, role_id,
			status, mfa_enabled, last_login_at, last_login_ip,
			timezone, locale, created_at, updated_at
		)
		VALUES (
			$1::uuid, $2, $3, $4, $5::uuid, $6,
			'ACTIVE', $7, NOW(), $8,
			'Asia/Jakarta', 'id', NOW(), NOW()
		)
		ON CONFLICT (id) DO UPDATE SET
			last_login_at = NOW(),
			last_login_ip = EXCLUDED.last_login_ip,
			mfa_enabled = CASE WHEN EXCLUDED.mfa_enabled THEN TRUE ELSE users.mfa_enabled END,
			updated_at = NOW()
	`
	_, execErr := r.db.Exec(
		ctx,
		insertSQL,
		in.UserID,
		strings.TrimSpace(in.Email),
		username,
		fullName,
		orgIDPtr,
		roleID,
		in.MFAUsed,
		clientIP,
	)
	if execErr == nil {
		r.upsertUserDeviceSession(ctx, in.UserID, in.SessionID, in.UserAgent, clientIP)
	}
	return execErr
}

func (r *PostgresRepository) upsertUserDeviceSession(ctx context.Context, userID, sessionID, userAgent, clientIP string) {
	if r.db == nil || strings.TrimSpace(userID) == "" {
		return
	}
	browser, osName := parseUserAgentMetadata(userAgent)
	ip := strings.TrimSpace(clientIP)
	if ip == "" {
		ip = "127.0.0.1"
	}
	fp := computeDeviceFingerprint(sessionID, browser, osName, ip)

	const upsertDeviceSQL = `
		INSERT INTO user_devices (
			user_id, device_fingerprint, browser, os, ip_address, verified, last_used_at, created_at
		)
		VALUES ($1::uuid, $2, $3, $4, $5, TRUE, NOW(), NOW())
		ON CONFLICT (user_id, device_fingerprint) DO UPDATE SET
			browser = EXCLUDED.browser,
			os = EXCLUDED.os,
			ip_address = EXCLUDED.ip_address,
			verified = TRUE,
			last_used_at = NOW()
	`
	_, _ = r.db.Exec(ctx, upsertDeviceSQL, userID, fp, browser, osName, ip)
}

func parseUserAgentMetadata(ua string) (string, string) {
	clean := strings.TrimSpace(ua)
	browser := "Web Browser"
	osName := "Desktop OS"
	if clean == "" {
		return browser, osName
	}

	switch {
	case strings.Contains(clean, "Edg/"):
		browser = "Microsoft Edge"
	case strings.Contains(clean, "OPR/") || strings.Contains(clean, "Opera"):
		browser = "Opera"
	case strings.Contains(clean, "Chrome/"):
		browser = "Google Chrome"
	case strings.Contains(clean, "Firefox/"):
		browser = "Mozilla Firefox"
	case strings.Contains(clean, "Safari/"):
		browser = "Apple Safari"
	}

	switch {
	case strings.Contains(clean, "Windows"):
		osName = "Windows"
	case strings.Contains(clean, "Android"):
		osName = "Android"
	case strings.Contains(clean, "iPhone") || strings.Contains(clean, "iPad"):
		osName = "iOS"
	case strings.Contains(clean, "Macintosh") || strings.Contains(clean, "Mac OS X"):
		osName = "macOS"
	case strings.Contains(clean, "Linux"):
		osName = "Linux"
	}

	return browser, osName
}

func computeDeviceFingerprint(sessionID, browser, osName, clientIP string) string {
	cleanSid := strings.TrimSpace(sessionID)
	if cleanSid != "" {
		return "kc-" + cleanSid
	}
	sum := sha256.Sum256([]byte(browser + "|" + osName + "|" + clientIP))
	return "fp-" + hex.EncodeToString(sum[:8])
}

func resolveCanonicalRoleName(roles []string) string {
	set := make(map[string]struct{}, len(roles))
	for _, r := range roles {
		low := strings.ToLower(strings.TrimSpace(r))
		if low != "" {
			set[low] = struct{}{}
		}
	}
	priority := []string{
		"super_admin", "system_support", "account_manager", "system_auditor",
		"admin", "noc", "finance", "surveyor", "technician", "helpdesk", "viewer",
	}
	for _, p := range priority {
		if _, ok := set[p]; ok {
			return p
		}
	}
	return "viewer"
}

// FindUserForPasswordReset locates a user by email or username, resolving their realm and tenant slug
func (r *PostgresRepository) FindUserForPasswordReset(
	ctx context.Context,
	identifier, tenantSlug, plane string,
) (*ResetTokenData, error) {
	if r.db == nil {
		return nil, errors.New("database connection not available")
	}

	cleanID := strings.ToLower(strings.TrimSpace(identifier))
	if cleanID == "" {
		return nil, errors.New("identifier cannot be empty")
	}

	var query string
	var args []any

	if strings.EqualFold(plane, "PLATFORM") || tenantSlug == "system" {
		query = `
			SELECT u.id::text, u.email, u.username,
			       COALESCE(NULLIF(TRIM(u.full_name), ''), u.username) AS full_name,
			       'ftth-realm' AS realm_key, 'system' AS tenant_slug
			FROM users u
			WHERE (LOWER(u.email) = $1 OR LOWER(u.username) = $1)
			  AND u.status != 'DELETED'
			LIMIT 1
		`
		args = []any{cleanID}
	} else if tenantSlug != "" {
		query = `
			SELECT u.id::text, u.email, u.username,
			       COALESCE(NULLIF(TRIM(u.full_name), ''), u.username) AS full_name,
			       COALESCE(NULLIF(TRIM(o.realm_key), ''), 'k2net-tenants') AS realm_key,
			       o.slug AS tenant_slug
			FROM users u
			JOIN organizations o ON u.organization_id = o.id
			WHERE (LOWER(u.email) = $1 OR LOWER(u.username) = $1)
			  AND o.slug = $2
			  AND u.status != 'DELETED'
			LIMIT 1
		`
		args = []any{cleanID, strings.ToLower(tenantSlug)}
	} else {
		query = `
			SELECT u.id::text, u.email, u.username,
			       COALESCE(NULLIF(TRIM(u.full_name), ''), u.username) AS full_name,
			       COALESCE(NULLIF(TRIM(o.realm_key), ''), 'k2net-tenants') AS realm_key,
			       COALESCE(o.slug, '') AS tenant_slug
			FROM users u
			LEFT JOIN organizations o ON u.organization_id = o.id
			WHERE (LOWER(u.email) = $1 OR LOWER(u.username) = $1)
			  AND u.status != 'DELETED'
			LIMIT 1
		`
		args = []any{cleanID}
	}

	var data ResetTokenData
	err := r.db.QueryRow(ctx, query, args...).Scan(
		&data.UserID,
		&data.Email,
		&data.Username,
		&data.FullName,
		&data.Realm,
		&data.TenantSlug,
	)
	if err != nil {
		return nil, err
	}
	return &data, nil
}

// CompleteAccountActivation sets user and organization status to ACTIVE upon magic link submission
func (r *PostgresRepository) CompleteAccountActivation(ctx context.Context, userID, orgID string) error {
	if r.db == nil {
		return errors.New("database connection not available")
	}

	tx, err := r.db.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)

	if userID != "" {
		_, err = tx.Exec(ctx, `UPDATE users SET status = 'ACTIVE', updated_at = NOW() WHERE id = $1::uuid`, userID)
		if err != nil {
			return err
		}
	}

	if orgID != "" {
		_, err = tx.Exec(ctx, `UPDATE organizations SET status = 'ACTIVE' WHERE id = $1::uuid AND status = 'PENDING_ACTIVATION'`, orgID)
		if err != nil {
			return err
		}
	}

	return tx.Commit(ctx)
}

// GetUserWorkspaces queries all active workspaces associated with a user.
func (r *PostgresRepository) GetUserWorkspaces(ctx context.Context, userID, email string) ([]UserWorkspace, error) {
	if r.db == nil || (userID == "" && email == "") {
		return nil, nil
	}

	const q = `
		SELECT 
			org.id::text,
			org.name,
			org.slug,
			COALESCE(om.role_name, 'viewer'),
			om.status,
			om.is_default,
			COALESCE(u.last_active_organization_id = org.id, false) AS is_active
		FROM organization_members om
		JOIN organizations org ON org.id = om.organization_id
		JOIN users u ON u.id = om.user_id
		WHERE (u.id::text = $1 OR LOWER(u.email) = LOWER($2))
		  AND om.status = 'ACTIVE'
		  AND org.deleted_at IS NULL
		ORDER BY om.is_default DESC, om.joined_at ASC
	`
	rows, err := r.db.Query(ctx, q, userID, email)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var workspaces []UserWorkspace
	for rows.Next() {
		var w UserWorkspace
		if err := rows.Scan(
			&w.OrganizationID,
			&w.OrganizationName,
			&w.OrganizationSlug,
			&w.RoleName,
			&w.Status,
			&w.IsDefault,
			&w.IsActiveContext,
		); err != nil {
			return nil, err
		}
		w.CanonicalDomain = w.OrganizationSlug + ".kdua.net"
		workspaces = append(workspaces, w)
	}

	return workspaces, rows.Err()
}

// SwitchUserContext verifies user membership and updates last_active_organization_id.
func (r *PostgresRepository) SwitchUserContext(ctx context.Context, userID, targetOrgID string) (*TenantContextResponse, error) {
	if r.db == nil || userID == "" || targetOrgID == "" {
		return nil, errors.New("invalid arguments for context switch")
	}

	var belongs bool
	var orgSlug string
	checkQuery := `
		SELECT 
			EXISTS (
				SELECT 1 FROM organization_members om
				WHERE om.user_id = $1::uuid 
				  AND om.organization_id = $2::uuid 
				  AND om.status = 'ACTIVE'
			),
			org.slug
		FROM organizations org
		WHERE org.id = $2::uuid AND org.deleted_at IS NULL
	`
	err := r.db.QueryRow(ctx, checkQuery, userID, targetOrgID).Scan(&belongs, &orgSlug)
	if err != nil {
		return nil, err
	}
	if !belongs {
		return nil, errors.New("user is not an active member of target workspace")
	}

	_, _ = r.db.Exec(ctx, `UPDATE users SET last_active_organization_id = $1::uuid, updated_at = NOW() WHERE id = $2::uuid`, targetOrgID, userID)

	return r.ResolveTenantContext(ctx, orgSlug)
}

// DiscoverSsoByEmail inspects email domain mappings and resolves tenant SSO IdP context strictly within the specified tenant workspace.
func (r *PostgresRepository) DiscoverSsoByEmail(ctx context.Context, email string, tenantSlug string) (*SsoDiscoveryResponse, error) {
	email = strings.TrimSpace(email)
	parts := strings.Split(email, "@")
	if len(parts) != 2 || parts[1] == "" {
		return &SsoDiscoveryResponse{SSOAvailable: false}, nil
	}
	domain := strings.ToLower(strings.TrimSpace(parts[1]))
	tenantSlug = strings.ToLower(strings.TrimSpace(tenantSlug))

	// Tenant-Scoped Isolation: HRD must be scoped to an active tenant to prevent cross-tenant discovery and tenant enumeration
	if tenantSlug == "" || tenantSlug == "system" {
		return &SsoDiscoveryResponse{SSOAvailable: false, EmailDomain: domain}, nil
	}

	cacheKey := fmt.Sprintf("auth:sso-disc:%s:%s", tenantSlug, domain)
	if r.rdb != nil {
		if cached, err := r.rdb.Get(ctx, cacheKey).Result(); err == nil && cached != "" {
			var out SsoDiscoveryResponse
			if jsonErr := json.Unmarshal([]byte(cached), &out); jsonErr == nil {
				return &out, nil
			}
		}
	}

	if r.db == nil {
		return &SsoDiscoveryResponse{SSOAvailable: false, EmailDomain: domain}, nil
	}

	const discoverySQL = `
		SELECT
			osc.enforce_sso,
			osc.allow_break_glass_bypass,
			COALESCE(osc.provider_type, 'OIDC_CUSTOM'),
			COALESCE(osc.display_name, ''),
			o.slug,
			o.name,
			(
				COALESCE(o.is_platform_root, false) = true
				OR UPPER(COALESCE(sp.name, 'FREE')) = 'ENTERPRISE'
				OR (
					COALESCE(sp.has_sso, false) = true
					AND (lic.id IS NULL OR COALESCE(lic.feature_sso_enabled, true) = true)
				)
				OR (
					lic.id IS NOT NULL
					AND COALESCE(lic.feature_sso_enabled, false) = true
					AND UPPER(COALESCE(lic.activation_type, 'ONLINE')) <> 'ONLINE'
				)
			) AS sso_entitled
		FROM organization_sso_configs osc
		JOIN organizations o ON osc.organization_id = o.id
		JOIN organization_verified_domains ovd
			ON ovd.organization_id = osc.organization_id
		   AND ovd.status = 'VERIFIED'
		   AND LOWER(ovd.domain) = LOWER($1)
		LEFT JOIN subscription_plans sp ON o.plan_id = sp.id
		LEFT JOIN LATERAL (
			SELECT tl.id, tl.feature_sso_enabled, tl.activation_type
			FROM tenant_licenses tl
			WHERE tl.organization_id = o.id
			  AND tl.status IN ('ACTIVE', 'GRACE_PERIOD')
			  AND (tl.valid_until IS NULL OR tl.valid_until > NOW() OR (tl.grace_period_until IS NOT NULL AND tl.grace_period_until > NOW()))
			ORDER BY tl.created_at DESC
			LIMIT 1
		) lic ON true
		WHERE osc.status = 'ACTIVE'
		  AND UPPER(COALESCE(osc.last_test_status, '')) = 'SUCCESS'
		  AND TRIM(COALESCE(osc.provider_type, '')) <> ''
		  AND (TRIM(COALESCE(osc.client_id, '')) <> '' OR TRIM(COALESCE(osc.single_sign_on_url, '')) <> '')
		  AND o.deleted_at IS NULL
		  AND o.status = 'ACTIVE'
		  AND o.slug = $2
		ORDER BY osc.updated_at DESC
		LIMIT 1
	`

	var (
		enforceSso      bool
		allowBreakGlass bool
		providerType    string
		displayName     string
		orgSlug         string
		orgName         string
		ssoEntitled     bool
	)

	err := r.db.QueryRow(ctx, discoverySQL, domain, tenantSlug).Scan(
		&enforceSso,
		&allowBreakGlass,
		&providerType,
		&displayName,
		&orgSlug,
		&orgName,
		&ssoEntitled,
	)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			res := &SsoDiscoveryResponse{SSOAvailable: false, EmailDomain: domain}
			if r.rdb != nil {
				if raw, mErr := json.Marshal(res); mErr == nil {
					_ = r.rdb.Set(ctx, cacheKey, string(raw), 15*time.Second).Err()
				}
			}
			return res, nil
		}
		return nil, err
	}

	if !ssoEntitled {
		return &SsoDiscoveryResponse{SSOAvailable: false, EmailDomain: domain}, nil
	}

	if displayName == "" {
		displayName = providerType
	}

	idpAlias := "sso-" + strings.ToLower(strings.TrimSpace(orgSlug))
	resp := &SsoDiscoveryResponse{
		SSOAvailable:     true,
		EnforceSSO:       enforceSso,
		AllowBreakGlass:  allowBreakGlass,
		ProviderType:     providerType,
		DisplayName:      displayName,
		OrganizationSlug: orgSlug,
		OrganizationName: orgName,
		IDPHint:          idpAlias,
		RedirectURL:      fmt.Sprintf("https://%s.kdua.net/login", orgSlug),
		EmailDomain:      domain,
	}

	if r.rdb != nil {
		if raw, mErr := json.Marshal(resp); mErr == nil {
			_ = r.rdb.Set(ctx, cacheKey, string(raw), 15*time.Second).Err()
		}
	}

	return resp, nil
}

// GetUserWebauthnCredentials queries registered FIDO2 passkeys for a given user.
func (r *PostgresRepository) GetUserWebauthnCredentials(ctx context.Context, userID string) ([]WebauthnCredentialModel, error) {
	if r.db == nil || strings.TrimSpace(userID) == "" {
		return nil, nil
	}
	query := `
		SELECT id::text, user_id::text, credential_id, COALESCE(public_key_pem, ''), algorithm, sign_counter, device_name
		FROM user_webauthn_credentials
		WHERE user_id::text = $1
		ORDER BY created_at DESC
	`
	rows, err := r.db.Query(ctx, query, strings.TrimSpace(userID))
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var creds []WebauthnCredentialModel
	for rows.Next() {
		var c WebauthnCredentialModel
		if err := rows.Scan(&c.ID, &c.UserID, &c.CredentialID, &c.PublicKeyPEM, &c.Algorithm, &c.SignCounter, &c.DeviceName); err == nil {
			creds = append(creds, c)
		}
	}
	return creds, nil
}

// GetDiscoverableWebauthnCredentials queries registered FIDO2 passkeys scoped to a plane/tenant (and optional username hint).
func (r *PostgresRepository) GetDiscoverableWebauthnCredentials(ctx context.Context, plane, tenantSlug, username string) ([]WebauthnCredentialModel, error) {
	if r.db == nil {
		return nil, nil
	}
	cleanPlane := strings.ToUpper(strings.TrimSpace(plane))
	cleanSlug := strings.ToLower(strings.TrimSpace(tenantSlug))
	cleanUser := strings.ToLower(strings.TrimSpace(username))

	scanCredRows := func(query string, args ...any) ([]WebauthnCredentialModel, error) {
		rows, err := r.db.Query(ctx, query, args...)
		if err != nil {
			return nil, err
		}
		defer rows.Close()
		var creds []WebauthnCredentialModel
		for rows.Next() {
			var c WebauthnCredentialModel
			if err := rows.Scan(&c.ID, &c.UserID, &c.CredentialID, &c.PublicKeyPEM, &c.Algorithm, &c.SignCounter, &c.DeviceName); err == nil {
				creds = append(creds, c)
			}
		}
		return creds, nil
	}

	if cleanPlane == "PLATFORM" || cleanSlug == "system" {
		if cleanUser != "" {
			qUser := `
				SELECT uwc.id::text, uwc.user_id::text, uwc.credential_id, COALESCE(uwc.public_key_pem, ''), uwc.algorithm, uwc.sign_counter, uwc.device_name
				FROM user_webauthn_credentials uwc
				JOIN users u ON u.id = uwc.user_id
				LEFT JOIN roles rl ON u.role_id = rl.id
				WHERE u.status = 'ACTIVE'
				  AND (UPPER(COALESCE(rl.scope, 'SYSTEM')) = 'SYSTEM' OR u.organization_id IS NULL)
				  AND (LOWER(u.email) = $1 OR LOWER(u.username) = $1)
				ORDER BY uwc.last_used_at DESC NULLS LAST, uwc.created_at DESC
				LIMIT 32
			`
			if creds, err := scanCredRows(qUser, cleanUser); err == nil && len(creds) > 0 {
				return creds, nil
			}
		}
		qAllPlatform := `
			SELECT uwc.id::text, uwc.user_id::text, uwc.credential_id, COALESCE(uwc.public_key_pem, ''), uwc.algorithm, uwc.sign_counter, uwc.device_name
			FROM user_webauthn_credentials uwc
			JOIN users u ON u.id = uwc.user_id
			LEFT JOIN roles rl ON u.role_id = rl.id
			WHERE u.status = 'ACTIVE'
			  AND (UPPER(COALESCE(rl.scope, 'SYSTEM')) = 'SYSTEM' OR u.organization_id IS NULL)
			ORDER BY uwc.last_used_at DESC NULLS LAST, uwc.created_at DESC
			LIMIT 32
		`
		return scanCredRows(qAllPlatform)
	}

	if cleanSlug == "" {
		return nil, nil
	}

	const tenantBaseWhere = `
		u.status = 'ACTIVE'
		AND (
			EXISTS (
				SELECT 1 FROM organization_members om
				JOIN organizations o ON o.id = om.organization_id
				LEFT JOIN organization_slug_aliases osa ON osa.organization_id = o.id
				WHERE om.user_id = u.id
				  AND om.status = 'ACTIVE'
				  AND o.deleted_at IS NULL
				  AND (o.slug = $1 OR osa.old_slug = $1)
			)
			OR EXISTS (
				SELECT 1 FROM organizations o
				LEFT JOIN organization_slug_aliases osa ON osa.organization_id = o.id
				WHERE o.id = u.organization_id
				  AND o.deleted_at IS NULL
				  AND (o.slug = $1 OR osa.old_slug = $1)
			)
		)
	`

	if cleanUser != "" {
		qTenantUser := `
			SELECT uwc.id::text, uwc.user_id::text, uwc.credential_id, COALESCE(uwc.public_key_pem, ''), uwc.algorithm, uwc.sign_counter, uwc.device_name
			FROM user_webauthn_credentials uwc
			JOIN users u ON u.id = uwc.user_id
			WHERE ` + tenantBaseWhere + `
			  AND (LOWER(u.email) = $2 OR LOWER(u.username) = $2)
			ORDER BY uwc.last_used_at DESC NULLS LAST, uwc.created_at DESC
			LIMIT 32
		`
		if creds, err := scanCredRows(qTenantUser, cleanSlug, cleanUser); err == nil && len(creds) > 0 {
			return creds, nil
		}
	}

	qTenantAll := `
		SELECT uwc.id::text, uwc.user_id::text, uwc.credential_id, COALESCE(uwc.public_key_pem, ''), uwc.algorithm, uwc.sign_counter, uwc.device_name
		FROM user_webauthn_credentials uwc
		JOIN users u ON u.id = uwc.user_id
		WHERE ` + tenantBaseWhere + `
		ORDER BY uwc.last_used_at DESC NULLS LAST, uwc.created_at DESC
		LIMIT 32
	`
	return scanCredRows(qTenantAll, cleanSlug)
}

// GetWebauthnCredentialByCredentialID locates a registered FIDO2 credential and its owning user by credential_id.
func (r *PostgresRepository) GetWebauthnCredentialByCredentialID(ctx context.Context, credentialID string) (*WebauthnCredentialOwner, error) {
	if r.db == nil || strings.TrimSpace(credentialID) == "" {
		return nil, nil
	}
	const query = `
		SELECT
			uwc.credential_id,
			COALESCE(uwc.public_key_pem, ''),
			uwc.algorithm,
			uwc.sign_counter,
			COALESCE(uwc.device_name, 'Passkey'),
			u.id::text,
			u.email,
			u.username,
			COALESCE(NULLIF(TRIM(u.full_name), ''), u.username) AS full_name,
			COALESCE(u.status, 'ACTIVE') AS user_status,
			COALESCE(u.organization_id::text, ''),
			COALESCE(rl.name, 'viewer') AS role_name,
			COALESCE(rl.scope, 'TENANT') AS role_scope
		FROM user_webauthn_credentials uwc
		JOIN users u ON u.id = uwc.user_id
		LEFT JOIN roles rl ON u.role_id = rl.id
		WHERE uwc.credential_id = $1
		LIMIT 1
	`
	var out WebauthnCredentialOwner
	err := r.db.QueryRow(ctx, query, strings.TrimSpace(credentialID)).Scan(
		&out.CredentialID,
		&out.PublicKeyPEM,
		&out.Algorithm,
		&out.SignCounter,
		&out.DeviceName,
		&out.UserID,
		&out.Email,
		&out.Username,
		&out.FullName,
		&out.UserStatus,
		&out.OrganizationID,
		&out.RoleName,
		&out.RoleScope,
	)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return nil, nil
		}
		return nil, err
	}
	return &out, nil
}

// UpdateWebauthnSignCounter updates the FIDO2 counter to prevent replay cloning attacks.
func (r *PostgresRepository) UpdateWebauthnSignCounter(ctx context.Context, credentialID string, newCounter int64) error {
	if r.db == nil || strings.TrimSpace(credentialID) == "" {
		return nil
	}
	query := `
		UPDATE user_webauthn_credentials
		SET sign_counter = $2, last_used_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP
		WHERE credential_id = $1
	`
	_, err := r.db.Exec(ctx, query, credentialID, newCounter)
	return err
}

// IsUserMfaEnabled checks if the user has mfa_enabled = true in users table.
func (r *PostgresRepository) IsUserMfaEnabled(ctx context.Context, userID string) (bool, error) {
	if r.db == nil || strings.TrimSpace(userID) == "" {
		return false, nil
	}
	var enabled bool
	query := `SELECT mfa_enabled FROM users WHERE id::text = $1 LIMIT 1`
	err := r.db.QueryRow(ctx, query, strings.TrimSpace(userID)).Scan(&enabled)
	if err != nil {
		return false, nil
	}
	return enabled, nil
}

// HasActiveBackupCodes returns true if the user has at least 1 unused offline backup code.
func (r *PostgresRepository) HasActiveBackupCodes(ctx context.Context, userID string) (bool, error) {
	if r.db == nil || strings.TrimSpace(userID) == "" {
		return false, nil
	}
	var count int64
	query := `SELECT COUNT(*) FROM user_mfa_backup_codes WHERE user_id::text = $1 AND is_used = false`
	err := r.db.QueryRow(ctx, query, strings.TrimSpace(userID)).Scan(&count)
	if err != nil {
		return false, err
	}
	return count > 0, nil
}

// VerifyAndBurnBackupCode matches the candidate code against user's unused backup codes.
// Upon match, it atomically marks the code as used and returns true.
func (r *PostgresRepository) VerifyAndBurnBackupCode(ctx context.Context, userID string, rawCode string, clientIP string) (bool, error) {
	if r.db == nil || strings.TrimSpace(userID) == "" || strings.TrimSpace(rawCode) == "" {
		return false, nil
	}
	cleanCode := strings.ToUpper(strings.TrimSpace(rawCode))
	cleanCode = strings.ReplaceAll(cleanCode, " ", "")
	// If submitted without dash (e.g. XXXXXXXX), format as XXXX-XXXX
	if len(cleanCode) == 8 && !strings.Contains(cleanCode, "-") {
		cleanCode = cleanCode[:4] + "-" + cleanCode[4:]
	}

	query := `SELECT id::text, code_hash FROM user_mfa_backup_codes WHERE user_id::text = $1 AND is_used = false`
	rows, err := r.db.Query(ctx, query, strings.TrimSpace(userID))
	if err != nil {
		return false, err
	}
	defer rows.Close()

	var matchedID string
	for rows.Next() {
		var id, codeHash string
		if err := rows.Scan(&id, &codeHash); err == nil {
			if err := bcrypt.CompareHashAndPassword([]byte(codeHash), []byte(cleanCode)); err == nil {
				matchedID = id
				break
			}
		}
	}

	if matchedID == "" {
		return false, nil
	}

	burnQuery := `UPDATE user_mfa_backup_codes SET is_used = true, used_at = CURRENT_TIMESTAMP, used_ip = $1, updated_at = CURRENT_TIMESTAMP WHERE id::text = $2 AND is_used = false`
	tag, err := r.db.Exec(ctx, burnQuery, clientIP, matchedID)
	if err != nil {
		return false, err
	}
	return tag.RowsAffected() > 0, nil
}




