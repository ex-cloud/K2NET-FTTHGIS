package collector

import (
	"bufio"
	"context"
	"encoding/json"
	"io"
	"math"
	"net/http"
	"os"
	"strconv"
	"strings"
	"sync"
	"time"
)

const (
	samplerInterval  = 15 * time.Second
	maxRingPoints    = 120 // 30 minutes at 15s resolution
	maxDbRingPoints  = 60
	maxMapRingPoints = 60
)

type ComputeSample struct {
	Time     string  `json:"time"`
	CPU      float64 `json:"cpu"`
	UsedMB   float64 `json:"used"`
	TotalMB  float64 `json:"total"`
	Requests float64 `json:"requests"`
}

type KongTrafficSample struct {
	Hour         string  `json:"hour"`
	Requests     int     `json:"requests"`
	Errors       int     `json:"errors"`
	AvgLatencyMs float64 `json:"avgLatencyMs"`
}

type MapTrafficSample struct {
	Hour      string  `json:"hour"`
	Tiles     int     `json:"tiles"`
	CacheHit  float64 `json:"cacheHit"`
	Geocoding float64 `json:"geocoding"`
}

type DbSample struct {
	Time        string  `json:"time"`
	Active      int     `json:"active"`
	Idle        int     `json:"idle"`
	IdleInTx    int     `json:"idleInTx"`
	Pending     int     `json:"pending"`
	CacheHitPct float64 `json:"cacheHitPct"`
	DbSizeMb    float64 `json:"dbSizeMb"`
	WalMb       float64 `json:"walMb"`
}

type ServiceProbe struct {
	Job         string `json:"job"`
	Up          bool   `json:"up"`
	MemoryBytes int64  `json:"memoryBytes"`
}

type serviceTarget struct {
	Job        string
	HealthURL  string
	MetricsURL string
}

var defaultServiceTargets = []serviceTarget{
	{Job: "ftth-backend", HealthURL: "http://backend:9090/actuator/health", MetricsURL: ""},
	{Job: "gateway-auth", HealthURL: "http://ftth-auth-gateway:5014/health", MetricsURL: "http://ftth-auth-gateway:5014/metrics"},
	{Job: "gateway-audit", HealthURL: "http://ftth-audit-gateway:5009/health", MetricsURL: "http://ftth-audit-gateway:5009/metrics"},
	{Job: "observability-gateway", HealthURL: "http://127.0.0.1:5013/health", MetricsURL: "http://127.0.0.1:5013/metrics"},
	{Job: "ftth-poller", HealthURL: "http://ftth-poller:5010/healthz", MetricsURL: "http://ftth-poller:5010/metrics"},
	{Job: "gateway-ai", HealthURL: "http://ftth-ai-gateway:5012/health", MetricsURL: ""},
	{Job: "notification-gateway", HealthURL: "http://ftth-notification-gateway:5001/health", MetricsURL: "http://ftth-notification-gateway:5001/metrics"},
	{Job: "payment-gateway", HealthURL: "http://ftth-payment-gateway:5002/health", MetricsURL: "http://ftth-payment-gateway:5002/metrics"},
	{Job: "map-gateway", HealthURL: "http://ftth-map-gateway:5003/health", MetricsURL: "http://ftth-map-gateway:5003/metrics"},
	{Job: "storage-gateway", HealthURL: "http://ftth-storage-gateway:5004/health", MetricsURL: "http://ftth-storage-gateway:5004/metrics"},
	{Job: "gateway-whatsapp", HealthURL: "http://ftth-whatsapp-gateway:5005/health", MetricsURL: "http://ftth-whatsapp-gateway:5005/metrics"},
	{Job: "gateway-scheduler", HealthURL: "http://ftth-scheduler-gateway:5006/health", MetricsURL: "http://ftth-scheduler-gateway:5006/metrics"},
	{Job: "gateway-export", HealthURL: "http://ftth-export-gateway:5007/health", MetricsURL: "http://ftth-export-gateway:5007/metrics"},
	{Job: "gateway-olt", HealthURL: "http://ftth-olt-gateway:5008/health", MetricsURL: "http://ftth-olt-gateway:5008/metrics"},
	{Job: "gateway-task", HealthURL: "http://ftth-task-gateway:5011/healthz", MetricsURL: "http://ftth-task-gateway:5011/metrics"},
}

