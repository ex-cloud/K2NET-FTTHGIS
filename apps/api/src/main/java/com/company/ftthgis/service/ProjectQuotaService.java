package com.company.ftthgis.service;

import com.company.ftthgis.api.exception.QuotaExceededException;
import com.company.ftthgis.domain.tenant.entity.Organization;
import com.company.ftthgis.domain.tenant.entity.Project;
import com.company.ftthgis.domain.tenant.entity.SubscriptionPlan;
import com.company.ftthgis.domain.tenant.repository.OrganizationConfigRepository;
import com.company.ftthgis.domain.tenant.repository.ProjectRepository;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.UUID;

import com.company.ftthgis.domain.tenant.entity.LicenseStatus;
import com.company.ftthgis.domain.tenant.entity.TenantLicense;
import com.company.ftthgis.domain.tenant.entity.TenantPackageSubscription;
import com.company.ftthgis.domain.tenant.repository.TenantLicenseRepository;
import com.company.ftthgis.domain.tenant.repository.TenantPackageSubscriptionRepository;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.time.LocalDateTime;
import java.util.List;
import java.util.Optional;

@Service
@RequiredArgsConstructor
@Slf4j
public class ProjectQuotaService {

    private final ProjectRepository projectRepository;
    private final OrganizationConfigRepository organizationConfigRepository;
    private final com.company.ftthgis.domain.network.repository.NetworkNodeRepository networkNodeRepository;
    private final TenantLicenseRepository tenantLicenseRepository;
    private final TenantPackageSubscriptionRepository tenantPackageSubscriptionRepository;
    private final ObjectMapper objectMapper;
    private final jakarta.persistence.EntityManager entityManager;

    public void evictQuotaCache(UUID orgId) {
        if (orgId == null) return;
        try {
            if (entityManager != null && entityManager.getEntityManagerFactory() != null) {
                jakarta.persistence.Cache cache = entityManager.getEntityManagerFactory().getCache();
                if (cache != null) {
                    cache.evict(Organization.class, orgId);
                    cache.evict(TenantLicense.class);
                }
            }
            log.info("🧹 Evicted L2 quota cache for org {}", orgId);
        } catch (Exception e) {
            log.warn("Cache eviction warning for org {}: {}", orgId, e.getMessage());
        }
    }

    /**
     * Hitung batas maksimum proyek aktif (Active Projects Limit)
     * Memprioritaskan: License Overrides > Booster & Config Override > Base Plan Limit + Active Package Boosters.
     */
    public int getEffectiveMaxProjects(Organization org) {
        if (org == null) return 0;

        int baseLimit;
        // 1. Prioritas Utama: Custom Override dari Lisensi Aktif
        if (tenantLicenseRepository != null && org.getId() != null) {
            Optional<TenantLicense> activeLicenseOpt = tenantLicenseRepository
                    .findFirstByOrganizationIdAndStatusOrderByCreatedAtDesc(org.getId(), LicenseStatus.ACTIVE);
            if (activeLicenseOpt.isPresent() && activeLicenseOpt.get().getOverrideMaxProjects() != null) {
                baseLimit = activeLicenseOpt.get().getOverrideMaxProjects();
            } else {
                SubscriptionPlan plan = org.getSubscriptionPlan();
                int basePlanLimit = (plan != null && plan.getMaxProjects() != null) ? plan.getMaxProjects() : 6;
                baseLimit = getConfigInt(org, "max_projects", getConfigInt(org, "max_olts", basePlanLimit));
            }
        } else {
            SubscriptionPlan plan = org.getSubscriptionPlan();
            int basePlanLimit = (plan != null && plan.getMaxProjects() != null) ? plan.getMaxProjects() : 6;
            baseLimit = getConfigInt(org, "max_projects", getConfigInt(org, "max_olts", basePlanLimit));
        }

        // Booster kuota: Legacy emergency booster + Active Add-on Packages booster khusus proyek (BE-05: pisahkan dari deltaOlts!)
        int legacyBooster = (org.isBoosterActive() && org.getBoosterOlts() != null) ? org.getBoosterOlts() : 0;
        int packageBooster = getActivePackageDelta(org.getId(), "deltaProjects");
        return baseLimit + legacyBooster + packageBooster;
    }

    /**
     * Hitung batas maksimum proyek terarsip (Archived Projects Limit)
     * Memperhitungkan config override (max_archived_projects) dan subscription plan.
     */
    public int getEffectiveMaxArchived(Organization org) {
        SubscriptionPlan plan = org.getSubscriptionPlan();
        int basePlanLimit = (plan != null && plan.getMaxArchivedProjects() != null) ? plan.getMaxArchivedProjects() : 1;
        
        return getConfigInt(org, "max_archived_projects", basePlanLimit);
    }

