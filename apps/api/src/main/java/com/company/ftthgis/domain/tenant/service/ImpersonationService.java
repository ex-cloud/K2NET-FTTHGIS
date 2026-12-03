package com.company.ftthgis.domain.tenant.service;

import com.company.ftthgis.api.exception.ActiveSessionConflictException;
import com.company.ftthgis.api.exception.InvalidImpersonationSessionException;
import com.company.ftthgis.api.tenant.dto.*;
import com.company.ftthgis.domain.tenant.dto.ImpersonationExchangeCache;
import com.company.ftthgis.domain.tenant.dto.ImpersonationSessionCache;
import com.company.ftthgis.domain.tenant.entity.ImpersonationSession;
import com.company.ftthgis.domain.tenant.entity.ImpersonationStatus;
import com.company.ftthgis.domain.tenant.entity.Organization;
import com.company.ftthgis.domain.tenant.repository.ImpersonationSessionRepository;
import com.company.ftthgis.domain.tenant.repository.OrganizationRepository;
import com.company.ftthgis.domain.user.entity.User;
import com.company.ftthgis.domain.user.repository.UserRepository;
import com.company.ftthgis.service.AuditLoggingService;
import com.fasterxml.jackson.databind.ObjectMapper;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.redis.core.RedisTemplate;
import org.springframework.http.*;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.util.LinkedMultiValueMap;
import org.springframework.util.MultiValueMap;
import org.springframework.web.client.RestTemplate;

import java.security.SecureRandom;
import java.time.Duration;
import java.time.Instant;
import java.util.*;
import java.util.concurrent.TimeUnit;

@Service
@RequiredArgsConstructor
@Slf4j
public class ImpersonationService {

    private static final String SESSION_CACHE_PREFIX = "impersonation:session:";
    private static final String EXCHANGE_CACHE_PREFIX = "impersonation:exchange:";
    private static final long SESSION_TTL_SECONDS = 1800; // 30 minutes
    private static final long EXCHANGE_CODE_TTL_SECONDS = 60; // 60 seconds single-use

    private final ImpersonationSessionRepository impersonationSessionRepository;
    private final UserRepository userRepository;
    private final OrganizationRepository organizationRepository;
    private final RedisTemplate<String, Object> redisTemplate;
    private final AuditLoggingService auditLoggingService;
    private final ObjectMapper objectMapper;
    private final RestTemplate restTemplate;

    @Value("${keycloak.internal-url:http://localhost:8081}")
    private String keycloakInternalUrl;

    @Value("${app.security.keycloak.provision-client-id:ftth-gis-frontend}")
    private String keycloakClientId;

