package com.company.ftthgis.service.tenantapi;

import com.company.ftthgis.api.security.dto.SystemApiTokenOverviewDto;
import com.company.ftthgis.api.tenant.dto.ApiKeyResponseDto;
import com.company.ftthgis.api.tenant.dto.CreateApiKeyRequest;
import com.company.ftthgis.config.security.ApiTokenScopeCatalog;
import com.company.ftthgis.config.security.ClientIpResolver;
import com.company.ftthgis.domain.tenant.entity.Organization;
import com.company.ftthgis.domain.tenant.entity.OrganizationMember;
import com.company.ftthgis.domain.tenant.entity.TenantApiKey;
import com.company.ftthgis.domain.tenant.repository.OrganizationMemberRepository;
import com.company.ftthgis.domain.tenant.repository.OrganizationRepository;
import com.company.ftthgis.domain.tenant.repository.OrganizationSlugAliasRepository;
import com.company.ftthgis.domain.tenant.repository.TenantApiKeyRepository;
import com.company.ftthgis.domain.user.entity.Permission;
import com.company.ftthgis.domain.user.entity.User;
import com.company.ftthgis.domain.user.repository.UserRepository;
import com.company.ftthgis.service.AuditLoggingService;
import com.company.ftthgis.util.SecretEncryptionUtil;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.LocalDateTime;
import java.time.temporal.ChronoUnit;
import java.util.*;

@Service
@RequiredArgsConstructor
@Slf4j
public class TenantApiKeyService {

    public static final int MAX_EXPIRATION_DAYS = 365;
    public static final String TYPE_SERVICE_ACCOUNT = "SERVICE_ACCOUNT";
    public static final String TYPE_PAT = "PAT";

    private final OrganizationRepository organizationRepository;
    private final OrganizationSlugAliasRepository slugAliasRepository;
    private final TenantApiKeyRepository apiKeyRepository;
    private final SecretEncryptionUtil encryptionUtil;

    @Autowired(required = false)
    private UserRepository userRepository;

    @Autowired(required = false)
    private OrganizationMemberRepository organizationMemberRepository;

    @Autowired(required = false)
    private AuditLoggingService auditLoggingService;

    @Transactional(readOnly = true)
    public List<ApiKeyResponseDto> listApiKeys(String idOrSlug) {
        Organization org = resolveOrganization(idOrSlug);
        List<TenantApiKey> keys = apiKeyRepository.findByOrganizationIdNative(org.getId());
        return keys.stream()
                .filter(k -> !TYPE_PAT.equalsIgnoreCase(k.getTokenType()))
                .map(k -> mapToDto(k, null))
                .toList();
    }

    @Transactional
    public ApiKeyResponseDto createApiKey(String idOrSlug, CreateApiKeyRequest request) {
        return createApiKey(idOrSlug, request, "admin");
    }

    @Transactional
    public ApiKeyResponseDto createApiKey(String idOrSlug, CreateApiKeyRequest request, String actor) {
        Organization org = resolveOrganization(idOrSlug);
        validateCreateInputs(request);

        List<String> requestedScopes = (request.getScopes() != null && !request.getScopes().isEmpty())
                ? request.getScopes()
                : List.of("network:read", "telemetry:read");
        List<String> normalizedScopes = ApiTokenScopeCatalog.normalizeAndValidateScopes(requestedScopes);
        String normalizedCidrs = normalizeOptionalCidrs(request.getAllowedCidrs());

        String cleanSlug = org.getSlug().toLowerCase(Locale.ROOT).replaceAll("[^a-z0-9]", "");
        String prefixTag = cleanSlug.length() > 4 ? cleanSlug.substring(0, 4) : cleanSlug;
        String keyPrefix = "k2_live_" + prefixTag;

        String randomEntropy = encryptionUtil.generateSecureToken(24);
        String plainTextKey = keyPrefix + "_" + randomEntropy;
        String keyHash = encryptionUtil.sha256Hex(plainTextKey);
        String last4 = extractLast4(randomEntropy);
        LocalDateTime expiresAt = LocalDateTime.now().plusDays(request.getExpirationDays());

        TenantApiKey apiKey = TenantApiKey.builder()
                .organization(org)
                .name(request.getName().trim())
                .keyPrefix(keyPrefix)
                .keyHash(keyHash)
                .tokenType(TYPE_SERVICE_ACCOUNT)
                .tokenLast4(last4)
                .allowedCidrs(normalizedCidrs)
                .scopes(String.join(",", normalizedScopes))
                .isActive(true)
                .expiresAt(expiresAt)
                .build();

        TenantApiKey saved = apiKeyRepository.save(apiKey);
        emitAudit(org.getSlug(), "API_TOKEN_CREATED", saved, actor, Map.of(
                "tokenType", TYPE_SERVICE_ACCOUNT,
                "scopes", normalizedScopes,
                "expiresAt", String.valueOf(expiresAt)
        ));
        log.info("🔑 Service Account API Key '{}' created for org '{}' (ID: {})", saved.getName(), org.getSlug(), saved.getId());

        ApiKeyResponseDto dto = mapToDto(saved, null);
        dto.setPlainTextKey(plainTextKey);
        return dto;
    }

