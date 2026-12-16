package probe

import (
	"fmt"
	"math"
	"net"
	"strings"
	"time"

	"github.com/gosnmp/gosnmp"
)

// Standard MIB OIDs for real POP power / UPS / Rectifier & RFC 4273 BGP4-MIB / IF-MIB.
const (
	oidSysDescr           = "1.3.6.1.2.1.1.1.0"
	oidUpsBatteryStatus   = "1.3.6.1.2.1.33.1.2.1.0" // 2=normal, 3=low, 4=depleted
	oidUpsEstChargeRemain = "1.3.6.1.2.1.33.1.2.4.0" // % battery SoC
	oidUpsBatteryVoltage  = "1.3.6.1.2.1.33.1.2.5.0" // 0.1 Volt DC
	oidUpsBatteryTemp     = "1.3.6.1.2.1.33.1.2.7.0" // degrees C
	oidUpsInputVoltage    = "1.3.6.1.2.1.33.1.3.3.1.3.1"
	oidBgpPeerStatePrefix = "1.3.6.1.2.1.15.3.1.2."  // RFC 4273 bgpPeerState.<peerIp>
	oidBgpPeerInUpdates   = "1.3.6.1.2.1.15.3.1.10." // RFC 4273 bgpPeerInUpdates.<peerIp>
	oidIfOperStatus       = "1.3.6.1.2.1.2.2.1.8."   // IF-MIB ifOperStatus.<ifIndex>
	oidIfHighSpeed        = "1.3.6.1.2.1.31.1.1.1.15."
	oidIfHCInOctets       = "1.3.6.1.2.1.31.1.1.1.6."
	oidIfHCOutOctets      = "1.3.6.1.2.1.31.1.1.1.10."
)

type SnmpPowerRequest struct {
	Host      string `json:"host" binding:"required"`
	Port      uint16 `json:"port"`
	Community string `json:"community" binding:"required"`
	TimeoutMs int    `json:"timeoutMs"`
}

type SnmpPowerResult struct {
	Reachable      bool     `json:"reachable"`
	SysDescr       string   `json:"sysDescr,omitempty"`
	AcPowerPresent *bool    `json:"acPowerPresent,omitempty"`
	DcVoltageV     *float64 `json:"dcVoltageV,omitempty"`
	BatterySocPct  *float64 `json:"batterySocPct,omitempty"`
	TemperatureC   *float64 `json:"temperatureC,omitempty"`
	LatencyMs      float64  `json:"latencyMs"`
	Severity       string   `json:"severity"`
	AlarmMessage   string   `json:"alarmMessage,omitempty"`
	Error          string   `json:"error,omitempty"`
}

type BgpProbeRequest struct {
	RouterHost     string `json:"routerHost" binding:"required"`
	Port           uint16 `json:"port"`
	Community      string `json:"community" binding:"required"`
	PeerIP         string `json:"peerIp" binding:"required"`
	InterfaceIndex int    `json:"interfaceIndex"`
	TimeoutMs      int    `json:"timeoutMs"`
}

type BgpProbeResult struct {
	Reachable        bool     `json:"reachable"`
	BgpState         string   `json:"bgpState"`
	SysDescr         string   `json:"sysDescr,omitempty"`
	IfOperUp         *bool    `json:"ifOperUp,omitempty"`
	IfHighSpeedMbps  *int64   `json:"ifHighSpeedMbps,omitempty"`
	InOctets         *uint64  `json:"inOctets,omitempty"`
	OutOctets        *uint64  `json:"outOctets,omitempty"`
	PrefixesOrUpdate *int64   `json:"prefixesOrUpdates,omitempty"`
	LatencyMs        float64  `json:"latencyMs"`
	Error            string   `json:"error,omitempty"`
}

type TelemetryReadingInput struct {
	AcPowerPresent     *bool    `json:"acPowerPresent"`
	DcVoltageV         *float64 `json:"dcVoltageV"`
	BatterySocPct      *float64 `json:"batterySocPct"`
	GensetRunning      *bool    `json:"gensetRunning"`
	TemperatureC       *float64 `json:"temperatureC"`
	HumidityPct        *float64 `json:"humidityPct"`
	DoorOpen           *bool    `json:"doorOpen"`
	WaterFloodDetected *bool    `json:"waterFloodDetected"`
}

type AlarmEvaluation struct {
	Status       string `json:"status"`   // ONLINE | ALARM
	Severity     string `json:"severity"` // NORMAL | WARNING | CRITICAL
	AlarmMessage string `json:"alarmMessage,omitempty"`
}

// ValidateTargetHost prevents probing loopback/link-local metadata targets.
func ValidateTargetHost(raw string) error {
	host := strings.TrimSpace(raw)
	if host == "" {
		return fmt.Errorf("target host is required")
	}
	lower := strings.ToLower(host)
	if lower == "localhost" || strings.HasSuffix(lower, ".local") || lower == "169.254.169.254" || lower == "metadata.google.internal" {
		return fmt.Errorf("prohibited loopback or cloud metadata host: %s", host)
	}
	if ip := net.ParseIP(host); ip != nil {
		if ip.IsLoopback() || ip.IsLinkLocalUnicast() || ip.IsLinkLocalMulticast() || ip.IsUnspecified() {
			return fmt.Errorf("prohibited loopback/link-local IP address: %s", host)
		}
	}
	return nil
}