    /**
     * Start an impersonation session for the given target tenant.
     * Accepts either UUID string or organization slug.
     * Step-up re-authentication is enforced declaratively via @RequireSudoMode (ADR-0024) and single active session per actor (with auto-switch support).
     */
    @Transactional
    public ImpersonationSessionResponse startSession(String tenantIdentifier, ImpersonationStartRequest request, Jwt jwt) {
        UUID actorUserId = UUID.fromString(jwt.getSubject());

        // 1. Validasi aktor dan tenant target (fleksibel: bisa UUID atau slug)
        User actor = userRepository.findById(actorUserId)
                .orElseThrow(() -> new NoSuchElementException("Pengguna Super Admin tidak ditemukan"));

        Organization targetOrg;
        try {
            UUID id = UUID.fromString(tenantIdentifier);
            targetOrg = organizationRepository.findById(id)
                    .orElseGet(() -> organizationRepository.findBySlug(tenantIdentifier)
                            .orElseThrow(() -> new NoSuchElementException("Tenant target tidak ditemukan: " + tenantIdentifier)));
        } catch (IllegalArgumentException e) {
            targetOrg = organizationRepository.findBySlug(tenantIdentifier)
                    .orElseThrow(() -> new NoSuchElementException("Tenant target tidak ditemukan: " + tenantIdentifier));
        }

        // 3. Pencegahan sesi ganda atau alur Auto-Switch (Opsi A)
        Optional<ImpersonationSession> activeSessionOpt = impersonationSessionRepository.findActiveSessionByActorId(actor.getId());
        if (activeSessionOpt.isPresent()) {
            ImpersonationSession existing = activeSessionOpt.get();
            if (existing.getExpiresAt().isBefore(Instant.now())) {
                existing.setStatus(ImpersonationStatus.EXPIRED);
                impersonationSessionRepository.save(existing);
                redisTemplate.delete(SESSION_CACHE_PREFIX + existing.getId());
            } else if (Boolean.TRUE.equals(request.getAutoSwitch())) {
                log.info("🛡️ [Impersonation] Auto-switching from tenant {} to {}",
                        existing.getTargetOrganization() != null ? existing.getTargetOrganization().getSlug() : "unknown",
                        targetOrg.getSlug());
                exitSession(existing.getId(), actor.getId());
            } else {
                String existingOrgName = existing.getTargetOrganization() != null ? existing.getTargetOrganization().getName() : "tenant lain";
                String existingOrgSlug = existing.getTargetOrganization() != null ? existing.getTargetOrganization().getSlug() : "";
                throw new ActiveSessionConflictException("Anda masih memiliki sesi impersonasi aktif untuk tenant '" + existingOrgName + "' (" + existingOrgSlug + "). Silakan konfirmasi untuk beralih atau keluar terlebih dahulu.");
            }
        }

        // 4. Buat dan simpan sesi di PostgreSQL
        Instant now = Instant.now();
        Instant expiresAt = now.plus(Duration.ofSeconds(SESSION_TTL_SECONDS));
        Instant stepUpVerifiedAt = now;

        ImpersonationSession session = ImpersonationSession.builder()
                .actorUser(actor)
                .targetOrganization(targetOrg)
                .reason(request.getReason())
                .ticketReference(request.getTicketReference())
                .stepUpVerifiedAt(stepUpVerifiedAt)
                .startedAt(now)
                .expiresAt(expiresAt)
                .status(ImpersonationStatus.ACTIVE)
                .createdAt(now)
                .build();

        session = impersonationSessionRepository.save(session);

        // 5. Generate one-time exchange code (64-char hex) and session-bound cryptographic relay secret (BUG-SEC-F4-11)
        String exchangeCode = generateSecureHex(32);
        String relaySecret = generateSecureHex(32);
        String relaySecretHash = sha256Hex(relaySecret);

        // 6. Simpan sesi ke Redis (hanya simpan hash SHA-256 relaySecret, bukan plaintext)
        ImpersonationSessionCache sessionCache = ImpersonationSessionCache.builder()
                .sessionId(session.getId())
                .actorId(actor.getId())
                .targetTenantId(targetOrg.getId())
                .targetTenantSlug(targetOrg.getSlug())
                .targetTenantName(targetOrg.getName())
                .refreshToken(request.getRefreshToken())
                .relaySecretHash(relaySecretHash)
                .expiresAt(expiresAt.toString())
                .build();

        redisTemplate.opsForValue().set(
                SESSION_CACHE_PREFIX + session.getId(),
                sessionCache,
                SESSION_TTL_SECONDS,
                TimeUnit.SECONDS
        );

        // 7. Simpan exchange code ke Redis (single-use, TTL 60 detik)
        ImpersonationExchangeCache exchangeCache = ImpersonationExchangeCache.builder()
                .sessionId(session.getId())
                .actorId(actor.getId())
                .targetTenantId(targetOrg.getId())
                .targetTenantSlug(targetOrg.getSlug())
                .targetTenantName(targetOrg.getName())
                .accessToken(jwt.getTokenValue())
                .relaySecret(relaySecret)
                .expiresInSeconds(SESSION_TTL_SECONDS)
                .expiresAt(expiresAt.toString())
                .build();

        redisTemplate.opsForValue().set(
                EXCHANGE_CACHE_PREFIX + exchangeCode,
                exchangeCache,
                EXCHANGE_CODE_TTL_SECONDS,
                TimeUnit.SECONDS
        );

        // 8. Catat audit event eksplisit saat sesi dimulai (lengkap dengan reason, ticket, UUID)
        Map<String, Object> auditMetadata = new HashMap<>();
        auditMetadata.put("reason", request.getReason());
        auditMetadata.put("ticketReference", request.getTicketReference() != null ? request.getTicketReference() : "");
        auditMetadata.put("actorEmail", actor.getEmail());
        auditMetadata.put("actorUuid", actor.getId().toString());
        auditMetadata.put("targetOrgId", targetOrg.getId().toString());
        auditMetadata.put("targetOrgSlug", targetOrg.getSlug());
        auditMetadata.put("expiresAt", expiresAt.toString());
        auditMetadata.put("initiatedBy", actor.getEmail());

        auditLoggingService.logEvent(
                targetOrg.getSlug(),
                "IMPERSONATION_STARTED",
                "IMPERSONATION_SESSION",
                session.getId().toString(),
                null,
                auditMetadata,
                auditMetadata
        );

        log.info("🛡️ [Impersonation] Sesi impersonasi aktif dimulai: actor={}, targetTenant={}, sessionId={}",
                actor.getEmail(), targetOrg.getSlug(), session.getId());

        return ImpersonationSessionResponse.builder()
                .sessionId(session.getId())
                .exchangeCode(exchangeCode)
                .targetTenantId(targetOrg.getId())
                .targetTenantSlug(targetOrg.getSlug())
                .targetTenantName(targetOrg.getName())
                .expiresAt(expiresAt)
                .build();
    }