    @Transactional
    public ApiKeyResponseDto rotateApiKey(String idOrSlug, UUID keyId, String actor) {
        Organization org = resolveOrganization(idOrSlug);
        TenantApiKey oldKey = apiKeyRepository.findByIdAndOrganizationIdNative(org.getId(), keyId)
                .orElseThrow(() -> new IllegalArgumentException("API Key tidak ditemukan."));
        if (TYPE_PAT.equalsIgnoreCase(oldKey.getTokenType())) {
            throw new IllegalArgumentException("Gunakan endpoint /api/v1/me/tokens untuk rotasi Personal Access Token.");
        }

        int ttlDays = computeRemainingOrDefaultDays(oldKey);
        oldKey.setActive(false);
        oldKey.setRevokedAt(LocalDateTime.now());
        oldKey.setRevokedBy(actor);
        oldKey.setRevokeReason("ROTATED");
        apiKeyRepository.save(oldKey);

        CreateApiKeyRequest rotateReq = CreateApiKeyRequest.builder()
                .name(oldKey.getName())
                .scopes(parseScopeCsv(oldKey.getScopes()))
                .expirationDays(ttlDays)
                .allowedCidrs(oldKey.getAllowedCidrs())
                .build();
        ApiKeyResponseDto replacement = createApiKey(org.getSlug(), rotateReq, actor);
        emitAudit(org.getSlug(), "API_TOKEN_ROTATED", oldKey, actor, Map.of("replacedBy", replacement.getId().toString()));
        return replacement;
    }

    @Transactional
    public void revokeApiKey(String idOrSlug, UUID keyId) {
        revokeApiKey(idOrSlug, keyId, "admin");
    }

    @Transactional
    public void revokeApiKey(String idOrSlug, UUID keyId, String actor) {
        Organization org = resolveOrganization(idOrSlug);
        TenantApiKey key = apiKeyRepository.findByIdAndOrganizationIdNative(org.getId(), keyId)
                .orElseThrow(() -> new IllegalArgumentException("API Key tidak ditemukan atau tidak berada di organisasi ini."));

        key.setActive(false);
        key.setRevokedAt(LocalDateTime.now());
        key.setRevokedBy(actor);
        key.setRevokeReason("MANUAL_REVOKED");
        apiKeyRepository.save(key);

        emitAudit(org.getSlug(), "API_TOKEN_REVOKED", key, actor, Map.of("reason", "MANUAL_REVOKED"));
        log.info("🔒 API Key '{}' revoked for org '{}' by {}", keyId, org.getSlug(), actor);
    }

    @Transactional
    public void deleteApiKey(String idOrSlug, UUID keyId) {
        deleteApiKey(idOrSlug, keyId, "admin");
    }

    @Transactional
    public void deleteApiKey(String idOrSlug, UUID keyId, String actor) {
        Organization org = resolveOrganization(idOrSlug);
        TenantApiKey key = apiKeyRepository.findByIdAndOrganizationIdNative(org.getId(), keyId)
                .orElseThrow(() -> new IllegalArgumentException("API Key tidak ditemukan."));
        emitAudit(org.getSlug(), "API_TOKEN_DELETED", key, actor, Map.of("name", key.getName()));
        apiKeyRepository.delete(key);
        log.info("🗑️ Developer API Key '{}' deleted for org '{}' by {}", keyId, org.getSlug(), actor);
    }

    // -------------------------------------------------------------------------
    // Personal Access Tokens (PAT — k2net_pat_..., User-Bound + Intersection PBAC)
    // -------------------------------------------------------------------------

