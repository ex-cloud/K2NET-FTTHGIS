package com.company.ftthgis.api.tenant.dto;

import java.time.Instant;
import java.util.List;
import java.util.UUID;

public final class TenantUsageTelemetryDtos {

    private TenantUsageTelemetryDtos() {}

    public record StorageFolderItem(
            String folder,
            String category,
            int fileCount,
            long totalBytes
    ) {}

    public record ProjectUsageRow(
            UUID projectId,
            String projectName,
            String status,
            int pops,
            int olts,
            int odcs,
            int odps,
            int radiusNas,
            int customers,
            double cableKm
    ) {}

    public record DailyActivityPoint(
            String date,
            long events,
            int activeUsers
    ) {}

    public record GatedFeatureStatus(
            String key,
            String packageCode,
            String requiredTier,
            boolean included,
            String upgradeRoute
    ) {}

    public record UsageMetricCard(
            String key,
            String sectionId,
            double used,
            double limit,
            double boosterDelta,
            String unit,
            double percent,
            String status
    ) {}

    public record TenantUsageTelemetryResponse(
            String organizationSlug,
            String planTier,
            String planName,
            String billingCycle,
            String subscriptionStatus,
            boolean platformRoot,
            String periodKey,
            Instant periodStart,
            Instant periodEnd,
            UUID selectedProjectId,
            String selectedProjectName,
            boolean anyQuotaExceeded,
            long totalStorageBytes,
            int effectiveMaxStorageGb,
            int boosterStorageGb,
            int totalVaultFiles,
            int inUseVaultFiles,
            int orphanVaultFiles,
            long orphanVaultBytes,
            long totalEventsInPeriod,
            int uniqueActorsInPeriod,
            int apiRateLimitRpm,
            double totalCableKm,
            List<UsageMetricCard> metrics,
            List<StorageFolderItem> storageFolders,
            List<ProjectUsageRow> projectBreakdowns,
            List<DailyActivityPoint> dailyActivity,
            List<GatedFeatureStatus> gatedFeatures
    ) {}
}