    @Transactional
    public ImpersonationSessionResponse startSession(UUID targetTenantId, ImpersonationStartRequest request, Jwt jwt) {
        return startSession(targetTenantId.toString(), request, jwt);
    }

    /**
     * Reopen an active impersonation session by issuing a new single-use exchange code.
     * Allows Super Admin to reopen the tenant portal in a new tab/window without re-authenticating.
     */
    @Transactional
    public ImpersonationSessionResponse reopenActiveSession(Jwt jwt) {
        UUID actorUserId = UUID.fromString(jwt.getSubject());
        ImpersonationSession session = impersonationSessionRepository.findActiveSessionByActorId(actorUserId)
                .orElseThrow(() -> new NoSuchElementException("Tidak ada sesi impersonasi aktif yang ditemukan."));

        if (session.getExpiresAt().isBefore(Instant.now())) {
            session.setStatus(ImpersonationStatus.EXPIRED);
            impersonationSessionRepository.save(session);
            redisTemplate.delete(SESSION_CACHE_PREFIX + session.getId());
            throw new NoSuchElementException("Sesi impersonasi telah kedaluwarsa.");
        }

        Organization targetOrg = session.getTargetOrganization();
        String exchangeCode = generateSecureHex(32);
        String exchangeKey = EXCHANGE_CACHE_PREFIX + exchangeCode;
        String rotatedRelaySecret = generateSecureHex(32);

        long remainingSeconds = Math.max(Duration.between(Instant.now(), session.getExpiresAt()).toSeconds(), 0);

        // Rotate relaySecretHash in active session cache when reopening tab (BUG-SEC-F4-11)
        String sessionKey = SESSION_CACHE_PREFIX + session.getId();
        Object existingCached = redisTemplate.opsForValue().get(sessionKey);
        if (existingCached != null && remainingSeconds > 0) {
            ImpersonationSessionCache sessionCache = objectMapper.convertValue(existingCached, ImpersonationSessionCache.class);
            sessionCache.setRelaySecretHash(sha256Hex(rotatedRelaySecret));
            redisTemplate.opsForValue().set(sessionKey, sessionCache, remainingSeconds, TimeUnit.SECONDS);
        }

        ImpersonationExchangeCache exchangeCache = ImpersonationExchangeCache.builder()
                .sessionId(session.getId())
                .actorId(actorUserId)
                .accessToken(jwt.getTokenValue())
                .relaySecret(rotatedRelaySecret)
                .targetTenantId(targetOrg.getId())
                .targetTenantSlug(targetOrg.getSlug())
                .targetTenantName(targetOrg.getName())
                .expiresInSeconds((int) remainingSeconds)
                .expiresAt(session.getExpiresAt().toString())
                .build();

        redisTemplate.opsForValue().set(exchangeKey, exchangeCache, EXCHANGE_CODE_TTL_SECONDS, TimeUnit.SECONDS);

        log.info("🛡️ [Impersonation] Exchange code baru dibuat untuk membuka kembali sesi: actor={}, targetTenant={}, sessionId={}",
                jwt.getSubject(), targetOrg.getSlug(), session.getId());

        return ImpersonationSessionResponse.builder()
                .sessionId(session.getId())
                .exchangeCode(exchangeCode)
                .targetTenantId(targetOrg.getId())
                .targetTenantSlug(targetOrg.getSlug())
                .targetTenantName(targetOrg.getName())
                .expiresAt(session.getExpiresAt())
                .build();
    }

