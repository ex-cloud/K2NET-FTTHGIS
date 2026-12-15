package com.company.ftthgis.domain.bss.service;

import com.company.ftthgis.domain.bss.entity.SubscriberInvoice;
import com.company.ftthgis.domain.bss.entity.TenantPaymentConfig;
import com.company.ftthgis.domain.bss.repository.SubscriberInvoiceRepository;
import com.company.ftthgis.domain.bss.repository.TenantPaymentConfigRepository;
import com.company.ftthgis.domain.tenant.entity.LicenseStatus;
import com.company.ftthgis.domain.tenant.entity.Organization;
import com.company.ftthgis.domain.tenant.entity.TenantLicense;
import com.company.ftthgis.domain.tenant.repository.TenantLicenseRepository;
import com.company.ftthgis.service.TenantPackageSubscriptionService;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;

import java.time.Duration;
import java.time.LocalDate;
import java.time.YearMonth;
import java.time.format.DateTimeFormatter;
import java.util.List;
import java.util.Optional;

/**
 * Daily automated ISP Customer Billing Scheduler with Redis distributed lock.
 * - Generates monthly subscriber invoices on the 1st of each month (skips RESTRICTED_READ_ONLY tenants)
 * - Dispatches H-N WhatsApp payment reminders before due date
 * - Enforces overdue status & auto-isolation past plan grace_days
 */
@Service
@RequiredArgsConstructor
@Slf4j
public class SubscriberBillingSchedulerService {

    private final TenantPaymentConfigRepository configRepository;
    private final SubscriberInvoiceRepository invoiceRepository;
    private final SubscriberBillingService billingService;
    private final TenantPackageSubscriptionService packageSubscriptionService;
    private final TenantLicenseRepository tenantLicenseRepository;

    @Autowired(required = false)
    private StringRedisTemplate redisTemplate;

    @Scheduled(cron = "0 15 1 * * *", zone = "Asia/Jakarta")
    public void runDailyBillingAutomation() {
        LocalDate today = LocalDate.now();
        String lockKey = "bss:billing:scheduler:lock:" + today;
        if (redisTemplate != null) {
            Boolean acquired = redisTemplate.opsForValue().setIfAbsent(lockKey, "1", Duration.ofHours(12));
            if (Boolean.FALSE.equals(acquired)) {
                return;
            }
        }

        List<TenantPaymentConfig> configs = configRepository.findAllByAutoGenerateEnabledTrue();
        String currentPeriod = YearMonth.now().format(DateTimeFormatter.ofPattern("yyyy-MM"));
        log.info("🧾 [BSS-BILLING-SCHEDULER] Starting daily automation for {} enabled tenant(s) (period={})",
                configs.size(), currentPeriod);

        for (TenantPaymentConfig cfg : configs) {
            Organization org = cfg.getOrganization();
            if (org == null || org.getStatus() != Organization.OrganizationStatus.ACTIVE) {
                continue;
            }
            if (!packageSubscriptionService.hasActiveFeature(org.getId(), IspServicePlanService.BSS_BILLING_FEATURE_KEY)) {
                continue;
            }
            if (isTenantLicenseRestricted(org.getId())) {
                log.info("⏸️ [BSS-BILLING-SCHEDULER] Skipping org '{}' due to RESTRICTED_READ_ONLY / SUSPENDED K2NET license.", org.getSlug());
                continue;
            }

            try {
                // 1. Auto-generate invoices on the 1st of the month
                if (today.getDayOfMonth() == 1) {
                    billingService.generateMonthlyCycleForOrganization(org, currentPeriod);
                }

                // 2. Overdue detection & auto-isolation
                billingService.runOverdueEnforcementForOrganization(org);

                // 3. WhatsApp pre-due reminders (H-N days before due_date)
                if (Boolean.TRUE.equals(cfg.getWaBillingEnabled())) {
                    int daysBefore = cfg.getWaReminderDaysBefore() != null ? cfg.getWaReminderDaysBefore() : 3;
                    LocalDate targetDue = today.plusDays(daysBefore);
                    List<SubscriberInvoice> upcoming = invoiceRepository.findUpcomingReminderCandidates(
                            org.getId(), today, targetDue);
                    for (SubscriberInvoice inv : upcoming) {
                        if (inv.getWaLastRemindedAt() == null
                                || inv.getWaLastRemindedAt().toLocalDate().isBefore(today)) {
                            billingService.dispatchWhatsAppInvoiceMessage(inv, false);
                        }
                    }
                }
            } catch (Exception ex) {
                log.error("❌ [BSS-BILLING-SCHEDULER] Failed automation for org '{}': {}", org.getSlug(), ex.getMessage());
            }
        }
    }

    private boolean isTenantLicenseRestricted(java.util.UUID orgId) {
        Optional<TenantLicense> licOpt = tenantLicenseRepository
                .findFirstByOrganizationIdAndStatusOrderByCreatedAtDesc(orgId, LicenseStatus.ACTIVE);
        if (licOpt.isPresent()) return false;
        Optional<TenantLicense> latest = tenantLicenseRepository.findFirstByOrganizationIdOrderByCreatedAtDesc(orgId);
        return latest.map(l -> l.getStatus() == LicenseStatus.RESTRICTED_READ_ONLY
                || l.getStatus() == LicenseStatus.SUSPENDED
                || l.getStatus() == LicenseStatus.REVOKED).orElse(false);
    }
}
