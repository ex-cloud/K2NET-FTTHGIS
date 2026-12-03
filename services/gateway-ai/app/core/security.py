"""
K2NET FTTH AI Gateway — Centralized Security Guardrails (Fase 5)
Provides:
- Safe path resolution with symlink & prefix-bypass protection (BUG-SEC-F5-01)
- Anti-SSRF URL & IP validation covering IPv4 + IPv6 special ranges (BUG-SEC-F5-02)
- Platform Admin scope verification from Kong-verified headers (BUG-SEC-F5-03)
"""
from __future__ import annotations

import ipaddress
import os
import re
import socket
from pathlib import Path
from typing import Iterable, Optional
from urllib.parse import urlparse

BLOCKED_INTERNAL_HOSTS = {
    "localhost",
    "host.docker.internal",
    "backend",
    "ftth-backend",
    "postgres",
    "ftth-postgres",
    "keycloak",
    "ftth-keycloak",
    "redis",
    "ftth-redis",
    "kong",
    "traefik",
    "prometheus",
    "ftth-prometheus",
    "grafana",
    "ftth-grafana",
    "poller",
    "ftth-poller",
    "minio",
    "ftth-minio",
    "martin",
    "studio-admin",
    "studio-tenant",
}

BLOCKED_HOST_PATTERNS = ("-gateway", "gateway-", "ftth-")

_IPV6_SPECIAL_NETWORKS = (
    ipaddress.ip_network("::/128"),
    ipaddress.ip_network("::1/128"),
    ipaddress.ip_network("::ffff:0:0/96"),       # IPv4-mapped IPv6
    ipaddress.ip_network("::ffff:0:0:0/96"),     # SIIT translated
    ipaddress.ip_network("64:ff9b::/96"),        # NAT64
    ipaddress.ip_network("64:ff9b:1::/48"),      # NAT64 local-use
    ipaddress.ip_network("100::/64"),            # Discard-only
    ipaddress.ip_network("2001::/32"),           # Teredo
    ipaddress.ip_network("2002::/16"),           # 6to4
    ipaddress.ip_network("fc00::/7"),            # ULA
    ipaddress.ip_network("fe80::/10"),           # Link-local
    ipaddress.ip_network("fec0::/10"),           # Site-local (deprecated)
    ipaddress.ip_network("ff00::/8"),            # Multicast
)

_IPV4_SPECIAL_NETWORKS = (
    ipaddress.ip_network("0.0.0.0/8"),
    ipaddress.ip_network("10.0.0.0/8"),
    ipaddress.ip_network("100.64.0.0/10"),       # CGNAT / Tailscale
    ipaddress.ip_network("127.0.0.0/8"),
    ipaddress.ip_network("169.254.0.0/16"),      # Link-local & cloud metadata
    ipaddress.ip_network("172.16.0.0/12"),       # RFC1918 & Docker bridge
    ipaddress.ip_network("192.0.0.0/24"),
    ipaddress.ip_network("192.0.2.0/24"),
    ipaddress.ip_network("192.168.0.0/16"),
    ipaddress.ip_network("198.18.0.0/15"),
    ipaddress.ip_network("224.0.0.0/4"),
    ipaddress.ip_network("240.0.0.0/4"),
)

_PLATFORM_ROLES = {"super_admin", "platform_admin", "system_admin"}
_SAFE_FILENAME_RE = re.compile(r"[^a-zA-Z0-9._-]+")


def is_platform_admin_identity(
    actor_role: Optional[str],
    tenant_realm: Optional[str] = None,
) -> bool:
    """
    Determines platform-plane privilege strictly from Kong-injected identity headers,
    never from client JSON payload fields.
    """
    realm = (tenant_realm or "").strip().lower()
    if realm == "k2net-tenants":
        return False
    if realm in ("ftth-realm", "master"):
        return True
    role_norm = (actor_role or "").strip().lower()
    if role_norm.startswith("role_"):
        role_norm = role_norm[5:]
    return role_norm in _PLATFORM_ROLES


def sanitize_filename_component(raw_name: str, default_stem: str = "document", default_ext: str = ".md") -> str:
    """Extracts basename and strips path traversal / special characters."""
    if not raw_name:
        return f"{default_stem}{default_ext}"
    # Normalize both Unix and Windows separators before taking basename
    normalized = raw_name.replace("\\", "/")
    base = normalized.rsplit("/", 1)[-1].strip()
    cleaned = _SAFE_FILENAME_RE.sub("-", base).strip(".-")
    if not cleaned:
        return f"{default_stem}{default_ext}"
    return cleaned[:120]