    /**
     * Exchange a single-use exchange code for impersonation session details and active token.
     * Code is immediately deleted from Redis upon retrieval.
     */
    public ImpersonationExchangeResponse exchangeCode(String code) {
        String exchangeKey = EXCHANGE_CACHE_PREFIX + code;
        // Atomically fetch & delete single-use exchange code (prevents concurrent TOCTOU replay — BUG-SEC-F3-08)
        Object cached = redisTemplate.opsForValue().getAndDelete(exchangeKey);

        if (cached == null) {
            throw new IllegalArgumentException("Kode penukaran impersonasi tidak valid atau sudah kedaluwarsa.");
        }

        ImpersonationExchangeCache cache = objectMapper.convertValue(cached, ImpersonationExchangeCache.class);

        return ImpersonationExchangeResponse.builder()
                .sessionId(cache.getSessionId())
                .token(cache.getAccessToken())
                .relaySecret(cache.getRelaySecret())
                .targetTenantId(cache.getTargetTenantId())
                .targetTenantSlug(cache.getTargetTenantSlug())
                .targetTenantName(cache.getTargetTenantName())
                .expiresInSeconds(cache.getExpiresInSeconds())
                .expiresAt(cache.getExpiresAt() != null ? Instant.parse(cache.getExpiresAt()) : null)
                .build();
    }

    private void assertValidRelayOrActor(UUID expectedActorId, String expectedRelayHash, UUID callerUserId, String suppliedRelayToken) {
        if (callerUserId != null && expectedActorId != null && expectedActorId.equals(callerUserId)) {
            return;
        }
        if (suppliedRelayToken != null && !suppliedRelayToken.isBlank()
                && expectedRelayHash != null && !expectedRelayHash.isBlank()) {
            String suppliedHash = sha256Hex(suppliedRelayToken.trim());
            if (java.security.MessageDigest.isEqual(
                    suppliedHash.getBytes(java.nio.charset.StandardCharsets.UTF_8),
                    expectedRelayHash.getBytes(java.nio.charset.StandardCharsets.UTF_8))) {
                return;
            }
        }
        throw new org.springframework.security.access.AccessDeniedException(
                "Akses ditolak: token relay impersonasi atau identitas Super Admin yang sah wajib disertakan.");
    }

    private String sha256Hex(String value) {
        try {
            java.security.MessageDigest digest = java.security.MessageDigest.getInstance("SHA-256");
            byte[] hash = digest.digest(value.getBytes(java.nio.charset.StandardCharsets.UTF_8));
            StringBuilder sb = new StringBuilder(hash.length * 2);
            for (byte b : hash) {
                sb.append(String.format("%02x", b));
            }
            return sb.toString();
        } catch (java.security.NoSuchAlgorithmException e) {
            throw new IllegalStateException("SHA-256 unavailable", e);
        }
    }

