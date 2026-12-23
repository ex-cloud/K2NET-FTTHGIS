package client

import (
	"bytes"
	"context"
	"crypto/tls"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"strings"
	"time"

	"gateways/edge-agent/internal/executor"
)

// HeartbeatPayload matches POST /api/v1/public/edge/heartbeat.
type HeartbeatPayload struct {
	AgentVersion       string  `json:"agentVersion"`
	HostOS             string  `json:"hostOs"`
	HostArch           string  `json:"hostArch"`
	LocalIP            string  `json:"localIp"`
	CPUPercent         float64 `json:"cpuPercent"`
	MemoryMB           int     `json:"memoryMb"`
	ReachableOLTsCount int     `json:"reachableOltsCount"`
	TunnelLatencyMs    int     `json:"tunnelLatencyMs"`
}

// HeartbeatResponse matches the cloud response.
type HeartbeatResponse struct {
	OK                   bool   `json:"ok"`
	AgentID              string `json:"agentId"`
	AgentCode            string `json:"agentCode"`
	Status               string `json:"status"`
	AllowedLocalCIDRs    string `json:"allowedLocalCidrs"`
	HeartbeatIntervalSec int    `json:"heartbeatIntervalSec"`
}

// ClaimResponse matches POST /api/v1/public/edge/jobs/claim.
type ClaimResponse struct {
	HasJob            bool   `json:"hasJob"`
	JobID             string `json:"jobId"`
	JobType           string `json:"jobType"`
	TargetHost        string `json:"targetHost"`
	TargetPort        int    `json:"targetPort"`
	PayloadJSON       string `json:"payloadJson"`
	AllowedLocalCIDRs string `json:"allowedLocalCidrs"`
}

// CloudClient communicates outbound-only over HTTPS (TCP 443) using X-Edge-Token.
type CloudClient struct {
	baseURL    string
	edgeToken  string
	httpClient *http.Client
}

func NewCloudClient(baseURL, edgeToken string) *CloudClient {
	transport := &http.Transport{
		TLSClientConfig: &tls.Config{
			MinVersion: tls.VersionTLS12,
		},
		IdleConnTimeout: 60 * time.Second,
	}
	return &CloudClient{
		baseURL:   strings.TrimRight(strings.TrimSpace(baseURL), "/"),
		edgeToken: strings.TrimSpace(edgeToken),
		httpClient: &http.Client{
			Timeout:   20 * time.Second,
			Transport: transport,
		},
	}
}

func (c *CloudClient) SendHeartbeat(ctx context.Context, payload HeartbeatPayload) (*HeartbeatResponse, int, error) {
	start := time.Now()
	var resp HeartbeatResponse
	if err := c.doJSON(ctx, http.MethodPost, "/api/v1/public/edge/heartbeat", payload, &resp); err != nil {
		return nil, 0, err
	}
	return &resp, int(time.Since(start).Milliseconds()), nil
}

func (c *CloudClient) ClaimNextJob(ctx context.Context) (*ClaimResponse, error) {
	var resp ClaimResponse
	if err := c.doJSON(ctx, http.MethodPost, "/api/v1/public/edge/jobs/claim", nil, &resp); err != nil {
		return nil, err
	}
	return &resp, nil
}

func (c *CloudClient) SubmitJobResult(ctx context.Context, jobID string, outcome executor.JobOutcome) error {
	path := fmt.Sprintf("/api/v1/public/edge/jobs/%s/result", jobID)
	return c.doJSON(ctx, http.MethodPost, path, outcome, nil)
}

func (c *CloudClient) doJSON(ctx context.Context, method, path string, body any, out any) error {
	var reader io.Reader
	if body != nil {
		raw, err := json.Marshal(body)
		if err != nil {
			return err
		}
		reader = bytes.NewReader(raw)
	}
	req, err := http.NewRequestWithContext(ctx, method, c.baseURL+path, reader)
	if err != nil {
		return err
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("X-Edge-Token", c.edgeToken)
	req.Header.Set("User-Agent", "k2net-edge-agent/1.0.0")

	resp, err := c.httpClient.Do(req)
	if err != nil {
		return err
	}
	defer func() { _ = resp.Body.Close() }()

	respBody, err := io.ReadAll(io.LimitReader(resp.Body, 1<<20))
	if err != nil {
		return err
	}
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		return fmt.Errorf("cloud API %s returned HTTP %d: %s", path, resp.StatusCode, strings.TrimSpace(string(respBody)))
	}
	if out != nil && len(respBody) > 0 {
		return json.Unmarshal(respBody, out)
	}
	return nil
}