// EvaluateTelemetryReading applies deterministic telecom shelter/ODC alarm thresholds.
func EvaluateTelemetryReading(in TelemetryReadingInput) AlarmEvaluation {
	var critical []string
	var warnings []string

	if in.AcPowerPresent != nil && !*in.AcPowerPresent {
		critical = append(critical, "PLN AC power failure detected")
	}
	if in.WaterFloodDetected != nil && *in.WaterFloodDetected {
		critical = append(critical, "Water flood sensor triggered")
	}
	if in.DoorOpen != nil && *in.DoorOpen {
		critical = append(critical, "Enclosure door open alarm")
	}
	if in.DcVoltageV != nil {
		if *in.DcVoltageV < 45.0 {
			critical = append(critical, fmt.Sprintf("DC rectifier voltage critical (%.2fV < 45.0V)", *in.DcVoltageV))
		} else if *in.DcVoltageV < 48.0 {
			warnings = append(warnings, fmt.Sprintf("DC rectifier voltage discharging (%.2fV)", *in.DcVoltageV))
		}
	}
	if in.BatterySocPct != nil {
		if *in.BatterySocPct < 20.0 {
			critical = append(critical, fmt.Sprintf("Battery SoC critical (%.1f%%)", *in.BatterySocPct))
		} else if *in.BatterySocPct < 40.0 {
			warnings = append(warnings, fmt.Sprintf("Battery SoC low (%.1f%%)", *in.BatterySocPct))
		}
	}
	if in.TemperatureC != nil {
		if *in.TemperatureC > 45.0 {
			critical = append(critical, fmt.Sprintf("Rack temperature critical (%.1f°C)", *in.TemperatureC))
		} else if *in.TemperatureC > 38.0 {
			warnings = append(warnings, fmt.Sprintf("Rack temperature elevated (%.1f°C)", *in.TemperatureC))
		}
	}
	if in.GensetRunning != nil && *in.GensetRunning {
		warnings = append(warnings, "Backup genset active")
	}

	if len(critical) > 0 {
		return AlarmEvaluation{
			Status:       "ALARM",
			Severity:     "CRITICAL",
			AlarmMessage: strings.Join(append(critical, warnings...), "; "),
		}
	}
	if len(warnings) > 0 {
		return AlarmEvaluation{
			Status:       "ALARM",
			Severity:     "WARNING",
			AlarmMessage: strings.Join(warnings, "; "),
		}
	}
	return AlarmEvaluation{
		Status:   "ONLINE",
		Severity: "NORMAL",
	}
}

func MapBgpPeerState(code int64) string {
	switch code {
	case 1:
		return "IDLE"
	case 2:
		return "ACTIVE" // Connect treated as active transition
	case 3:
		return "ACTIVE"
	case 4, 5:
		return "ACTIVE"
	case 6:
		return "ESTABLISHED"
	default:
		return "DOWN"
	}
}

func buildSnmpClient(host string, port uint16, community string, timeoutMs int) *gosnmp.GoSNMP {
	if port == 0 {
		port = 161
	}
	if timeoutMs <= 0 || timeoutMs > 8000 {
		timeoutMs = 2500
	}
	return &gosnmp.GoSNMP{
		Target:    strings.TrimSpace(host),
		Port:      port,
		Community: community,
		Version:   gosnmp.Version2c,
		Timeout:   time.Duration(timeoutMs) * time.Millisecond,
		Retries:   1,
	}
}

