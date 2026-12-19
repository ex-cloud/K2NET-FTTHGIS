package com.company.ftthgis.service;

import com.company.ftthgis.domain.common.entity.AuditLog;
import com.company.ftthgis.domain.common.repository.AuditLogRepository;
import com.company.ftthgis.service.siem.SecurityAuditEmittedEvent;
import com.company.ftthgis.service.siem.SecuritySiemStreamingService;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Pageable;
import org.springframework.http.HttpEntity;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.scheduling.annotation.Async;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.client.RestTemplate;
import org.springframework.web.context.request.RequestContextHolder;
import org.springframework.web.context.request.ServletRequestAttributes;

import jakarta.servlet.http.HttpServletRequest;
import java.time.LocalDateTime;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

/**
 * Audit Logging Service
 * 
 * Logs security-related events for compliance, monitoring, and threat detection.
 * Designed to log asynchronously to minimize performance impact.
 */
@Service
@RequiredArgsConstructor
@Slf4j
public class AuditLoggingService {

    private final AuditLogRepository auditLogRepository;
    private final RestTemplate restTemplate;

    @Autowired(required = false)
    private ApplicationEventPublisher eventPublisher;

    /**
     * Log an authorization failure event (async, non-blocking)
     */
    @Async
    @Transactional
    public void logAuthorizationFailure(String username, UUID userId, String clientIp, 
                                        String httpMethod, String requestUri, 
                                        String requiredPermission, String details) {
        AuditLog entry = AuditLog.builder()
                .eventType("AUTHORIZATION_FAILURE")
                .username(username)
                .userId(userId)
                .clientIp(clientIp)
                .httpMethod(httpMethod)
                .requestUri(requestUri)
                .requiredPermission(requiredPermission)
                .status("DENIED")
                .details(details)
                .severity("WARN")
            .build();
        
        auditLogRepository.save(entry);
        log.info("📝 Logged authorization failure for user: {}, endpoint: {}, permission: {}", 
            username, requestUri, requiredPermission);
    }

    /**
     * Log a rate limit exceeded event
     */
    @Async
    @Transactional
    public void logRateLimitExceeded(String clientId, String clientIp, String httpMethod, 
                                      String requestUri, String details) {
        AuditLog entry = AuditLog.builder()
                .eventType("RATE_LIMIT_EXCEEDED")
                .username(clientId)
                .clientIp(clientIp)
                .httpMethod(httpMethod)
                .requestUri(requestUri)
                .status("RATE_LIMITED")
                .details(details)
                .severity("WARN")
            .build();
        
        auditLogRepository.save(entry);
        log.info("⚠️ Logged rate limit exceeded for client: {}, endpoint: {}", clientId, requestUri);
    }

    /**
     * Log an authentication failure event
     */
    @Async
    @Transactional
    public void logAuthenticationFailure(String username, String clientIp, String httpMethod, 
                                         String requestUri, String reason) {
        AuditLog entry = AuditLog.builder()
                .eventType("AUTHENTICATION_FAILURE")
                .username(username)
                .clientIp(clientIp)
                .httpMethod(httpMethod)
                .requestUri(requestUri)
                .status("FAILED")
                .details(reason)
                .severity("WARN")
            .build();
        
        auditLogRepository.save(entry);
        log.warn("🔐 Logged authentication failure for user: {}, endpoint: {}", username, requestUri);
    }

    /**
     * Log a suspicious activity event
     */
    @Async
    @Transactional
    public void logSuspiciousActivity(UUID userId, String username, String clientIp, 
                                      String eventType, String details) {
        AuditLog entry = AuditLog.builder()
                .eventType(eventType)
                .userId(userId)
                .username(username)
                .clientIp(clientIp)
                .status("SUSPICIOUS")
                .details(details)
                .severity("CRITICAL")
            .build();
        
        auditLogRepository.save(entry);
        log.error("🚨 SUSPICIOUS ACTIVITY DETECTED: user={}, type={}, ip={}, details={}", 
             username, eventType, clientIp, details);
    }

