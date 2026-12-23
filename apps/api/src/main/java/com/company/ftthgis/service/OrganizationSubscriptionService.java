package com.company.ftthgis.service;

import com.company.ftthgis.api.tenant.dto.*;
import com.company.ftthgis.domain.tenant.entity.Organization;
import com.company.ftthgis.domain.tenant.entity.OrganizationConfig;
import com.company.ftthgis.domain.tenant.entity.SubscriptionPlan;
import com.company.ftthgis.domain.tenant.repository.OrganizationConfigRepository;
import com.company.ftthgis.domain.tenant.repository.OrganizationRepository;
import com.company.ftthgis.domain.tenant.repository.ProjectRepository;
import com.company.ftthgis.domain.tenant.repository.SubscriptionPlanRepository;
import com.company.ftthgis.domain.tenant.entity.LicenseStatus;
import com.company.ftthgis.domain.tenant.entity.TenantLicense;
import com.company.ftthgis.domain.tenant.repository.TenantLicenseRepository;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.Duration;
import java.time.LocalDateTime;
import java.util.*;

@Service
@RequiredArgsConstructor
@Slf4j
public class OrganizationSubscriptionService {

    private final OrganizationRepository organizationRepository;
    private final SubscriptionPlanRepository subscriptionPlanRepository;
    private final OrganizationConfigRepository organizationConfigRepository;
    private final ProjectRepository projectRepository;
    private final ProjectQuotaService projectQuotaService;
    private final com.company.ftthgis.domain.network.repository.NetworkNodeRepository networkNodeRepository;
    private final AuditLoggingService auditLoggingService;
    private final com.company.ftthgis.config.tenant.KeycloakService keycloakService;
    private final LicenseManagementService licenseManagementService;
    private final TenantLicenseRepository tenantLicenseRepository;
    private final com.company.ftthgis.domain.tenant.repository.TenantSubscriptionRepository tenantSubscriptionRepository;
    private final com.company.ftthgis.domain.tenant.repository.PlanVersionRepository planVersionRepository;

    @org.springframework.beans.factory.annotation.Autowired(required = false)
    private org.springframework.jdbc.core.JdbcTemplate jdbcTemplate;

    private void syncLicenseWithPlan(Organization org, SubscriptionPlan newPlan, String action) {
        try {
            // 1. Synchronize or create TenantSubscription record
            LocalDateTime now = LocalDateTime.now();
            String cycle = org.getPlanCycle() != null ? org.getPlanCycle() : "MONTHLY";
            LocalDateTime periodEnd = "YEARLY".equalsIgnoreCase(cycle) ? now.plusYears(1) : now.plusMonths(1);

            Optional<com.company.ftthgis.domain.tenant.entity.PlanVersion> activeVersion = planVersionRepository
                    .findFirstByPlanIdAndStatusOrderByCreatedAtDesc(newPlan.getId(), "ACTIVE");
            Optional<com.company.ftthgis.domain.tenant.entity.TenantSubscription> existingSubOpt = tenantSubscriptionRepository
                    .findActiveSubscriptionByOrganizationId(org.getId());

            com.company.ftthgis.domain.tenant.entity.TenantSubscription subscription;
            if (existingSubOpt.isPresent()) {
                subscription = existingSubOpt.get();
                activeVersion.ifPresent(subscription::setPlanVersion);
                subscription.setBillingCycle(cycle);
                subscription.setStatus("ACTIVE");
                subscription.setCurrentPeriodStart(now);
                subscription.setCurrentPeriodEnd(periodEnd);
                subscription = tenantSubscriptionRepository.save(subscription);
            } else {
                subscription = com.company.ftthgis.domain.tenant.entity.TenantSubscription.builder()
                        .organization(org)
                        .planVersion(activeVersion.orElse(null))
                        .status("ACTIVE")
                        .billingCycle(cycle)
                        .currentPeriodStart(now)
                        .currentPeriodEnd(periodEnd)
                        .test(org.getSlug() != null && org.getSlug().toLowerCase().contains("test"))
                        .build();
                subscription = tenantSubscriptionRepository.save(subscription);
            }

            // 2. Revoke existing active licenses
            List<TenantLicense> existing = tenantLicenseRepository.findByOrganizationIdOrderByCreatedAtDesc(org.getId());
            for (TenantLicense lic : existing) {
                if (lic.getStatus() == LicenseStatus.ACTIVE || lic.getStatus() == LicenseStatus.GRACE_PERIOD) {
                    lic.setStatus(LicenseStatus.REVOKED);
                    lic.setNotes((lic.getNotes() != null ? lic.getNotes() + "\n" : "") +
                            "Superseded by " + action + " to " + newPlan.getName() + " at " + LocalDateTime.now());
                    tenantLicenseRepository.save(lic);
                }
            }

            // 3. Automatically issue new cryptographic runtime license
            String planCode = newPlan.getName().toUpperCase(Locale.ROOT);
            boolean isFree = "FREE".equalsIgnoreCase(planCode);
            int durationMonths = isFree ? 1 : ("YEARLY".equalsIgnoreCase(cycle) ? 12 : 1);

            TenantLicense newLic = licenseManagementService.issueOnlineLicense(org, newPlan, durationMonths, "SYSTEM_SUBSCRIPTION_" + action);
            if (newLic != null && subscription != null && newLic.getSubscription() == null) {
                newLic.setSubscription(subscription);
                tenantLicenseRepository.save(newLic);
            }

            log.info("🔑 LICENSE SYNC COMPLETE: Org '{}' runtime license synchronized to plan '{}' via {}",
                    org.getSlug(), planCode, action);

            // 3. Evict L2 quota cache
            projectQuotaService.evictQuotaCache(org.getId());
        } catch (Exception ex) {
            log.warn("⚠️ License synchronization warning for org '{}': {}", org.getSlug(), ex.getMessage());
        }
    }

