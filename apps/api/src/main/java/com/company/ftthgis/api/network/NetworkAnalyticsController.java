package com.company.ftthgis.api.network;

import com.company.ftthgis.api.network.dto.NetworkStatsDto;
import com.company.ftthgis.domain.network.repository.ODCRepository;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.http.ResponseEntity;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;
import java.util.stream.Collectors;

@RestController
@RequestMapping("/api/v1/network/analytics")
@RequiredArgsConstructor
@Slf4j
@PreAuthorize("hasAuthority('network.view')")
public class NetworkAnalyticsController {

        private final ODCRepository odcRepository;
        private final JdbcTemplate jdbcTemplate;

        @org.springframework.beans.factory.annotation.Autowired(required = false)
        private com.company.ftthgis.config.security.SpatialSecurityEvaluator spatialSecurityEvaluator;

        @GetMapping("/stats")
        public ResponseEntity<NetworkStatsDto> getStats(
                        @org.springframework.web.bind.annotation.RequestParam(required = false) java.util.UUID projectId) {
                log.info("Requesting real-time network statistics...");

                try {
                        String tenantId = com.company.ftthgis.config.tenant.TenantContext.getTenantId();
                        java.util.UUID orgId = com.company.ftthgis.config.tenant.OrganizationContext.getOrganizationId();
                        boolean isPlatformAdmin = spatialSecurityEvaluator != null && spatialSecurityEvaluator.isCurrentUserPlatformAdmin();

                        java.util.UUID effectiveProjectId = projectId;
                        if (effectiveProjectId == null && tenantId != null && !tenantId.isBlank()) {
                                try {
                                        effectiveProjectId = java.util.UUID.fromString(tenantId.trim());
                                } catch (IllegalArgumentException ignored) {
                                        effectiveProjectId = null;
                                }
                        }

                        boolean hasProject = effectiveProjectId != null;
                        boolean hasOrg = orgId != null;

                        // Fail-close Multi-Tenant Isolation (CRIT-ISO-01 / BUG-SEC-F4-07):
                        // Non-platform callers MUST have an active organization context, and any requested projectId
                        // MUST pass SpatialSecurityEvaluator (both org ownership and Strict Project Isolation).
                        if (!isPlatformAdmin && !hasOrg) {
                                throw new org.springframework.security.access.AccessDeniedException(
                                                "Active organization context is required for network statistics.");
                        }
                        if (hasProject && !isPlatformAdmin) {
                                if (spatialSecurityEvaluator == null
                                                || !spatialSecurityEvaluator.hasProjectPermission(effectiveProjectId, "network.view")) {
                                        throw new org.springframework.security.access.AccessDeniedException(
                                                        "Not authorized to view network statistics for target project.");
                                }
                        }
                        if (!hasProject && !hasOrg && !isPlatformAdmin) {
                                throw new org.springframework.security.access.AccessDeniedException(
                                                "Tenant or project context is required for network statistics.");
                        }

                        String filterAndStr;
                        Object[] args;
                        if (hasProject && hasOrg) {
                                filterAndStr = " AND project_id = ? AND organization_id = ?";
                                args = new Object[] { effectiveProjectId, orgId };
                        } else if (hasProject) {
                                filterAndStr = " AND project_id = ?";
                                args = new Object[] { effectiveProjectId };
                        } else if (hasOrg) {
                                filterAndStr = " AND organization_id = ?";
                                args = new Object[] { orgId };
                        } else {
                                filterAndStr = "";
                                args = new Object[] {};
                        }

                        final java.util.UUID scopedProjectId = effectiveProjectId;

                        Long odcCountObj = jdbcTemplate.queryForObject("SELECT COUNT(*) FROM network_nodes WHERE deleted_at IS NULL AND node_type = 'ODC'" + filterAndStr, Long.class, args);
                        Long odpCountObj = jdbcTemplate.queryForObject("SELECT COUNT(*) FROM network_nodes WHERE deleted_at IS NULL AND node_type = 'ODP'" + filterAndStr, Long.class, args);
                        Long customerCountObj = jdbcTemplate.queryForObject("SELECT COUNT(*) FROM network_nodes WHERE deleted_at IS NULL AND node_type = 'CUSTOMER'" + filterAndStr, Long.class, args);
                        Long oltCountObj = jdbcTemplate.queryForObject("SELECT COUNT(*) FROM network_nodes WHERE deleted_at IS NULL AND node_type = 'OLT'" + filterAndStr, Long.class, args);

                        long odcCount = odcCountObj != null ? odcCountObj : 0L;
                        long odpCount = odpCountObj != null ? odpCountObj : 0L;
                        long customerCount = customerCountObj != null ? customerCountObj : 0L;
                        long oltCount = oltCountObj != null ? oltCountObj : 0L;

                        // Calculate total cable length in KM from PostGIS
                        Double totalLengthMeters = jdbcTemplate.queryForObject(
                                        "SELECT SUM(length_meters) FROM network_edges WHERE deleted_at IS NULL" + filterAndStr, Double.class,
                                        args);
                        double lengthKm = totalLengthMeters != null ? totalLengthMeters / 1000.0 : 0.0;

                        // 1. Capacity Monitoring (Top 3 ODCs by usage percentage, strictly org+project scoped)
                        List<NetworkStatsDto.CapacityItem> capacities = odcRepository.findAll().stream()
                                        .filter(o -> {
                                                boolean orgMatch = !hasOrg
                                                                || java.util.Objects.equals(orgId, o.getOrganizationIdValue())
                                                                || (o.getProject() != null && o.getProject().getOrganization() != null
                                                                    && java.util.Objects.equals(orgId, o.getProject().getOrganization().getId()));
                                                if (!orgMatch) {
                                                        return false;
                                                }
                                                if (hasProject) {
                                                        return o.getProject() != null && java.util.Objects.equals(scopedProjectId, o.getProject().getId());
                                                }
                                                return hasOrg || isPlatformAdmin;
                                        })
                                        .map(o -> {
                                                int cap = o.getCapacity() != null ? o.getCapacity() : 0;
                                                int used = o.getUsedCapacity() != null ? o.getUsedCapacity() : 0;
                                                double p = cap > 0 ? (double) used / cap * 100.0 : 0.0;
                                                return NetworkStatsDto.CapacityItem.builder()
                                                                .label(o.getCode())
                                                                .percentage(Math.round(p * 10.0) / 10.0)
                                                                .color(p > 75 ? "emerald" : (p > 45 ? "sky" : "slate"))
                                                                .build();
                                        })
                                        .sorted((a, b) -> Double.compare(b.getPercentage(), a.getPercentage()))
                                        .limit(3)
                                        .collect(Collectors.toList());

                        // 2. Active Maintenance Monitoring (Nodes with status non-ACTIVE)
                        String mainQuery = "SELECT n.id, n.node_type, n.status, n.code " +
                                        "FROM network_nodes n " +
                                        "WHERE n.deleted_at IS NULL AND n.status IN ('BROKEN', 'MAINTENANCE', 'UNDER_REPAIR')"
                                        + filterAndStr + " LIMIT 5";

                        List<NetworkStatsDto.MaintenanceItem> maintenances = jdbcTemplate.query(
                                        mainQuery,
                                        (rs, rowNum) -> NetworkStatsDto.MaintenanceItem.builder()
                                                        .id(rs.getString("id"))
                                                        .code(rs.getString("code") != null ? rs.getString("code")
                                                                        : rs.getString("node_type") + "-"
                                                                                        + rs.getString("id"))
                                                        .type(rs.getString("node_type"))
                                                        .description(rs.getString("status").equalsIgnoreCase("BROKEN")
                                                                        ? "Critical Repair"
                                                                        : "Routine Service")
                                                        .severity(rs.getString("status").equalsIgnoreCase("BROKEN")
                                                                        ? "critical"
                                                                        : "warning")
                                                        .build(),
                                        args);

                        NetworkStatsDto stats = NetworkStatsDto.builder()
                                        .totalOlt(oltCount)
                                        .totalOdc(odcCount)
                                        .totalOdp(odpCount)
                                        .totalNodes(odcCount + odpCount + customerCount + oltCount)
                                        .totalCableLengthKm(lengthKm)
                                        .totalUsers(customerCount) // Showing customers as users for network stats
                                        .growthPercentage(0.0) 
                                        .activeMaintenanceCount(maintenances.size())
                                        .topCapacities(capacities)
                                        .activeMaintenances(maintenances)
                                        .build();

                        return ResponseEntity.ok(stats);
                } catch (Exception e) {
                        log.error("Failed to generate network analytics stats", e);
                        throw e;
                }
        }
}