// RollingSampler collects real-time telemetry every 15s into bounded in-memory ring buffers.
type RollingSampler struct {
	mu sync.RWMutex

	client       *http.Client
	kongAdminURL string
	mapURL       string

	prevCPUIdle   uint64
	prevCPUTotal  uint64
	hasPrevCPU    bool
	prevKongReqs  int64
	hasPrevKong   bool
	prevMapReqs   float64
	hasPrevMap    bool
	lastSampleAt  time.Time

	computeHistory []ComputeSample
	kongHistory    []KongTrafficSample
	mapHistory     []MapTrafficSample
	dbHistory      []DbSample
	liveServices   []ServiceProbe
	latestMapRPS   float64
	latestMapUp    bool
}

func NewRollingSampler(kongAdminURL, mapURL string) *RollingSampler {
	return &RollingSampler{
		client:         &http.Client{Timeout: 3 * time.Second},
		kongAdminURL:   strings.TrimRight(kongAdminURL, "/"),
		mapURL:         strings.TrimRight(mapURL, "/"),
		computeHistory: make([]ComputeSample, 0, maxRingPoints),
		kongHistory:    make([]KongTrafficSample, 0, maxRingPoints),
		mapHistory:     make([]MapTrafficSample, 0, maxMapRingPoints),
		dbHistory:      make([]DbSample, 0, maxDbRingPoints),
		liveServices:   make([]ServiceProbe, 0, len(defaultServiceTargets)),
	}
}

func (s *RollingSampler) Start(ctx context.Context) {
	// Prime CPU baseline + initial sample immediately so dashboards have live data on startup
	s.sampleOnce(ctx)
	go func() {
		ticker := time.NewTicker(samplerInterval)
		defer ticker.Stop()
		for {
			select {
			case <-ctx.Done():
				return
			case <-ticker.C:
				s.sampleOnce(ctx)
			}
		}
	}()
}

func (s *RollingSampler) sampleOnce(ctx context.Context) {
	now := time.Now()
	label := now.Format("15:04:05")
	shortLabel := now.Format("15:04")

	cpuPct := s.sampleHostCPU()
	usedMB, totalMB := readHostMemMB()

	kongReqs := s.sampleKongTotalRequests(ctx)
	var reqPerMin float64
	var reqDelta int

	s.mu.Lock()
	elapsedSec := now.Sub(s.lastSampleAt).Seconds()
	if elapsedSec <= 0 {
		elapsedSec = samplerInterval.Seconds()
	}
	if s.hasPrevKong && kongReqs >= s.prevKongReqs {
		reqDelta = int(kongReqs - s.prevKongReqs)
		reqPerMin = math.Round((float64(reqDelta)/elapsedSec)*60.0*10) / 10
	}
	if kongReqs > 0 {
		s.prevKongReqs = kongReqs
		s.hasPrevKong = true
	}

	s.computeHistory = appendBounded(s.computeHistory, ComputeSample{
		Time:     label,
		CPU:      cpuPct,
		UsedMB:   usedMB,
		TotalMB:  totalMB,
		Requests: reqPerMin,
	}, maxRingPoints)

	s.kongHistory = appendBounded(s.kongHistory, KongTrafficSample{
		Hour:         shortLabel,
		Requests:     reqDelta,
		Errors:       0,
		AvgLatencyMs: 0,
	}, maxRingPoints)
	s.lastSampleAt = now
	s.mu.Unlock()

	// Sample map-gateway real Prometheus counter
	mapTotal, mapUp := s.sampleMapGatewayRequests(ctx)
	s.mu.Lock()
	var mapDelta int
	var mapRps float64
	if mapUp && s.hasPrevMap && mapTotal >= s.prevMapReqs {
		diff := mapTotal - s.prevMapReqs
		mapDelta = int(math.Round(diff))
		mapRps = math.Round((diff/elapsedSec)*100) / 100
	}
	if mapUp {
		s.prevMapReqs = mapTotal
		s.hasPrevMap = true
	}
	s.latestMapUp = mapUp
	s.latestMapRPS = mapRps
	s.mapHistory = appendBounded(s.mapHistory, MapTrafficSample{
		Hour:      shortLabel,
		Tiles:     mapDelta,
		CacheHit:  0,
		Geocoding: 0,
	}, maxMapRingPoints)
	s.mu.Unlock()

	// Probe all 15 live services concurrently
	probes := s.probeAllServices(ctx)
	s.mu.Lock()
	s.liveServices = probes
	s.mu.Unlock()
}