    /**
     * Server-Side Refresh Relay:
     * Refreshes the Super Admin token using the stored refresh token in Redis against Keycloak,
     * strictly gated by cryptographic relaySecret or matching actor JWT (BUG-SEC-F4-11).
     */
    @SuppressWarnings("unchecked")
    public ImpersonationRefreshResponse refreshToken(UUID sessionId, String relayToken, UUID callerUserId) {
        String sessionKey = SESSION_CACHE_PREFIX + sessionId;
        Object cached = redisTemplate.opsForValue().get(sessionKey);

        if (cached == null) {
            throw new InvalidImpersonationSessionException("Sesi impersonasi telah kedaluwarsa atau tidak valid.");
        }

        ImpersonationSessionCache sessionCache = objectMapper.convertValue(cached, ImpersonationSessionCache.class);
        assertValidRelayOrActor(sessionCache.getActorId(), sessionCache.getRelaySecretHash(), callerUserId, relayToken);

        if (sessionCache.getRefreshToken() == null || sessionCache.getRefreshToken().isBlank()) {
            throw new InvalidImpersonationSessionException("Refresh token tidak tersedia pada sesi impersonasi ini.");
        }

        // Call Keycloak Token Endpoint
        try {
            String tokenUrl = keycloakInternalUrl + "/realms/ftth-realm/protocol/openid-connect/token";
            HttpHeaders headers = new HttpHeaders();
            headers.setContentType(MediaType.APPLICATION_FORM_URLENCODED);

            MultiValueMap<String, String> body = new LinkedMultiValueMap<>();
            body.add("grant_type", "refresh_token");
            body.add("client_id", keycloakClientId);
            body.add("refresh_token", sessionCache.getRefreshToken());

            HttpEntity<MultiValueMap<String, String>> request = new HttpEntity<>(body, headers);
            ResponseEntity<Map> response = restTemplate.postForEntity(tokenUrl, request, Map.class);

            if (response.getStatusCode().is2xxSuccessful() && response.getBody() != null) {
                Map<String, Object> respMap = response.getBody();
                String newAccessToken = (String) respMap.get("access_token");
                String newRefreshToken = (String) respMap.get("refresh_token");
                Number expiresIn = (Number) respMap.get("expires_in");

                // Update rotated refresh token in Redis if provided
                if (newRefreshToken != null && !newRefreshToken.isBlank()) {
                    sessionCache.setRefreshToken(newRefreshToken);
                    Long ttl = redisTemplate.getExpire(sessionKey, TimeUnit.SECONDS);
                    if (ttl != null && ttl > 0) {
                        redisTemplate.opsForValue().set(sessionKey, sessionCache, ttl, TimeUnit.SECONDS);
                    }
                }

                log.info("🛡️ [Impersonation] Token refreshed successfully for session: {}", sessionId);
                return ImpersonationRefreshResponse.builder()
                        .accessToken(newAccessToken)
                        .expiresInSeconds(expiresIn != null ? expiresIn.longValue() : 1800)
                        .build();
            } else {
                throw new InvalidImpersonationSessionException("Gagal merefresh token melalui Keycloak.");
            }
        } catch (Exception ex) {
            log.warn("🛡️ [Impersonation] Gagal merefresh token untuk sesi {}: {}", sessionId, ex.getMessage());
            throw new InvalidImpersonationSessionException("Sesi otentikasi Keycloak telah kedaluwarsa atau dibatalkan.");
        }
    }

    /**
     * Terminate an active impersonation session.
     */
    @Transactional
    public void exitSession(UUID sessionId, UUID callerUserId) {
        exitSession(sessionId, callerUserId, null);
    }

    @Transactional
    public void exitSession(UUID sessionId, UUID callerUserId, String relayToken) {
        ImpersonationSession session = impersonationSessionRepository.findById(sessionId)
                .orElseThrow(() -> new NoSuchElementException("Sesi impersonasi tidak ditemukan"));

        String expectedRelayHash = null;
        Object cached = redisTemplate.opsForValue().get(SESSION_CACHE_PREFIX + sessionId);
        if (cached != null) {
            ImpersonationSessionCache sessionCache = objectMapper.convertValue(cached, ImpersonationSessionCache.class);
            expectedRelayHash = sessionCache.getRelaySecretHash();
        }
        assertValidRelayOrActor(
                session.getActorUser() != null ? session.getActorUser().getId() : null,
                expectedRelayHash,
                callerUserId,
                relayToken
        );

        session.setStatus(ImpersonationStatus.REVOKED);
        session.setRevokedAt(Instant.now());
        impersonationSessionRepository.save(session);

        // Hapus dari Redis
        redisTemplate.delete(SESSION_CACHE_PREFIX + sessionId);

        // Catat audit event eksplisit saat sesi berakhir (lengkap dengan durasi, actor, UUID)
        long durationSeconds = Duration.between(session.getStartedAt(), Instant.now()).toSeconds();
        Map<String, Object> auditMetadata = new HashMap<>();
        auditMetadata.put("durationSeconds", durationSeconds);
        auditMetadata.put("revokedAt", session.getRevokedAt().toString());
        auditMetadata.put("endedBy", session.getActorUser().getEmail());
        auditMetadata.put("actorUuid", session.getActorUser().getId().toString());
        auditMetadata.put("targetOrgSlug", session.getTargetOrganization().getSlug());

        auditLoggingService.logEvent(
                session.getTargetOrganization().getSlug(),
                "IMPERSONATION_ENDED",
                "IMPERSONATION_SESSION",
                sessionId.toString(),
                null,
                auditMetadata,
                auditMetadata
        );

        log.info("🛡️ [Impersonation] Sesi impersonasi diakhiri: sessionId={}, duration={}s", sessionId, durationSeconds);
    }