def resolve_safe_path(base_dir: str, relative_path: str) -> Path:
    """
    Safely resolves a relative file path inside base_dir.
    Blocks absolute paths, '..', backslashes, null bytes, wildcards, symlinks escaping base_dir,
    and sibling directory prefix-bypass attacks (e.g. /base-secret vs /base).
    """
    if not relative_path or "\x00" in relative_path:
        raise ValueError("Path berkas tidak valid.")
    if any(ch in relative_path for ch in ("*", "?", "[", "]")):
        raise ValueError("Karakter wildcard tidak diizinkan pada path berkas.")
    raw = relative_path.replace("\\", "/").strip()
    if raw.startswith("/") or raw.startswith("~"):
        raise ValueError("Path absolut tidak diizinkan.")
    parts = [p for p in raw.split("/") if p]
    if not parts or any(p in (".", "..") for p in parts):
        raise ValueError("Path traversal tidak diizinkan.")

    base_resolved = Path(base_dir).resolve()
    candidate = (base_resolved / Path(*parts)).resolve()
    if not candidate.is_relative_to(base_resolved) or candidate == base_resolved:
        raise ValueError("Akses direktori di luar batas tidak diizinkan.")
    return candidate


def is_restricted_ip(ip_str: str) -> bool:
    """Returns True if the IP is private, loopback, link-local, metadata, CGNAT, or special IPv6."""
    try:
        ip = ipaddress.ip_address(ip_str.strip())
    except ValueError:
        return True

    if isinstance(ip, ipaddress.IPv6Address):
        if ip.ipv4_mapped is not None:
            return is_restricted_ip(str(ip.ipv4_mapped))
        if ip.sixtofour is not None or ip.teredo is not None:
            return True
        if any(ip in net for net in _IPV6_SPECIAL_NETWORKS):
            return True
        return not ip.is_global

    if any(ip in net for net in _IPV4_SPECIAL_NETWORKS):
        return True
    return not ip.is_global


def validate_safe_external_url(
    raw_url: str,
    *,
    allowed_exact_base_urls: Optional[Iterable[str]] = None,
) -> str:
    """
    Validates user-supplied provider/external URLs against SSRF.
    - If raw_url matches one of the server's preconfigured `allowed_exact_base_urls` (exact scheme+netloc),
      it is permitted (e.g. server-configured internal Ollama endpoint).
    - Otherwise enforces strict HTTPS, forbids userinfo, blocks internal Docker hostnames/patterns,
      and ensures every DNS-resolved IP is publicly routable.
    """
    if not raw_url or not raw_url.strip():
        raise ValueError("URL endpoint tidak boleh kosong.")

    cleaned = raw_url.strip()
    parsed = urlparse(cleaned)
    scheme = (parsed.scheme or "").lower()
    host = (parsed.hostname or "").strip().lower()

    if not host:
        raise ValueError("Hostname URL tidak valid.")
    if parsed.username or parsed.password:
        raise ValueError("Kredensial (userinfo) pada URL tidak diizinkan.")

    # Check exact server-configured allowlist (e.g., default OLLAMA_BASE_URL)
    if allowed_exact_base_urls:
        for allowed in allowed_exact_base_urls:
            if not allowed:
                continue
            ap = urlparse(allowed.strip())
            if (
                scheme == (ap.scheme or "").lower()
                and host == (ap.hostname or "").strip().lower()
                and parsed.port == ap.port
            ):
                return cleaned

    if scheme != "https":
        raise ValueError("Hanya protokol HTTPS publik yang diizinkan untuk endpoint kustom.")

    if host in BLOCKED_INTERNAL_HOSTS or host.endswith(".local") or host.endswith(".internal"):
        raise ValueError(f"Hostname internal '{host}' diblokir oleh kebijakan SSRF.")

    for pattern in BLOCKED_HOST_PATTERNS:
        if pattern in host:
            raise ValueError(f"Hostname internal '{host}' diblokir oleh kebijakan SSRF.")

    # Reject literal restricted IPs immediately
    try:
        ipaddress.ip_address(host)
        if is_restricted_ip(host):
            raise ValueError(f"Alamat IP privat/terlarang '{host}' diblokir oleh kebijakan SSRF.")
        return cleaned
    except ValueError as ip_err:
        if "diblokir" in str(ip_err):
            raise

    if "." not in host:
        raise ValueError("Hostname harus berupa FQDN publik yang valid.")

    port = parsed.port or 443
    try:
        infos = socket.getaddrinfo(host, port, type=socket.SOCK_STREAM)
    except socket.gaierror as exc:
        raise ValueError(f"DNS lookup gagal untuk '{host}': {exc}") from exc

    if not infos:
        raise ValueError(f"DNS tidak mengembalikan alamat IP untuk '{host}'.")

    for info in infos:
        sockaddr = info[4]
        resolved_ip = sockaddr[0]
        if is_restricted_ip(resolved_ip):
            raise ValueError(
                f"Hostname '{host}' mengarah ke alamat IP privat/terlarang ({resolved_ip}) dan diblokir oleh SSRF Guard."
            )

    return cleaned
