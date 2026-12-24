package com.company.ftthgis.service;

import com.company.ftthgis.api.tenant.dto.TenantUsageTelemetryDtos.*;
import com.company.ftthgis.config.tenant.OrganizationContext;
import com.company.ftthgis.domain.storage.dto.TenantFileManagerDtos.StorageVaultSummaryResponse;
import com.company.ftthgis.domain.storage.service.TenantFileManagerService;
import com.company.ftthgis.domain.tenant.entity.Organization;
import com.company.ftthgis.domain.tenant.entity.Project;
import com.company.ftthgis.domain.tenant.entity.SubscriptionPlan;
import com.company.ftthgis.domain.tenant.entity.TenantSubscription;
import com.company.ftthgis.domain.tenant.repository.OrganizationRepository;
import com.company.ftthgis.domain.tenant.repository.ProjectRepository;
import com.company.ftthgis.domain.tenant.repository.TenantSubscriptionRepository;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.util.StringUtils;
import org.springframework.web.server.ResponseStatusException;

import java.sql.Timestamp;
import java.time.*;
import java.time.format.DateTimeFormatter;
import java.util.*;

@Service
@Slf4j
@RequiredArgsConstructor
@Transactional(readOnly = true)
public class TenantUsageTelemetryService {

    private static final DateTimeFormatter ISO_DAY = DateTimeFormatter.ISO_LOCAL_DATE;

    private final OrganizationRepository organizationRepository;
    private final ProjectRepository projectRepository;
    private final TenantSubscriptionRepository tenantSubscriptionRepository;
    private final ProjectQuotaService projectQuotaService;
    private final TenantPackageSubscriptionService packageSubscriptionService;
    private final FileStorageService fileStorageService;
    private final TenantFileManagerService fileManagerService;
    private final JdbcTemplate jdbcTemplate;