    /**
     * Hitung batas maksimum ODP aktif (Billable ODP Limit)
     * Memprioritaskan: License Overrides > Booster & Config Override > Base Plan Limit + Active Package Boosters.
     */
    public int getEffectiveMaxOdps(Organization org) {
        if (org == null) return 0;

        int baseLimit;
        // 1. Prioritas Utama: Custom Override dari Lisensi Aktif
        if (tenantLicenseRepository != null && org.getId() != null) {
            Optional<TenantLicense> activeLicenseOpt = tenantLicenseRepository
                    .findFirstByOrganizationIdAndStatusOrderByCreatedAtDesc(org.getId(), LicenseStatus.ACTIVE);
            if (activeLicenseOpt.isPresent() && activeLicenseOpt.get().getOverrideMaxOdps() != null) {
                baseLimit = activeLicenseOpt.get().getOverrideMaxOdps();
            } else {
                SubscriptionPlan plan = org.getSubscriptionPlan();
                int basePlanLimit = (plan != null && plan.getMaxOdps() != null) ? plan.getMaxOdps() : 2500;
                baseLimit = getConfigInt(org, "max_odps", basePlanLimit);
            }
        } else {
            SubscriptionPlan plan = org.getSubscriptionPlan();
            int basePlanLimit = (plan != null && plan.getMaxOdps() != null) ? plan.getMaxOdps() : 2500;
            baseLimit = getConfigInt(org, "max_odps", basePlanLimit);
        }

        // Booster kuota: Legacy booster + Active Add-on Packages booster (deltaOdps)
        int legacyBooster = (org.isBoosterActive() && org.getBoosterOdps() != null) ? org.getBoosterOdps() : 0;
        int packageBooster = getActivePackageDelta(org.getId(), "deltaOdps");
        return baseLimit + legacyBooster + packageBooster;
    }

    public int getActivePackageDelta(UUID orgId, String deltaKey) {
        if (tenantPackageSubscriptionRepository == null || orgId == null) return 0;
        try {
            List<TenantPackageSubscription> subs = tenantPackageSubscriptionRepository
                    .findActiveSubscriptionsByOrganizationId(orgId, LocalDateTime.now());
            int sum = 0;
            for (TenantPackageSubscription sub : subs) {
                String json = sub.getPlatformPackage().getQuotaDeltaJson();
                if (json != null && !json.isBlank()) {
                    JsonNode node = objectMapper.readTree(json);
                    if (node.has(deltaKey)) {
                        sum += node.get(deltaKey).asInt(0);
                    } else if ("deltaOlts".equalsIgnoreCase(deltaKey)) {
                        if (node.has("olt")) sum += node.get("olt").asInt(0);
                        else if (node.has("olts")) sum += node.get("olts").asInt(0);
                        else if (node.has("extraOlts")) sum += node.get("extraOlts").asInt(0);
                    } else if ("deltaOdps".equalsIgnoreCase(deltaKey)) {
                        if (node.has("odp")) sum += node.get("odp").asInt(0);
                        else if (node.has("odps")) sum += node.get("odps").asInt(0);
                        else if (node.has("extraOdps")) sum += node.get("extraOdps").asInt(0);
                    } else if ("deltaProjects".equalsIgnoreCase(deltaKey)) {
                        if (node.has("projects")) sum += node.get("projects").asInt(0);
                        else if (node.has("extraProjects")) sum += node.get("extraProjects").asInt(0);
                    } else if ("deltaCustomers".equalsIgnoreCase(deltaKey)) {
                        if (node.has("customers")) sum += node.get("customers").asInt(0);
                        else if (node.has("extraCustomers")) sum += node.get("extraCustomers").asInt(0);
                    } else if ("deltaStorageGb".equalsIgnoreCase(deltaKey)) {
                        if (node.has("storageGb")) sum += node.get("storageGb").asInt(0);
                        else if (node.has("storage")) sum += node.get("storage").asInt(0);
                    } else if ("deltaPops".equalsIgnoreCase(deltaKey)) {
                        if (node.has("pops")) sum += node.get("pops").asInt(0);
                        else if (node.has("pop")) sum += node.get("pop").asInt(0);
                        else if (node.has("extraPops")) sum += node.get("extraPops").asInt(0);
                    } else if ("deltaRadiusNas".equalsIgnoreCase(deltaKey)) {
                        if (node.has("radiusNas")) sum += node.get("radiusNas").asInt(0);
                        else if (node.has("nas")) sum += node.get("nas").asInt(0);
                        else if (node.has("extraRadiusNas")) sum += node.get("extraRadiusNas").asInt(0);
                    }
                }
            }
            return sum;
        } catch (Exception e) {
            log.warn("Error calculating package quota delta for key '{}': {}", deltaKey, e.getMessage());
            return 0;
        }
    }

    /**
     * Mengambil seluruh akumulasi penambahan kuota dari paket aktif tenant.
     */
    public java.util.Map<String, Integer> getActiveQuotaDeltas(UUID orgId) {
        java.util.Map<String, Integer> map = new java.util.HashMap<>();
        map.put("deltaProjects", getActivePackageDelta(orgId, "deltaProjects"));
        map.put("deltaOlts", getActivePackageDelta(orgId, "deltaOlts"));
        map.put("deltaOdps", getActivePackageDelta(orgId, "deltaOdps"));
        map.put("deltaCustomers", getActivePackageDelta(orgId, "deltaCustomers"));
        map.put("deltaStorageGb", getActivePackageDelta(orgId, "deltaStorageGb"));
        map.put("deltaPops", getActivePackageDelta(orgId, "deltaPops"));
        map.put("deltaRadiusNas", getActivePackageDelta(orgId, "deltaRadiusNas"));
        return map;
    }