    @Transactional(readOnly = true)
    public List<ApiKeyResponseDto> listPersonalTokens(UUID userId) {
        if (userId == null) {
            return List.of();
        }
        String email = resolveUserEmail(userId);
        return apiKeyRepository.findByOwnerUserIdOrderByCreatedAtDesc(userId).stream()
                .filter(k -> TYPE_PAT.equalsIgnoreCase(k.getTokenType()))
                .map(k -> mapToDto(k, email))
                .toList();
    }

    @Transactional(readOnly = true)
    public List<ApiTokenScopeCatalog.ScopeDefinition> listAvailablePatScopes(UUID userId, UUID activeOrgId) {
        Set<String> perms = resolveUserEffectiveTenantPermissions(userId, activeOrgId);
        return ApiTokenScopeCatalog.filterCatalogForUserPermissions(perms);
    }

    @Transactional
    public ApiKeyResponseDto createPersonalToken(UUID userId, UUID orgId, CreateApiKeyRequest request, String actorEmail) {
        if (userId == null || orgId == null) {
            throw new IllegalArgumentException("Konteks pengguna dan organisasi wajib aktif untuk membuat Personal Access Token.");
        }
        validateCreateInputs(request);
        Organization org = organizationRepository.findById(orgId)
                .orElseThrow(() -> new IllegalArgumentException("Organisasi tidak ditemukan: " + orgId));

        List<String> requestedScopes = (request.getScopes() != null && !request.getScopes().isEmpty())
                ? request.getScopes()
                : List.of("projects:read", "network:read");
        List<String> normalizedScopes = ApiTokenScopeCatalog.normalizeAndValidateScopes(requestedScopes);

        // Least-Privilege Intersection guard: user cannot mint PAT for scopes beyond their own role
        Set<String> userPerms = resolveUserEffectiveTenantPermissions(userId, orgId);
        Set<String> allowedIds = ApiTokenScopeCatalog.filterCatalogForUserPermissions(userPerms).stream()
                .map(ApiTokenScopeCatalog.ScopeDefinition::id)
                .collect(java.util.stream.Collectors.toSet());
        for (String s : normalizedScopes) {
            if (!allowedIds.contains(s)) {
                throw new IllegalArgumentException("Anda tidak memiliki izin peran aktif untuk meminta scope PAT: " + s);
            }
        }

        String normalizedCidrs = normalizeOptionalCidrs(request.getAllowedCidrs());
        String cleanSlug = org.getSlug().toLowerCase(Locale.ROOT).replaceAll("[^a-z0-9]", "");
        String prefixTag = cleanSlug.length() > 4 ? cleanSlug.substring(0, 4) : cleanSlug;
        String keyPrefix = "k2net_pat_" + prefixTag;

        String randomEntropy = encryptionUtil.generateSecureToken(24);
        String plainTextKey = keyPrefix + "_" + randomEntropy;
        String keyHash = encryptionUtil.sha256Hex(plainTextKey);
        String last4 = extractLast4(randomEntropy);
        LocalDateTime expiresAt = LocalDateTime.now().plusDays(request.getExpirationDays());

        TenantApiKey pat = TenantApiKey.builder()
                .organization(org)
                .name(request.getName().trim())
                .keyPrefix(keyPrefix)
                .keyHash(keyHash)
                .tokenType(TYPE_PAT)
                .ownerUserId(userId)
                .tokenLast4(last4)
                .allowedCidrs(normalizedCidrs)
                .scopes(String.join(",", normalizedScopes))
                .isActive(true)
                .expiresAt(expiresAt)
                .build();

        TenantApiKey saved = apiKeyRepository.save(pat);
        emitAudit(org.getSlug(), "API_TOKEN_CREATED", saved, actorEmail, Map.of(
                "tokenType", TYPE_PAT,
                "ownerUserId", userId.toString(),
                "scopes", normalizedScopes
        ));
        log.info("🔑 Personal Access Token '{}' created for user '{}' in org '{}'", saved.getName(), actorEmail, org.getSlug());

        ApiKeyResponseDto dto = mapToDto(saved, actorEmail);
        dto.setPlainTextKey(plainTextKey);
        return dto;
    }

