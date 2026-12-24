package com.company.ftthgis.domain.selfcare.service;

import com.company.ftthgis.domain.selfcare.entity.TenantSelfCareConfig;
import com.company.ftthgis.domain.selfcare.repository.SubscriberPortalSessionRepository;
import com.company.ftthgis.domain.selfcare.repository.TenantSelfCareConfigRepository;
import com.company.ftthgis.domain.selfcare.repository.WaBotInteractionLogRepository;
import com.company.ftthgis.domain.task.repository.TaskRepository;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.LocalDateTime;
import java.util.List;
import java.util.UUID;

/**
 * Daily Tiered Retention Janitor for Self-Care Portal Sessions, WA Bot Logs,
 * and optional Resolved Ticket Soft-Archiving (V121 / ADR-0044).
 *
 * <p>Guarantees:
 * <ul>
 *   <li>ACTIVE portal sessions are NEVER purged.</li>
 *   <li>Only REVOKED or EXPIRED sessions older than {@code sessionRetentionDays} are removed.</li>
 *   <li>WA Bot logs older than {@code botLogRetentionDays} are removed.</li>
 *   <li>Resolved tickets are only soft-archived ({@code deleted_at}) when explicitly enabled per tenant, preserving SLA & Envers history.</li>
 * </ul>
 */
@Service
@RequiredArgsConstructor
@Slf4j
public class SelfCareRetentionJanitorService {

    private final TenantSelfCareConfigRepository selfCareConfigRepository;
    private final SubscriberPortalSessionRepository sessionRepository;
    private final WaBotInteractionLogRepository botLogRepository;
    private final TaskRepository taskRepository;

    @Scheduled(cron = "0 15 2 * * *")
    public void runDailyRetentionCleanup() {
        List<TenantSelfCareConfig> configs = selfCareConfigRepository.findAll();
        if (configs.isEmpty()) {
            return;
        }
        int totalSessions = 0;
        int totalLogs = 0;
        int totalArchivedTickets = 0;

        for (TenantSelfCareConfig cfg : configs) {
            if (cfg.getOrganization() == null || cfg.getOrganization().getId() == null) {
                continue;
            }
            try {
                int[] counts = purgeForTenantConfig(cfg);
                totalSessions += counts[0];
                totalLogs += counts[1];
                totalArchivedTickets += counts[2];
            } catch (Exception ex) {
                log.warn("[SelfCareJanitor] Retention cleanup failed for org={}: {}",
                        cfg.getOrganization().getId(), ex.getMessage());
            }
        }
        if (totalSessions > 0 || totalLogs > 0 || totalArchivedTickets > 0) {
            log.info("[SelfCareJanitor] Daily retention completed: purgedSessions={}, purgedBotLogs={}, softArchivedTickets={}",
                    totalSessions, totalLogs, totalArchivedTickets);
        }
    }

    @Transactional
    public int[] purgeForTenantConfig(TenantSelfCareConfig cfg) {
        UUID orgId = cfg.getOrganization().getId();
        LocalDateTime now = LocalDateTime.now();

        int sessDays = cfg.getSessionRetentionDays() != null
                ? Math.max(7, Math.min(90, cfg.getSessionRetentionDays())) : 30;
        int logDays = cfg.getBotLogRetentionDays() != null
                ? Math.max(14, Math.min(180, cfg.getBotLogRetentionDays())) : 30;

        int purgedSessions = sessionRepository.purgeInactiveSessionsBefore(orgId, now, now.minusDays(sessDays));
        int purgedLogs = botLogRepository.purgeLogsBefore(orgId, now.minusDays(logDays));

        int archivedTickets = 0;
        if (Boolean.TRUE.equals(cfg.getAutoArchiveResolvedTickets())) {
            int ticketDays = cfg.getResolvedTicketArchiveDays() != null
                    ? Math.max(30, Math.min(365, cfg.getResolvedTicketArchiveDays())) : 90;
            archivedTickets = taskRepository.archiveResolvedTicketsBefore(
                    orgId, null, now.minusDays(ticketDays), now, "self-care-retention-janitor");
        }
        return new int[]{purgedSessions, purgedLogs, archivedTickets};
    }
}
