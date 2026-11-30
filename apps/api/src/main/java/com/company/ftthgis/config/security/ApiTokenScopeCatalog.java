package com.company.ftthgis.config.security;

import org.springframework.security.core.GrantedAuthority;
import org.springframework.security.core.authority.SimpleGrantedAuthority;

import java.util.*;

/**
 * Authoritative tenant-only scope allowlist for Personal Access Tokens (PAT) and
 * Scoped Service Account API Keys (ADR-0033 / BUG-PAT-02).
 *
 * <p>Strictly enforces Scope Air-Gap (ADR-0017): arbitrary scope strings and any
 * SYSTEM/platform prefixes are rejected fail-closed.
 */
public final class ApiTokenScopeCatalog {

    public record ScopeDefinition(
            String id,
            String category,
            Set<String> mappedPermissions
    ) {}

    private static final List<ScopeDefinition> CATALOG = List.of(
            new ScopeDefinition("network:read", "network", Set.of("network.view", "projects.view", "gis.view")),
            new ScopeDefinition("network:write", "network", Set.of("network.view", "network.manage", "projects.view", "gis.view", "gis.manage")),
            new ScopeDefinition("telemetry:read", "telemetry", Set.of("network.monitor", "telemetry.view", "monitoring.view")),
            new ScopeDefinition("customer:read", "customer", Set.of("customer.view", "customers.view")),
            new ScopeDefinition("customer:write", "customer", Set.of("customer.view", "customers.view", "customer.manage", "customers.manage")),
            new ScopeDefinition("projects:read", "projects", Set.of("projects.view")),
            new ScopeDefinition("projects:write", "projects", Set.of("projects.view", "projects.manage")),
            new ScopeDefinition("coverage:read", "coverage", Set.of("network.view", "gis.view", "coverage.read")),
            new ScopeDefinition("webhooks:read", "webhooks", Set.of("organizations.view"))
    );

    private static final Map<String, ScopeDefinition> BY_ID;
    private static final Map<String, String> ALIASES = Map.of(
            "read:network", "network:read",
            "write:network", "network:write",
            "read:telemetry", "telemetry:read",
            "read:customer", "customer:read",
            "write:customer", "customer:write",
            "read:projects", "projects:read",
            "write:projects", "projects:write",
            "read:coverage", "coverage:read",
            "read:webhooks", "webhooks:read"
    );

    private static final List<String> FORBIDDEN_PREFIXES = List.of(
            "system", "platform", "support", "licensing", "billing", "orgs", "role_", "super_admin", "sudo"
    );

    static {
        Map<String, ScopeDefinition> map = new LinkedHashMap<>();
        for (ScopeDefinition def : CATALOG) {
            map.put(def.id(), def);
        }
        BY_ID = Collections.unmodifiableMap(map);
    }

    private ApiTokenScopeCatalog() {}

    public static List<ScopeDefinition> getCatalogMetadata() {
        return CATALOG;
    }

    /**
     * Validates and canonicalizes a requested scope list, rejecting any unknown or
     * SYSTEM-scoped string to prevent privilege escalation (BUG-PAT-02).
     */
    public static List<String> normalizeAndValidateScopes(Collection<String> rawScopes) {
        if (rawScopes == null || rawScopes.isEmpty()) {
            throw new IllegalArgumentException("At least one canonical tenant API scope must be selected.");
        }
        Set<String> normalized = new LinkedHashSet<>();
        for (String raw : rawScopes) {
            if (raw == null || raw.isBlank()) {
                continue;
            }
            String clean = raw.trim().toLowerCase(Locale.ROOT);
            for (String forbidden : FORBIDDEN_PREFIXES) {
                if (clean.startsWith(forbidden) || clean.contains(forbidden + ":") || clean.contains(forbidden + ".")) {
                    throw new IllegalArgumentException("Scope is strictly forbidden for tenant tokens (Scope Air-Gap violation): " + raw);
                }
            }
            String canonical = ALIASES.getOrDefault(clean, clean);
            if (!BY_ID.containsKey(canonical)) {
                throw new IllegalArgumentException("Unsupported or unknown API token scope: '" + raw.trim() + "'. Allowed: " + String.join(", ", BY_ID.keySet()));
            }
            normalized.add(canonical);
        }
        if (normalized.isEmpty()) {
            throw new IllegalArgumentException("At least one valid canonical tenant API scope must be selected.");
        }
        return new ArrayList<>(normalized);
    }

