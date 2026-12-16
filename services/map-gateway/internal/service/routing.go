package service

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"math"
	"net/http"
	"strings"
	"time"
)

type SnapRouteRequest struct {
	Coordinates [][2]float64 `json:"coordinates"`
	Profile     string       `json:"profile,omitempty"`
}

type SnapRouteResponse struct {
	Snapped        bool         `json:"snapped"`
	Provider       string       `json:"provider"`
	Coordinates    [][2]float64 `json:"coordinates"`
	DistanceMeters float64      `json:"distanceMeters"`
	Warning        string       `json:"warning,omitempty"`
}

type RoutingService struct {
	baseURL    string
	httpClient *http.Client
}

func NewRoutingService(baseURL string) *RoutingService {
	trimmed := strings.TrimRight(strings.TrimSpace(baseURL), "/")
	if trimmed == "" {
		trimmed = "https://router.project-osrm.org"
	}
	return &RoutingService{
		baseURL: trimmed,
		httpClient: &http.Client{
			Timeout: 4500 * time.Millisecond,
		},
	}
}

func (r *RoutingService) SnapRoute(ctx context.Context, req SnapRouteRequest) (SnapRouteResponse, error) {
	if len(req.Coordinates) < 2 {
		return SnapRouteResponse{}, errors.New("at least 2 waypoints are required")
	}
	if len(req.Coordinates) > 25 {
		return SnapRouteResponse{}, errors.New("maximum 25 waypoints allowed per snap request")
	}
	for _, pt := range req.Coordinates {
		if pt[0] < -180 || pt[0] > 180 || pt[1] < -90 || pt[1] > 90 {
			return SnapRouteResponse{}, errors.New("waypoint coordinates out of WGS84 bounds")
		}
	}

	profile := strings.ToLower(strings.TrimSpace(req.Profile))
	if profile != "foot" && profile != "bike" && profile != "driving" {
		profile = "driving"
	}

	parts := make([]string, 0, len(req.Coordinates))
	for _, pt := range req.Coordinates {
		parts = append(parts, fmt.Sprintf("%.6f,%.6f", pt[0], pt[1]))
	}
	url := fmt.Sprintf("%s/route/v1/%s/%s?overview=full&geometries=geojson", r.baseURL, profile, strings.Join(parts, ";"))

	httpReq, err := http.NewRequestWithContext(ctx, http.MethodGet, url, nil)
	if err != nil {
		return fallbackSnapResponse(req.Coordinates, "failed to construct routing request: "+err.Error()), nil
	}
	httpReq.Header.Set("User-Agent", "K2NET-FTTH-GIS/1.0")

	resp, err := r.httpClient.Do(httpReq)
	if err != nil {
		return fallbackSnapResponse(req.Coordinates, "routing engine unreachable; fell back to freehand polyline"), nil
	}
	defer resp.Body.Close()

	if resp.StatusCode != http.StatusOK {
		return fallbackSnapResponse(req.Coordinates, fmt.Sprintf("routing engine returned HTTP %d; fell back to freehand", resp.StatusCode)), nil
	}

	body, err := io.ReadAll(io.LimitReader(resp.Body, 2*1024*1024))
	if err != nil {
		return fallbackSnapResponse(req.Coordinates, "failed reading routing response; fell back to freehand"), nil
	}

	var osrmResp struct {
		Code   string `json:"code"`
		Routes []struct {
			Distance float64 `json:"distance"`
			Geometry struct {
				Type        string       `json:"type"`
				Coordinates [][2]float64 `json:"coordinates"`
			} `json:"geometry"`
		} `json:"routes"`
	}
	if err := json.Unmarshal(body, &osrmResp); err != nil || osrmResp.Code != "Ok" || len(osrmResp.Routes) == 0 || len(osrmResp.Routes[0].Geometry.Coordinates) < 2 {
		return fallbackSnapResponse(req.Coordinates, "no drivable road path found; fell back to freehand"), nil
	}

	coords := osrmResp.Routes[0].Geometry.Coordinates
	dist := math.Round(osrmResp.Routes[0].Distance*10) / 10
	if dist <= 0 {
		dist = polylineMeters(coords)
	}
	return SnapRouteResponse{
		Snapped:        true,
		Provider:       "osrm",
		Coordinates:    coords,
		DistanceMeters: dist,
	}, nil
}

func fallbackSnapResponse(coords [][2]float64, warning string) SnapRouteResponse {
	return SnapRouteResponse{
		Snapped:        false,
		Provider:       "freehand_fallback",
		Coordinates:    coords,
		DistanceMeters: polylineMeters(coords),
		Warning:        warning,
	}
}

func polylineMeters(coords [][2]float64) float64 {
	const earthR = 6371000.0
	var total float64
	for i := 1; i < len(coords); i++ {
		lat1 := coords[i-1][1] * math.Pi / 180
		lat2 := coords[i][1] * math.Pi / 180
		dLat := (coords[i][1] - coords[i-1][1]) * math.Pi / 180
		dLng := (coords[i][0] - coords[i-1][0]) * math.Pi / 180
		h := math.Sin(dLat/2)*math.Sin(dLat/2) + math.Cos(lat1)*math.Cos(lat2)*math.Sin(dLng/2)*math.Sin(dLng/2)
		total += 2 * earthR * math.Asin(math.Min(1, math.Sqrt(h)))
	}
	return math.Round(total*10) / 10
}
