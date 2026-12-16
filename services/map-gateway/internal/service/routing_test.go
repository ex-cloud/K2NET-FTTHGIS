package service

import (
	"context"
	"net/http"
	"net/http/httptest"
	"testing"
)

func TestSnapRoute_SuccessFromOsrm(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{
			"code": "Ok",
			"routes": [{
				"distance": 182.4,
				"geometry": {
					"type": "LineString",
					"coordinates": [[107.610, -6.890], [107.6105, -6.8905], [107.611, -6.891]]
				}
			}]
		}`))
	}))
	defer srv.Close()

	svc := NewRoutingService(srv.URL)
	res, err := svc.SnapRoute(context.Background(), SnapRouteRequest{
		Coordinates: [][2]float64{{107.610, -6.890}, {107.611, -6.891}},
		Profile:     "driving",
	})
	if err != nil {
		t.Fatalf("unexpected err: %v", err)
	}
	if !res.Snapped || res.Provider != "osrm" {
		t.Fatalf("expected snapped osrm, got snapped=%v provider=%s", res.Snapped, res.Provider)
	}
	if len(res.Coordinates) != 3 || res.DistanceMeters != 182.4 {
		t.Fatalf("unexpected coords/dist: %+v", res)
	}
}

func TestSnapRoute_GracefulFallbackOnEngineError(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(http.StatusServiceUnavailable)
	}))
	defer srv.Close()

	svc := NewRoutingService(srv.URL)
	res, err := svc.SnapRoute(context.Background(), SnapRouteRequest{
		Coordinates: [][2]float64{{107.610, -6.890}, {107.611, -6.891}},
	})
	if err != nil {
		t.Fatalf("unexpected err: %v", err)
	}
	if res.Snapped || res.Provider != "freehand_fallback" || len(res.Coordinates) != 2 || res.DistanceMeters <= 0 {
		t.Fatalf("expected honest freehand fallback, got %+v", res)
	}
}

func TestSnapRoute_RejectsInvalidWaypoints(t *testing.T) {
	svc := NewRoutingService("http://127.0.0.1:1")
	if _, err := svc.SnapRoute(context.Background(), SnapRouteRequest{Coordinates: [][2]float64{{107.610, -6.890}}}); err == nil {
		t.Fatalf("expected error for <2 waypoints")
	}
}