    /**
     * Resolves granted authorities for an org-bound Service Account API Key using strict whitelist lookup.
     */
    public static List<GrantedAuthority> resolveAuthoritiesForServiceAccount(Collection<String> rawScopes) {
        Set<String> authorityStrings = new LinkedHashSet<>();
        authorityStrings.add("ROLE_API_CLIENT");
        authorityStrings.add("feature.integration.open_api");
        addAllowedScopeAuthorities(rawScopes, null, authorityStrings);
        return toGrantedAuthorities(authorityStrings);
    }

    /**
     * Resolves granted authorities for a user-bound PAT via strict Intersection PBAC:
     * {@code ApiTokenScopeCatalog(tokenScopes) ∩ userLivePermissions}.
     */
    public static List<GrantedAuthority> resolveAuthoritiesForPat(
            Collection<String> rawScopes,
            Set<String> userLivePermissions) {
        Set<String> authorityStrings = new LinkedHashSet<>();
        authorityStrings.add("ROLE_PAT_CLIENT");
        Set<String> safeUserPerms = userLivePermissions != null ? userLivePermissions : Set.of();
        addAllowedScopeAuthorities(rawScopes, safeUserPerms, authorityStrings);
        return toGrantedAuthorities(authorityStrings);
    }

    /**
     * Resolves granted authorities for legacy k2_tok_ tokens using the same strict whitelist.
     */
    public static List<GrantedAuthority> resolveAuthoritiesForLegacyScopedToken(Collection<String> rawScopes) {
        Set<String> authorityStrings = new LinkedHashSet<>();
        authorityStrings.add("ROLE_SCOPED_CLIENT");
        addAllowedScopeAuthorities(rawScopes, null, authorityStrings);
        return toGrantedAuthorities(authorityStrings);
    }

    /**
     * Filters the full catalog down to scopes a user actually holds at least one live permission for.
     */
    public static List<ScopeDefinition> filterCatalogForUserPermissions(Set<String> userLivePermissions) {
        if (userLivePermissions == null || userLivePermissions.isEmpty()) {
            return List.of();
        }
        Set<String> lowerPerms = new HashSet<>();
        for (String p : userLivePermissions) {
            if (p != null) {
                lowerPerms.add(p.trim().toLowerCase(Locale.ROOT));
            }
        }
        return CATALOG.stream()
                .filter(def -> def.mappedPermissions().stream().allMatch(lowerPerms::contains))
                .toList();
    }

    private static void addAllowedScopeAuthorities(
            Collection<String> rawScopes,
            Set<String> intersectionFilter,
            Set<String> target) {
        if (rawScopes == null) {
            return;
        }
        Set<String> filterLower = null;
        if (intersectionFilter != null) {
            filterLower = new HashSet<>();
            for (String p : intersectionFilter) {
                if (p != null) {
                    filterLower.add(p.trim().toLowerCase(Locale.ROOT));
                }
            }
        }

        for (String raw : rawScopes) {
            if (raw == null || raw.isBlank()) {
                continue;
            }
            String clean = raw.trim().toLowerCase(Locale.ROOT);
            String canonical = ALIASES.getOrDefault(clean, clean);
            ScopeDefinition def = BY_ID.get(canonical);
            if (def == null) {
                continue; // Fail-closed: never map uncatalogued / SYSTEM strings
            }
            target.add("scope:" + canonical);
            for (String perm : def.mappedPermissions()) {
                if (filterLower == null || filterLower.contains(perm.toLowerCase(Locale.ROOT))) {
                    target.add(perm);
                }
            }
        }
    }

    private static List<GrantedAuthority> toGrantedAuthorities(Set<String> authorities) {
        List<GrantedAuthority> out = new ArrayList<>(authorities.size());
        for (String a : authorities) {
            out.add(new SimpleGrantedAuthority(a));
        }
        return out;
    }
}