    /**
     * Mengambil ringkasan kuota lengkap (kapasitas dasar + booster aktif + pemakaian saat ini).
     */
    public java.util.Map<String, Object> getQuotaSummary(Organization org) {
        if (org == null) return java.util.Map.of();
        int maxProjects = getEffectiveMaxProjects(org);
        long usedProjects = getUsedActiveProjects(org.getId());
        int maxOdps = getEffectiveMaxOdps(org);
        long usedOdps = getUsedBillableOdps(org.getId());
        int maxOdcs = getEffectiveMaxOdcs(org);
        long usedOdcs = getUsedOdcs(org.getId());
        int maxCustomers = getEffectiveMaxCustomers(org);
        long usedCustomers = getUsedCustomers(org.getId());
        int maxMembers = getEffectiveMaxMembers(org);
        int maxPops = getEffectiveMaxPops(org);
        long usedPops = getUsedPops(org.getId());
        int maxRadiusNas = getEffectiveMaxRadiusNas(org);
        long usedRadiusNas = getUsedRadiusNas(org.getId());
        int boosterOlts = getActivePackageDelta(org.getId(), "deltaOlts");
        int boosterOdps = getActivePackageDelta(org.getId(), "deltaOdps");
        int boosterCustomers = getActivePackageDelta(org.getId(), "deltaCustomers");
        int boosterPops = getActivePackageDelta(org.getId(), "deltaPops");
        int boosterRadiusNas = getActivePackageDelta(org.getId(), "deltaRadiusNas");

        java.util.Map<String, Object> summary = new java.util.HashMap<>();
        int maxOlts = getEffectiveMaxOlts(org);
        long usedOlts = getUsedOlts(org.getId());
        int maxStorageGb = getEffectiveMaxStorageGb(org);
        int boosterStorageGb = getActivePackageDelta(org.getId(), "deltaStorageGb");
        summary.put("effectiveMaxProjects", maxProjects);
        summary.put("usedProjects", usedProjects);
        summary.put("effectiveMaxOlts", maxOlts);
        summary.put("usedOlts", usedOlts);
        summary.put("packageBoosterOlts", boosterOlts);
        summary.put("effectiveMaxOdcs", maxOdcs);
        summary.put("usedOdcs", usedOdcs);
        summary.put("effectiveMaxOdps", maxOdps);
        summary.put("usedOdps", usedOdps);
        summary.put("packageBoosterOdps", boosterOdps);
        summary.put("effectiveMaxCustomers", maxCustomers);
        summary.put("usedCustomers", usedCustomers);
        summary.put("packageBoosterCustomers", boosterCustomers);
        summary.put("effectiveMaxMembers", maxMembers);
        summary.put("effectiveMaxPops", maxPops);
        summary.put("usedPops", usedPops);
        summary.put("packageBoosterPops", boosterPops);
        summary.put("effectiveMaxRadiusNas", maxRadiusNas);
        summary.put("usedRadiusNas", usedRadiusNas);
        summary.put("packageBoosterRadiusNas", boosterRadiusNas);
        summary.put("effectiveMaxHomepasses", getEffectiveMaxHomepasses(org));
        summary.put("usedHomepasses", getUsedHomepasses(org.getId()));
        summary.put("effectiveMaxStorageGb", maxStorageGb);
        summary.put("packageBoosterStorageGb", boosterStorageGb);
        return summary;
    }

    /**
     * Hitung jumlah proyek aktif riil di database
     */
    public long getUsedActiveProjects(UUID orgId) {
        return projectRepository.countByOrganizationIdAndStatus(orgId, Project.ProjectStatus.ACTIVE);
    }

    /**
     * Hitung jumlah proyek terarsip riil di database
     */
    public long getUsedArchivedProjects(UUID orgId) {
        return projectRepository.countByOrganizationIdAndStatus(orgId, Project.ProjectStatus.ARCHIVED);
    }

    /**
     * Hitung jumlah ODP billable riil di database
     */
    public long getUsedBillableOdps(UUID orgId) {
        return networkNodeRepository.countBillableOdpsByOrganizationId(orgId);
    }

    /**
     * Memperoleh PESSIMISTIC_WRITE row-lock pada tabel organizations sebelum pengecekan kuota
     * untuk mencegah TOCTOU race condition dari permintaan paralel (BUG-SEC-F6-08).
     */
    private void lockOrganizationForQuota(Organization org) {
        if (org == null || org.getId() == null || entityManager == null) {
            return;
        }
        try {
            entityManager.find(Organization.class, org.getId(), jakarta.persistence.LockModeType.PESSIMISTIC_WRITE);
        } catch (Exception ex) {
            log.debug("Row lock skipped for org {} (non-transactional or unit test context): {}", org.getId(), ex.getMessage());
        }
    }