    /**
     * Mengambil ringkasan langganan dan status siklus hidup tenant secara lengkap & real-time
     */
    @Transactional(readOnly = true)
    public SubscriptionSummaryResponse getSubscriptionSummary(String slug) {
        Organization org = getOrg(slug);
        SubscriptionPlan plan = org.getSubscriptionPlan();

        // 1. Quota & Hardware Specs via Centralized ProjectQuotaService
        int effectiveMaxProjects = projectQuotaService.getEffectiveMaxProjects(org);
        int maxArchivedProjects = projectQuotaService.getEffectiveMaxArchived(org);
        int usedActiveProjects = (int) projectQuotaService.getUsedActiveProjects(org.getId());
        int archivedProjects = (int) projectQuotaService.getUsedArchivedProjects(org.getId());

        int effectiveMaxOlts = projectQuotaService.getEffectiveMaxOlts(org);
        int usedOlts = (int) projectQuotaService.getUsedOlts(org.getId());

        // Real count of billable ODPs from database (excluding PLANNING stage zones)
        long realUsedOdps = 0;
        try {
            realUsedOdps = networkNodeRepository.countBillableOdpsByOrganizationId(org.getId());
        } catch (Exception e) {
            log.warn("Could not count billable ODP nodes for org {}: {}", slug, e.getMessage());
        }

        int baseOdps = plan != null && plan.getMaxOdps() != null ? plan.getMaxOdps() : 2500;
        int maxOdps = getConfigInt(org, "max_odps", baseOdps);
        int usedOdps = (int) realUsedOdps;

        int maxStorageGb = projectQuotaService.getEffectiveMaxStorageGb(org);
        double usedStorageGb = getConfigDouble(org, "used_storage_gb", 0.0);
        int defaultApiRateLimit = (plan != null && plan.getApiRateLimitRpm() != null) ? plan.getApiRateLimitRpm() :
                ("ENTERPRISE".equalsIgnoreCase(plan != null ? plan.getName() : "") ? 30000 :
                "PRO".equalsIgnoreCase(plan != null ? plan.getName() : "") ? 8000 :
                "STARTER".equalsIgnoreCase(plan != null ? plan.getName() : "") ? 2000 : 500);
        int apiRateLimitMax = getConfigInt(org, "api_rate_limit_max", defaultApiRateLimit);
        int apiRateLimitUsed = getConfigInt(org, "api_rate_limit_used", 0);

        int effectiveMaxMembers = projectQuotaService.getEffectiveMaxMembers(org);
        int effectiveMaxCustomers = projectQuotaService.getEffectiveMaxCustomers(org);
        int usedCustomers = (int) projectQuotaService.getUsedCustomers(org.getId());
        int effectiveMaxOdcs = projectQuotaService.getEffectiveMaxOdcs(org);
        int usedOdcs = (int) projectQuotaService.getUsedOdcs(org.getId());
        int effectiveMaxPops = projectQuotaService.getEffectiveMaxPops(org);
        int usedPops = (int) projectQuotaService.getUsedPops(org.getId());
        int effectiveMaxRadiusNas = projectQuotaService.getEffectiveMaxRadiusNas(org);
        int usedRadiusNas = queryOrgCount("SELECT COUNT(*) FROM radius_nas_devices WHERE organization_id = ? AND deleted_at IS NULL", org.getId());
        int usedMembers = queryOrgCount("SELECT COUNT(*) FROM organization_members WHERE organization_id = ?", org.getId());
        double usedCableKm = queryOrgDouble("SELECT COALESCE(SUM(length_meters), 0) / 1000.0 FROM network_edges WHERE organization_id = ? AND deleted_at IS NULL", org.getId());
        long apiRequests24h = queryOrgApiRequests(org, "24 hours");
        if (apiRateLimitUsed <= 0) {
            apiRateLimitUsed = (int) Math.min(Integer.MAX_VALUE, queryOrgApiRequests(org, "1 hour"));
        }

        // 2. Booster Status
        boolean isBoosterActive = org.isBoosterActive();
        int boosterOlts = org.getBoosterOlts() != null ? org.getBoosterOlts() : 0;
        int boosterOdps = org.getBoosterOdps() != null ? org.getBoosterOdps() : 0;
        LocalDateTime boosterExpiresAt = org.getBoosterExpiresAt();
        long boosterDaysRemaining = 0;
        if (isBoosterActive && boosterExpiresAt != null) {
            boosterDaysRemaining = Math.max(0, Duration.between(LocalDateTime.now(), boosterExpiresAt).toDays());
        }

        int effectiveMaxOdps = projectQuotaService.getEffectiveMaxOdps(org);

        // 3. Lifecycle Details
        boolean isTrialExpired = org.isTrialExpired();
        long trialDaysRemaining = 0;
        if (org.getTrialExpiresAt() != null && !isTrialExpired) {
            trialDaysRemaining = Math.max(0, Duration.between(LocalDateTime.now(), org.getTrialExpiresAt()).toDays());
        }

        boolean isOverQuota = org.getOverQuotaMode() != null && org.getOverQuotaMode()
                || (usedActiveProjects > effectiveMaxProjects
                || usedOlts > effectiveMaxOlts
                || usedOdps > effectiveMaxOdps
                || usedPops > effectiveMaxPops
                || usedRadiusNas > effectiveMaxRadiusNas);
        boolean isSoftLocked = org.isSoftLocked();

        String planName = plan != null ? plan.getName() : "PRO";
        String planTier = mapPlanNameToTier(planName);
        boolean hasApiAccess = plan != null && plan.isHasApiAccess();
        boolean hasSso = plan != null && plan.isHasSso();

        return SubscriptionSummaryResponse.builder()
                .orgId(org.getId().toString())
                .orgName(org.getName())
                .orgSlug(org.getSlug())
                .status(org.getStatus().name())
                .planTier(planTier)
                .planName(planName)
                .planPrice(plan != null && plan.getPrice() != null ? plan.getPrice() : BigDecimal.valueOf(2500000))
                .planCycle(org.getPlanCycle() != null ? org.getPlanCycle() : "MONTHLY")
                // Standardized Project & Archive quota fields
                .maxProjects(effectiveMaxProjects)
                .usedProjects(usedActiveProjects)
                .effectiveMaxProjects(effectiveMaxProjects)
                .archivedProjects(archivedProjects)
                .maxArchivedProjects(maxArchivedProjects)
                .maxMembers(effectiveMaxMembers)
                .usedMembers(usedMembers)
                .effectiveMaxMembers(effectiveMaxMembers)
                // Hardware OLT fields (independent from projects)
                .maxOlts(effectiveMaxOlts)
                .usedOlts(usedOlts)
                .maxOdps(maxOdps)
                .usedOdps(usedOdps)
                .maxStorageGb(maxStorageGb)
                .usedStorageGb(usedStorageGb)
                .usedCableKm(Math.round(usedCableKm * 100.0) / 100.0)
                .apiRateLimitMax(apiRateLimitMax)
                .apiRateLimitUsed(apiRateLimitUsed)
                .apiRequests24h(apiRequests24h)
                .isBoosterActive(isBoosterActive)
                .boosterOlts(boosterOlts)
                .boosterOdps(boosterOdps)
                .boosterExpiresAt(boosterExpiresAt)
                .boosterDaysRemaining(boosterDaysRemaining)
                .effectiveMaxOlts(effectiveMaxOlts)
                .effectiveMaxOdps(effectiveMaxOdps)
                .maxOdcs(effectiveMaxOdcs)
                .usedOdcs(usedOdcs)
                .effectiveMaxOdcs(effectiveMaxOdcs)
                .maxCustomers(effectiveMaxCustomers)
                .usedCustomers(usedCustomers)
                .effectiveMaxCustomers(effectiveMaxCustomers)
                .maxPops(effectiveMaxPops)
                .usedPops(usedPops)
                .effectiveMaxPops(effectiveMaxPops)
                .packageBoosterPops(projectQuotaService.getActivePackageDelta(org.getId(), "deltaPops"))
                .maxRadiusNas(effectiveMaxRadiusNas)
                .usedRadiusNas(usedRadiusNas)
                .effectiveMaxRadiusNas(effectiveMaxRadiusNas)
                .packageBoosterRadiusNas(projectQuotaService.getActivePackageDelta(org.getId(), "deltaRadiusNas"))
                .trialExpiresAt(org.getTrialExpiresAt())
                .isTrialExpired(isTrialExpired)
                .trialDaysRemaining(trialDaysRemaining)
                .gracePeriodUntil(org.getGracePeriodUntil())
                .dunningLevel(org.getDunningLevel() != null ? org.getDunningLevel() : 0)
                .isOverQuota(isOverQuota)
                .isSoftLocked(isSoftLocked)
                .hasApiAccess(hasApiAccess)
                .hasSso(hasSso)
                .build();
    }