    @Transactional
    public ApiKeyResponseDto rotatePersonalToken(UUID userId, UUID tokenId, String actorEmail) {
        TenantApiKey oldToken = apiKeyRepository.findByIdAndOwnerUserId(tokenId, userId)
                .orElseThrow(() -> new IllegalArgumentException("Personal Access Token tidak ditemukan."));
        if (!TYPE_PAT.equalsIgnoreCase(oldToken.getTokenType())) {
            throw new IllegalArgumentException("Token bukan tipe Personal Access Token.");
        }
        int ttlDays = computeRemainingOrDefaultDays(oldToken);
        oldToken.setActive(false);
        oldToken.setRevokedAt(LocalDateTime.now());
        oldToken.setRevokedBy(actorEmail);
        oldToken.setRevokeReason("ROTATED");
        apiKeyRepository.save(oldToken);

        CreateApiKeyRequest rotateReq = CreateApiKeyRequest.builder()
                .name(oldToken.getName())
                .scopes(parseScopeCsv(oldToken.getScopes()))
                .expirationDays(ttlDays)
                .allowedCidrs(oldToken.getAllowedCidrs())
                .build();
        ApiKeyResponseDto replacement = createPersonalToken(
                userId,
                oldToken.getOrganization().getId(),
                rotateReq,
                actorEmail
        );
        emitAudit(oldToken.getOrganization().getSlug(), "API_TOKEN_ROTATED", oldToken, actorEmail,
                Map.of("replacedBy", replacement.getId().toString()));
        return replacement;
    }

    @Transactional
    public void revokePersonalToken(UUID userId, UUID tokenId, String actorEmail) {
        TenantApiKey token = apiKeyRepository.findByIdAndOwnerUserId(tokenId, userId)
                .orElseThrow(() -> new IllegalArgumentException("Personal Access Token tidak ditemukan."));
        token.setActive(false);
        token.setRevokedAt(LocalDateTime.now());
        token.setRevokedBy(actorEmail);
        token.setRevokeReason("MANUAL_REVOKED");
        apiKeyRepository.save(token);

        String slug = token.getOrganization() != null ? token.getOrganization().getSlug() : "system";
        emitAudit(slug, "API_TOKEN_REVOKED", token, actorEmail, Map.of("tokenType", TYPE_PAT));
        log.info("🔒 Personal Access Token '{}' revoked by owner '{}'", tokenId, actorEmail);
    }

    /**
     * Zero-Window Offboarding hook (ADR-0029 / ADR-0033 / BUG-PAT-09):
     * Immediately revokes all active PATs belonging to a removed/suspended user in the workspace.
     */
    @Transactional
    public int revokeAllUserPatsForOrganization(UUID userId, UUID orgId, String actor, String reason) {
        if (userId == null || orgId == null) {
            return 0;
        }
        List<TenantApiKey> active = apiKeyRepository.findAllActiveByOwnerUserIdAndOrganizationId(userId, orgId);
        if (active == null || active.isEmpty()) {
            return 0;
        }
        LocalDateTime now = LocalDateTime.now();
        String effectiveReason = (reason != null && !reason.isBlank()) ? reason : "OFFBOARDED";
        for (TenantApiKey token : active) {
            token.setActive(false);
            token.setRevokedAt(now);
            token.setRevokedBy(actor != null ? actor : "system:offboarding");
            token.setRevokeReason(effectiveReason);
            apiKeyRepository.save(token);
            String slug = token.getOrganization() != null ? token.getOrganization().getSlug() : "system";
            emitAudit(slug, "API_TOKEN_REVOKED", token, actor, Map.of(
                    "tokenType", TYPE_PAT,
                    "reason", effectiveReason,
                    "ownerUserId", userId.toString()
            ));
        }
        log.info("🔒 Auto-revoked {} active PAT(s) for user '{}' in org '{}' (reason={})",
                active.size(), userId, orgId, effectiveReason);
        return active.size();
    }