    /**
     * Validasi apakah organisasi diizinkan membuat / mengaktifkan proyek baru
     * Melempar QuotaExceededException (HTTP 409) jika kuota penuh.
     */
    @Transactional
    public void assertCanActivate(Organization org) {
        lockOrganizationForQuota(org);
        int effectiveMax = getEffectiveMaxProjects(org);
        long currentActive = getUsedActiveProjects(org.getId());

        if (currentActive >= effectiveMax) {
            log.warn("🚫 Quota Exceeded: Organization {} reached active projects limit ({}/{})",
                    org.getName(), currentActive, effectiveMax);
            throw new QuotaExceededException(
                    "PROJECT_QUOTA_EXCEEDED",
                    "Quota exceeded: Your current plan allows up to " + effectiveMax +
                            " active FTTH projects. Please archive an existing project or upgrade your plan.",
                    (int) currentActive,
                    effectiveMax
            );
        }
    }

    /**
     * Validasi alokasi ODP baru (saat promosi zona dari PLANNING ke CONSTRUCTION/LIVE atau pembuatan ODP)
     * Melempar QuotaExceededException jika kuota ODP terlampaui.
     */
    @Transactional
    public void assertCanAllocateOdps(Organization org, int additionalOdps) {
        if (additionalOdps <= 0) return;
        lockOrganizationForQuota(org);
        int effectiveMax = getEffectiveMaxOdps(org);
        long currentUsed = getUsedBillableOdps(org.getId());
        long projectedUsed = currentUsed + additionalOdps;

        if (projectedUsed > effectiveMax) {
            log.warn("🚫 ODP Quota Exceeded: Org {} cannot allocate {} additional ODPs ({}/{} max)",
                    org.getName(), additionalOdps, projectedUsed, effectiveMax);
            throw new QuotaExceededException(
                    "ODP_QUOTA_EXCEEDED",
                    "ODP quota exceeded: Allocating " + additionalOdps +
                            " ODP(s) rejected. Your organization only has " + (effectiveMax - currentUsed) +
                            " remaining slots (" + currentUsed + "/" + effectiveMax + " used). Please activate PKG_BOOSTER_ODP_100 in the Marketplace or upgrade your plan.",
                    (int) projectedUsed,
                    effectiveMax
            );
        }
    }

    /**
     * Validasi apakah organisasi diizinkan mengarsipkan proyek
     * Melempar QuotaExceededException (HTTP 409) jika slot arsip penuh.
     */
    @Transactional
    public void assertCanArchive(Organization org) {
        lockOrganizationForQuota(org);
        int maxArchived = getEffectiveMaxArchived(org);
        long currentArchived = getUsedArchivedProjects(org.getId());

        if (currentArchived >= maxArchived) {
            log.warn("🚫 Archive Limit Exceeded: Organization {} reached archived projects limit ({}/{})",
                    org.getName(), currentArchived, maxArchived);
            throw new QuotaExceededException(
                    "ARCHIVE_QUOTA_EXCEEDED",
                    "Archive limit reached: Your current plan allows up to " + maxArchived +
                            " archived projects. Please restore or permanently delete an existing archived project.",
                    (int) currentArchived,
                    maxArchived
            );
        }
    }

    /**
     * Hitung batas maksimum OLT aktif (Hardware OLT Limit)
     * Memprioritaskan: License Overrides > Booster & Config Override > Base Plan Limit + Active Package Boosters.
     */
    public int getEffectiveMaxOlts(Organization org) {
        if (org == null) return 0;

        int baseLimit;
        if (tenantLicenseRepository != null && org.getId() != null) {
            Optional<TenantLicense> activeLicenseOpt = tenantLicenseRepository
                    .findFirstByOrganizationIdAndStatusOrderByCreatedAtDesc(org.getId(), LicenseStatus.ACTIVE);
            if (activeLicenseOpt.isPresent() && activeLicenseOpt.get().getOverrideMaxOlts() != null) {
                baseLimit = activeLicenseOpt.get().getOverrideMaxOlts();
            } else if (activeLicenseOpt.isPresent() && activeLicenseOpt.get().getOverrideMaxProjects() != null) {
                baseLimit = activeLicenseOpt.get().getOverrideMaxProjects();
            } else {
                SubscriptionPlan plan = org.getSubscriptionPlan();
                int basePlanLimit = (plan != null && plan.getMaxOlts() != null) ? plan.getMaxOlts() :
                        (plan != null && plan.getMaxProjects() != null ? plan.getMaxProjects() : 2);
                baseLimit = getConfigInt(org, "max_olts", getConfigInt(org, "max_projects", basePlanLimit));
            }
        } else {
            SubscriptionPlan plan = org.getSubscriptionPlan();
            int basePlanLimit = (plan != null && plan.getMaxOlts() != null) ? plan.getMaxOlts() :
                    (plan != null && plan.getMaxProjects() != null ? plan.getMaxProjects() : 2);
            baseLimit = getConfigInt(org, "max_olts", getConfigInt(org, "max_projects", basePlanLimit));
        }

        int legacyBooster = (org.isBoosterActive() && org.getBoosterOlts() != null) ? org.getBoosterOlts() : 0;
        int packageBooster = getActivePackageDelta(org.getId(), "deltaOlts");
        return baseLimit + legacyBooster + packageBooster;
    }