    /**
     * Get recent authorization failures for a user
     */
    @Transactional(readOnly = true)
    public List<AuditLog> getRecentAuthorizationFailures(UUID userId, int minutes) {
        LocalDateTime since = LocalDateTime.now().minusMinutes(minutes);
        return auditLogRepository.findRecentAuthorizationFailures(userId, since);
    }

    /**
     * Count authorization failures for user in time window
     */
    @Transactional(readOnly = true)
    public long countRecentAuthorizationFailures(UUID userId, int minutes) {
        LocalDateTime since = LocalDateTime.now().minusMinutes(minutes);
        return auditLogRepository.countByUserIdAndEventTypeAndTimestampAfter(
                userId, "AUTHORIZATION_FAILURE", since);
    }

    /**
     * Count rate limit violations by IP
     */
    @Transactional(readOnly = true)
    public long countRecentRateLimitViolations(String clientIp, int minutes) {
        LocalDateTime since = LocalDateTime.now().minusMinutes(minutes);
        return auditLogRepository.countByClientIpAndEventTypeAndTimestampAfter(
                clientIp, "RATE_LIMIT_EXCEEDED", since);
    }

    /**
     * Get audit logs for a user
     */
    @Transactional(readOnly = true)
    public Page<AuditLog> getAuditLogsForUser(UUID userId, int page, int size) {
        return auditLogRepository.findByUserId(userId, PageRequest.of(page, size));
    }

    /**
     * Get recent suspicious activities
     */
    @Transactional(readOnly = true)
    public Page<AuditLog> getSuspiciousActivity(int hours, int page, int size) {
        LocalDateTime since = LocalDateTime.now().minusHours(hours);
        return auditLogRepository.findSuspiciousActivity(since, PageRequest.of(page, size));
    }

    /**
     * Get audit logs by event type
     */
    @Transactional(readOnly = true)
    public Page<AuditLog> getAuditLogsByEventType(String eventType, int page, int size) {
        return auditLogRepository.findByEventType(eventType, PageRequest.of(page, size));
    }

    /**
     * Alert if user has too many authorization failures
     * Returns true if suspicious pattern detected
     */
    @Transactional(readOnly = true)
    public boolean detectSuspiciousPattern(UUID userId, int failureThreshold, int timeWindowMinutes) {
        long recentFailures = countRecentAuthorizationFailures(userId, timeWindowMinutes);
        if (recentFailures >= failureThreshold) {
            log.warn("🚨 SUSPICIOUS PATTERN DETECTED: User {} has {} failures in {} minutes",
                    userId, recentFailures, timeWindowMinutes);
            return true;
        }
        return false;
    }

    /**
     * Clean up old audit logs (retention policy)
     */
    @Transactional
    public void purgeOldLogs(int retentionDays) {
        LocalDateTime cutoffDate = LocalDateTime.now().minusDays(retentionDays);
        List<AuditLog> oldLogs = auditLogRepository.findByTimestampAfter(
                cutoffDate.minusSeconds(1), 
                PageRequest.of(0, Integer.MAX_VALUE)).getContent();
        
        if (!oldLogs.isEmpty()) {
            auditLogRepository.deleteAll(oldLogs);
            log.info("🧹 Purged {} old audit logs (older than {} days)", oldLogs.size(), retentionDays);
        }
    }

    // ─────────────────────────────────────────────────────────────────────────
    // Bridge: Push event to Go gateway-audit microservice
    // ─────────────────────────────────────────────────────────────────────────

    @Value("${app.gateway.audit-url:http://localhost:5009}")
    private String auditGatewayUrl;

    @Value("${app.gateway.token:}")
    private String gatewayToken;