    /**
     * KONDISI 2 & KONDISI 3: Upgrade Paket (Instant unfreeze, Quota Jump, Prorata)
     */
    @Transactional
    public SubscriptionSummaryResponse upgradePlan(String slug, PlanUpgradeRequest request) {
        Organization org = getOrg(slug);
        String targetPlanName = mapTierToPlanName(request.getNewPlanName());

        SubscriptionPlan targetPlan = subscriptionPlanRepository.findByName(targetPlanName)
                .orElseGet(() -> subscriptionPlanRepository.findByName("PRO")
                        .orElseThrow(() -> new RuntimeException("Subscription plan not found: " + targetPlanName)));

        log.info("🚀 Upgrading plan for organization '{}' to '{}' (Cycle: {})", slug, targetPlan.getName(), request.getPlanCycle());

        org.setSubscriptionPlan(targetPlan);
        if (request.getPlanCycle() != null) {
            org.setPlanCycle(request.getPlanCycle().toUpperCase());
        }

        // Unfreeze & Reset trial/dunning/over-quota
        org.setStatus(Organization.OrganizationStatus.ACTIVE);
        org.setTrialExpiresAt(null);
        org.setGracePeriodUntil(null);
        org.setDunningLevel(0);
        org.setOverQuotaMode(false);

        // Update quota configs matching the new plan tier
        int newMaxOlts = targetPlan.getMaxOlts() != null ? targetPlan.getMaxOlts() :
                (targetPlan.getMaxProjects() != null ? targetPlan.getMaxProjects() : 25);
        int newMaxOdps = targetPlan.getMaxOdps() != null ? targetPlan.getMaxOdps() : 12000;
        int newStorageGb = targetPlan.getMaxStorageGb() != null ? targetPlan.getMaxStorageGb() : 2;
        int newRateLimit = targetPlan.getApiRateLimitRpm() != null ? targetPlan.getApiRateLimitRpm() : 500;

        saveOrUpdateConfig(org, "max_olts", String.valueOf(newMaxOlts));
        saveOrUpdateConfig(org, "max_odps", String.valueOf(newMaxOdps));
        saveOrUpdateConfig(org, "max_storage_gb", String.valueOf(newStorageGb));
        saveOrUpdateConfig(org, "api_rate_limit_max", String.valueOf(newRateLimit));

        organizationRepository.save(org);

        // Under 2-Realm Consolidation, SSO plan gating is enforced dynamically per-tenant via DB + gateway-auth
        log.info("🛡️ Updated subscription plan for '{}' to '{}' (SSO allowed: {})",
                slug, targetPlan.getName(), targetPlan.isHasSso());

        auditLoggingService.logSuspiciousActivity(
                org.getId(),
                resolveCurrentActor(),
                "127.0.0.1",
                "PLAN_UPGRADE_EXECUTED",
                "Upgraded to " + targetPlan.getName() + " (" + org.getPlanCycle() + "). DirectOverride=" + request.isDirectOverride() + ". Notes=" + request.getNotes()
        );

        syncLicenseWithPlan(org, targetPlan, "UPGRADE");
        return getSubscriptionSummary(slug);
    }