    /**
     * Terminate currently active impersonation session for the actor if any.
     */
    @Transactional
    public void exitActiveSessionForActor(UUID actorUserId) {
        impersonationSessionRepository.findActiveSessionByActorId(actorUserId)
                .ifPresent(session -> exitSession(session.getId(), actorUserId));
    }

    /**
     * Get active impersonation session info for the actor.
     * Auto-cleans expired sessions and strictly prevents returning 0M zombie states.
     */
    @Transactional
    public Map<String, Object> getActiveSessionForActor(UUID actorUserId) {
        Optional<ImpersonationSession> sessionOpt = impersonationSessionRepository.findActiveSessionByActorId(actorUserId);
        if (sessionOpt.isEmpty()) {
            return Map.of("hasActiveSession", false);
        }

        ImpersonationSession session = sessionOpt.get();
        if (session.getExpiresAt().isBefore(Instant.now())) {
            session.setStatus(ImpersonationStatus.EXPIRED);
            impersonationSessionRepository.save(session);
            redisTemplate.delete(SESSION_CACHE_PREFIX + session.getId());
            return Map.of("hasActiveSession", false);
        }

        long remaining = Math.max(Duration.between(Instant.now(), session.getExpiresAt()).toSeconds(), 0);
        if (remaining <= 0) {
            session.setStatus(ImpersonationStatus.EXPIRED);
            impersonationSessionRepository.save(session);
            redisTemplate.delete(SESSION_CACHE_PREFIX + session.getId());
            return Map.of("hasActiveSession", false);
        }

        Map<String, Object> map = new HashMap<>();
        map.put("hasActiveSession", true);
        map.put("sessionId", session.getId().toString());
        map.put("targetOrgId", session.getTargetOrganization().getId().toString());
        map.put("targetOrgSlug", session.getTargetOrganization().getSlug());
        map.put("targetOrgName", session.getTargetOrganization().getName());
        map.put("startedAt", session.getStartedAt().toString());
        map.put("expiresAt", session.getExpiresAt().toString());
        map.put("remainingSeconds", remaining);
        return map;
    }

    /**
     * Check status and remaining TTL for an impersonation session (gated by relaySecret or actor JWT — BUG-SEC-F4-11).
     */
    public ImpersonationStatusResponse getStatus(UUID sessionId, String relayToken, UUID callerUserId) {
        String sessionKey = SESSION_CACHE_PREFIX + sessionId;
        Object cached = redisTemplate.opsForValue().get(sessionKey);

        if (cached == null) {
            if (callerUserId != null) {
                Optional<ImpersonationSession> dbSessionOpt = impersonationSessionRepository.findById(sessionId);
                if (dbSessionOpt.isPresent()) {
                    ImpersonationSession dbSession = dbSessionOpt.get();
                    if (dbSession.getActorUser() != null && dbSession.getActorUser().getId().equals(callerUserId)
                            && dbSession.getStatus() == ImpersonationStatus.ACTIVE
                            && dbSession.getExpiresAt().isAfter(Instant.now())) {
                        long remaining = Math.max(Duration.between(Instant.now(), dbSession.getExpiresAt()).toSeconds(), 0);
                        return ImpersonationStatusResponse.builder()
                                .active(true)
                                .sessionId(sessionId)
                                .targetTenantId(dbSession.getTargetOrganization().getId())
                                .targetTenantSlug(dbSession.getTargetOrganization().getSlug())
                                .targetTenantName(dbSession.getTargetOrganization().getName())
                                .remainingSeconds(remaining)
                                .expiresAt(dbSession.getExpiresAt())
                                .build();
                    }
                }
            }

            return ImpersonationStatusResponse.builder()
                    .active(false)
                    .sessionId(sessionId)
                    .remainingSeconds(0)
                    .build();
        }

        ImpersonationSessionCache cache = objectMapper.convertValue(cached, ImpersonationSessionCache.class);
        assertValidRelayOrActor(cache.getActorId(), cache.getRelaySecretHash(), callerUserId, relayToken);
        Long ttl = redisTemplate.getExpire(sessionKey, TimeUnit.SECONDS);

        return ImpersonationStatusResponse.builder()
                .active(true)
                .sessionId(sessionId)
                .targetTenantId(cache.getTargetTenantId())
                .targetTenantSlug(cache.getTargetTenantSlug())
                .targetTenantName(cache.getTargetTenantName())
                .remainingSeconds(ttl != null && ttl > 0 ? ttl : 0)
                .expiresAt(cache.getExpiresAt() != null ? Instant.parse(cache.getExpiresAt()) : null)
                .build();
    }