func (s *RollingSampler) RecordDbSample(active, idle, idleInTx int, cacheHitPct, dbSizeMb, walMb float64) {
	s.mu.Lock()
	defer s.mu.Unlock()
	nowLabel := time.Now().Format("15:04:05")
	s.dbHistory = appendBounded(s.dbHistory, DbSample{
		Time:        nowLabel,
		Active:      active,
		Idle:        idle,
		IdleInTx:    idleInTx,
		Pending:     0,
		CacheHitPct: math.Round(cacheHitPct*100) / 100,
		DbSizeMb:    math.Round(dbSizeMb*10) / 10,
		WalMb:       math.Round(walMb*10) / 10,
	}, maxDbRingPoints)
}

func (s *RollingSampler) GetComputeSnapshots() (cpu, mem, httpSeries []map[string]interface{}, services []ServiceProbe) {
	s.mu.RLock()
	defer s.mu.RUnlock()

	cpu = make([]map[string]interface{}, 0, len(s.computeHistory))
	mem = make([]map[string]interface{}, 0, len(s.computeHistory))
	httpSeries = make([]map[string]interface{}, 0, len(s.computeHistory))
	for _, pt := range s.computeHistory {
		cpu = append(cpu, map[string]interface{}{"time": pt.Time, "cpu": pt.CPU})
		mem = append(mem, map[string]interface{}{"time": pt.Time, "used": pt.UsedMB, "total": pt.TotalMB})
		httpSeries = append(httpSeries, map[string]interface{}{"time": pt.Time, "requests": pt.Requests})
	}
	services = make([]ServiceProbe, len(s.liveServices))
	copy(services, s.liveServices)
	return cpu, mem, httpSeries, services
}

func (s *RollingSampler) GetKongHistory() []KongTrafficSample {
	s.mu.RLock()
	defer s.mu.RUnlock()
	out := make([]KongTrafficSample, len(s.kongHistory))
	copy(out, s.kongHistory)
	return out
}

func (s *RollingSampler) GetMapSnapshot() (rps float64, up bool, history []MapTrafficSample) {
	s.mu.RLock()
	defer s.mu.RUnlock()
	out := make([]MapTrafficSample, len(s.mapHistory))
	copy(out, s.mapHistory)
	return s.latestMapRPS, s.latestMapUp, out
}

func (s *RollingSampler) GetDbHistory() []DbSample {
	s.mu.RLock()
	defer s.mu.RUnlock()
	out := make([]DbSample, len(s.dbHistory))
	copy(out, s.dbHistory)
	return out
}