    /**
     * KONDISI 1: Downgrade Paket saat Kapasitas Melebihi Batas Baru (Zero Data Loss Mode)
     */
    @Transactional
    public Map<String, Object> downgradePlan(String slug, PlanDowngradeRequest request) {
        Organization org = getOrg(slug);
        String targetPlanName = mapTierToPlanName(request.getTargetPlanName());

        SubscriptionPlan targetPlan = subscriptionPlanRepository.findByName(targetPlanName)
                .orElseGet(() -> subscriptionPlanRepository.findByName("FREE")
                        .orElseThrow(() -> new RuntimeException("Target plan not found: " + targetPlanName)));

        int usedProjects = (int) projectQuotaService.getUsedActiveProjects(org.getId());
        int targetMaxProjects = targetPlan.getMaxProjects() != null ? targetPlan.getMaxProjects() : 1;
        int usedOlts = (int) projectQuotaService.getUsedOlts(org.getId());
        int targetMaxOlts = targetPlan.getMaxOlts() != null ? targetPlan.getMaxOlts() :
                (targetPlan.getMaxProjects() != null ? targetPlan.getMaxProjects() : 1);
        int targetMaxOdps = targetPlan.getMaxOdps() != null ? targetPlan.getMaxOdps() : 50;
        int usedOdps = getConfigInt(org, "used_odps", usedOlts * 30);

        boolean willBeOverQuota = usedProjects > targetMaxProjects || usedOlts > targetMaxOlts || usedOdps > targetMaxOdps;

        log.info("📉 Downgrading plan for organization '{}' to '{}'. Used: {}/{} Projects, {}/{} OLTs, {}/{} ODPs. OverQuota={}",
                slug, targetPlan.getName(), usedProjects, targetMaxProjects, usedOlts, targetMaxOlts, usedOdps, targetMaxOdps, willBeOverQuota);

        org.setSubscriptionPlan(targetPlan);

        if (willBeOverQuota) {
            org.setOverQuotaMode(true);
            org.setStatus(Organization.OrganizationStatus.OVER_QUOTA);
            org.setGracePeriodUntil(LocalDateTime.now().plusDays(14));
        } else {
            org.setOverQuotaMode(false);
            org.setStatus(Organization.OrganizationStatus.ACTIVE);
            org.setGracePeriodUntil(null);
        }

        int targetStorageGb = targetPlan.getMaxStorageGb() != null ? targetPlan.getMaxStorageGb() : 2;
        int targetRateLimit = targetPlan.getApiRateLimitRpm() != null ? targetPlan.getApiRateLimitRpm() : 500;

        saveOrUpdateConfig(org, "max_olts", String.valueOf(targetMaxOlts));
        saveOrUpdateConfig(org, "max_odps", String.valueOf(targetMaxOdps));
        saveOrUpdateConfig(org, "max_storage_gb", String.valueOf(targetStorageGb));
        saveOrUpdateConfig(org, "api_rate_limit_max", String.valueOf(targetRateLimit));

        organizationRepository.save(org);

        // Under 2-Realm Consolidation, SSO plan gating is enforced dynamically per-tenant via DB + gateway-auth
        log.info("🛡️ Downgraded subscription plan for '{}' to '{}' (SSO allowed: {})",
                slug, targetPlan.getName(), targetPlan.isHasSso());

        auditLoggingService.logSuspiciousActivity(
                org.getId(),
                resolveCurrentActor(),
                "127.0.0.1",
                "PLAN_DOWNGRADE_FORCED",
                "Downgraded to " + targetPlan.getName() + ". OverQuota=" + willBeOverQuota + ". Reason=" + request.getReason()
        );

        Map<String, Object> result = new HashMap<>();
        result.put("status", "SUCCESS");
        result.put("overQuotaMode", willBeOverQuota);
        result.put("usedOlts", usedOlts);
        result.put("targetMaxOlts", targetMaxOlts);
        result.put("usedOdps", usedOdps);
        result.put("targetMaxOdps", targetMaxOdps);
        result.put("gracePeriodUntil", org.getGracePeriodUntil());
        result.put("summary", getSubscriptionSummary(slug));

        syncLicenseWithPlan(org, targetPlan, "DOWNGRADE");
        return result;
    }