    /**
     * Hitung jumlah OLT terdaftar di database untuk organisasi
     */
    public long getUsedOlts(UUID orgId) {
        if (orgId == null || networkNodeRepository == null) return 0;
        return networkNodeRepository.countByOrganizationIdAndNodeType(orgId, "OLT");
    }

    /**
     * Validasi pendaftaran OLT baru (Hardware Capacity Check)
     * Melempar QuotaExceededException jika kuota OLT telah tercapai.
     */
    @Transactional
    public void assertCanCreateOlt(Organization org) {
        if (org == null) return;
        lockOrganizationForQuota(org);
        int effectiveMax = getEffectiveMaxOlts(org);
        long currentUsed = getUsedOlts(org.getId());

        if (currentUsed >= effectiveMax) {
            log.warn("🚫 OLT Quota Exceeded: Organization {} reached OLT hardware limit ({}/{})",
                    org.getName(), currentUsed, effectiveMax);
            throw new QuotaExceededException(
                    "OLT_QUOTA_EXCEEDED",
                    "OLT hardware quota exceeded: Your current plan and active boosters allow up to " + effectiveMax +
                            " OLTs (" + currentUsed + "/" + effectiveMax + " registered). Please activate PKG_BOOSTER_OLT_5 in the Marketplace or upgrade your plan.",
                    (int) currentUsed,
                    effectiveMax
            );
        }
    }

    /**
     * Hitung batas maksimum Media Storage MinIO S3 (dalam GB)
     * Memprioritaskan: License Overrides > Booster & Config Override > Base Plan Limit + Active Package Boosters.
     */
    public int getEffectiveMaxStorageGb(Organization org) {
        if (org == null) return 0;

        int baseLimit;
        if (tenantLicenseRepository != null && org.getId() != null) {
            Optional<TenantLicense> activeLicenseOpt = tenantLicenseRepository
                    .findFirstByOrganizationIdAndStatusOrderByCreatedAtDesc(org.getId(), LicenseStatus.ACTIVE);
            if (activeLicenseOpt.isPresent() && activeLicenseOpt.get().getOverrideMaxStorageGb() != null) {
                baseLimit = activeLicenseOpt.get().getOverrideMaxStorageGb();
            } else {
                SubscriptionPlan plan = org.getSubscriptionPlan();
                int defaultTierStorage = (plan != null && plan.getMaxStorageGb() != null) ? plan.getMaxStorageGb() :
                        ("ENTERPRISE".equalsIgnoreCase(plan != null ? plan.getName() : "") ? 500 :
                        "PRO".equalsIgnoreCase(plan != null ? plan.getName() : "") ? 100 :
                        "STARTER".equalsIgnoreCase(plan != null ? plan.getName() : "") ? 15 : 2);
                baseLimit = getConfigInt(org, "max_storage_gb", defaultTierStorage);
            }
        } else {
            SubscriptionPlan plan = org.getSubscriptionPlan();
            int defaultTierStorage = (plan != null && plan.getMaxStorageGb() != null) ? plan.getMaxStorageGb() :
                    ("ENTERPRISE".equalsIgnoreCase(plan != null ? plan.getName() : "") ? 500 :
                    "PRO".equalsIgnoreCase(plan != null ? plan.getName() : "") ? 100 :
                    "STARTER".equalsIgnoreCase(plan != null ? plan.getName() : "") ? 15 : 2);
            baseLimit = getConfigInt(org, "max_storage_gb", defaultTierStorage);
        }

        int packageBooster = getActivePackageDelta(org.getId(), "deltaStorageGb");
        return baseLimit + packageBooster;
    }

