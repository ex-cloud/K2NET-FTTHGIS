package com.company.ftthgis.config.security;

import com.company.ftthgis.config.tenant.OrganizationContext;
import com.company.ftthgis.config.tenant.TenantContext;
import com.company.ftthgis.domain.tenant.entity.Organization;
import com.company.ftthgis.domain.tenant.entity.OrganizationMember;
import com.company.ftthgis.domain.tenant.entity.TenantApiKey;
import com.company.ftthgis.domain.tenant.entity.TenantApiToken;
import com.company.ftthgis.domain.tenant.repository.OrganizationMemberRepository;
import com.company.ftthgis.domain.tenant.repository.TenantApiKeyRepository;
import com.company.ftthgis.domain.tenant.repository.TenantApiTokenRepository;
import com.company.ftthgis.domain.user.entity.Permission;
import com.company.ftthgis.domain.user.entity.User;
import com.company.ftthgis.domain.user.repository.UserRepository;
import com.company.ftthgis.service.AuditLoggingService;
import com.company.ftthgis.util.SecretEncryptionUtil;
import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.GrantedAuthority;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;

import java.io.IOException;
import java.time.Duration;
import java.time.LocalDateTime;
import java.util.*;

/**
 * Zero-Trust Authentication Filter for Personal Access Tokens (k2net_pat_...),
 * Scoped Service Account API Keys (k2_live_... / k2_test_...), and legacy
 * Scoped Tokens (k2_tok_...) (ADR-0033).
 */
@Slf4j
@Component
public class ScopedTokenAuthenticationFilter extends OncePerRequestFilter {

    public static final String PAT_PREFIX = "k2net_pat_";
    public static final String SCOPED_TOKEN_PREFIX = "k2_tok_";
    public static final String API_KEY_PREFIX_LIVE = "k2_live_";
    public static final String API_KEY_PREFIX_TEST = "k2_test_";
    private static final Duration LAST_USED_TOUCH_TTL = Duration.ofMinutes(5);

    private final TenantApiTokenRepository tokenRepository;
    private final TenantApiKeyRepository apiKeyRepository;
    private final SecretEncryptionUtil encryptionUtil;
    private final ObjectMapper objectMapper;
    private final UserRepository userRepository;
    private final OrganizationMemberRepository organizationMemberRepository;
    private final AuditLoggingService auditLoggingService;
    private final StringRedisTemplate redisTemplate;

    @Autowired
    public ScopedTokenAuthenticationFilter(
            TenantApiTokenRepository tokenRepository,
            TenantApiKeyRepository apiKeyRepository,
            SecretEncryptionUtil encryptionUtil,
            ObjectMapper objectMapper,
            @Autowired(required = false) UserRepository userRepository,
            @Autowired(required = false) OrganizationMemberRepository organizationMemberRepository,
            @Autowired(required = false) AuditLoggingService auditLoggingService,
            @Autowired(required = false) StringRedisTemplate redisTemplate) {
        this.tokenRepository = tokenRepository;
        this.apiKeyRepository = apiKeyRepository;
        this.encryptionUtil = encryptionUtil;
        this.objectMapper = objectMapper;
        this.userRepository = userRepository;
        this.organizationMemberRepository = organizationMemberRepository;
        this.auditLoggingService = auditLoggingService;
        this.redisTemplate = redisTemplate;
    }

    /** Backward-compatible constructor for isolated unit tests. */
    public ScopedTokenAuthenticationFilter(
            TenantApiTokenRepository tokenRepository,
            TenantApiKeyRepository apiKeyRepository,
            SecretEncryptionUtil encryptionUtil,
            ObjectMapper objectMapper) {
        this(tokenRepository, apiKeyRepository, encryptionUtil, objectMapper, null, null, null, null);
    }