    /**
     * KONDISI 3: Hitung Simulasi Prorata Upgrade (Proration Calculator)
     */
    @Transactional(readOnly = true)
    public Map<String, Object> calculateProrationEstimate(String slug, String targetPlanName, String targetCycle) {
        Organization org = getOrg(slug);
        SubscriptionPlan currentPlan = org.getSubscriptionPlan();
        
        String cleanTarget = mapTierToPlanName(targetPlanName);
        SubscriptionPlan targetPlan = subscriptionPlanRepository.findByName(cleanTarget)
                .orElse(currentPlan);

        BigDecimal currentPrice = currentPlan != null && currentPlan.getPrice() != null ? currentPlan.getPrice() : BigDecimal.valueOf(990000);
        BigDecimal targetPrice = targetPlan != null && targetPlan.getPrice() != null ? targetPlan.getPrice() : BigDecimal.valueOf(3900000);

        // Simulasi hari tersisa dalam siklus 30 hari (asumsi hari ke-15)
        int totalCycleDays = 30;
        int remainingDays = 15;

        BigDecimal dailyCurrent = currentPrice.divide(BigDecimal.valueOf(totalCycleDays), 2, RoundingMode.HALF_UP);
        BigDecimal dailyTarget = targetPrice.divide(BigDecimal.valueOf(totalCycleDays), 2, RoundingMode.HALF_UP);

        BigDecimal unusedCredit = dailyCurrent.multiply(BigDecimal.valueOf(remainingDays));
        BigDecimal newPlanProRate = dailyTarget.multiply(BigDecimal.valueOf(remainingDays));
        BigDecimal netPayableDelta = newPlanProRate.subtract(unusedCredit).max(BigDecimal.ZERO);

        Map<String, Object> calc = new HashMap<>();
        calc.put("currentPlan", currentPlan != null ? currentPlan.getName() : "FREE");
        calc.put("targetPlan", targetPlan != null ? targetPlan.getName() : "PRO");
        calc.put("currentPlanPrice", currentPrice);
        calc.put("targetPlanPrice", targetPrice);
        calc.put("totalCycleDays", totalCycleDays);
        calc.put("remainingDays", remainingDays);
        calc.put("unusedOldPlanCredit", unusedCredit);
        calc.put("newPlanProratedCost", newPlanProRate);
        calc.put("netPayableDelta", netPayableDelta);

        return calc;
    }