func (s *RollingSampler) sampleHostCPU() float64 {
	idle, total, ok := readProcStatCPU()
	if !ok {
		return 0
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	if !s.hasPrevCPU || total <= s.prevCPUTotal {
		s.prevCPUIdle = idle
		s.prevCPUTotal = total
		s.hasPrevCPU = true
		return 0
	}
	dIdle := float64(idle - s.prevCPUIdle)
	dTotal := float64(total - s.prevCPUTotal)
	s.prevCPUIdle = idle
	s.prevCPUTotal = total
	if dTotal <= 0 {
		return 0
	}
	usage := (1.0 - (dIdle / dTotal)) * 100.0
	if usage < 0 {
		usage = 0
	}
	if usage > 100 {
		usage = 100
	}
	return math.Round(usage*10) / 10
}

func (s *RollingSampler) sampleKongTotalRequests(ctx context.Context) int64 {
	if s.kongAdminURL == "" {
		return 0
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, s.kongAdminURL+"/status", nil)
	if err != nil {
		return 0
	}
	resp, err := s.client.Do(req)
	if err != nil {
		return 0
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return 0
	}
	var payload struct {
		Server struct {
			TotalRequests int64 `json:"total_requests"`
		} `json:"server"`
	}
	if err := json.NewDecoder(resp.Body).Decode(&payload); err != nil {
		return 0
	}
	return payload.Server.TotalRequests
}

func (s *RollingSampler) sampleMapGatewayRequests(ctx context.Context) (float64, bool) {
	if s.mapURL == "" {
		return 0, false
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, s.mapURL+"/metrics", nil)
	if err != nil {
		return 0, false
	}
	resp, err := s.client.Do(req)
	if err != nil {
		return 0, false
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return 0, false
	}
	bodyBytes, err := io.ReadAll(io.LimitReader(resp.Body, 512*1024))
	if err != nil {
		return 0, false
	}
	return ParsePrometheusMetricSum(string(bodyBytes), "gateway_http_requests_total"), true
}

func (s *RollingSampler) probeAllServices(ctx context.Context) []ServiceProbe {
	results := make([]ServiceProbe, len(defaultServiceTargets))
	var wg sync.WaitGroup
	for idx, target := range defaultServiceTargets {
		wg.Add(1)
		go func(i int, t serviceTarget) {
			defer wg.Done()
			probe := ServiceProbe{Job: t.Job, Up: false, MemoryBytes: 0}
			req, err := http.NewRequestWithContext(ctx, http.MethodGet, t.HealthURL, nil)
			if err == nil {
				if resp, err := s.client.Do(req); err == nil {
					probe.Up = resp.StatusCode >= 200 && resp.StatusCode < 400
					io.Copy(io.Discard, resp.Body)
					resp.Body.Close()
				}
			}
			if probe.Up && t.MetricsURL != "" {
				if mReq, err := http.NewRequestWithContext(ctx, http.MethodGet, t.MetricsURL, nil); err == nil {
					if mResp, err := s.client.Do(mReq); err == nil {
						if mResp.StatusCode == http.StatusOK {
							if b, err := io.ReadAll(io.LimitReader(mResp.Body, 512*1024)); err == nil {
								mem := ParsePrometheusMetricSum(string(b), "process_resident_memory_bytes")
								if mem > 0 {
									probe.MemoryBytes = int64(mem)
								}
							}
						}
						mResp.Body.Close()
					}
				}
			}
			results[i] = probe
		}(idx, target)
	}
	wg.Wait()
	return results
}

func readProcStatCPU() (idle, total uint64, ok bool) {
	f, err := os.Open("/proc/stat")
	if err != nil {
		return 0, 0, false
	}
	defer f.Close()
	scanner := bufio.NewScanner(f)
	if !scanner.Scan() {
		return 0, 0, false
	}
	fields := strings.Fields(scanner.Text())
	if len(fields) < 5 || fields[0] != "cpu" {
		return 0, 0, false
	}
	for i := 1; i < len(fields); i++ {
		v, err := strconv.ParseUint(fields[i], 10, 64)
		if err != nil {
			continue
		}
		total += v
		if i == 4 || i == 5 { // idle + iowait
			idle += v
		}
	}
	return idle, total, total > 0
}

func readHostMemMB() (usedMB, totalMB float64) {
	f, err := os.Open("/proc/meminfo")
	if err != nil {
		return 0, 0
	}
	defer f.Close()
	var totalKB, availKB, freeKB float64
	scanner := bufio.NewScanner(f)
	for scanner.Scan() {
		fields := strings.Fields(scanner.Text())
		if len(fields) < 2 {
			continue
		}
		v, err := strconv.ParseFloat(fields[1], 64)
		if err != nil {
			continue
		}
		switch fields[0] {
		case "MemTotal:":
			totalKB = v
		case "MemAvailable:":
			availKB = v
		case "MemFree:":
			freeKB = v
		}
	}
	if availKB == 0 {
		availKB = freeKB
	}
	if totalKB <= 0 {
		return 0, 0
	}
	usedKB := totalKB - availKB
	if usedKB < 0 {
		usedKB = 0
	}
	return math.Round((usedKB/1024.0)*10) / 10, math.Round((totalKB/1024.0)*10) / 10
}

func readHostLoadAvg() (l1, l5, l15 float64) {
	data, err := os.ReadFile("/proc/loadavg")
	if err != nil {
		return 0, 0, 0
	}
	fields := strings.Fields(string(data))
	if len(fields) >= 3 {
		l1, _ = strconv.ParseFloat(fields[0], 64)
		l5, _ = strconv.ParseFloat(fields[1], 64)
		l15, _ = strconv.ParseFloat(fields[2], 64)
	}
	return l1, l5, l15
}

// ParsePrometheusMetricSum sums all samples matching a Prometheus exposition metric name.
func ParsePrometheusMetricSum(text, metricName string) float64 {
	var sum float64
	scanner := bufio.NewScanner(strings.NewReader(text))
	for scanner.Scan() {
		line := strings.TrimSpace(scanner.Text())
		if line == "" || strings.HasPrefix(line, "#") {
			continue
		}
		if !strings.HasPrefix(line, metricName) {
			continue
		}
		rest := line[len(metricName):]
		if rest != "" && rest[0] != ' ' && rest[0] != '\t' && rest[0] != '{' {
			continue
		}
		fields := strings.Fields(line)
		if len(fields) < 2 {
			continue
		}
		val, err := strconv.ParseFloat(fields[len(fields)-1], 64)
		if err == nil && !math.IsNaN(val) && !math.IsInf(val, 0) {
			sum += val
		}
	}
	return sum
}

func appendBounded[T any](slice []T, item T, limit int) []T {
	if len(slice) >= limit {
		copy(slice, slice[1:])
		slice[len(slice)-1] = item
		return slice
	}
	return append(slice, item)
}
