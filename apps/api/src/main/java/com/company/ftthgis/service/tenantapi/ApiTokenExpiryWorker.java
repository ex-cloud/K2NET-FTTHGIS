package com.company.ftthgis.service.tenantapi;

import com.company.ftthgis.domain.tenant.entity.OrganizationMember;
import com.company.ftthgis.domain.tenant.entity.TenantApiKey;
import com.company.ftthgis.domain.tenant.repository.OrganizationMemberRepository;
import com.company.ftthgis.domain.tenant.repository.TenantApiKeyRepository;
import com.company.ftthgis.domain.user.entity.User;
import com.company.ftthgis.domain.user.repository.UserRepository;
import com.company.ftthgis.service.AuditLoggingService;
import com.company.ftthgis.service.EmailService;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Duration;
import java.time.LocalDateTime;
import java.time.temporal.ChronoUnit;
import java.util.*;

/**
 * Automated pre-expiration notification (14D / 7D / 1D) and expired token cleanup worker
 * protected by Redis Distributed Lock (ADR-0033 / BUG-PAT-05).
 */
@Service
@RequiredArgsConstructor
@Slf4j
public class ApiTokenExpiryWorker {

    private static final String LOCK_KEY = "k2net:lock:api-token-expiry-worker";
    private static final Duration LOCK_TTL = Duration.ofMinutes(10);
    private static final Set<String> ADMIN_ROLE_NAMES = Set.of("admin", "owner", "super_admin", "org_admin");

    private final TenantApiKeyRepository apiKeyRepository;
    private final UserRepository userRepository;
    private final OrganizationMemberRepository memberRepository;
    private final EmailService emailService;
    private final AuditLoggingService auditLoggingService;

    @Autowired(required = false)
    private StringRedisTemplate redisTemplate;

    @Scheduled(cron = "0 0 */6 * * *")
    @Transactional
    public void processTokenExpirations() {
        if (redisTemplate != null) {
            Boolean acquired = redisTemplate.opsForValue().setIfAbsent(LOCK_KEY, "1", LOCK_TTL);
            if (!Boolean.TRUE.equals(acquired)) {
                return;
            }
        }

        try {
            List<TenantApiKey> candidates = apiKeyRepository.findAllActiveWithExpiresAtNotNull();
            if (candidates.isEmpty()) {
                return;
            }

            LocalDateTime now = LocalDateTime.now();
            for (TenantApiKey key : candidates) {
                evaluateSingleToken(key, now);
            }
        } finally {
            if (redisTemplate != null) {
                try {
                    redisTemplate.delete(LOCK_KEY);
                } catch (Exception ignored) {}
            }
        }
    }

    void evaluateSingleToken(TenantApiKey key, LocalDateTime now) {
        if (key.getExpiresAt() == null) {
            return;
        }
        String slug = key.getOrganization() != null ? key.getOrganization().getSlug() : "system";

        if (!key.getExpiresAt().isAfter(now)) {
            key.setActive(false);
            key.setRevokedAt(now);
            key.setRevokedBy("system:expiry-worker");
            key.setRevokeReason("EXPIRED");
            key.setExpiryReminderStage("EXPIRED");
            apiKeyRepository.save(key);

            auditLoggingService.logEvent(
                    slug,
                    "API_TOKEN_EXPIRED",
                    "API_TOKEN",
                    key.getId().toString(),
                    Map.of("isActive", true),
                    Map.of("isActive", false, "reason", "EXPIRED"),
                    Map.of("severity", "INFO", "tokenName", key.getName(), "tokenType", key.getTokenType())
            );
            return;
        }

        long remainingDays = ChronoUnit.DAYS.between(now, key.getExpiresAt());
        String targetStage = resolveStage(remainingDays);
        if (targetStage == null || stageRank(key.getExpiryReminderStage()) >= stageRank(targetStage)) {
            return;
        }

        Set<String> recipients = resolveRecipients(key);
        if (!recipients.isEmpty()) {
            String subject = "[K2NET Security] API Token Expiring in " + targetStage + ": " + key.getName();
            String body = "<p>Your " + ("PAT".equalsIgnoreCase(key.getTokenType()) ? "Personal Access Token" : "Service Account API Key")
                    + " <strong>" + escapeHtml(key.getName()) + "</strong> (<code>" + escapeHtml(key.getKeyPrefix())
                    + "••••" + escapeHtml(key.getTokenLast4() != null ? key.getTokenLast4() : "") + "</code>)"
                    + " for workspace <strong>" + escapeHtml(slug) + "</strong> will expire on <strong>"
                    + escapeHtml(key.getExpiresAt().toString()) + "</strong>.</p>"
                    + "<p>Please rotate the token before expiration to prevent integration downtime.</p>";
            for (String email : recipients) {
                try {
                    emailService.sendEmail(email, subject, body);
                } catch (Exception e) {
                    log.warn("Failed sending API token expiry email to {}: {}", email, e.getMessage());
                }
            }
        }

        key.setExpiryReminderStage(targetStage);
        apiKeyRepository.save(key);

        auditLoggingService.logEvent(
                slug,
                "API_TOKEN_EXPIRING_SOON",
                "API_TOKEN",
                key.getId().toString(),
                Map.of(),
                Map.of("stage", targetStage, "remainingDays", remainingDays),
                Map.of("severity", "WARNING", "tokenName", key.getName(), "tokenType", key.getTokenType())
        );
    }

    private Set<String> resolveRecipients(TenantApiKey key) {
        Set<String> emails = new LinkedHashSet<>();
        if (TenantApiKeyService.TYPE_PAT.equalsIgnoreCase(key.getTokenType()) && key.getOwnerUserId() != null) {
            userRepository.findById(key.getOwnerUserId())
                    .map(User::getEmail)
                    .filter(e -> e != null && !e.isBlank())
                    .ifPresent(emails::add);
            return emails;
        }
        if (key.getOrganization() != null) {
            List<OrganizationMember> activeMembers = memberRepository.findByOrganizationIdAndStatus(key.getOrganization().getId(), "ACTIVE");
            for (OrganizationMember m : activeMembers) {
                String role = m.getRoleName() != null ? m.getRoleName().toLowerCase(Locale.ROOT) : "";
                if (ADMIN_ROLE_NAMES.contains(role) && m.getUser() != null
                        && m.getUser().getEmail() != null && !m.getUser().getEmail().isBlank()) {
                    emails.add(m.getUser().getEmail().trim());
                }
            }
        }
        return emails;
    }

    private static String resolveStage(long remainingDays) {
        if (remainingDays <= 1) return "1D";
        if (remainingDays <= 7) return "7D";
        if (remainingDays <= 14) return "14D";
        return null;
    }

    private static int stageRank(String stage) {
        if (stage == null) return 0;
        return switch (stage) {
            case "14D" -> 1;
            case "7D" -> 2;
            case "1D" -> 3;
            case "EXPIRED" -> 4;
            default -> 0;
        };
    }

    private static String escapeHtml(String raw) {
        if (raw == null) return "";
        return raw.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;");
    }
}