func PollSnmpPower(req SnmpPowerRequest) SnmpPowerResult {
	if err := ValidateTargetHost(req.Host); err != nil {
		return SnmpPowerResult{Reachable: false, Severity: "CRITICAL", Error: err.Error()}
	}
	start := time.Now()
	client := buildSnmpClient(req.Host, req.Port, req.Community, req.TimeoutMs)
	if err := client.Connect(); err != nil {
		return SnmpPowerResult{
			Reachable: false,
			LatencyMs: round2(float64(time.Since(start).Milliseconds())),
			Severity:  "CRITICAL",
			Error:     fmt.Sprintf("SNMP connect failed: %v", err),
		}
	}
	defer func() { _ = client.Conn.Close() }()

	oids := []string{
		oidSysDescr,
		oidUpsBatteryStatus,
		oidUpsEstChargeRemain,
		oidUpsBatteryVoltage,
		oidUpsBatteryTemp,
		oidUpsInputVoltage,
	}
	pkt, err := client.Get(oids)
	latency := round2(float64(time.Since(start).Microseconds()) / 1000.0)
	if err != nil {
		return SnmpPowerResult{
			Reachable: false,
			LatencyMs: latency,
			Severity:  "CRITICAL",
			Error:     fmt.Sprintf("SNMP GET failed: %v", err),
		}
	}

	res := SnmpPowerResult{Reachable: true, LatencyMs: latency, Severity: "NORMAL"}
	var evalInput TelemetryReadingInput
	for _, v := range pkt.Variables {
		if v.Type == gosnmp.NoSuchObject || v.Type == gosnmp.NoSuchInstance || v.Type == gosnmp.Null {
			continue
		}
		oid := strings.TrimPrefix(v.Name, ".")
		switch oid {
		case oidSysDescr:
			if b, ok := v.Value.([]byte); ok {
				res.SysDescr = string(b)
			}
		case oidUpsEstChargeRemain:
			val := float64(gosnmp.ToBigInt(v.Value).Int64())
			res.BatterySocPct = &val
			evalInput.BatterySocPct = &val
		case oidUpsBatteryVoltage:
			raw := float64(gosnmp.ToBigInt(v.Value).Int64())
			if raw > 100 {
				raw = raw / 10.0 // UPS-MIB reports in 0.1V DC units
			}
			val := round2(raw)
			res.DcVoltageV = &val
			evalInput.DcVoltageV = &val
		case oidUpsBatteryTemp:
			val := float64(gosnmp.ToBigInt(v.Value).Int64())
			res.TemperatureC = &val
			evalInput.TemperatureC = &val
		case oidUpsInputVoltage:
			inV := gosnmp.ToBigInt(v.Value).Int64()
			acOk := inV > 100
			res.AcPowerPresent = &acOk
			evalInput.AcPowerPresent = &acOk
		}
	}
	ev := EvaluateTelemetryReading(evalInput)
	res.Severity = ev.Severity
	res.AlarmMessage = ev.AlarmMessage
	return res
}

func ProbeBgpPeer(req BgpProbeRequest) BgpProbeResult {
	if err := ValidateTargetHost(req.RouterHost); err != nil {
		return BgpProbeResult{Reachable: false, BgpState: "UNREACHABLE", Error: err.Error()}
	}
	peerIP := strings.TrimSpace(req.PeerIP)
	if net.ParseIP(peerIP) == nil {
		return BgpProbeResult{Reachable: false, BgpState: "UNREACHABLE", Error: "invalid BGP peer IP address"}
	}
	start := time.Now()
	client := buildSnmpClient(req.RouterHost, req.Port, req.Community, req.TimeoutMs)
	if err := client.Connect(); err != nil {
		return BgpProbeResult{
			Reachable: false,
			BgpState:  "UNREACHABLE",
			LatencyMs: round2(float64(time.Since(start).Milliseconds())),
			Error:     fmt.Sprintf("SNMP connect to router failed: %v", err),
		}
	}
	defer func() { _ = client.Conn.Close() }()

	oids := []string{
		oidSysDescr,
		oidBgpPeerStatePrefix + peerIP,
		oidBgpPeerInUpdates + peerIP,
	}
	if req.InterfaceIndex > 0 {
		idx := fmt.Sprintf("%d", req.InterfaceIndex)
		oids = append(oids,
			oidIfOperStatus+idx,
			oidIfHighSpeed+idx,
			oidIfHCInOctets+idx,
			oidIfHCOutOctets+idx,
		)
	}

	pkt, err := client.Get(oids)
	latency := round2(float64(time.Since(start).Microseconds()) / 1000.0)
	if err != nil {
		return BgpProbeResult{
			Reachable: false,
			BgpState:  "UNREACHABLE",
			LatencyMs: latency,
			Error:     fmt.Sprintf("SNMP BGP4-MIB GET failed: %v", err),
		}
	}

	res := BgpProbeResult{Reachable: true, BgpState: "DOWN", LatencyMs: latency}
	for _, v := range pkt.Variables {
		if v.Type == gosnmp.NoSuchObject || v.Type == gosnmp.NoSuchInstance || v.Type == gosnmp.Null {
			continue
		}
		oid := strings.TrimPrefix(v.Name, ".")
		switch {
		case oid == oidSysDescr:
			if b, ok := v.Value.([]byte); ok {
				res.SysDescr = string(b)
			}
		case oid == oidBgpPeerStatePrefix+peerIP:
			res.BgpState = MapBgpPeerState(gosnmp.ToBigInt(v.Value).Int64())
		case oid == oidBgpPeerInUpdates+peerIP:
			val := gosnmp.ToBigInt(v.Value).Int64()
			res.PrefixesOrUpdate = &val
		case strings.HasPrefix(oid, oidIfOperStatus):
			up := gosnmp.ToBigInt(v.Value).Int64() == 1
			res.IfOperUp = &up
		case strings.HasPrefix(oid, oidIfHighSpeed):
			val := gosnmp.ToBigInt(v.Value).Int64()
			res.IfHighSpeedMbps = &val
		case strings.HasPrefix(oid, oidIfHCInOctets):
			val := gosnmp.ToBigInt(v.Value).Uint64()
			res.InOctets = &val
		case strings.HasPrefix(oid, oidIfHCOutOctets):
			val := gosnmp.ToBigInt(v.Value).Uint64()
			res.OutOctets = &val
		}
	}
	return res
}

func round2(v float64) float64 {
	return math.Round(v*100) / 100
}