    /**
     * Validasi kapasitas penyimpanan media MinIO S3 sebelum upload
     * Melempar QuotaExceededException jika kuota byte terlampaui.
     */
    public void assertCanUploadBytes(Organization org, long fileSizeBytes, long currentUsedBytes) {
        if (org == null || fileSizeBytes <= 0) return;

        // 🛡️ License Status Check: Enforce Read-Only and Suspended/Revoked Locks
        if (tenantLicenseRepository != null && org.getId() != null) {
            Optional<TenantLicense> activeLicenseOpt = tenantLicenseRepository
                    .findFirstByOrganizationIdAndStatusOrderByCreatedAtDesc(org.getId(), LicenseStatus.ACTIVE);
            if (activeLicenseOpt.isEmpty()) {
                activeLicenseOpt = tenantLicenseRepository
                        .findFirstByOrganizationIdOrderByCreatedAtDesc(org.getId());
            }
            if (activeLicenseOpt.isPresent()) {
                LicenseStatus status = activeLicenseOpt.get().getStatus();
                if (status == LicenseStatus.RESTRICTED_READ_ONLY) {
                    log.warn("🛡️ Upload blocked: Org '{}' license is RESTRICTED_READ_ONLY", org.getSlug());
                    throw new QuotaExceededException(
                            "LICENSE_RESTRICTED_READ_ONLY",
                            "Operasi unggah berkas ditolak: Lisensi organisasi berada dalam mode Read-Only (kedaluwarsa). Silakan perpanjang lisensi Anda.",
                            0, 0
                    );
                } else if (status == LicenseStatus.SUSPENDED || status == LicenseStatus.REVOKED) {
                    log.warn("🛡️ Upload blocked: Org '{}' license is {}", org.getSlug(), status);
                    throw new QuotaExceededException(
                            "LICENSE_SUSPENDED",
                            "Operasi unggah berkas ditolak: Lisensi organisasi telah ditangguhkan atau dicabut.",
                            0, 0
                    );
                }
            }
        }

        int maxStorageGb = getEffectiveMaxStorageGb(org);
        long maxStorageBytes = (long) maxStorageGb * 1024L * 1024L * 1024L;
        long projectedBytes = currentUsedBytes + fileSizeBytes;

        if (projectedBytes > maxStorageBytes) {
            log.warn("🚫 Storage Quota Exceeded: Org {} cannot upload {} bytes ({}/{} bytes used)",
                    org.getName(), fileSizeBytes, projectedBytes, maxStorageBytes);
            throw new QuotaExceededException(
                    "STORAGE_QUOTA_EXCEEDED",
                    "Storage quota exceeded: Uploading " + (fileSizeBytes / (1024 * 1024)) +
                            " MB rejected. Your organization storage is at capacity (" +
                            (currentUsedBytes / (1024 * 1024)) + "/" + (maxStorageBytes / (1024 * 1024)) +
                            " MB used). Please activate PKG_BOOSTER_STORAGE_50 in the Marketplace or upgrade your plan.",
                    (int) (projectedBytes / (1024 * 1024)),
                    (int) (maxStorageBytes / (1024 * 1024))
            );
        }
    }


    public int getEffectiveMaxCustomers(Organization org) {
        if (org == null) return 0;
        int baseLimit;
        if (tenantLicenseRepository != null && org.getId() != null) {
            Optional<TenantLicense> activeLicenseOpt = tenantLicenseRepository
                    .findFirstByOrganizationIdAndStatusOrderByCreatedAtDesc(org.getId(), LicenseStatus.ACTIVE);
            if (activeLicenseOpt.isPresent() && activeLicenseOpt.get().getOverrideMaxCustomers() != null) {
                baseLimit = activeLicenseOpt.get().getOverrideMaxCustomers();
            } else {
                SubscriptionPlan plan = org.getSubscriptionPlan();
                int basePlanLimit = (plan != null && plan.getMaxCustomers() != null) ? plan.getMaxCustomers() : 5000;
                baseLimit = getConfigInt(org, "max_customers", basePlanLimit);
            }
        } else {
            SubscriptionPlan plan = org.getSubscriptionPlan();
            int basePlanLimit = (plan != null && plan.getMaxCustomers() != null) ? plan.getMaxCustomers() : 5000;
            baseLimit = getConfigInt(org, "max_customers", basePlanLimit);
        }
        int packageBooster = getActivePackageDelta(org.getId(), "deltaCustomers");
        return baseLimit + packageBooster;
    }

    public long getUsedCustomers(UUID orgId) {
        if (orgId == null || networkNodeRepository == null) return 0;
        return networkNodeRepository.countByOrganizationIdAndNodeType(orgId, "CUSTOMER");
    }

    @Transactional
    public void assertCanCreateCustomer(Organization org) {
        if (org == null) return;
        lockOrganizationForQuota(org);
        int effectiveMax = getEffectiveMaxCustomers(org);
        long currentUsed = getUsedCustomers(org.getId());
        if (currentUsed >= effectiveMax) {
            log.warn("🚫 Customer Quota Exceeded: Org {} reached subscriber limit ({}/{})",
                    org.getName(), currentUsed, effectiveMax);
            throw new QuotaExceededException(
                    "CUSTOMER_QUOTA_EXCEEDED",
                    "Subscriber quota exceeded: Your plan and active boosters allow up to " + effectiveMax +
                            " subscribers (" + currentUsed + "/" + effectiveMax + " registered). Please activate a Customer Capacity Booster or upgrade your plan.",
                    (int) currentUsed,
                    effectiveMax
            );
        }
    }

