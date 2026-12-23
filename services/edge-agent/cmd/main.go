package main

import (
	"context"
	"log"
	"os"
	"os/signal"
	"runtime"
	"strconv"
	"strings"
	"syscall"
	"time"

	"gateways/edge-agent/internal/client"
	"gateways/edge-agent/internal/executor"
)

const agentVersion = "1.0.0"

func envOr(key, fallback string) string {
	if v := strings.TrimSpace(os.Getenv(key)); v != "" {
		return v
	}
	return fallback
}

func envDurationSec(key string, fallback int) time.Duration {
	if v := strings.TrimSpace(os.Getenv(key)); v != "" {
		if n, err := strconv.Atoi(v); err == nil && n > 0 {
			return time.Duration(n) * time.Second
		}
	}
	return time.Duration(fallback) * time.Second
}

func main() {
	apiURL := envOr("K2NET_API_URL", "")
	edgeToken := envOr("K2NET_EDGE_TOKEN", "")
	allowedCIDRs := envOr("K2NET_ALLOWED_CIDRS", "10.0.0.0/8,172.16.0.0/12,192.168.0.0/16")
	localOltTargets := envOr("K2NET_LOCAL_OLT_TARGETS", "")
	heartbeatEvery := envDurationSec("K2NET_HEARTBEAT_SEC", 30)
	pollEvery := envDurationSec("K2NET_POLL_SEC", 5)

	if apiURL == "" || edgeToken == "" {
		log.Fatal("K2NET_API_URL and K2NET_EDGE_TOKEN environment variables are required")
	}

	ctx, cancel := signal.NotifyContext(context.Background(), syscall.SIGINT, syscall.SIGTERM)
	defer cancel()

	cloud := client.NewCloudClient(apiURL, edgeToken)
	log.Printf("k2net-edge-agent v%s started (target=%s, heartbeat=%s, poll=%s)",
		agentVersion, apiURL, heartbeatEvery, pollEvery)

	lastLatencyMs := 0
	sendHeartbeat := func() {
		cpuPct := executor.SampleLinuxCPUPercent()
		memMB := executor.CurrentMemoryMB()
		reachableOlts := executor.CountReachableLocalTargets(ctx, localOltTargets, allowedCIDRs)
		resp, latency, err := cloud.SendHeartbeat(ctx, client.HeartbeatPayload{
			AgentVersion:       agentVersion,
			HostOS:             runtime.GOOS,
			HostArch:           runtime.GOARCH,
			LocalIP:            executor.DetectLocalIPv4(),
			CPUPercent:         cpuPct,
			MemoryMB:           memMB,
			ReachableOLTsCount: reachableOlts,
			TunnelLatencyMs:    lastLatencyMs,
		})
		if err != nil {
			log.Printf("[WARN] heartbeat failed: %v", err)
			return
		}
		lastLatencyMs = latency
		if strings.TrimSpace(resp.AllowedLocalCIDRs) != "" {
			allowedCIDRs = resp.AllowedLocalCIDRs
		}
		log.Printf("[INFO] heartbeat ok (agent=%s, status=%s, cpu=%.1f%%, mem=%dMB, olts=%d, rtt=%dms)",
			resp.AgentCode, resp.Status, cpuPct, memMB, reachableOlts, latency)
	}

	pollAndExecute := func() {
		claim, err := cloud.ClaimNextJob(ctx)
		if err != nil {
			log.Printf("[WARN] job claim failed: %v", err)
			return
		}
		if !claim.HasJob || claim.JobID == "" {
			return
		}
		cidrs := claim.AllowedLocalCIDRs
		if strings.TrimSpace(cidrs) == "" {
			cidrs = allowedCIDRs
		}
		log.Printf("[INFO] executing job %s (%s -> %s:%d)", claim.JobID, claim.JobType, claim.TargetHost, claim.TargetPort)
		outcome := executor.Execute(ctx, executor.JobRequest{
			JobID:             claim.JobID,
			JobType:           claim.JobType,
			TargetHost:        claim.TargetHost,
			TargetPort:        claim.TargetPort,
			PayloadJSON:       claim.PayloadJSON,
			AllowedLocalCIDRs: cidrs,
		})
		if err := cloud.SubmitJobResult(ctx, claim.JobID, outcome); err != nil {
			log.Printf("[WARN] failed submitting result for job %s: %v", claim.JobID, err)
			return
		}
		log.Printf("[INFO] job %s completed (success=%v, latency=%dms)", claim.JobID, outcome.Success, outcome.LatencyMs)
	}

	sendHeartbeat()

	hbTicker := time.NewTicker(heartbeatEvery)
	pollTicker := time.NewTicker(pollEvery)
	defer hbTicker.Stop()
	defer pollTicker.Stop()

	for {
		select {
		case <-ctx.Done():
			log.Println("k2net-edge-agent shutting down gracefully")
			return
		case <-hbTicker.C:
			sendHeartbeat()
		case <-pollTicker.C:
			pollAndExecute()
		}
	}
}