    @Transactional(readOnly = true)
    public List<SystemApiTokenOverviewDto> getSystemApiTokenOverview() {
        List<Organization> orgs = organizationRepository.findAll();
        List<TenantApiKey> allKeys = apiKeyRepository.findAllWithOrganizationOrderByCreatedAtDesc();
        Map<UUID, List<TenantApiKey>> byOrg = new HashMap<>();
        for (TenantApiKey key : allKeys) {
            if (key.getOrganization() != null) {
                byOrg.computeIfAbsent(key.getOrganization().getId(), ignored -> new ArrayList<>()).add(key);
            }
        }
        LocalDateTime now = LocalDateTime.now();
        LocalDateTime warnCutoff = now.plusDays(14);

        return orgs.stream()
                .filter(o -> o.getDeletedAt() == null)
                .map(org -> {
                    List<TenantApiKey> orgKeys = byOrg.getOrDefault(org.getId(), List.of());
                    long activeSvc = 0;
                    long activePat = 0;
                    long expiringSoon = 0;
                    long revoked = 0;
                    LocalDateTime latestUse = null;

                    for (TenantApiKey k : orgKeys) {
                        boolean expired = k.getExpiresAt() != null && k.getExpiresAt().isBefore(now);
                        if (!k.isActive() || k.getRevokedAt() != null || expired) {
                            revoked++;
                        } else {
                            if (TYPE_PAT.equalsIgnoreCase(k.getTokenType())) {
                                activePat++;
                            } else {
                                activeSvc++;
                            }
                            if (k.getExpiresAt() != null && !k.getExpiresAt().isAfter(warnCutoff)) {
                                expiringSoon++;
                            }
                        }
                        if (k.getLastUsedAt() != null && (latestUse == null || k.getLastUsedAt().isAfter(latestUse))) {
                            latestUse = k.getLastUsedAt();
                        }
                    }

                    return SystemApiTokenOverviewDto.builder()
                            .organizationId(org.getId())
                            .organizationName(org.getName())
                            .organizationSlug(org.getSlug())
                            .activeServiceAccountKeys(activeSvc)
                            .activePersonalTokens(activePat)
                            .expiringWithin14Days(expiringSoon)
                            .revokedCount(revoked)
                            .lastUsedAt(latestUse)
                            .build();
                })
                .sorted(Comparator.comparing(SystemApiTokenOverviewDto::organizationSlug))
                .toList();
    }

    private void validateCreateInputs(CreateApiKeyRequest request) {
        if (request.getName() == null || request.getName().trim().isEmpty()) {
            throw new IllegalArgumentException("Nama token/API Key tidak boleh kosong.");
        }
        if (request.getExpirationDays() == null || request.getExpirationDays() < 1 || request.getExpirationDays() > MAX_EXPIRATION_DAYS) {
            throw new IllegalArgumentException(
                    "Masa berlaku wajib diisi antara 1 hingga " + MAX_EXPIRATION_DAYS + " hari (token tanpa batas waktu tidak diizinkan)."
            );
        }
    }

    private String normalizeOptionalCidrs(String rawCidrs) {
        if (rawCidrs == null || rawCidrs.isBlank()) {
            return null;
        }
        List<String> normalized = ClientIpResolver.parseAndNormalizeCidrListStrict(rawCidrs);
        return normalized.isEmpty() ? null : String.join(",", normalized);
    }

    private Set<String> resolveUserEffectiveTenantPermissions(UUID userId, UUID orgId) {
        Set<String> perms = new LinkedHashSet<>();
        if (organizationMemberRepository != null && orgId != null) {
            Optional<OrganizationMember> memberOpt = organizationMemberRepository.findByUserIdAndOrganizationId(userId, orgId);
            if (memberOpt.isPresent()) {
                OrganizationMember member = memberOpt.get();
                if (!"ACTIVE".equalsIgnoreCase(member.getStatus())) {
                    return Set.of();
                }
                if (member.getRole() != null && member.getRole().getPermissions() != null) {
                    for (Permission p : member.getRole().getPermissions()) {
                        if (p.getCode() != null && !"SYSTEM".equalsIgnoreCase(p.getScope())) {
                            perms.add(p.getCode().trim().toLowerCase(Locale.ROOT));
                        }
                    }
                    return perms;
                }
            }
        }
        if (userRepository != null) {
            userRepository.findById(userId).ifPresent(u -> {
                if (u.getRole() != null && u.getRole().getPermissions() != null) {
                    for (Permission p : u.getRole().getPermissions()) {
                        if (p.getCode() != null && !"SYSTEM".equalsIgnoreCase(p.getScope())) {
                            perms.add(p.getCode().trim().toLowerCase(Locale.ROOT));
                        }
                    }
                }
            });
        }
        return perms;
    }

    private String resolveUserEmail(UUID userId) {
        if (userRepository == null) {
            return null;
        }
        return userRepository.findById(userId).map(User::getEmail).orElse(null);
    }

