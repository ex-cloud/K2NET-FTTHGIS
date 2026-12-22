package com.company.ftthgis.domain.storage.service;

import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

/**
 * Daily scheduled auto-purge janitor for expired Tenant Vault Recycle Bin items (ADR-0041).
 */
@Component
@Slf4j
@RequiredArgsConstructor
public class TenantVaultTrashJanitorJob {

    private final TenantFileTrashService trashService;

    @Scheduled(cron = "${app.vault.trash-purge-cron:0 15 3 * * *}")
    public void runDailyAutoPurge() {
        try {
            int purged = trashService.purgeExpiredTrashItems();
            if (purged > 0) {
                log.info("TenantVaultTrashJanitorJob auto-purged {} expired Recycle Bin object(s).", purged);
            }
        } catch (Exception e) {
            log.error("TenantVaultTrashJanitorJob failed during scheduled auto-purge: {}", e.getMessage(), e);
        }
    }
}
