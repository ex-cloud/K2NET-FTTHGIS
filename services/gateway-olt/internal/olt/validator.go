package olt

import (
	"fmt"
	"net"
	"os"
	"regexp"
	"strings"
)

var (
	blockedMeshHosts = map[string]bool{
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
		"poller":               true,
		"ftth-poller":          true,
		"minio":                true,
		"ftth-minio":           true,
		"martin":               true,
		"studio-admin":         true,
		"studio-tenant":        true,
	}

	blockedHostSubstrings = []string{"-gateway", "gateway-", "ftth-"}

	safeSerialRe  = regexp.MustCompile(`^[A-Za-z0-9._:-]{3,64}$`)
	safePonPortRe = regexp.MustCompile(`^[0-9]+/[0-9]+(/[0-9]+)?$`)
	safeOntIdxRe  = regexp.MustCompile(`^[0-9]{1,4}$`)
	safeProfileRe = regexp.MustCompile(`^[A-Za-z0-9._-]{1,64}$`)
	safeVendorRe  = regexp.MustCompile(`^(zte|huawei|fiberhome)$`)
	safeHostRe    = regexp.MustCompile(`^[A-Za-z0-9.\[\]:-]{1,253}$`)
)

// ValidateOLTTarget enforces the Fase 5 OLT/SNMP SSRF policy (BUG-SEC-F5-07):
// Blocks loopback (127.0.0.0/8, ::1), link-local/cloud metadata (169.254.0.0/16, fe80::/10),
// Docker bridge range (172.16.0.0/12 unless explicitly allowed via OLT_ALLOWED_CIDRS),
// and internal Docker mesh hostnames (ftth-*, postgres, redis, keycloak, kong, minio, etc.),
// while allowing real ISP OLT management IPs (10.x, 192.168.x, 100.64.x Tailscale, public IPs).
func ValidateOLTTarget(host string, port int) error {
	trimmed := strings.TrimSpace(host)
	if trimmed == "" || !safeHostRe.MatchString(trimmed) {
		return fmt.Errorf("invalid OLT host format")
	}
	if port < 1 || port > 65535 {
		return fmt.Errorf("invalid OLT port: %d", port)
	}

	lower := strings.ToLower(trimmed)
	if isExplicitlyAllowedHost(lower) {
		return nil
	}
	if blockedMeshHosts[lower] || strings.HasSuffix(lower, ".local") || strings.HasSuffix(lower, ".internal") {
		return fmt.Errorf("target host %q is blocked by internal mesh SSRF policy", host)
	}
	for _, sub := range blockedHostSubstrings {
		if strings.Contains(lower, sub) {
			return fmt.Errorf("target host %q matches blocked internal mesh pattern", host)
		}
	}

	if ip := net.ParseIP(strings.Trim(trimmed, "[]")); ip != nil {
		return validateOLTIP(ip)
	}

	// Hostname resolution check (when resolvable)
	ips, err := net.LookupIP(trimmed)
	if err == nil {
		for _, ip := range ips {
			if err := validateOLTIP(ip); err != nil {
				return err
			}
		}
	}
	return nil
}

func validateOLTIP(ip net.IP) error {
	if isIPInAllowedCIDRs(ip) {
		return nil
	}
	if ip.IsLoopback() || ip.IsUnspecified() || ip.IsLinkLocalUnicast() || ip.IsLinkLocalMulticast() || ip.IsMulticast() {
		return fmt.Errorf("target IP %s is blocked (loopback/link-local/metadata)", ip.String())
	}
	if ip4 := ip.To4(); ip4 != nil {
		// Block 0.0.0.0/8, 127.0.0.0/8, 169.254.0.0/16
		if ip4[0] == 0 || ip4[0] == 127 || (ip4[0] == 169 && ip4[1] == 254) {
			return fmt.Errorf("target IP %s is blocked by SSRF policy", ip.String())
		}
		// Block Docker internal bridge 172.16.0.0/12 unless explicitly allowed via OLT_ALLOWED_CIDRS
		if ip4[0] == 172 && ip4[1] >= 16 && ip4[1] <= 31 {
			return fmt.Errorf("target IP %s falls in blocked Docker bridge range 172.16.0.0/12", ip.String())
		}
		return nil
	}
	// IPv6: block ULA fc00::/7
	if len(ip) == net.IPv6len && (ip[0]&0xfe) == 0xfc {
		return fmt.Errorf("target IPv6 %s is blocked (ULA)", ip.String())
	}
	return nil
}

func isExplicitlyAllowedHost(lowerHost string) bool {
	allowed := strings.TrimSpace(os.Getenv("OLT_ALLOWED_HOSTS"))
	if allowed == "" {
		return false
	}
	for _, entry := range strings.Split(allowed, ",") {
		if strings.EqualFold(strings.TrimSpace(entry), lowerHost) {
			return true
		}
	}
	return false
}

func isIPInAllowedCIDRs(ip net.IP) bool {
	cidrs := strings.TrimSpace(os.Getenv("OLT_ALLOWED_CIDRS"))
	if cidrs == "" {
		return false
	}
	for _, raw := range strings.Split(cidrs, ",") {
		_, network, err := net.ParseCIDR(strings.TrimSpace(raw))
		if err == nil && network.Contains(ip) {
			return true
		}
	}
	return false
}

// ValidateSerial enforces strict allowlist characters to prevent SSH/CLI injection.
func ValidateSerial(serial string) error {
	if !safeSerialRe.MatchString(strings.TrimSpace(serial)) {
		return fmt.Errorf("invalid ONT serial format")
	}
	return nil
}

// ValidateVendor validates supported OLT vendor names.
func ValidateVendor(vendor string) error {
	if !safeVendorRe.MatchString(strings.ToLower(strings.TrimSpace(vendor))) {
		return fmt.Errorf("unsupported vendor: %s", vendor)
	}
	return nil
}

// ValidateProvisionRequest validates all CLI-bound fields on ONT provisioning.
func ValidateProvisionRequest(req *ProvisionONTRequest) error {
	if err := ValidateSerial(req.Serial); err != nil {
		return err
	}
	if !safePonPortRe.MatchString(strings.TrimSpace(req.PONPort)) {
		return fmt.Errorf("invalid PON port format (expected e.g. 1/1/1)")
	}
	if !safeOntIdxRe.MatchString(strings.TrimSpace(req.ONTIndex)) {
		return fmt.Errorf("invalid ONT index format")
	}
	if !safeProfileRe.MatchString(strings.TrimSpace(req.Profile)) {
		return fmt.Errorf("invalid profile name format")
	}
	if req.VlanID < 1 || req.VlanID > 4094 {
		return fmt.Errorf("invalid VLAN ID (must be 1..4094)")
	}
	return nil
}
