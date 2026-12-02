package middleware

import (
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/gin-gonic/gin"
	"github.com/stretchr/testify/assert"

	"gateways/shared/logger"
)

func setupTestRouter() *gin.Engine {
	logger.InitLogger()
	gin.SetMode(gin.TestMode)
	r := gin.New()
	r.Use(TenantContextMiddleware())
	return r
}

func TestTenantContextMiddleware_PlatformRealm(t *testing.T) {
	r := setupTestRouter()
	r.GET("/api/v1/test", func(c *gin.Context) {
		assert.True(t, IsPlatformScope(c))
		assert.Equal(t, "ftth-realm", GetTenantRealm(c))
		assert.Equal(t, "00000000-0000-0000-0000-000000000000", GetTenantID(c))
		// Platform scope should allow accessing any tenant target
		allowed := EnforceTenantAccess(c, "tenant-abc")
		assert.True(t, allowed)
		c.Status(http.StatusOK)
	})

	req, _ := http.NewRequest(http.MethodGet, "/api/v1/test", nil)
	req.Header.Set(HeaderTenantRealm, "ftth-realm")
	req.Header.Set(HeaderTenantID, "00000000-0000-0000-0000-000000000000")

	w := httptest.NewRecorder()
	r.ServeHTTP(w, req)
	assert.Equal(t, http.StatusOK, w.Code)
}

func TestTenantContextMiddleware_TenantRealm_SameTenant(t *testing.T) {
	r := setupTestRouter()
	r.GET("/api/v1/test", func(c *gin.Context) {
		assert.False(t, IsPlatformScope(c))
		assert.Equal(t, "tenant-realm-xyz", GetTenantRealm(c))
		assert.Equal(t, "tenant-123", GetTenantID(c))
		allowed := EnforceTenantAccess(c, "tenant-123")
		assert.True(t, allowed)
		c.Status(http.StatusOK)
	})

	req, _ := http.NewRequest(http.MethodGet, "/api/v1/test", nil)
	req.Header.Set(HeaderTenantRealm, "tenant-realm-xyz")
	req.Header.Set(HeaderTenantID, "tenant-123")

	w := httptest.NewRecorder()
	r.ServeHTTP(w, req)
	assert.Equal(t, http.StatusOK, w.Code)
}

func TestTenantContextMiddleware_TenantRealm_CrossTenantBlocked(t *testing.T) {
	r := setupTestRouter()
	r.GET("/api/v1/test", func(c *gin.Context) {
		allowed := EnforceTenantAccess(c, "tenant-other")
		if !allowed {
			return
		}
		c.Status(http.StatusOK)
	})

	req, _ := http.NewRequest(http.MethodGet, "/api/v1/test", nil)
	req.Header.Set(HeaderTenantRealm, "tenant-realm-xyz")
	req.Header.Set(HeaderTenantID, "tenant-123")

	w := httptest.NewRecorder()
	r.ServeHTTP(w, req)
	assert.Equal(t, http.StatusForbidden, w.Code)
}

func TestRequirePlatformOrInternalMesh(t *testing.T) {
	r := setupTestRouter()
	r.Use(RequirePlatformOrInternalMesh())
	r.GET("/api/v1/platform-only", func(c *gin.Context) {
		c.Status(http.StatusOK)
	})

	// 1. Internal service mesh caller (no X-Tenant-Realm, no X-User-Id) -> 200 OK
	reqMesh, _ := http.NewRequest(http.MethodGet, "/api/v1/platform-only", nil)
	wMesh := httptest.NewRecorder()
	r.ServeHTTP(wMesh, reqMesh)
	assert.Equal(t, http.StatusOK, wMesh.Code)

	// 2. Platform Control Plane caller (ftth-realm) -> 200 OK
	reqPlatform, _ := http.NewRequest(http.MethodGet, "/api/v1/platform-only", nil)
	reqPlatform.Header.Set(HeaderTenantRealm, PlatformRealmName)
	reqPlatform.Header.Set("X-User-Id", "super-admin-uuid")
	wPlatform := httptest.NewRecorder()
	r.ServeHTTP(wPlatform, reqPlatform)
	assert.Equal(t, http.StatusOK, wPlatform.Code)

	// 3. External tenant caller (k2net-tenants) -> 403 Forbidden
	reqTenant, _ := http.NewRequest(http.MethodGet, "/api/v1/platform-only", nil)
	reqTenant.Header.Set(HeaderTenantRealm, "k2net-tenants")
	reqTenant.Header.Set(HeaderTenantID, "tenant-ops")
	reqTenant.Header.Set("X-User-Id", "tenant-viewer-uuid")
	wTenant := httptest.NewRecorder()
	r.ServeHTTP(wTenant, reqTenant)
	assert.Equal(t, http.StatusForbidden, wTenant.Code)

	// 4. External caller with X-User-Id only (no realm) -> 403 Forbidden
	reqUserOnly, _ := http.NewRequest(http.MethodGet, "/api/v1/platform-only", nil)
	reqUserOnly.Header.Set("X-User-Id", "some-user")
	wUserOnly := httptest.NewRecorder()
	r.ServeHTTP(wUserOnly, reqUserOnly)
	assert.Equal(t, http.StatusForbidden, wUserOnly.Code)
}