    /**
     * KONDISI 6: Emergency Quota Booster / Add-on Sementara (Bursting)
     */
    @Transactional
    public SubscriptionSummaryResponse applyEmergencyBooster(String slug, EmergencyBoosterRequest request) {
        if (request.getBoosterOlts() < 0 || request.getBoosterOdps() < 0) {
            throw new IllegalArgumentException("Nilai booster OLT dan ODP tidak boleh negatif.");
        }
        if (request.getBoosterOlts() == 0 && request.getBoosterOdps() == 0) {
            throw new IllegalArgumentException("Minimal salah satu booster OLT atau ODP harus bernilai positif.");
        }
        if (request.getDurationDays() < 0 || request.getDurationDays() > 365) {
            throw new IllegalArgumentException("Durasi booster harus berada di antara 1 hingga 365 hari.");
        }
        Organization org = getOrg(slug);
        int durationDays = request.getDurationDays() > 0 ? request.getDurationDays() : 30;

        log.info("🚀 Applying emergency booster for '{}': +{} OLTs, +{} ODPs for {} days",
                slug, request.getBoosterOlts(), request.getBoosterOdps(), durationDays);

        org.setBoosterOlts(request.getBoosterOlts());
        org.setBoosterOdps(request.getBoosterOdps());
        org.setBoosterExpiresAt(LocalDateTime.now().plusDays(durationDays));

        // Jika sebelumnya over-quota dan booster mencukupi, buka kembali status ACTIVE
        int usedOlts = (int) projectQuotaService.getUsedOlts(org.getId());
        int maxOlts = projectQuotaService.getEffectiveMaxOlts(org);
        int effectiveMaxOlts = maxOlts + request.getBoosterOlts();
        
        if (org.getStatus() == Organization.OrganizationStatus.OVER_QUOTA && usedOlts <= effectiveMaxOlts) {
            org.setStatus(Organization.OrganizationStatus.ACTIVE);
            org.setOverQuotaMode(false);
        }

        organizationRepository.save(org);

        auditLoggingService.logSuspiciousActivity(
                org.getId(),
                resolveCurrentActor(),
                "127.0.0.1",
                "EMERGENCY_BOOSTER_APPLIED",
                "+" + request.getBoosterOlts() + " OLTs, +" + request.getBoosterOdps() + " ODPs for " + durationDays + " days. Reason: " + request.getReason()
        );

        return getSubscriptionSummary(slug);
    }