    public int getEffectiveMaxOdcs(Organization org) {
        if (org == null) return 0;
        if (tenantLicenseRepository != null && org.getId() != null) {
            Optional<TenantLicense> activeLicenseOpt = tenantLicenseRepository
                    .findFirstByOrganizationIdAndStatusOrderByCreatedAtDesc(org.getId(), LicenseStatus.ACTIVE);
            if (activeLicenseOpt.isPresent() && activeLicenseOpt.get().getOverrideMaxOdcs() != null) {
                return activeLicenseOpt.get().getOverrideMaxOdcs();
            }
        }
        SubscriptionPlan plan = org.getSubscriptionPlan();
        int basePlanLimit = (plan != null && plan.getMaxOdcs() != null) ? plan.getMaxOdcs() : 500;
        return getConfigInt(org, "max_odcs", basePlanLimit);
    }

    public long getUsedOdcs(UUID orgId) {
        if (orgId == null || networkNodeRepository == null) return 0;
        return networkNodeRepository.countByOrganizationIdAndNodeType(orgId, "ODC");
    }

    @Transactional
    public void assertCanCreateOdc(Organization org) {
        if (org == null) return;
        lockOrganizationForQuota(org);
        int effectiveMax = getEffectiveMaxOdcs(org);
        long currentUsed = getUsedOdcs(org.getId());
        if (currentUsed >= effectiveMax) {
            log.warn("🚫 ODC Quota Exceeded: Org {} reached ODC limit ({}/{})",
                    org.getName(), currentUsed, effectiveMax);
            throw new QuotaExceededException(
                    "ODC_QUOTA_EXCEEDED",
                    "ODC quota exceeded: Your current plan allows up to " + effectiveMax +
                            " ODC cabinets (" + currentUsed + "/" + effectiveMax + " registered). Please upgrade your plan.",
                    (int) currentUsed,
                    effectiveMax
            );
        }
    }

    public int getEffectiveMaxMembers(Organization org) {
        if (org == null) return 0;
        if (tenantLicenseRepository != null && org.getId() != null) {
            Optional<TenantLicense> activeLicenseOpt = tenantLicenseRepository
                    .findFirstByOrganizationIdAndStatusOrderByCreatedAtDesc(org.getId(), LicenseStatus.ACTIVE);
            if (activeLicenseOpt.isPresent() && activeLicenseOpt.get().getOverrideMaxMembers() != null) {
                return activeLicenseOpt.get().getOverrideMaxMembers();
            }
        }
        SubscriptionPlan plan = org.getSubscriptionPlan();
        int fallbackByTier = (plan != null && plan.getMaxMembers() != null) ? plan.getMaxMembers()
                : ("ENTERPRISE".equalsIgnoreCase(plan != null ? plan.getName() : "") ? 200
                : "PRO".equalsIgnoreCase(plan != null ? plan.getName() : "") ? 35
                : "STARTER".equalsIgnoreCase(plan != null ? plan.getName() : "") ? 10 : 3);
        return getConfigInt(org, "max_members", fallbackByTier);
    }

    @org.springframework.beans.factory.annotation.Autowired(required = false)
    private com.company.ftthgis.domain.network.repository.HomepassRepository homepassRepository;

    public int getEffectiveMaxHomepasses(Organization org) {
        if (org == null) return 0;
        int maxCust = getEffectiveMaxCustomers(org);
        int defaultFairUse = maxCust > 0 ? maxCust * 5 : 2500;
        return getConfigInt(org, "max_homepasses", defaultFairUse);
    }

    public long getUsedHomepasses(UUID orgId) {
        if (orgId == null || homepassRepository == null) return 0;
        return homepassRepository.countByOrganizationId(orgId);
    }

    @Transactional
    public void assertCanCreateHomepass(Organization org) {
        if (org == null) return;
        lockOrganizationForQuota(org);
        int effectiveMax = getEffectiveMaxHomepasses(org);
        long currentUsed = getUsedHomepasses(org.getId());
        if (currentUsed >= effectiveMax) {
            log.warn("🚫 Homepass Quota Exceeded: Org {} reached fair-use limit ({}/{})",
                    org.getName(), currentUsed, effectiveMax);
            throw new QuotaExceededException(
                    "HOMEPASS_QUOTA_EXCEEDED",
                    "Homepass fair-use quota exceeded: Your plan allows up to " + effectiveMax +
                            " homepass premises (5x effective subscriber quota, currently " + currentUsed + "/" + effectiveMax + ").",
                    (int) currentUsed,
                    effectiveMax
            );
        }
    }

    @org.springframework.beans.factory.annotation.Autowired(required = false)
    private com.company.ftthgis.domain.network.repository.NetworkPopRepository networkPopRepository;

    @org.springframework.beans.factory.annotation.Autowired(required = false)
    private com.company.ftthgis.domain.radius.repository.RadiusNasDeviceRepository radiusNasDeviceRepository;

    public long getUsedPops(UUID orgId) {
        if (orgId == null || networkPopRepository == null) return 0;
        return networkPopRepository.countByOrganizationId(orgId);
    }

    public long getUsedRadiusNas(UUID orgId) {
        if (orgId == null || radiusNasDeviceRepository == null) return 0;
        return radiusNasDeviceRepository.countByOrganizationId(orgId);
    }