    public TenantUsageTelemetryResponse getUsageTelemetry(String pathSlug, String rawPeriod, UUID projectId) {
        Organization org = resolveAndVerifyTenant(pathSlug);
        String slug = org.getSlug().trim().toLowerCase(Locale.ROOT);
        boolean isRoot = Boolean.TRUE.equals(org.getIsPlatformRoot());

        // Validate optional project belongs strictly to the same tenant
        Project selectedProject = null;
        if (projectId != null) {
            selectedProject = projectRepository.findById(projectId)
                    .filter(p -> p.getOrganization() != null && org.getId().equals(p.getOrganization().getId()))
                    .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Project not found in this organization."));
        }

        TenantSubscription activeSub = tenantSubscriptionRepository.findActiveSubscriptionByOrganizationId(org.getId())
                .orElse(null);
        SubscriptionPlan plan = org.getSubscriptionPlan();
        String planTier = plan != null && StringUtils.hasText(plan.getName()) ? plan.getName().toUpperCase(Locale.ROOT) : "FREE";
        String planName = planTier;
        String billingCycle = activeSub != null && StringUtils.hasText(activeSub.getBillingCycle()) ? activeSub.getBillingCycle() : "MONTHLY";
        String subStatus = activeSub != null && StringUtils.hasText(activeSub.getStatus()) ? activeSub.getStatus() : "ACTIVE";

        PeriodWindow window = resolvePeriodWindow(rawPeriod, activeSub);

        // 1. Per-project real FTTH infrastructure breakdown (100% scoped to org.getId())
        List<ProjectUsageRow> allProjectRows = loadProjectBreakdowns(org.getId());
        List<ProjectUsageRow> scopedRows = selectedProject == null
                ? allProjectRows
                : allProjectRows.stream().filter(r -> r.projectId().equals(projectId)).toList();

        int usedActiveProjects = (int) allProjectRows.stream().filter(r -> !"ARCHIVED".equalsIgnoreCase(r.status())).count();
        int usedPops = scopedRows.stream().mapToInt(ProjectUsageRow::pops).sum();
        int usedOlts = scopedRows.stream().mapToInt(ProjectUsageRow::olts).sum();
        int usedOdcs = scopedRows.stream().mapToInt(ProjectUsageRow::odcs).sum();
        int usedOdps = scopedRows.stream().mapToInt(ProjectUsageRow::odps).sum();
        int usedRadiusNas = scopedRows.stream().mapToInt(ProjectUsageRow::radiusNas).sum();
        int usedCustomers = scopedRows.stream().mapToInt(ProjectUsageRow::customers).sum();
        double totalCableKm = Math.round(scopedRows.stream().mapToDouble(ProjectUsageRow::cableKm).sum() * 100.0) / 100.0;
        int usedMembers = queryInt("SELECT COUNT(*) FROM organization_members WHERE organization_id = ?", org.getId());

        // 2. Effective quota limits & package boosters
        int maxProjects = projectQuotaService.getEffectiveMaxProjects(org);
        int maxPops = projectQuotaService.getEffectiveMaxPops(org);
        int maxOlts = projectQuotaService.getEffectiveMaxOlts(org);
        int maxOdcs = projectQuotaService.getEffectiveMaxOdcs(org);
        int maxOdps = projectQuotaService.getEffectiveMaxOdps(org);
        int maxRadiusNas = projectQuotaService.getEffectiveMaxRadiusNas(org);
        int maxCustomers = projectQuotaService.getEffectiveMaxCustomers(org);
        int maxMembers = projectQuotaService.getEffectiveMaxMembers(org);
        int maxStorageGb = projectQuotaService.getEffectiveMaxStorageGb(org);

        int boosterOlts = projectQuotaService.getActivePackageDelta(org.getId(), "deltaOlts");
        int boosterOdps = projectQuotaService.getActivePackageDelta(org.getId(), "deltaOdps");
        int boosterCustomers = projectQuotaService.getActivePackageDelta(org.getId(), "deltaCustomers");
        int boosterStorageGb = projectQuotaService.getActivePackageDelta(org.getId(), "deltaStorageGb");
        int boosterPops = projectQuotaService.getActivePackageDelta(org.getId(), "deltaPops");
        int boosterRadiusNas = projectQuotaService.getActivePackageDelta(org.getId(), "deltaRadiusNas");

        int apiRateLimitRpm = resolveApiRateLimitRpm(plan, activeSub, planTier);

        // 3. Storage Vault telemetry (Hybrid S3 truth + folder breakdown)
        long totalStorageBytes = 0L;
        int totalVaultFiles = 0;
        int inUseVaultFiles = 0;
        int orphanVaultFiles = 0;
        long orphanVaultBytes = 0L;
        List<StorageFolderItem> storageFolders = List.of();
        try {
            StorageVaultSummaryResponse vault = fileManagerService.getSummary();
            totalStorageBytes = vault.totalBytes();
            totalVaultFiles = vault.totalFiles();
            inUseVaultFiles = vault.inUseFiles();
            orphanVaultFiles = vault.orphanFiles();
            orphanVaultBytes = vault.orphanBytes();
            storageFolders = vault.folderBreakdown().stream()
                    .map(f -> new StorageFolderItem(f.folder(), f.category(), f.fileCount(), f.totalBytes()))
                    .toList();
        } catch (Exception e) {
            log.debug("Non-fatal: falling back to storage-gateway bytes for '{}': {}", slug, e.getMessage());
            totalStorageBytes = fileStorageService.getTenantStorageUsageBytes(slug);
        }

        // 4. Daily activity & active actors from partitioned audit_events (100% scoped to tenant_slug + optional projectId)
        ActivitySeries activity = loadDailyActivity(slug, projectId, window.start(), window.end());

        // 5. Build structured summary metric cards
        double usedStorageGb = totalStorageBytes / (1024.0 * 1024.0 * 1024.0);
        List<UsageMetricCard> metrics = List.of(
                buildMetric("storage", "section-storage", round3(usedStorageGb), maxStorageGb, boosterStorageGb, "GB"),
                buildMetric("projects", "section-network", usedActiveProjects, maxProjects, 0, "projects"),
                buildMetric("pops", "section-network", usedPops, maxPops, boosterPops, "POP"),
                buildMetric("olts", "section-network", usedOlts, maxOlts, boosterOlts, "OLT"),
                buildMetric("odcs", "section-network", usedOdcs, maxOdcs, 0, "ODC"),
                buildMetric("odps", "section-network", usedOdps, maxOdps, boosterOdps, "ODP"),
                buildMetric("radius_nas", "section-network", usedRadiusNas, maxRadiusNas, boosterRadiusNas, "NAS"),
                buildMetric("customers", "section-subscribers", usedCustomers, maxCustomers, boosterCustomers, "subscribers"),
                buildMetric("members", "section-subscribers", usedMembers, maxMembers, 0, "seats"),
                buildMetric("api_events", "section-activity", activity.totalEvents(), apiRateLimitRpm, 0, "events")
        );

        boolean anyExceeded = metrics.stream().anyMatch(m -> !"api_events".equals(m.key()) && m.limit() > 0 && m.used() > m.limit());

        // 6. Plan-gated & marketplace feature flags (real entitlement checks + accurate operational action routes)
        boolean ssoIncluded = isRoot || "ENTERPRISE".equals(planTier)
                || (plan != null && plan.isHasSso())
                || (activeSub != null && activeSub.isFeatureSsoEnabled());

        String aiActionRoute = selectedProject != null
                ? "/project/" + selectedProject.getId() + "/infrastructure/canvas"
                : "/projects";
        String qgisActionRoute = selectedProject != null
                ? "/project/" + selectedProject.getId() + "/settings/qgis-sync"
                : "/developer/api-keys";

        List<GatedFeatureStatus> gatedFeatures = List.of(
                new GatedFeatureStatus("enterprise_sso", "ENTERPRISE_PLAN", "ENTERPRISE", ssoIncluded, "/billing/plans", "/settings/sso"),
                new GatedFeatureStatus("siem_exporter", "PKG_SIEM_AUDIT", "PRO",
                        isRoot || hasFeatureSafe(org.getId(), "feature.security.siem_exporter"), "/billing/marketplace", "/settings/security"),
                new GatedFeatureStatus("ai_ftth_designer", "PKG_AI_FTTH_DESIGNER", "PRO",
                        isRoot || hasFeatureSafe(org.getId(), "feature.gis.ai_route_planner"), "/billing/marketplace", aiActionRoute),
                new GatedFeatureStatus("hybrid_edge_agent", "PKG_HYBRID_EDGE_AGENT", "STARTER",
                        isRoot || "ENTERPRISE".equals(planTier) || hasFeatureSafe(org.getId(), "feature.network.edge_agent"),
                        "/billing/marketplace", "/network/edge-agents"),
                new GatedFeatureStatus("subscriber_self_care", "PKG_SUBSCRIBER_SELF_CARE", "PRO",
                        isRoot || "ENTERPRISE".equals(planTier) || hasFeatureSafe(org.getId(), "feature.bss.subscriber_self_care"),
                        "/billing/marketplace", "/subscribers/self-care"),
                new GatedFeatureStatus("dark_fiber_leasing", "PKG_WHOLESALE_LEASED", "ENTERPRISE",
                        isRoot || hasFeatureSafe(org.getId(), "feature.commercial.dark_fiber"), "/billing/marketplace", "/network/wholesale-fiber"),
                new GatedFeatureStatus("qgis_desktop_sync", "PKG_QGIS_DESKTOP_SYNC", "STARTER",
                        isRoot || hasFeatureSafe(org.getId(), "feature.gis.qgis_sync"), "/billing/marketplace", qgisActionRoute)
        );

        List<RoleSeatSummary> roleBreakdown = loadTeamRoleBreakdown(org.getId());
        List<ActiveBoosterItem> activeBoosters = loadActiveBoosters(org.getId());

        return new TenantUsageTelemetryResponse(
                slug,
                planTier,
                planName,
                billingCycle,
                subStatus,
                isRoot,
                window.key(),
                window.start(),
                window.end(),
                selectedProject != null ? selectedProject.getId() : null,
                selectedProject != null ? selectedProject.getName() : null,
                anyExceeded,
                totalStorageBytes,
                maxStorageGb,
                boosterStorageGb,
                totalVaultFiles,
                inUseVaultFiles,
                orphanVaultFiles,
                orphanVaultBytes,
                usedCustomers,
                maxCustomers,
                boosterCustomers,
                usedMembers,
                maxMembers,
                activity.totalEvents(),
                activity.uniqueActors(),
                apiRateLimitRpm,
                totalCableKm,
                metrics,
                storageFolders,
                scopedRows,
                activity.points(),
                roleBreakdown,
                activeBoosters,
                gatedFeatures
        );
    }

