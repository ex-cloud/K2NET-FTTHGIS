package snmp

import (
	"fmt"
	"net"
	"os"
	"strings"
)

var (
	pollerBlockedMeshHosts = map[string]bool{
		"localhost":            true,
		"host.docker.internal": true,
		"backend":              true,
		"ftth-backend":         true,
		"postgres":             true,
		"ftth-postgres":        true,
		"keycloak":             true,
		"ftth-keycloak":        true,
		"redis":                true,
		"ftth-redis":           true,
		"kong":                 true,
		"traefik":              true,
		"prometheus":           true,
		"ftth-prometheus":      true,
		"grafana":              true,
		"ftth-grafana":         true,
		"minio":                true,
		"ftth-minio":           true,
		"martin":               true,
	}
	pollerBlockedSubstrings = []string{"-gateway", "gateway-", "ftth-"}
)

// ValidateSNMPTarget enforces the Fase 5 OLT/SNMP SSRF guardrail (BUG-SEC-F5-07):
// Blocks loopback, link-local/cloud metadata, Docker bridge 172.16.0.0/12 (unless in OLT_ALLOWED_CIDRS),
// and internal Docker mesh hostnames while allowing ISP OLT management IPs (10.x, 192.168.x, 100.64.x, public).
func ValidateSNMPTarget(target string) error {
	trimmed := strings.TrimSpace(target)
	if trimmed == "" {
		return fmt.Errorf("SNMP target cannot be empty")
	}
	lower := strings.ToLower(trimmed)

	// Allow explicit host allowlist (e.g. dev simulator via OLT_ALLOWED_HOSTS=ftth-snmpsim)
	if allowed := strings.TrimSpace(os.Getenv("OLT_ALLOWED_HOSTS")); allowed != "" {
		for _, entry := range strings.Split(allowed, ",") {
			if strings.EqualFold(strings.TrimSpace(entry), lower) {
				return nil
			}
		}
	}

	if pollerBlockedMeshHosts[lower] || strings.HasSuffix(lower, ".local") || strings.HasSuffix(lower, ".internal") {
		return fmt.Errorf("SNMP target host %q is blocked by internal mesh SSRF policy", target)
	}
	for _, sub := range pollerBlockedSubstrings {
		if strings.Contains(lower, sub) {
			return fmt.Errorf("SNMP target host %q matches blocked internal mesh pattern", target)
		}
	}

	if ip := net.ParseIP(strings.Trim(trimmed, "[]")); ip != nil {
		return validatePollerIP(ip)
	}

	if ips, err := net.LookupIP(trimmed); err == nil {
		for _, ip := range ips {
			if err := validatePollerIP(ip); err != nil {
				return err
			}
		}
	}
	return nil
}

func validatePollerIP(ip net.IP) error {
	if cidrs := strings.TrimSpace(os.Getenv("OLT_ALLOWED_CIDRS")); cidrs != "" {
		for _, raw := range strings.Split(cidrs, ",") {
			if _, network, err := net.ParseCIDR(strings.TrimSpace(raw)); err == nil && network.Contains(ip) {
				return nil
			}
		}
	}
	if ip.IsLoopback() || ip.IsUnspecified() || ip.IsLinkLocalUnicast() || ip.IsLinkLocalMulticast() || ip.IsMulticast() {
		return fmt.Errorf("SNMP target IP %s is blocked (loopback/link-local/metadata)", ip.String())
	}
	if ip4 := ip.To4(); ip4 != nil {
		if ip4[0] == 0 || ip4[0] == 127 || (ip4[0] == 169 && ip4[1] == 254) {
			return fmt.Errorf("SNMP target IP %s is blocked by SSRF policy", ip.String())
		}
		if ip4[0] == 172 && ip4[1] >= 16 && ip4[1] <= 31 {
			return fmt.Errorf("SNMP target IP %s falls in blocked Docker bridge range 172.16.0.0/12", ip.String())
		}
		return nil
	}
	if len(ip) == net.IPv6len && (ip[0]&0xfe) == 0xfc {
		return fmt.Errorf("SNMP target IPv6 %s is blocked (ULA)", ip.String())
	}
	return nil
}