    /**
     * KONDISI 4: Perpanjangan Masa Uji Coba Trial (+7 / +14 Hari)
     */
    @Transactional
    public SubscriptionSummaryResponse extendTrial(String slug, TrialExtendRequest request) {
        if (request.getAdditionalDays() < 0 || request.getAdditionalDays() > 365) {
            throw new IllegalArgumentException("Tambahan hari trial harus di antara 1 hingga 365 hari.");
        }
        Organization org = getOrg(slug);
        int days = request.getAdditionalDays() > 0 ? request.getAdditionalDays() : 7;

        LocalDateTime base = org.getTrialExpiresAt();
        if (base == null || base.isBefore(LocalDateTime.now())) {
            base = LocalDateTime.now();
        }

        org.setTrialExpiresAt(base.plusDays(days));
        org.setStatus(Organization.OrganizationStatus.TRIAL);
        org.setGracePeriodUntil(null);

        organizationRepository.save(org);

        auditLoggingService.logSuspiciousActivity(
                org.getId(),
                resolveCurrentActor(),
                "127.0.0.1",
                "TRIAL_EXTENDED",
                "Extended by " + days + " days. Reason: " + request.getReason()
        );

        return getSubscriptionSummary(slug);
    }

    /**
     * KONDISI 5: Update Status Dunning / Eskalasi Gagal Bayar
     */
    @Transactional
    public SubscriptionSummaryResponse updateDunningLevel(String slug, DunningUpdateRequest request) {
        Organization org = getOrg(slug);
        int level = Math.max(0, Math.min(request.getDunningLevel(), 3));

        org.setDunningLevel(level);
        if (level == 0) {
            org.setStatus(Organization.OrganizationStatus.ACTIVE);
            org.setGracePeriodUntil(null);
        } else if (level >= 3) {
            org.setStatus(Organization.OrganizationStatus.SUSPENDED);
        } else {
            org.setStatus(Organization.OrganizationStatus.OVERDUE);
            org.setGracePeriodUntil(LocalDateTime.now().plusDays(7 - (level * 2L)));
        }

        organizationRepository.save(org);

        auditLoggingService.logSuspiciousActivity(
                org.getId(),
                resolveCurrentActor(),
                "127.0.0.1",
                "DUNNING_LEVEL_UPDATED",
                "Dunning level set to " + level + ". Notes: " + request.getNotes()
        );

        return getSubscriptionSummary(slug);
    }

    // ─── Helpers ──────────────────────────────────────────────────────────────

    private String resolveCurrentActor() {
        var auth = org.springframework.security.core.context.SecurityContextHolder.getContext().getAuthentication();
        if (auth != null && auth.getPrincipal() instanceof org.springframework.security.oauth2.jwt.Jwt jwt) {
            String email = jwt.getClaimAsString("email");
            if (email != null && !email.isBlank()) return email;
            String username = jwt.getClaimAsString("preferred_username");
            if (username != null && !username.isBlank()) return username;
            if (jwt.getSubject() != null && !jwt.getSubject().isBlank()) return jwt.getSubject();
        }
        return (auth != null && auth.getName() != null && !auth.getName().isBlank()) ? auth.getName() : "system";
    }

    private Organization getOrg(String slug) {
        return organizationRepository.findBySlug(slug)
                .orElseThrow(() -> new RuntimeException("Organization not found with slug: " + slug));
    }