    private ApiKeyResponseDto mapToDto(TenantApiKey key, String ownerEmail) {
        List<String> scopeList = parseScopeCsv(key.getScopes());
        String last4 = (key.getTokenLast4() != null && !key.getTokenLast4().isBlank()) ? key.getTokenLast4() : "";
        String prefix = key.getKeyPrefix() != null ? key.getKeyPrefix() : "k2_live";
        String masked = prefix + "_••••••••" + last4;

        Long daysUntilExpiry = null;
        boolean expiringSoon = false;
        if (key.getExpiresAt() != null) {
            daysUntilExpiry = ChronoUnit.DAYS.between(LocalDateTime.now(), key.getExpiresAt());
            expiringSoon = key.isActive() && key.getRevokedAt() == null && daysUntilExpiry <= 14;
        }

        return ApiKeyResponseDto.builder()
                .id(key.getId())
                .name(key.getName())
                .tokenType(key.getTokenType() != null ? key.getTokenType() : TYPE_SERVICE_ACCOUNT)
                .ownerUserId(key.getOwnerUserId())
                .ownerEmail(ownerEmail)
                .organizationSlug(key.getOrganization() != null ? key.getOrganization().getSlug() : null)
                .keyPrefix(prefix)
                .tokenLast4(key.getTokenLast4())
                .maskedKey(masked)
                .scopes(scopeList)
                .allowedCidrs(key.getAllowedCidrs())
                .isActive(key.isActive())
                .lastUsedAt(key.getLastUsedAt())
                .lastUsedIp(key.getLastUsedIp())
                .expiresAt(key.getExpiresAt())
                .revokedAt(key.getRevokedAt())
                .revokedBy(key.getRevokedBy())
                .revokeReason(key.getRevokeReason())
                .createdAt(key.getCreatedAt())
                .expiringSoon(expiringSoon)
                .daysUntilExpiry(daysUntilExpiry)
                .build();
    }

    private List<String> parseScopeCsv(String csv) {
        if (csv == null || csv.isBlank()) {
            return List.of();
        }
        return Arrays.stream(csv.split(","))
                .map(String::trim)
                .filter(s -> !s.isEmpty())
                .toList();
    }

    private int computeRemainingOrDefaultDays(TenantApiKey oldKey) {
        if (oldKey.getExpiresAt() != null) {
            long days = ChronoUnit.DAYS.between(LocalDateTime.now(), oldKey.getExpiresAt());
            if (days >= 7 && days <= MAX_EXPIRATION_DAYS) {
                return (int) days;
            }
        }
        return 90;
    }

    private String extractLast4(String raw) {
        if (raw == null || raw.isBlank()) {
            return "0000";
        }
        return raw.length() >= 4 ? raw.substring(raw.length() - 4) : raw;
    }

    private void emitAudit(String tenantSlug, String action, TenantApiKey key, String actor, Map<String, Object> extra) {
        if (auditLoggingService == null) {
            return;
        }
        try {
            Map<String, Object> meta = new LinkedHashMap<>();
            meta.put("severity", "API_TOKEN_CREATED".equals(action) || "API_TOKEN_REVOKED".equals(action) ? "WARNING" : "INFO");
            meta.put("actor", actor != null ? actor : "admin");
            meta.put("tokenName", key.getName());
            meta.put("keyPrefix", key.getKeyPrefix());
            if (extra != null) {
                meta.putAll(extra);
            }
            auditLoggingService.logEvent(
                    tenantSlug != null ? tenantSlug : "system",
                    action,
                    "API_TOKEN",
                    key.getId() != null ? key.getId().toString() : key.getName(),
                    Map.of(),
                    Map.of("name", key.getName(), "isActive", key.isActive()),
                    meta
            );
        } catch (Exception ignored) {}
    }

    private Organization resolveOrganization(String idOrSlug) {
        if (idOrSlug == null || idOrSlug.trim().isEmpty()) {
            throw new IllegalArgumentException("Identifier organisasi tidak boleh kosong.");
        }
        try {
            UUID id = UUID.fromString(idOrSlug);
            return organizationRepository.findById(id)
                    .orElseThrow(() -> new IllegalArgumentException("Organisasi tidak ditemukan untuk ID: " + idOrSlug));
        } catch (IllegalArgumentException notUuid) {
            return organizationRepository.findBySlug(idOrSlug)
                    .or(() -> slugAliasRepository.findByOldSlug(idOrSlug)
                            .map(com.company.ftthgis.domain.tenant.entity.OrganizationSlugAlias::getOrganization))
                    .orElseThrow(() -> new IllegalArgumentException("Organisasi tidak ditemukan untuk Slug: " + idOrSlug));
        }
    }
}