    /**
     * Kirim event audit ke Go gateway-audit microservice.
     * Method ini bersifat fire-and-forget; kegagalan tidak akan
     * membatalkan transaksi yang sedang berjalan.
     */
    public void logEvent(String tenantSlug, String action, String resourceType, String resourceId,
                         Map<String, Object> oldValue, Map<String, Object> newValue,
                         Map<String, Object> metadata) {
        try {
            String actorId = "system";
            String actorRole = "system";
            String actorIp = "127.0.0.1";

            Authentication auth = SecurityContextHolder.getContext().getAuthentication();
            if (auth != null && auth.getPrincipal() instanceof Jwt jwt) {
                String email = jwt.getClaimAsString("email");
                String preferredUsername = jwt.getClaimAsString("preferred_username");
                actorId = email != null ? email : (preferredUsername != null ? preferredUsername : jwt.getSubject());

                @SuppressWarnings("unchecked")
                Map<String, Object> realmAccess = jwt.getClaimAsMap("realm_access");
                if (realmAccess != null && realmAccess.containsKey("roles")) {
                    List<String> roles = (List<String>) realmAccess.get("roles");
                    if (roles != null && !roles.isEmpty()) {
                        actorRole = roles.get(0);
                    }
                }
            }

            try {
                ServletRequestAttributes attrs =
                        (ServletRequestAttributes) RequestContextHolder.getRequestAttributes();
                if (attrs != null) {
                    HttpServletRequest request = attrs.getRequest();
                    String ip = request.getHeader("X-Forwarded-For");
                    if (ip != null && !ip.isBlank() && !"unknown".equalsIgnoreCase(ip)) {
                        actorIp = ip.split(",")[0].trim();
                    } else {
                        String remote = request.getRemoteAddr();
                        if (remote != null && !remote.isBlank()) {
                            actorIp = remote;
                        }
                    }
                }
            } catch (Exception ignored) {}

            Map<String, Object> sanitizedMeta = sanitizeMap(metadata != null ? metadata : new HashMap<>());
            enrichCanonicalAuditMetadata(sanitizedMeta, action, resourceType);
            boolean qualifyingSiem = eventPublisher != null && tenantSlug != null
                    && SecuritySiemStreamingService.isQualifyingSecurityAction(action);
            if (qualifyingSiem) {
                sanitizedMeta.put("siemDispatched", true);
            }

            Map<String, Object> payload = new HashMap<>();
            payload.put("tenantSlug", tenantSlug != null ? tenantSlug : "system");
            payload.put("actorId", actorId);
            payload.put("actorRole", actorRole);
            payload.put("actorIp", actorIp);
            payload.put("action", action);
            payload.put("resourceType", resourceType);
            payload.put("resourceId", resourceId != null ? resourceId : "");
            payload.put("oldValue", sanitizeMap(oldValue != null ? oldValue : new HashMap<>()));
            payload.put("newValue", sanitizeMap(newValue != null ? newValue : new HashMap<>()));
            payload.put("metadata", sanitizedMeta);

            HttpHeaders headers = new HttpHeaders();
            headers.setContentType(MediaType.APPLICATION_JSON);
            headers.set("X-Gateway-Token", gatewayToken);

            HttpEntity<Map<String, Object>> entity = new HttpEntity<>(payload, headers);
            String url = auditGatewayUrl + "/api/v1/audit/events";

            restTemplate.postForEntity(url, entity, Map.class);
            log.info("[AuditGateway] Event dikirim: action={}, resource={}/{}", action, resourceType, resourceId);

            if (qualifyingSiem) {
                eventPublisher.publishEvent(new SecurityAuditEmittedEvent(
                        tenantSlug,
                        action,
                        metadata != null && metadata.get("severity") != null ? String.valueOf(metadata.get("severity")) : null,
                        actorId,
                        actorRole,
                        actorIp,
                        resourceType,
                        resourceId,
                        sanitizeMap(metadata != null ? metadata : new HashMap<>())
                ));
            }
        } catch (Exception e) {
            log.warn("[AuditGateway] Gagal mengirim audit event (non-critical): {}", e.getMessage());
        }
    }

