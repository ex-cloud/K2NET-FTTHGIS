package delivery

import (
	"bytes"
	"net/http"
	"net/http/httptest"
	"testing"

	"gateways/shared/middleware"
	"github.com/gin-gonic/gin"
)

func setupSecurityTestRouter() *gin.Engine {
	gin.SetMode(gin.TestMode)
	r := gin.New()
	r.Use(middleware.TenantContextMiddleware())

	h := NewHTTPHandler(nil, nil, nil, nil)
	api := r.Group("/api/v1")
	{
		api.POST("/audit/events", h.CreateAuditEvent)
		api.POST("/audit/events/kong", h.CreateKongLog)
		api.GET("/audit/archives", h.GetAuditArchives)
		api.GET("/audit/alerts/config", h.GetAlertConfig)
		api.PUT("/audit/alerts/config", h.UpdateAlertConfig)
		api.POST("/audit/alerts/test", h.TestAlert)
		api.GET("/audit/report/user/:userId", h.GetUserAuditReport)
		api.GET("/audit/analytics/summary", h.GetAnalyticsSummary)
		api.POST("/audit/analytics/refresh", h.RefreshSummary)
		api.POST("/audit/export", h.ExportAuditEvents)
	}
	return r
}

func TestAuditLogForgeryBlockedForExternalEdgeCallers(t *testing.T) {
	router := setupSecurityTestRouter()

	cases := []struct {
		name   string
		path   string
		realm  string
		userID string
	}{
		{
			name:   "Tenant user forging POST /api/v1/audit/events",
			path:   "/api/v1/audit/events",
			realm:  "k2net-tenants",
			userID: "tenant-viewer-uuid",
		},
		{
			name:   "Tenant user forging POST /api/v1/audit/events/kong",
			path:   "/api/v1/audit/events/kong",
			realm:  "k2net-tenants",
			userID: "tenant-viewer-uuid",
		},
		{
			name:   "External platform browser forging POST /api/v1/audit/events",
			path:   "/api/v1/audit/events",
			realm:  "ftth-realm",
			userID: "admin-uuid",
		},
		{
			name:   "External caller with X-User-Id only forging POST /api/v1/audit/events",
			path:   "/api/v1/audit/events",
			realm:  "",
			userID: "spoofed-user",
		},
	}

	body := []byte(`{"tenantSlug":"ops","actorId":"admin@kdua.net","action":"FORGED","resourceType":"SYSTEM"}`)
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			req := httptest.NewRequest(http.MethodPost, tc.path, bytes.NewReader(body))
			req.Header.Set("Content-Type", "application/json")
			if tc.realm != "" {
				req.Header.Set("X-Tenant-Realm", tc.realm)
			}
			if tc.userID != "" {
				req.Header.Set("X-User-Id", tc.userID)
			}

			rec := httptest.NewRecorder()
			router.ServeHTTP(rec, req)

			if rec.Code != http.StatusForbidden {
				t.Fatalf("expected 403 Forbidden for %s, got %d (body=%s)", tc.name, rec.Code, rec.Body.String())
			}
		})
	}
}

func TestInternalMeshAuditIngestReachesValidation(t *testing.T) {
	router := setupSecurityTestRouter()
	// Internal mesh caller (no X-Tenant-Realm, no X-User-Id) with malformed JSON should pass the
	// mesh guard and fail at 400 BAD_REQUEST instead of 403 FORBIDDEN.
	req := httptest.NewRequest(http.MethodPost, "/api/v1/audit/events", bytes.NewReader([]byte(`{invalid`)))
	req.Header.Set("Content-Type", "application/json")

	rec := httptest.NewRecorder()
	router.ServeHTTP(rec, req)

	if rec.Code != http.StatusBadRequest {
		t.Fatalf("expected internal mesh caller to pass authz guard and get 400 on invalid JSON, got %d (body=%s)", rec.Code, rec.Body.String())
	}
}

func TestPlatformRestrictedAuditEndpointsBlockTenantScope(t *testing.T) {
	router := setupSecurityTestRouter()

	cases := []struct {
		method string
		path   string
		body   string
	}{
		{http.MethodGet, "/api/v1/audit/archives", ""},
		{http.MethodGet, "/api/v1/audit/alerts/config", ""},
		{http.MethodPut, "/api/v1/audit/alerts/config", `{"enabled":true}`},
		{http.MethodPost, "/api/v1/audit/alerts/test", `{"targetType":"slack","targetUrl":"https://hooks.slack.com/services/x"}`},
		{http.MethodGet, "/api/v1/audit/report/user/victim-user-123", ""},
		{http.MethodPost, "/api/v1/audit/analytics/refresh", ""},
		{http.MethodPost, "/api/v1/audit/export", `{}`},
	}

	for _, tc := range cases {
		t.Run(tc.method+" "+tc.path, func(t *testing.T) {
			req := httptest.NewRequest(tc.method, tc.path, bytes.NewBufferString(tc.body))
			req.Header.Set("Content-Type", "application/json")
			req.Header.Set("X-Tenant-Realm", "k2net-tenants")
			req.Header.Set("X-Tenant-ID", "attacker-tenant")
			req.Header.Set("X-User-Id", "attacker-user")

			rec := httptest.NewRecorder()
			router.ServeHTTP(rec, req)

			if rec.Code != http.StatusForbidden {
				t.Fatalf("expected 403 Forbidden for tenant calling %s %s, got %d (body=%s)", tc.method, tc.path, rec.Code, rec.Body.String())
			}
		})
	}
}

func TestPlatformAdminAllowedOnAlertConfig(t *testing.T) {
	router := setupSecurityTestRouter()

	req := httptest.NewRequest(http.MethodGet, "/api/v1/audit/alerts/config", nil)
	req.Header.Set("X-Tenant-Realm", "ftth-realm")
	req.Header.Set("X-Tenant-ID", "00000000-0000-0000-0000-000000000000")
	req.Header.Set("X-User-Id", "super-admin-uuid")

	rec := httptest.NewRecorder()
	router.ServeHTTP(rec, req)

	if rec.Code != http.StatusOK {
		t.Fatalf("expected 200 OK for platform admin on GET /api/v1/audit/alerts/config, got %d (body=%s)", rec.Code, rec.Body.String())
	}
}

func TestAnalyticsSummaryBlocksTenantWithoutIdentity(t *testing.T) {
	router := setupSecurityTestRouter()

	req := httptest.NewRequest(http.MethodGet, "/api/v1/audit/analytics/summary?tenantSlug=ops", nil)
	req.Header.Set("X-Tenant-Realm", "k2net-tenants")

	rec := httptest.NewRecorder()
	router.ServeHTTP(rec, req)

	if rec.Code != http.StatusForbidden {
		t.Fatalf("expected 403 Forbidden when tenant identity is missing, got %d (body=%s)", rec.Code, rec.Body.String())
	}
}