    @Override
    protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response, FilterChain filterChain)
            throws ServletException, IOException {

        TokenCandidate candidate = extractCandidate(request);
        if (candidate == null) {
            filterChain.doFilter(request, response);
            return;
        }

        String token = candidate.rawToken();
        String tokenHash = encryptionUtil.sha256Hex(token);
        String clientIp = ClientIpResolver.resolveClientIp(request);

        try {
            // Case A: Unified Personal Access Token (k2net_pat_...) or Service Account API Key (k2_live_ / k2_test_ / X-API-Key)
            if (token.startsWith(PAT_PREFIX) || token.startsWith(API_KEY_PREFIX_LIVE)
                    || token.startsWith(API_KEY_PREFIX_TEST) || candidate.viaApiKeyHeader()) {
                Optional<TenantApiKey> apiKeyOpt = apiKeyRepository.findByKeyHashWithOrganization(tokenHash)
                        .or(() -> apiKeyRepository.findByKeyHash(tokenHash));

                if (apiKeyOpt.isEmpty()) {
                    log.warn("API Token Authentication Rejected: Unknown key hash (prefix={}, ip={})",
                            safePrefix(token), clientIp);
                    emitRejectAudit(null, token, "INVALID_API_TOKEN", clientIp, request.getRequestURI());
                    writeJsonError(response, HttpServletResponse.SC_UNAUTHORIZED, "INVALID_API_TOKEN", "Invalid API key or personal access token.");
                    return;
                }

                TenantApiKey apiKey = apiKeyOpt.get();
                String orgSlug = apiKey.getOrganization() != null ? apiKey.getOrganization().getSlug() : null;

                if (!apiKey.isActive() || apiKey.getRevokedAt() != null) {
                    log.warn("API Token Rejected: Key '{}' (ID: {}) is revoked/inactive", apiKey.getName(), apiKey.getId());
                    emitRejectAudit(orgSlug, token, "API_TOKEN_REVOKED", clientIp, request.getRequestURI());
                    writeJsonError(response, HttpServletResponse.SC_UNAUTHORIZED, "API_TOKEN_REVOKED", "API key has been deactivated or revoked.");
                    return;
                }

                if (apiKey.getExpiresAt() != null && apiKey.getExpiresAt().isBefore(LocalDateTime.now())) {
                    log.warn("API Token Rejected: Key '{}' (ID: {}) has expired", apiKey.getName(), apiKey.getId());
                    emitRejectAudit(orgSlug, token, "API_TOKEN_EXPIRED", clientIp, request.getRequestURI());
                    writeJsonError(response, HttpServletResponse.SC_UNAUTHORIZED, "API_TOKEN_EXPIRED", "API key has expired.");
                    return;
                }

                // Per-token CIDR restriction enforcement
                if (apiKey.getAllowedCidrs() != null && !apiKey.getAllowedCidrs().isBlank()) {
                    if (clientIp == null || !ClientIpResolver.isIpInCidrList(clientIp, apiKey.getAllowedCidrs())) {
                        log.warn("API Token Rejected by per-token CIDR allowlist: key='{}' ip={}", apiKey.getName(), clientIp);
                        emitRejectAudit(orgSlug, token, "TOKEN_IP_NOT_ALLOWED", clientIp, request.getRequestURI());
                        writeJsonError(response, HttpServletResponse.SC_FORBIDDEN, "TOKEN_IP_NOT_ALLOWED",
                                "Request IP is not permitted for this API token.");
                        return;
                    }
                }

                List<String> scopeList = parseCsvScopes(apiKey.getScopes());
                String effectiveType = (apiKey.getTokenType() != null && !apiKey.getTokenType().isBlank())
                        ? apiKey.getTokenType().trim().toUpperCase(Locale.ROOT)
                        : (token.startsWith(PAT_PREFIX) ? "PAT" : "SERVICE_ACCOUNT");

                List<GrantedAuthority> authorities;
                if ("PAT".equals(effectiveType) || token.startsWith(PAT_PREFIX)) {
                    if (apiKey.getOwnerUserId() == null) {
                        writeJsonError(response, HttpServletResponse.SC_UNAUTHORIZED, "INVALID_PAT_OWNER", "Personal Access Token has no active owner.");
                        return;
                    }
                    Optional<Set<String>> livePermsOpt = resolveActivePatOwnerPermissions(
                            apiKey.getOwnerUserId(),
                            apiKey.getOrganization() != null ? apiKey.getOrganization().getId() : null
                    );
                    if (livePermsOpt.isEmpty()) {
                        emitRejectAudit(orgSlug, token, "TOKEN_OWNER_INACTIVE", clientIp, request.getRequestURI());
                        writeJsonError(response, HttpServletResponse.SC_UNAUTHORIZED, "TOKEN_OWNER_INACTIVE",
                                "Personal Access Token owner account or workspace membership is inactive.");
                        return;
                    }
                    authorities = ApiTokenScopeCatalog.resolveAuthoritiesForPat(scopeList, livePermsOpt.get());
                } else {
                    authorities = ApiTokenScopeCatalog.resolveAuthoritiesForServiceAccount(scopeList);
                }

                touchLastUsedThrottled(apiKey.getId(), clientIp);

                Organization org = apiKey.getOrganization();
                ApiTokenPrincipal principal = new ApiTokenPrincipal(
                        apiKey.getId(),
                        effectiveType,
                        org != null ? org.getId() : null,
                        org != null ? org.getSlug() : null,
                        apiKey.getOwnerUserId(),
                        apiKey.getName(),
                        new LinkedHashSet<>(scopeList),
                        apiKey.getAllowedCidrs()
                );

                SecurityContextHolder.getContext().setAuthentication(
                        new UsernamePasswordAuthenticationToken(principal, null, authorities)
                );
                if (org != null) {
                    TenantContext.setTenantId(org.getSlug());
                    OrganizationContext.setOrganizationId(org.getId());
                }

                log.debug("API Token Authenticated: type='{}', name='{}', org='{}'",
                        effectiveType, apiKey.getName(), org != null ? org.getSlug() : "none");
                filterChain.doFilter(request, response);
                return;
            }

            // Case B: Legacy Scoped Token (k2_tok_...)
            if (token.startsWith(SCOPED_TOKEN_PREFIX)) {
                Optional<TenantApiToken> tokenOpt = tokenRepository.findByTokenHash(tokenHash);
                if (tokenOpt.isEmpty()) {
                    log.warn("Scoped Token Authentication Failed: Token hash not found");
                    emitRejectAudit(null, token, "INVALID_SCOPED_TOKEN", clientIp, request.getRequestURI());
                    response.sendError(HttpServletResponse.SC_UNAUTHORIZED, "Invalid scoped token.");
                    return;
                }

                TenantApiToken apiToken = tokenOpt.get();
                if (apiToken.isRevoked()) {
                    response.sendError(HttpServletResponse.SC_UNAUTHORIZED, "Scoped token has been revoked.");
                    return;
                }
                if (apiToken.getExpiresAt() != null && apiToken.getExpiresAt().isBefore(LocalDateTime.now())) {
                    response.sendError(HttpServletResponse.SC_UNAUTHORIZED, "Scoped token has expired.");
                    return;
                }

                List<String> scopeList = parseJsonScopes(apiToken.getScopes());
                List<GrantedAuthority> authorities = ApiTokenScopeCatalog.resolveAuthoritiesForLegacyScopedToken(scopeList);

                touchLegacyTokenLastUsedThrottled(apiToken.getId());

                Organization org = apiToken.getOrganization();
                ApiTokenPrincipal principal = new ApiTokenPrincipal(
                        apiToken.getId(),
                        "SCOPED_LEGACY",
                        org != null ? org.getId() : null,
                        org != null ? org.getSlug() : null,
                        null,
                        apiToken.getName(),
                        new LinkedHashSet<>(scopeList),
                        null
                );

                SecurityContextHolder.getContext().setAuthentication(
                        new UsernamePasswordAuthenticationToken(principal, null, authorities)
                );
                if (org != null) {
                    TenantContext.setTenantId(org.getSlug());
                    OrganizationContext.setOrganizationId(org.getId());
                }
                filterChain.doFilter(request, response);
                return;
            }

            filterChain.doFilter(request, response);
        } finally {
            TenantContext.clear();
            OrganizationContext.clear();
        }
    }

    private Optional<Set<String>> resolveActivePatOwnerPermissions(UUID ownerUserId, UUID orgId) {
        if (userRepository == null) {
            return Optional.empty();
        }
        Optional<User> userOpt = userRepository.findById(ownerUserId);
        if (userOpt.isEmpty()) {
            return Optional.empty();
        }
        User user = userOpt.get();
        if (!"ACTIVE".equalsIgnoreCase(user.getStatus())) {
            return Optional.empty();
        }

        Set<String> perms = new LinkedHashSet<>();
        if (orgId != null && organizationMemberRepository != null) {
            Optional<OrganizationMember> memberOpt = organizationMemberRepository.findByUserIdAndOrganizationId(ownerUserId, orgId);
            if (memberOpt.isPresent()) {
                OrganizationMember member = memberOpt.get();
                if (!"ACTIVE".equalsIgnoreCase(member.getStatus())) {
                    return Optional.empty();
                }
                if (member.getRole() != null && member.getRole().getPermissions() != null) {
                    for (Permission p : member.getRole().getPermissions()) {
                        if (p.getCode() != null && !"SYSTEM".equalsIgnoreCase(p.getScope())) {
                            perms.add(p.getCode().trim().toLowerCase(Locale.ROOT));
                        }
                    }
                    return Optional.of(perms);
                }
            } else {
                return Optional.empty();
            }
        }

        if (user.getRole() != null && user.getRole().getPermissions() != null) {
            for (Permission p : user.getRole().getPermissions()) {
                if (p.getCode() != null && !"SYSTEM".equalsIgnoreCase(p.getScope())) {
                    perms.add(p.getCode().trim().toLowerCase(Locale.ROOT));
                }
            }
        }
        return Optional.of(perms);
    }

    private void touchLastUsedThrottled(UUID keyId, String clientIp) {
        if (keyId == null) {
            return;
        }
        String throttleKey = "api-token:touch:" + keyId;
        try {
            if (redisTemplate != null) {
                Boolean acquired = redisTemplate.opsForValue()
                        .setIfAbsent(throttleKey, "1", LAST_USED_TOUCH_TTL);
                if (!Boolean.TRUE.equals(acquired)) {
                    return;
                }
            }
            apiKeyRepository.touchLastUsedNative(keyId, LocalDateTime.now(), clientIp != null ? clientIp : "");
        } catch (Exception e) {
            if (redisTemplate != null) {
                try {
                    redisTemplate.delete(throttleKey);
                } catch (Exception ignored) {}
            }
            log.warn("Non-fatal: failed updating lastUsed for token {}: {}", keyId, e.getMessage());
        }
    }

    private void touchLegacyTokenLastUsedThrottled(UUID tokenId) {
        if (tokenId == null) {
            return;
        }
        String throttleKey = "scoped-token:touch:" + tokenId;
        try {
            if (redisTemplate != null) {
                Boolean acquired = redisTemplate.opsForValue()
                        .setIfAbsent(throttleKey, "1", LAST_USED_TOUCH_TTL);
                if (!Boolean.TRUE.equals(acquired)) {
                    return;
                }
            }
            tokenRepository.touchLastUsedNative(tokenId, LocalDateTime.now());
        } catch (Exception e) {
            if (redisTemplate != null) {
                try {
                    redisTemplate.delete(throttleKey);
                } catch (Exception ignored) {}
            }
            log.warn("Non-fatal: failed updating lastUsed for scoped token {}: {}", tokenId, e.getMessage());
        }
    }

    private void emitRejectAudit(String tenantSlug, String rawToken, String reason, String clientIp, String uri) {
        if (auditLoggingService == null) {
            return;
        }
        try {
            String slug = (tenantSlug != null && !tenantSlug.isBlank()) ? tenantSlug : "system";
            auditLoggingService.logEvent(
                    slug,
                    "API_TOKEN_AUTH_REJECTED",
                    "API_TOKEN",
                    safePrefix(rawToken),
                    Map.of(),
                    Map.of("reason", reason),
                    Map.of(
                            "severity", "WARNING",
                            "clientIP", clientIp != null ? clientIp : "unknown",
                            "uri", uri != null ? uri : "",
                            "reason", reason
                    )
            );
        } catch (Exception ignored) {}
    }

    private void writeJsonError(HttpServletResponse response, int status, String code, String message) throws IOException {
        response.setStatus(status);
        response.setContentType("application/json");
        response.setCharacterEncoding("UTF-8");
        response.getWriter().write(objectMapper.writeValueAsString(Map.of(
                "status", status,
                "error", code,
                "message", message
        )));
    }

    private TokenCandidate extractCandidate(HttpServletRequest request) {
        String apiKeyHeader = request.getHeader("X-API-Key");
        if (apiKeyHeader != null && !apiKeyHeader.isBlank()) {
            return new TokenCandidate(apiKeyHeader.trim(), true);
        }
        String customHeader = request.getHeader("X-Scoped-Token");
        if (customHeader != null && !customHeader.isBlank()) {
            return new TokenCandidate(customHeader.trim(), false);
        }
        String authHeader = request.getHeader("Authorization");
        if (authHeader != null && authHeader.startsWith("Bearer ")) {
            String token = authHeader.substring(7).trim();
            if (token.startsWith(PAT_PREFIX) || token.startsWith(SCOPED_TOKEN_PREFIX)
                    || token.startsWith(API_KEY_PREFIX_LIVE) || token.startsWith(API_KEY_PREFIX_TEST)) {
                return new TokenCandidate(token, false);
            }
        }
        return null;
    }

    private List<String> parseCsvScopes(String csv) {
        if (csv == null || csv.isBlank()) {
            return List.of();
        }
        return Arrays.stream(csv.split(","))
                .map(String::trim)
                .filter(s -> !s.isEmpty())
                .toList();
    }

    private List<String> parseJsonScopes(String json) {
        if (json == null || json.isBlank()) {
            return List.of();
        }
        try {
            return objectMapper.readValue(json, new TypeReference<>() {});
        } catch (Exception e) {
            return List.of();
        }
    }

    private static String safePrefix(String token) {
        if (token == null || token.isBlank()) {
            return "unknown";
        }
        return token.length() > 14 ? token.substring(0, 14) : token;
    }

    private record TokenCandidate(String rawToken, boolean viaApiKeyHeader) {}
}