    private Map<String, Object> sanitizeMap(Map<String, Object> input) {
        if (input == null) return new HashMap<>();
        Map<String, Object> result = new HashMap<>();
        for (Map.Entry<String, Object> entry : input.entrySet()) {
            String key = entry.getKey();
            String cleanKey = key.toLowerCase().replace("-", "").replace("_", "");
            if (cleanKey.contains("password") || cleanKey.contains("secret") || cleanKey.contains("token") 
                    || cleanKey.contains("authorization") || cleanKey.contains("apikey") || cleanKey.contains("creditcard")) {
                result.put(key, "[REDACTED]");
            } else if (entry.getValue() instanceof Map<?, ?> nestedMap) {
                @SuppressWarnings("unchecked")
                Map<String, Object> typedNested = (Map<String, Object>) nestedMap;
                result.put(key, sanitizeMap(typedNested));
            } else {
                result.put(key, entry.getValue());
            }
        }
        return result;
    }

    /**
     * Auto-enriches canonical category & normalized severity (WARNING -> WARN) when callers
     * omit them, keeping Organization / Team / Project Audit Trail facets consistent.
     */
    private void enrichCanonicalAuditMetadata(Map<String, Object> meta, String action, String resourceType) {
        String rawSev = meta.get("severity") != null ? String.valueOf(meta.get("severity")).trim().toUpperCase(java.util.Locale.ROOT) : "";
        if ("WARNING".equals(rawSev)) {
            meta.put("severity", "WARN");
        } else if (rawSev.isBlank()) {
            meta.put("severity", "INFO");
        }

        String existingCat = meta.get("category") != null ? String.valueOf(meta.get("category")).trim() : "";
        if (existingCat.isBlank() || "GENERAL".equalsIgnoreCase(existingCat)) {
            String act = action != null ? action.trim().toUpperCase(java.util.Locale.ROOT) : "";
            String res = resourceType != null ? resourceType.trim().toUpperCase(java.util.Locale.ROOT) : "";
            if (act.startsWith("IMPERSONATION") || res.contains("IMPERSONATION")) {
                meta.put("category", "IMPERSONATION");
            } else if (act.startsWith("USER_") || act.startsWith("MEMBER_") || act.startsWith("ROLE_")
                    || act.startsWith("PERMISSION_") || act.startsWith("INVIT") || act.startsWith("SCIM_")) {
                meta.put("category", "IAM");
            } else if (act.startsWith("API_TOKEN_") || act.startsWith("API_KEY_") || act.startsWith("WEBHOOK_")
                    || act.startsWith("SECURITY_SIEM_") || act.startsWith("SIEM_") || act.startsWith("TR069_")
                    || act.startsWith("OGC_") || act.startsWith("QGIS_")) {
                meta.put("category", "API_INTEGRATION");
            } else if (act.startsWith("AUTH_") || act.startsWith("MFA_") || act.startsWith("PASSKEY_")
                    || act.startsWith("SSO_") || act.startsWith("SECURITY_") || act.startsWith("TENANT_SECURITY_")
                    || act.startsWith("SUDO_")) {
                meta.put("category", "SECURITY");
            } else if (act.startsWith("BILLING_") || act.startsWith("INVOICE_") || act.startsWith("SUBSCRIBER_")
                    || act.startsWith("PLAN_") || act.startsWith("PACKAGE_") || act.startsWith("ISP_SERVICE_PLAN_")) {
                meta.put("category", "BILLING");
            } else if (act.startsWith("PROJECT_") || act.startsWith("CAD_") || act.startsWith("POLE_")
                    || act.startsWith("ODP_") || act.startsWith("ODC_") || act.startsWith("CABLE_")
                    || act.startsWith("POP_") || act.startsWith("OLT_") || act.startsWith("HOMEPASS_")) {
                meta.put("category", "PROJECT_GOVERNANCE");
            }
        }
    }
}
