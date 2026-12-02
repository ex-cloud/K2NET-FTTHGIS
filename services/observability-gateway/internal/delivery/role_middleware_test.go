package delivery

import (
	"encoding/base64"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"testing"

	"gateways/shared/middleware"
	"github.com/gin-gonic/gin"
)

func createTestJWT(claims jwtClaims) string {
	header := base64.RawURLEncoding.EncodeToString([]byte(`{"alg":"RS256","typ":"JWT"}`))
	claimsBytes, _ := json.Marshal(claims)
	payload := base64.RawURLEncoding.EncodeToString(claimsBytes)
	signature := base64.RawURLEncoding.EncodeToString([]byte("dummy-signature"))
	return header + "." + payload + "." + signature
}

func TestRequireRoleMiddleware(t *testing.T) {
	gin.SetMode(gin.TestMode)
	t.Setenv("GATEWAY_TOKEN", "test-internal-mesh-secret")
	middleware.InitAuthToken()
	defer os.Unsetenv("GATEWAY_TOKEN")

	r := gin.New()
	r.Use(middleware.TenantContextMiddleware())
	r.Use(RequireRole("admin", "noc"))
	r.GET("/api/v1/metrics", func(c *gin.Context) {
		tenantID := c.GetString("tenant_id")
		c.JSON(http.StatusOK, gin.H{"status": "ok", "tenant_id": tenantID})
	})

	// Case 1: Valid Internal Service Mesh Token (no external realm/user headers) -> 200 OK
	req1 := httptest.NewRequest(http.MethodGet, "/api/v1/metrics", nil)
	req1.Header.Set("X-Gateway-Token", "test-internal-mesh-secret")
	w1 := httptest.NewRecorder()
	r.ServeHTTP(w1, req1)
	if w1.Code != http.StatusOK {
		t.Errorf("expected 200 for valid internal mesh token, got %d", w1.Code)
	}

	// Case 1b: Invalid X-Gateway-Token without JWT -> 401 Unauthorized
	req1b := httptest.NewRequest(http.MethodGet, "/api/v1/metrics", nil)
	req1b.Header.Set("X-Gateway-Token", "wrong-token")
	w1b := httptest.NewRecorder()
	r.ServeHTTP(w1b, req1b)
	if w1b.Code != http.StatusUnauthorized {
		t.Errorf("expected 401 for wrong gateway token, got %d", w1b.Code)
	}

	// Case 1c: Kong-proxied tenant viewer with valid X-Gateway-Token MUST NOT skip role check -> 403 Forbidden
	var viewerClaims jwtClaims
	viewerClaims.TenantId = "tenant-ops"
	viewerClaims.RealmAccess.Roles = []string{"viewer"}
	jwtViewer := createTestJWT(viewerClaims)
	req1c := httptest.NewRequest(http.MethodGet, "/api/v1/metrics", nil)
	req1c.Header.Set("X-Gateway-Token", "test-internal-mesh-secret")
	req1c.Header.Set("X-Tenant-Realm", "k2net-tenants")
	req1c.Header.Set("X-User-Id", "viewer-uuid")
	req1c.Header.Set("Authorization", "Bearer "+jwtViewer)
	w1c := httptest.NewRecorder()
	r.ServeHTTP(w1c, req1c)
	if w1c.Code != http.StatusForbidden {
		t.Errorf("expected 403 for Kong-proxied tenant viewer even with X-Gateway-Token, got %d", w1c.Code)
	}

	// Case 2: Missing Token -> 401 Unauthorized
	req2 := httptest.NewRequest(http.MethodGet, "/api/v1/metrics", nil)
	w2 := httptest.NewRecorder()
	r.ServeHTTP(w2, req2)
	if w2.Code != http.StatusUnauthorized {
		t.Errorf("expected 401 for missing token, got %d", w2.Code)
	}

	// Case 3: Valid JWT with Super Admin -> 200 OK
	var superAdminClaims jwtClaims
	superAdminClaims.TenantId = "isp-bandung"
	superAdminClaims.RealmAccess.Roles = []string{"super_admin"}
	jwtSuper := createTestJWT(superAdminClaims)

	req3 := httptest.NewRequest(http.MethodGet, "/api/v1/metrics", nil)
	req3.Header.Set("Authorization", "Bearer "+jwtSuper)
	req3.Header.Set("X-Tenant-Realm", "ftth-realm")
	w3 := httptest.NewRecorder()
	r.ServeHTTP(w3, req3)
	if w3.Code != http.StatusOK {
		t.Errorf("expected 200 for verified platform super_admin role, got %d", w3.Code)
	}

	// Case 4: Insufficient Role -> 403 Forbidden
	var userClaims jwtClaims
	userClaims.RealmAccess.Roles = []string{"viewer"}
	jwtUser := createTestJWT(userClaims)

	req4 := httptest.NewRequest(http.MethodGet, "/api/v1/metrics", nil)
	req4.Header.Set("Authorization", "Bearer "+jwtUser)
	w4 := httptest.NewRecorder()
	r.ServeHTTP(w4, req4)
	if w4.Code != http.StatusForbidden {
		t.Errorf("expected 403 for insufficient role, got %d", w4.Code)
	}

	// Case 5: Non-platform Realm User Claiming super_admin -> 403 Forbidden
	req5 := httptest.NewRequest(http.MethodGet, "/api/v1/metrics", nil)
	req5.Header.Set("Authorization", "Bearer "+jwtSuper)
	req5.Header.Set("X-Tenant-Realm", "tenant-malicious-realm")
	w5 := httptest.NewRecorder()
	r.ServeHTTP(w5, req5)
	if w5.Code != http.StatusForbidden {
		t.Errorf("expected 403 when non-platform realm claims super_admin, got %d", w5.Code)
	}
}
