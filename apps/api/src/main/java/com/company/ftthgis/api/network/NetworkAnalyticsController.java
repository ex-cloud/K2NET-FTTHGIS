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
        public ResponseEntity<NetworkStatsDto> getStats() {
                log.info("Requesting real-time network statistics...");

                try {
                        String tenantId = com.company.ftthgis.config.tenant.TenantContext.getTenantId();
                        java.util.UUID orgId = com.company.ftthgis.config.tenant.OrganizationContext.getOrganizationId();
                        boolean isPlatformAdmin = spatialSecurityEvaluator != null && spatialSecurityEvaluator.isCurrentUserPlatformAdmin();

                        boolean hasProject = tenantId != null && !tenantId.isEmpty();
                        boolean hasOrg = orgId != null;

                        // Fail-close Multi-Tenant Isolation (BUG-SEC-F4-07): non-platform caller without project/org context cannot query global metrics
                        if (!hasProject && !hasOrg && !isPlatformAdmin) {
                                throw new org.springframework.security.access.AccessDeniedException("Tenant or project context is required for network statistics.");
                        }

                        String filterWhereStr;
                        String filterAndStr;
                        Object[] args;
                        if (hasProject) {
                                filterWhereStr = " WHERE project_id = ?";
                                filterAndStr = " AND project_id = ?";
                                args = new Object[] { java.util.UUID.fromString(tenantId) };
                        } else if (hasOrg) {
                                filterWhereStr = " WHERE organization_id = ?";
                                filterAndStr = " AND organization_id = ?";
                                args = new Object[] { orgId };
                        } else {
                                filterWhereStr = "";
                                filterAndStr = "";
                                args = new Object[] {};
                        }

                        Long odcCountObj = jdbcTemplate.queryForObject("SELECT COUNT(*) FROM network_nodes WHERE node_type = 'ODC'" + filterAndStr, Long.class, args);
                        Long odpCountObj = jdbcTemplate.queryForObject("SELECT COUNT(*) FROM network_nodes WHERE node_type = 'ODP'" + filterAndStr, Long.class, args);
                        Long customerCountObj = jdbcTemplate.queryForObject("SELECT COUNT(*) FROM network_nodes WHERE node_type = 'CUSTOMER'" + filterAndStr, Long.class, args);
                        Long oltCountObj = jdbcTemplate.queryForObject("SELECT COUNT(*) FROM network_nodes WHERE node_type = 'OLT'" + filterAndStr, Long.class, args);

                        long odcCount = odcCountObj != null ? odcCountObj : 0L;
                        long odpCount = odpCountObj != null ? odpCountObj : 0L;
                        long customerCount = customerCountObj != null ? customerCountObj : 0L;
                        long oltCount = oltCountObj != null ? oltCountObj : 0L;

                        // Calculate total cable length in KM from PostGIS
                        Double totalLengthMeters = jdbcTemplate.queryForObject(
                                        "SELECT SUM(length_meters) FROM network_edges" + filterWhereStr, Double.class,
                                        args);
                        double lengthKm = totalLengthMeters != null ? totalLengthMeters / 1000.0 : 0.0;

                        // 1. Capacity Monitoring (Top 3 ODCs by usage percentage, strictly tenant-scoped)
                        List<NetworkStatsDto.CapacityItem> capacities = odcRepository.findAll().stream()
                                        .filter(o -> {
                                                if (hasProject) {
                                                        return o.getProject() != null && java.util.Objects.equals(tenantId, o.getProject().getId().toString());
                                                }
                                                if (hasOrg) {
                                                        return java.util.Objects.equals(orgId, o.getOrganizationIdValue())
                                                                || (o.getProject() != null && o.getProject().getOrganization() != null
                                                                    && java.util.Objects.equals(orgId, o.getProject().getOrganization().getId()));
                                                }
                                                return isPlatformAdmin;
                                        })
                                        .map(o -> {
                                                double p = o.getCapacity() > 0
                                                                ? (double) o.getUsedCapacity() / o.getCapacity() * 100
                                                                : 0;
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
                                        "WHERE n.status IN ('BROKEN', 'MAINTENANCE', 'UNDER_REPAIR')"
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
