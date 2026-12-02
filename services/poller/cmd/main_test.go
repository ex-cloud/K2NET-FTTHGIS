package main

import (
	"net/http"
	"net/http/httptest"
	"testing"
)

func TestAuthorizePollerAdminRequest(t *testing.T) {
	t.Setenv("GATEWAY_TOKEN", "test-poller-token-123")

	tests := []struct {
		name       string
		headers    map[string]string
		wantOK     bool
		wantStatus int
	}{
		{
			name:       "Missing token rejected with 401",
			headers:    map[string]string{},
			wantOK:     false,
			wantStatus: http.StatusUnauthorized,
		},
		{
			name:       "Invalid token rejected with 401",
			headers:    map[string]string{"X-Gateway-Token": "wrong-token"},
			wantOK:     false,
			wantStatus: http.StatusUnauthorized,
		},
		{
			name:       "Internal mesh call with valid token permitted",
			headers:    map[string]string{"X-Gateway-Token": "test-poller-token-123"},
			wantOK:     true,
			wantStatus: http.StatusOK,
		},
		{
			name: "Platform realm caller via Kong permitted",
			headers: map[string]string{
				"X-Gateway-Token": "test-poller-token-123",
				"X-Tenant-Realm":  "ftth-realm",
				"X-User-Id":       "super-admin-1",
			},
			wantOK:     true,
			wantStatus: http.StatusOK,
		},
		{
			name: "Tenant realm caller via Kong blocked with 403",
			headers: map[string]string{
				"X-Gateway-Token": "test-poller-token-123",
				"X-Tenant-Realm":  "k2net-tenants",
				"X-User-Id":       "tenant-user-1",
			},
			wantOK:     false,
			wantStatus: http.StatusForbidden,
		},
		{
			name: "External caller with X-User-Id but empty realm blocked with 403",
			headers: map[string]string{
				"X-Gateway-Token": "test-poller-token-123",
				"X-User-Id":       "tenant-user-1",
			},
			wantOK:     false,
			wantStatus: http.StatusForbidden,
		},
	}

	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			req := httptest.NewRequest(http.MethodGet, "/api/v1/devices/status", nil)
			for k, v := range tc.headers {
				req.Header.Set(k, v)
			}
			rec := httptest.NewRecorder()

			got := authorizePollerAdminRequest(rec, req)
			if got != tc.wantOK {
				t.Fatalf("got authorizePollerAdminRequest=%v, want %v (body=%s)", got, tc.wantOK, rec.Body.String())
			}
			if !tc.wantOK && rec.Code != tc.wantStatus {
				t.Fatalf("got status %d, want %d", rec.Code, tc.wantStatus)
			}
		})
	}
}