    private void saveOrUpdateConfig(Organization org, String key, String value) {
        Optional<OrganizationConfig> existing = organizationConfigRepository.findByOrganizationAndConfigKeyIgnoreCase(org, key);
        OrganizationConfig config = existing.orElseGet(() -> {
            OrganizationConfig c = new OrganizationConfig();
            c.setOrganization(org);
            c.setConfigKey(key);
            c.setActive(true);
            return c;
        });
        config.setConfigValue(value);
        organizationConfigRepository.save(config);
    }

    private int getConfigInt(Organization org, String key, int fallback) {
        return organizationConfigRepository.findByOrganizationAndConfigKeyIgnoreCase(org, key)
                .map(c -> {
                    try { return Integer.parseInt(c.getConfigValue()); } catch (Exception e) { return fallback; }
                })
                .orElse(fallback);
    }

    private double getConfigDouble(Organization org, String key, double fallback) {
        return organizationConfigRepository.findByOrganizationAndConfigKeyIgnoreCase(org, key)
                .map(c -> {
                    try { return Double.parseDouble(c.getConfigValue()); } catch (Exception e) { return fallback; }
                })
                .orElse(fallback);
    }

    private String mapPlanNameToTier(String planName) {
        if (planName == null) return "Professional";
        String upper = planName.toUpperCase();
        if (upper.contains("FREE") || upper.contains("TRIAL")) return "Free Trial";
        if (upper.contains("STARTER") || upper.contains("LITE")) return "Starter";
        if (upper.contains("PRO")) return "Professional";
        if (upper.contains("ENTERPRISE")) return "Enterprise";
        return "Custom";
    }

    private String mapTierToPlanName(String tier) {
        if (tier == null) return "PRO";
        String upper = tier.toUpperCase();
        if (upper.contains("FREE") || upper.contains("TRIAL")) return "FREE";
        if (upper.contains("STARTER") || upper.contains("LITE")) return "STARTER";
        if (upper.contains("PRO")) return "PRO";
        if (upper.contains("ENTERPRISE") || upper.contains("CUSTOM")) return "ENTERPRISE";
        return "PRO";
    }

    private int queryOrgCount(String sql, UUID orgId) {
        if (jdbcTemplate == null || orgId == null) return 0;
        try {
            Long val = jdbcTemplate.queryForObject(sql, Long.class, orgId);
            return val != null ? (int) Math.min(Integer.MAX_VALUE, val) : 0;
        } catch (Exception e) {
            log.debug("queryOrgCount skipped: {}", e.getMessage());
            return 0;
        }
    }

    private double queryOrgDouble(String sql, UUID orgId) {
        if (jdbcTemplate == null || orgId == null) return 0.0;
        try {
            Double val = jdbcTemplate.queryForObject(sql, Double.class, orgId);
            return val != null ? val : 0.0;
        } catch (Exception e) {
            log.debug("queryOrgDouble skipped: {}", e.getMessage());
            return 0.0;
        }
    }

    private long queryOrgApiRequests(Organization org, String intervalExpr) {
        if (jdbcTemplate == null || org == null) return 0L;
        String safeInterval = "1 hour".equals(intervalExpr) ? "1 hour" : "24 hours";
        try {
            if (Boolean.TRUE.equals(org.getIsPlatformRoot())) {
                Long val = jdbcTemplate.queryForObject(
                        "SELECT COUNT(*) FROM api_request_logs WHERE created_at >= NOW() - INTERVAL '" + safeInterval + "'",
                        Long.class
                );
                return val != null ? val : 0L;
            }
            String slug = org.getSlug() != null ? org.getSlug().trim().toLowerCase(Locale.ROOT) : "";
            if (slug.isEmpty()) return 0L;
            Long val = jdbcTemplate.queryForObject(
                    "SELECT COUNT(*) FROM api_request_logs " +
                    "WHERE created_at >= NOW() - INTERVAL '" + safeInterval + "' " +
                    "AND (endpoint LIKE ? OR endpoint LIKE ?)",
                    Long.class,
                    "/api/v1/organizations/" + slug + "%",
                    "%tenant=" + slug + "%"
            );
            return val != null ? val : 0L;
        } catch (Exception e) {
            log.debug("queryOrgApiRequests skipped: {}", e.getMessage());
            return 0L;
        }
    }
}