    // -------------------------------------------------------------------------
    // Security & Period Helpers (Package-private for unit tests)
    // -------------------------------------------------------------------------

    Organization resolveAndVerifyTenant(String pathSlug) {
        UUID orgId = OrganizationContext.getOrganizationId();
        if (orgId == null) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Active organization context is required.");
        }
        Organization org = organizationRepository.findById(orgId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.FORBIDDEN, "Organization not found."));
        if (!StringUtils.hasText(pathSlug) || !StringUtils.hasText(org.getSlug())
                || !org.getSlug().trim().equalsIgnoreCase(pathSlug.trim())) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Cross-tenant usage telemetry access prohibited.");
        }
        return org;
    }

    static PeriodWindow resolvePeriodWindow(String rawPeriod, TenantSubscription activeSub) {
        String key = StringUtils.hasText(rawPeriod) ? rawPeriod.trim().toLowerCase(Locale.ROOT) : "current_cycle";
        Instant now = Instant.now();
        ZonedDateTime todayUtc = now.atZone(ZoneOffset.UTC);

        Instant cycleStart = activeSub != null && activeSub.getCurrentPeriodStart() != null
                ? activeSub.getCurrentPeriodStart().toInstant(ZoneOffset.UTC)
                : todayUtc.withDayOfMonth(1).toLocalDate().atStartOfDay(ZoneOffset.UTC).toInstant();
        Instant cycleEnd = activeSub != null && activeSub.getCurrentPeriodEnd() != null
                ? activeSub.getCurrentPeriodEnd().toInstant(ZoneOffset.UTC)
                : cycleStart.atZone(ZoneOffset.UTC).plusMonths(1).toInstant();

        return switch (key) {
            case "previous_cycle" -> new PeriodWindow(
                    "previous_cycle",
                    cycleStart.atZone(ZoneOffset.UTC).minusMonths(1).toInstant(),
                    cycleStart
            );
            case "last_7d" -> new PeriodWindow(
                    "last_7d",
                    todayUtc.toLocalDate().minusDays(6).atStartOfDay(ZoneOffset.UTC).toInstant(),
                    now
            );
            case "last_30d" -> new PeriodWindow(
                    "last_30d",
                    todayUtc.toLocalDate().minusDays(29).atStartOfDay(ZoneOffset.UTC).toInstant(),
                    now
            );
            case "this_month" -> new PeriodWindow(
                    "this_month",
                    todayUtc.withDayOfMonth(1).toLocalDate().atStartOfDay(ZoneOffset.UTC).toInstant(),
                    todayUtc.withDayOfMonth(1).plusMonths(1).toLocalDate().atStartOfDay(ZoneOffset.UTC).toInstant()
            );
            default -> new PeriodWindow("current_cycle", cycleStart, cycleEnd);
        };
    }

    List<ProjectUsageRow> loadProjectBreakdowns(UUID orgId) {
        if (jdbcTemplate == null) return List.of();
        String sql = """
                SELECT
                    p.id,
                    p.name,
                    COALESCE(p.status, 'ACTIVE') AS status,
                    (SELECT COUNT(*) FROM network_pops np WHERE np.organization_id = p.organization_id AND np.project_id = p.id AND np.deleted_at IS NULL) AS pops,
                    (SELECT COUNT(*) FROM network_nodes nn WHERE nn.organization_id = p.organization_id AND nn.project_id = p.id AND nn.node_type = 'OLT' AND nn.deleted_at IS NULL) AS olts,
                    (SELECT COUNT(*) FROM network_nodes nn WHERE nn.organization_id = p.organization_id AND nn.project_id = p.id AND nn.node_type = 'ODC' AND nn.deleted_at IS NULL) AS odcs,
                    (SELECT COUNT(*) FROM network_nodes nn WHERE nn.organization_id = p.organization_id AND nn.project_id = p.id AND nn.node_type = 'ODP' AND nn.deleted_at IS NULL) AS odps,
                    (SELECT COUNT(*) FROM radius_nas_devices rn WHERE rn.organization_id = p.organization_id AND rn.project_id = p.id AND rn.deleted_at IS NULL) AS radius_nas,
                    (SELECT COUNT(*) FROM network_nodes nn WHERE nn.organization_id = p.organization_id AND nn.project_id = p.id AND nn.node_type = 'CUSTOMER' AND nn.deleted_at IS NULL) AS customers,
                    COALESCE((SELECT SUM(ne.length_meters) / 1000.0 FROM network_edges ne WHERE ne.organization_id = p.organization_id AND ne.project_id = p.id AND ne.deleted_at IS NULL), 0.0) AS cable_km
                FROM projects p
                WHERE p.organization_id = ?
                ORDER BY p.created_at DESC
                """;
        try {
            return jdbcTemplate.query(sql, (rs, idx) -> new ProjectUsageRow(
                    (UUID) rs.getObject("id"),
                    rs.getString("name"),
                    rs.getString("status"),
                    rs.getInt("pops"),
                    rs.getInt("olts"),
                    rs.getInt("odcs"),
                    rs.getInt("odps"),
                    rs.getInt("radius_nas"),
                    rs.getInt("customers"),
                    Math.round(rs.getDouble("cable_km") * 100.0) / 100.0
            ), orgId);
        } catch (Exception e) {
            log.warn("Failed loading project usage breakdown for org {}: {}", orgId, e.getMessage());
            return List.of();
        }
    }

    ActivitySeries loadDailyActivity(String tenantSlug, UUID projectId, Instant start, Instant end) {
        if (jdbcTemplate == null) {
            return new ActivitySeries(0L, 0, List.of());
        }
        Instant effectiveEnd = end.isAfter(Instant.now()) ? Instant.now() : end;
        LocalDate startDay = start.atZone(ZoneOffset.UTC).toLocalDate();
        LocalDate endDay = effectiveEnd.atZone(ZoneOffset.UTC).toLocalDate();
        if (endDay.isBefore(startDay)) {
            endDay = startDay;
        }
        // Cap chart series at 31 days max so UI stays crisp
        if (startDay.plusDays(31).isBefore(endDay)) {
            startDay = endDay.minusDays(30);
        }

        Map<String, long[]> buckets = new LinkedHashMap<>();
        for (LocalDate d = startDay; !d.isAfter(endDay); d = d.plusDays(1)) {
            buckets.put(d.format(ISO_DAY), new long[]{0L, 0L});
        }

        try {
            Timestamp tsStart = Timestamp.from(start);
            Timestamp tsEnd = Timestamp.from(end);
            String dailySql = projectId == null
                    ? """
                      SELECT TO_CHAR(occurred_at AT TIME ZONE 'UTC', 'YYYY-MM-DD') AS day_key,
                             COUNT(*) AS event_cnt,
                             COUNT(DISTINCT actor_id) AS actor_cnt
                      FROM audit_events
                      WHERE tenant_slug = ? AND occurred_at >= ? AND occurred_at <= ?
                      GROUP BY day_key
                      ORDER BY day_key ASC
                      """
                    : """
                      SELECT TO_CHAR(occurred_at AT TIME ZONE 'UTC', 'YYYY-MM-DD') AS day_key,
                             COUNT(*) AS event_cnt,
                             COUNT(DISTINCT actor_id) AS actor_cnt
                      FROM audit_events
                      WHERE tenant_slug = ? AND occurred_at >= ? AND occurred_at <= ?
                        AND metadata ->> 'projectId' = ?
                      GROUP BY day_key
                      ORDER BY day_key ASC
                      """;

            Object[] params = projectId == null
                    ? new Object[]{tenantSlug, tsStart, tsEnd}
                    : new Object[]{tenantSlug, tsStart, tsEnd, projectId.toString()};

            jdbcTemplate.query(dailySql, rs -> {
                String dayKey = rs.getString("day_key");
                long events = rs.getLong("event_cnt");
                long actors = rs.getLong("actor_cnt");
                if (buckets.containsKey(dayKey)) {
                    buckets.put(dayKey, new long[]{events, actors});
                }
            }, params);

            String uniqueSql = projectId == null
                    ? "SELECT COUNT(DISTINCT actor_id) FROM audit_events WHERE tenant_slug = ? AND occurred_at >= ? AND occurred_at <= ?"
                    : "SELECT COUNT(DISTINCT actor_id) FROM audit_events WHERE tenant_slug = ? AND occurred_at >= ? AND occurred_at <= ? AND metadata ->> 'projectId' = ?";
            Integer uniqueActors = jdbcTemplate.queryForObject(uniqueSql, Integer.class, params);

            long totalEvents = 0L;
            List<DailyActivityPoint> points = new ArrayList<>(buckets.size());
            for (Map.Entry<String, long[]> entry : buckets.entrySet()) {
                long ev = entry.getValue()[0];
                int act = (int) entry.getValue()[1];
                totalEvents += ev;
                points.add(new DailyActivityPoint(entry.getKey(), ev, act));
            }
            return new ActivitySeries(totalEvents, uniqueActors != null ? uniqueActors : 0, points);
        } catch (Exception e) {
            log.warn("Failed loading daily audit_events series for tenant '{}': {}", tenantSlug, e.getMessage());
            List<DailyActivityPoint> empty = buckets.keySet().stream().map(d -> new DailyActivityPoint(d, 0L, 0)).toList();
            return new ActivitySeries(0L, 0, empty);
        }
    }

    private int queryInt(String sql, Object... args) {
        if (jdbcTemplate == null) return 0;
        try {
            Integer val = jdbcTemplate.queryForObject(sql, Integer.class, args);
            return val != null ? val : 0;
        } catch (Exception e) {
            return 0;
        }
    }

    List<RoleSeatSummary> loadTeamRoleBreakdown(UUID orgId) {
        if (jdbcTemplate == null) return List.of();
        try {
            return jdbcTemplate.query(
                    """
                    SELECT LOWER(COALESCE(role_name, 'viewer')) AS role_name, COUNT(*) AS cnt
                    FROM organization_members
                    WHERE organization_id = ?
                    GROUP BY LOWER(COALESCE(role_name, 'viewer'))
                    ORDER BY cnt DESC, role_name ASC
                    """,
                    (rs, idx) -> new RoleSeatSummary(rs.getString("role_name"), rs.getInt("cnt")),
                    orgId
            );
        } catch (Exception e) {
            log.debug("Non-fatal: failed reading team role breakdown for org {}: {}", orgId, e.getMessage());
            return List.of();
        }
    }

    List<ActiveBoosterItem> loadActiveBoosters(UUID orgId) {
        if (jdbcTemplate == null) return List.of();
        try {
            return jdbcTemplate.query(
                    """
                    SELECT pp.code, pp.name, pp.quota_delta_json, tps.expires_at
                    FROM tenant_package_subscriptions tps
                    JOIN platform_packages pp ON pp.id = tps.package_id
                    WHERE tps.organization_id = ?
                      AND tps.status = 'ACTIVE'
                      AND pp.category = 'CAPACITY_BOOSTER'
                      AND (tps.expires_at IS NULL OR tps.expires_at > NOW())
                      AND pp.quota_delta_json IS NOT NULL
                      AND pp.quota_delta_json::text NOT IN ('{}', 'null', '')
                    ORDER BY tps.activated_at DESC
                    """,
                    (rs, idx) -> {
                        Timestamp exp = rs.getTimestamp("expires_at");
                        return new ActiveBoosterItem(
                                rs.getString("code"),
                                rs.getString("name"),
                                rs.getString("quota_delta_json"),
                                exp != null ? exp.toInstant() : null
                        );
                    },
                    orgId
            );
        } catch (Exception e) {
            log.debug("Non-fatal: failed reading active boosters for org {}: {}", orgId, e.getMessage());
            return List.of();
        }
    }

    private boolean hasFeatureSafe(UUID orgId, String featureKey) {
        try {
            return packageSubscriptionService.hasActiveFeature(orgId, featureKey);
        } catch (Exception e) {
            return false;
        }
    }

    private static int resolveApiRateLimitRpm(SubscriptionPlan plan, TenantSubscription sub, String tier) {
        if (sub != null && sub.getOverrideApiRateLimitRpm() != null && sub.getOverrideApiRateLimitRpm() > 0) {
            return sub.getOverrideApiRateLimitRpm();
        }
        if (plan != null && plan.getApiRateLimitRpm() != null && plan.getApiRateLimitRpm() > 0) {
            return plan.getApiRateLimitRpm();
        }
        return switch (tier) {
            case "ENTERPRISE" -> 30000;
            case "PRO" -> 8000;
            case "STARTER" -> 2000;
            default -> 500;
        };
    }

    private static UsageMetricCard buildMetric(String key, String sectionId, double used, double limit, double boosterDelta, String unit) {
        double pct = limit > 0 ? Math.min(100.0, Math.round((used / limit) * 1000.0) / 10.0) : 0.0;
        String status = pct >= 100.0 ? "EXCEEDED" : pct >= 85.0 ? "WARNING" : "NORMAL";
        return new UsageMetricCard(key, sectionId, used, limit, boosterDelta, unit, pct, status);
    }

    private static double round3(double v) {
        return Math.round(v * 1000.0) / 1000.0;
    }

    record PeriodWindow(String key, Instant start, Instant end) {}
    record ActivitySeries(long totalEvents, int uniqueActors, List<DailyActivityPoint> points) {}
}
