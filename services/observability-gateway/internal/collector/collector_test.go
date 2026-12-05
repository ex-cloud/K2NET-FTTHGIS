package collector

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"

	"gateways/observability-gateway/internal/config"
)

func TestCollectorInitializationAndDnsCheck(t *testing.T) {
	cfg := &config.Config{
		GatewayToken: "test-token",
		BackendUrl:   "http://localhost:9090",
	}

	c := NewCollector(cfg)
	if c == nil {
		t.Fatal("expected non-nil Collector instance")
	}

	// Empty domain must return ERROR / valid=false
	resEmpty, err := c.CheckDns(context.Background(), "")
	if err != nil {
		t.Fatalf("expected nil error from CheckDns, got: %v", err)
	}
	if resEmpty["valid"] != false || resEmpty["status"] != "ERROR" {
		t.Errorf("expected valid:false & status:ERROR for empty domain, got: %+v", resEmpty)
	}

	// Must never return hardcoded Tailscale IP
	resInvalid, _ := c.CheckDns(context.Background(), "nonexistent.invalid.local")
	if resInvalid["ip"] == "100.110.205.109" || resInvalid["resolvedIp"] == "100.110.205.109" {
		t.Fatalf("CheckDns must never return hardcoded Tailscale IP")
	}
}

func TestFetchKongRoutesIncludesNonNullPluginsAndContractFields(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/services":
			json.NewEncoder(w).Encode(map[string]interface{}{
				"data": []map[string]interface{}{
					{"id": "svc-1", "name": "backend-api", "protocol": "http", "host": "backend", "port": 9090, "path": ""},
				},
			})
		case "/plugins":
			json.NewEncoder(w).Encode(map[string]interface{}{
				"data": []map[string]interface{}{
					{"name": "jwt", "enabled": true, "route": map[string]string{"id": "rt-1"}},
					{"name": "rate-limiting", "enabled": true, "service": map[string]string{"id": "svc-1"}},
				},
			})
		case "/routes":
			json.NewEncoder(w).Encode(map[string]interface{}{
				"data": []map[string]interface{}{
					{
						"id":      "rt-1",
						"name":    "backend-api-route",
						"paths":   []string{"/api/v1"},
						"methods": []string{"GET", "POST"},
						"service": map[string]string{"id": "svc-1"},
					},
					{
						"id":      "rt-2",
						"name":    "bare-route",
						"paths":   []string{"/health"},
						"service": map[string]string{"id": "svc-missing"},
					},
				},
			})
		}
	}))
	defer srv.Close()

	c := NewCollector(&config.Config{KongAdminUrl: srv.URL})
	res, err := c.FetchKongRoutes(context.Background())
	if err != nil {
		t.Fatalf("FetchKongRoutes failed: %v", err)
	}
	routes, ok := res["data"].([]map[string]interface{})
	if !ok || len(routes) != 2 {
		t.Fatalf("expected 2 routes, got %#v", res["data"])
	}

	// Route 1 merges route + service plugins
	p1, ok := routes[0]["plugins"].([]string)
	if !ok || len(p1) != 2 {
		t.Fatalf("expected 2 plugins on route 1, got %#v", routes[0]["plugins"])
	}
	if routes[0]["route"] != "/api/v1" || routes[0]["methods"] != "GET, POST" || routes[0]["status"] != "UP" {
		t.Fatalf("unexpected route 1 display fields: %+v", routes[0])
	}

	// Route 2 must still have non-nil empty plugins slice (prevents React r.plugins crash)
	p2, ok := routes[1]["plugins"].([]string)
	if !ok || p2 == nil || len(p2) != 0 {
		t.Fatalf("expected non-nil empty []string plugins on route 2, got %#v", routes[1]["plugins"])
	}
}

func TestFetchNotificationAndMapStatsHonestUnavailableFallbacks(t *testing.T) {
	c := NewCollector(&config.Config{
		GatewayToken:    "test-token",
		NotificationUrl: "http://127.0.0.1:1",
		MapGatewayUrl:   "http://127.0.0.1:1",
	})

	// Unreachable notification-gateway must return honest UNAVAILABLE with 0 metrics (not fake 124/99.2%)
	notifStats, err := c.FetchNotificationStats(context.Background())
	if err != nil {
		t.Fatalf("expected nil error, got %v", err)
	}
	if notifStats["status"] != "UNAVAILABLE" || notifStats["totalSent24h"] != 0 {
		t.Errorf("expected honest UNAVAILABLE/0 fallback, got %+v", notifStats)
	}

	// Unreachable map-gateway must return honest OFFLINE with 0 RPS (not fake 142 RPS)
	mapStats, err := c.FetchMapStats(context.Background())
	if err != nil {
		t.Fatalf("expected nil error, got %v", err)
	}
	if mapStats["status"] != "OFFLINE" || mapStats["tileRps"] != float64(0) {
		t.Errorf("expected honest OFFLINE/0 fallback, got %+v", mapStats)
	}
}

func TestParsePrometheusMetricSumAndDbRingBuffer(t *testing.T) {
	sample := `
# HELP gateway_http_requests_total Total requests
# TYPE gateway_http_requests_total counter
gateway_http_requests_total{method="GET",status="200"} 14
gateway_http_requests_total{method="POST",status="201"} 6
process_resident_memory_bytes 1.5e+07
`
	if got := ParsePrometheusMetricSum(sample, "gateway_http_requests_total"); got != 20 {
		t.Fatalf("expected 20, got %v", got)
	}
	if got := ParsePrometheusMetricSum(sample, "process_resident_memory_bytes"); got != 15000000 {
		t.Fatalf("expected 15000000, got %v", got)
	}

	sampler := NewRollingSampler("", "")
	sampler.RecordDbSample(3, 12, 0, 99.9, 177.7, 48.0)
	hist := sampler.GetDbHistory()
	if len(hist) != 1 || hist[0].Active != 3 || hist[0].Idle != 12 || hist[0].CacheHitPct != 99.9 {
		t.Fatalf("unexpected db ring-buffer snapshot: %+v", hist)
	}
}