    /**
     * KPI Summary Statistics for Support & Impersonation Command Center.
     */
    @Transactional(readOnly = true)
    public ImpersonationStatsDto getImpersonationStats() {
        Instant now = Instant.now();
        Instant todayStart = now.minus(Duration.ofHours(24));
        Instant sevenDaysAgo = now.minus(Duration.ofDays(7));

        long activeCount = impersonationSessionRepository.countActiveSessions(now);
        long todayCount = impersonationSessionRepository.countSessionsSince(todayStart);
        long total7dCount = impersonationSessionRepository.countSessionsSince(sevenDaysAgo);
        long uniqueTenants7d = impersonationSessionRepository.countDistinctTenantsSince(sevenDaysAgo);
        long forceRevokedCount = impersonationSessionRepository.countByStatus(ImpersonationStatus.REVOKED);
        Double avgDuration = impersonationSessionRepository.calculateAvgDurationSeconds();
        long avgSec = avgDuration != null ? avgDuration.longValue() : 0L;

        return ImpersonationStatsDto.builder()
                .activeCount(activeCount)
                .todayCount(todayCount)
                .total7dCount(total7dCount)
                .avgDurationSeconds(avgSec)
                .uniqueTenants7dCount(uniqueTenants7d)
                .forceRevokedCount(forceRevokedCount)
                .build();
    }

    /**
     * List all currently active impersonation sessions across all actors.
     */
    @Transactional(readOnly = true)
    public List<ImpersonationSessionDto> getActiveSessions() {
        Instant now = Instant.now();
        return impersonationSessionRepository.findAllActiveSessions(now).stream()
                .map(this::mapToDto)
                .toList();
    }

    /**
     * Search and paginate all historical and active impersonation sessions.
     */
    @Transactional(readOnly = true)
    public Page<ImpersonationSessionDto> searchSessions(String statusStr, String search, Pageable pageable) {
        ImpersonationStatus status = null;
        if (statusStr != null && !statusStr.isBlank() && !"ALL".equalsIgnoreCase(statusStr)) {
            try {
                status = ImpersonationStatus.valueOf(statusStr.toUpperCase());
            } catch (IllegalArgumentException ignored) {}
        }

        return impersonationSessionRepository.searchSessions(status, search != null ? search.trim() : null, pageable)
                .map(this::mapToDto);
    }

