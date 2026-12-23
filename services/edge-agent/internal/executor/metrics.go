package executor

import (
	"context"
	"net"
	"os"
	"runtime"
	"strconv"
	"strings"
	"time"
)

// SampleLinuxCPUPercent measures real host CPU utilization via /proc/stat delta over 200ms.
// Returns 0 on non-Linux hosts where /proc/stat is unavailable.
func SampleLinuxCPUPercent() float64 {
	idle1, total1, ok1 := readProcStatCPU()
	if !ok1 {
		return 0
	}
	time.Sleep(200 * time.Millisecond)
	idle2, total2, ok2 := readProcStatCPU()
	if !ok2 || total2 <= total1 {
		return 0
	}
	idleDelta := float64(idle2 - idle1)
	totalDelta := float64(total2 - total1)
	pct := (1.0 - idleDelta/totalDelta) * 100.0
	if pct < 0 {
		return 0
	}
	if pct > 100 {
		return 100
	}
	return float64(int(pct*10)) / 10.0
}

func readProcStatCPU() (idle uint64, total uint64, ok bool) {
	raw, err := os.ReadFile("/proc/stat")
	if err != nil {
		return 0, 0, false
	}
	lines := strings.Split(string(raw), "\n")
	if len(lines) == 0 || !strings.HasPrefix(lines[0], "cpu ") {
		return 0, 0, false
	}
	fields := strings.Fields(lines[0])[1:]
	for i, f := range fields {
		v, err := strconv.ParseUint(f, 10, 64)
		if err != nil {
			continue
		}
		total += v
		if i == 3 || i == 4 { // idle + iowait
			idle += v
		}
	}
	return idle, total, total > 0
}

// CurrentMemoryMB returns real Go runtime allocated/system memory in megabytes.
func CurrentMemoryMB() int {
	var mem runtime.MemStats
	runtime.ReadMemStats(&mem)
	mb := int(mem.Sys / (1024 * 1024))
	if mb < 1 {
		return 1
	}
	return mb
}

// CountReachableLocalTargets probes real local OLT/router targets configured in K2NET_LOCAL_OLT_TARGETS (comma-separated ip:port).
func CountReachableLocalTargets(ctx context.Context, targetsCSV string, allowedCIDRs string) int {
	if strings.TrimSpace(targetsCSV) == "" {
		return 0
	}
	reachable := 0
	dialer := &net.Dialer{Timeout: 2 * time.Second}
	for _, entry := range strings.Split(targetsCSV, ",") {
		addr := strings.TrimSpace(entry)
		if addr == "" {
			continue
		}
		host, port, err := net.SplitHostPort(addr)
		if err != nil {
			host = addr
			port = "22"
		}
		if err := ValidateTargetIP(host, allowedCIDRs); err != nil {
			continue
		}
		conn, err := dialer.DialContext(ctx, "tcp", net.JoinHostPort(host, port))
		if err == nil {
			_ = conn.Close()
			reachable++
		}
	}
	return reachable
}