    @Transactional
    public void assertCanCreatePop(Organization org) {
        if (org == null) return;
        lockOrganizationForQuota(org);
        int effectiveMax = getEffectiveMaxPops(org);
        long currentUsed = getUsedPops(org.getId());
        if (currentUsed >= effectiveMax) {
            log.warn("🚫 POP Quota Exceeded: Org {} reached POP site limit ({}/{})",
                    org.getName(), currentUsed, effectiveMax);
            throw new QuotaExceededException(
                    "POP_QUOTA_EXCEEDED",
                    "POP site quota exceeded: Your current plan allows up to " + effectiveMax +
                            " POP sites (" + currentUsed + "/" + effectiveMax + " registered). Please upgrade your plan or activate Micro-Booster +5 POP & +5 RADIUS NAS (PKG_BOOSTER_POP_RADIUS).",
                    (int) currentUsed,
                    effectiveMax
            );
        }
    }

    @Transactional
    public void assertCanCreateRadiusNas(Organization org) {
        if (org == null) return;
        lockOrganizationForQuota(org);
        int effectiveMax = getEffectiveMaxRadiusNas(org);
        long currentUsed = getUsedRadiusNas(org.getId());
        if (currentUsed >= effectiveMax) {
            log.warn("🚫 RADIUS NAS Quota Exceeded: Org {} reached NAS router limit ({}/{})",
                    org.getName(), currentUsed, effectiveMax);
            throw new QuotaExceededException(
                    "RADIUS_NAS_QUOTA_EXCEEDED",
                    "RADIUS NAS quota exceeded: Your current plan allows up to " + effectiveMax +
                            " RADIUS NAS/BNG routers (" + currentUsed + "/" + effectiveMax + " registered). Please upgrade your plan or activate Micro-Booster +5 POP & +5 RADIUS NAS (PKG_BOOSTER_POP_RADIUS).",
                    (int) currentUsed,
                    effectiveMax
            );
        }
    }

    public int getEffectiveMaxPops(Organization org) {
        if (org == null) return 0;
        int baseLimit;
        Optional<TenantLicense> activeLicenseOpt = (tenantLicenseRepository != null && org.getId() != null)
                ? tenantLicenseRepository.findFirstByOrganizationIdAndStatusOrderByCreatedAtDesc(org.getId(), LicenseStatus.ACTIVE)
                : Optional.empty();
        if (activeLicenseOpt.isPresent() && activeLicenseOpt.get().getOverrideMaxPops() != null) {
            baseLimit = activeLicenseOpt.get().getOverrideMaxPops();
        } else {
            SubscriptionPlan plan = org.getSubscriptionPlan();
            int fallbackByTier = (plan != null && plan.getMaxPops() != null) ? plan.getMaxPops()
                    : ("ENTERPRISE".equalsIgnoreCase(plan != null ? plan.getName() : "") ? 100
                    : "PRO".equalsIgnoreCase(plan != null ? plan.getName() : "") ? 15
                    : "STARTER".equalsIgnoreCase(plan != null ? plan.getName() : "") ? 3 : 1);
            baseLimit = getConfigInt(org, "max_pops", fallbackByTier);
        }
        int packageBooster = getActivePackageDelta(org.getId(), "deltaPops");
        return baseLimit + packageBooster;
    }

    public int getEffectiveMaxRadiusNas(Organization org) {
        if (org == null) return 0;
        int baseLimit;
        Optional<TenantLicense> activeLicenseOpt = (tenantLicenseRepository != null && org.getId() != null)
                ? tenantLicenseRepository.findFirstByOrganizationIdAndStatusOrderByCreatedAtDesc(org.getId(), LicenseStatus.ACTIVE)
                : Optional.empty();
        if (activeLicenseOpt.isPresent() && activeLicenseOpt.get().getOverrideMaxRadiusNas() != null) {
            baseLimit = activeLicenseOpt.get().getOverrideMaxRadiusNas();
        } else {
            SubscriptionPlan plan = org.getSubscriptionPlan();
            int fallbackByTier = (plan != null && plan.getMaxRadiusNas() != null) ? plan.getMaxRadiusNas()
                    : ("ENTERPRISE".equalsIgnoreCase(plan != null ? plan.getName() : "") ? 100
                    : "PRO".equalsIgnoreCase(plan != null ? plan.getName() : "") ? 15
                    : "STARTER".equalsIgnoreCase(plan != null ? plan.getName() : "") ? 3 : 1);
            baseLimit = getConfigInt(org, "max_radius_nas", fallbackByTier);
        }
        int packageBooster = getActivePackageDelta(org.getId(), "deltaRadiusNas");
        return baseLimit + packageBooster;
    }

    private int getConfigInt(Organization org, String key, int defaultValue) {
        try {
            return organizationConfigRepository.findByOrganizationAndConfigKeyIgnoreCase(org, key)
                    .map(c -> Integer.parseInt(c.getConfigValue()))
                    .orElse(defaultValue);
        } catch (Exception e) {
            return defaultValue;
        }
    }
}