    /**
     * Emergency Kill / Force Revoke an impersonation session by Super Admin.
     * Records explicit dual-identity audit trail (IMPERSONATION_FORCE_REVOKED) with separate revoker and actor IDs.
     */
    @Transactional
    public void emergencyRevokeSession(UUID sessionId, UUID superAdminId) {
        ImpersonationSession session = impersonationSessionRepository.findById(sessionId)
                .orElseThrow(() -> new NoSuchElementException("Sesi impersonasi tidak ditemukan: " + sessionId));

        session.setStatus(ImpersonationStatus.REVOKED);
        session.setRevokedAt(Instant.now());
        impersonationSessionRepository.save(session);
        redisTemplate.delete(SESSION_CACHE_PREFIX + sessionId);

        User revoker = superAdminId != null ? userRepository.findById(superAdminId).orElse(null) : null;
        String revokerEmail = revoker != null ? revoker.getEmail() : (superAdminId != null ? superAdminId.toString() : "SUPER_ADMIN");

        long durationSeconds = Duration.between(session.getStartedAt(), Instant.now()).toSeconds();
        Map<String, Object> auditMetadata = new HashMap<>();
        auditMetadata.put("durationSeconds", durationSeconds);
        auditMetadata.put("forceRevokedByUserId", superAdminId != null ? superAdminId.toString() : "");
        auditMetadata.put("forceRevokedByEmail", revokerEmail);
        auditMetadata.put("targetActorUserId", session.getActorUser() != null ? session.getActorUser().getId().toString() : "");
        auditMetadata.put("targetActorEmail", session.getActorUser() != null ? session.getActorUser().getEmail() : "");
        auditMetadata.put("targetOrgId", session.getTargetOrganization() != null ? session.getTargetOrganization().getId().toString() : "");
        auditMetadata.put("targetOrgSlug", session.getTargetOrganization() != null ? session.getTargetOrganization().getSlug() : "");
        auditMetadata.put("ticketReference", session.getTicketReference() != null ? session.getTicketReference() : "");
        auditMetadata.put("reason", session.getReason());
        auditMetadata.put("revokedAt", session.getRevokedAt().toString());

        auditLoggingService.logEvent(
                session.getTargetOrganization().getSlug(),
                "IMPERSONATION_FORCE_REVOKED",
                "IMPERSONATION_SESSION",
                sessionId.toString(),
                null,
                auditMetadata,
                auditMetadata
        );

        log.warn("🚨 [Impersonation] Sesi impersonasi dicabut secara paksa: sessionId={}, targetOrg={}, actor={}, forceRevokedBy={}",
                sessionId, session.getTargetOrganization().getSlug(), session.getActorUser().getEmail(), revokerEmail);
    }

    private ImpersonationSessionDto mapToDto(ImpersonationSession session) {
        long duration = 0;
        if (session.getRevokedAt() != null) {
            duration = Duration.between(session.getStartedAt(), session.getRevokedAt()).toSeconds();
        } else if (session.getExpiresAt() != null) {
            Instant end = session.getExpiresAt().isBefore(Instant.now()) ? session.getExpiresAt() : Instant.now();
            duration = Duration.between(session.getStartedAt(), end).toSeconds();
        }

        long remaining = 0;
        if (session.getStatus() == ImpersonationStatus.ACTIVE && session.getExpiresAt().isAfter(Instant.now())) {
            remaining = Duration.between(Instant.now(), session.getExpiresAt()).toSeconds();
        }

        String planName = "PRO";
        if (session.getTargetOrganization() != null && session.getTargetOrganization().getSubscriptionPlan() != null) {
            planName = session.getTargetOrganization().getSubscriptionPlan().getName();
        }

        return ImpersonationSessionDto.builder()
                .id(session.getId())
                .actorId(session.getActorUser() != null ? session.getActorUser().getId() : null)
                .actorEmail(session.getActorUser() != null ? session.getActorUser().getEmail() : "")
                .actorName(session.getActorUser() != null ? session.getActorUser().getFullName() : "")
                .targetOrgId(session.getTargetOrganization() != null ? session.getTargetOrganization().getId() : null)
                .targetOrgSlug(session.getTargetOrganization() != null ? session.getTargetOrganization().getSlug() : "")
                .targetOrgName(session.getTargetOrganization() != null ? session.getTargetOrganization().getName() : "")
                .targetOrgPlan(planName)
                .reason(session.getReason())
                .ticketReference(session.getTicketReference())
                .stepUpVerifiedAt(session.getStepUpVerifiedAt())
                .startedAt(session.getStartedAt())
                .expiresAt(session.getExpiresAt())
                .revokedAt(session.getRevokedAt())
                .status(session.getStatus())
                .durationSeconds(duration)
                .remainingSeconds(remaining)
                .build();
    }

    private String generateSecureHex(int numBytes) {
        byte[] bytes = new byte[numBytes];
        new SecureRandom().nextBytes(bytes);
        StringBuilder sb = new StringBuilder();
        for (byte b : bytes) {
            sb.append(String.format("%02x", b));
        }
        return sb.toString();
    }
}
