package com.company.ftthgis.domain.analytics.service;

import com.company.ftthgis.domain.analytics.dto.DashboardStatsDTO;
import com.company.ftthgis.domain.analytics.dto.IssueDetailDTO;
import com.company.ftthgis.domain.analytics.dto.SnapshotDTO;
import com.company.ftthgis.domain.analytics.entity.DashboardSnapshot;
import com.company.ftthgis.domain.analytics.repository.AnalyticsRepository;
import com.company.ftthgis.domain.analytics.repository.DashboardSnapshotRepository;
import com.company.ftthgis.domain.network.repository.CustomerRepository;
import com.company.ftthgis.domain.user.repository.UserRepository;
import com.company.ftthgis.domain.tenant.repository.ProjectRepository;
import com.company.ftthgis.domain.tenant.entity.Project;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.LocalDateTime;
import java.util.List;
import java.util.stream.Collectors;
import java.util.UUID;

@Service
@RequiredArgsConstructor
@Slf4j
public class AnalyticsService {

    private final AnalyticsRepository analyticsRepository;
    private final UserRepository userRepository;
    private final CustomerRepository customerRepository;
    private final DashboardSnapshotRepository snapshotRepository;
    private final ProjectRepository projectRepository;

    @org.springframework.cache.annotation.Cacheable(value = "dashboard_stats", key = "#projectId ?: 'global'")
    public DashboardStatsDTO getDashboardStats(UUID projectId) {
        if (projectId == null) {
            return getGlobalDashboardStats();
        }

        Long totalNodesRaw = analyticsRepository.countTotalNodes(projectId);
        long totalNodes = totalNodesRaw != null ? totalNodesRaw : 0L;
        
        Long activeNodesRaw = analyticsRepository.countActiveNodes(projectId);
        long activeNodes = activeNodesRaw != null ? activeNodesRaw : 0L;
        
        Long downNodesRaw = analyticsRepository.countDownNodes(projectId);
        long downNodes = downNodesRaw != null ? downNodesRaw : 0L;
        Double totalLengthKmRaw = analyticsRepository.calculateTotalNetworkLengthKm(projectId);
        double totalLengthKm = totalLengthKmRaw != null ? totalLengthKmRaw : 0.0;
        
        // Use repo method for project-specific customer count
        long totalCustomers = customerRepository.countByProjectId(projectId);
        // Scope user count strictly to the project's owning organization (BUG-SEC-F4-07)
        long totalUsers = projectRepository.findById(projectId)
                .map(p -> p.getOrganization() != null ? userRepository.countByOrganizationId(p.getOrganization().getId()) : 0L)
                .orElse(0L);

        double uptime = totalNodes > 0 ? ((double) activeNodes / totalNodes) * 100 : 100.0;

        log.info(
                "[Analytics] Project Dashboard Stats Generated for {}: totalNodes={}, activeNodes={}, downNodes={}, uptime={}",
                projectId, totalNodes, activeNodes, downNodes, uptime);

        // Using raw object array mapping because NetworkNode is an abstract class 
        // and cannot be directly instantiated from a native query result set.
        List<Object[]> rawIssues = analyticsRepository.findTop10ProblematicNodes(projectId);
        
        return DashboardStatsDTO.builder()
                .totalNodes(totalNodes)
                .activeNodes(activeNodes)
                .totalUsers(totalUsers)
                .totalNetworkLengthKm(Math.round(totalLengthKm * 100.0) / 100.0)
                .activeAlerts(downNodes)
                .networkUptime(Math.round(uptime * 100.0) / 100.0)
                .customerReach(totalCustomers)
                .maintenanceProgress(85.0)
                .issues(rawIssues.stream()
                        .map(row -> IssueDetailDTO.builder()
                                .code((String) row[0]) // index 0: code
                                .type((String) row[1]) // index 1: node_type
                                .status((String) row[2]) // index 2: status
                                .lastNote((String) row[3]) // index 3: last_note
                                .lng(0.0) 
                                .lat(0.0)
                                .build())
                        .collect(Collectors.toList()))
                .build();
    }

    private DashboardStatsDTO getGlobalDashboardStats() {
        // Fallback or Admin view
        return DashboardStatsDTO.builder()
                .totalNodes(0)
                .activeNodes(0)
                .build();
    }

    // ─── Snapshot History ─────────────────────────────────────────────────

    /**
     * Records a snapshot of the current dashboard metrics every 5 minutes.
     */
    @Scheduled(fixedRate = 300_000) // every 5 minutes
    @Transactional
    @org.springframework.cache.annotation.CacheEvict(value = "dashboard_stats", allEntries = true)
    public void recordSnapshot() {
        List<Project> projects = projectRepository.findAll();
        LocalDateTime now = LocalDateTime.now();

        for (Project project : projects) {
            UUID projectId = project.getId();
            try {
                Long totalNodesRaw = analyticsRepository.countTotalNodes(projectId);
                long totalNodes = totalNodesRaw != null ? totalNodesRaw : 0L;
                
                Long activeNodesRaw = analyticsRepository.countActiveNodes(projectId);
                long activeNodes = activeNodesRaw != null ? activeNodesRaw : 0L;
                
                Long downNodesRaw = analyticsRepository.countDownNodes(projectId);
                long downNodes = downNodesRaw != null ? downNodesRaw : 0L;
                Double totalLengthKmRaw = analyticsRepository.calculateTotalNetworkLengthKm(projectId);
                double totalLengthKm = totalLengthKmRaw != null ? totalLengthKmRaw : 0.0;
                long totalCustomers = customerRepository.countByProjectId(projectId);

                double uptime = totalNodes > 0 ? ((double) activeNodes / totalNodes) * 100 : 100.0;

                DashboardSnapshot snapshot = DashboardSnapshot.builder()
                        .projectId(projectId)
                        .recordedAt(now)
                        .totalNodes(totalNodes)
                        .activeNodes(activeNodes)
                        .downNodes(downNodes)
                        .networkUptime(Math.round(uptime * 100.0) / 100.0)
                        .customerReach(totalCustomers)
                        .totalNetworkLengthKm(Math.round(totalLengthKm * 100.0) / 100.0)
                        .build();

                snapshotRepository.save(snapshot);
            } catch (Exception e) {
                log.error("[Analytics] Failed to record snapshot for project {}: {}", projectId, e.getMessage());
            }
        }
        log.debug("[Analytics] Dashboard snapshots recorded for {} projects at {}", projects.size(), now);
    }

    /**
     * Cleanup snapshots older than 90 days, runs daily at 2 AM.
     */
    @Scheduled(cron = "0 0 2 * * ?")
    @Transactional
    public void cleanupOldSnapshots() {
        LocalDateTime cutoff = LocalDateTime.now().minusDays(90);
        long deleted = snapshotRepository.deleteByRecordedAtBefore(cutoff);
        if (deleted > 0) {
            log.info("[Analytics] Deleted {} old snapshots before {}", deleted, cutoff);
        }
    }

    /**
     * Retrieves snapshots within a date range for the frontend history chart.
     */
    public List<SnapshotDTO> getSnapshotHistory(LocalDateTime from, LocalDateTime to, UUID projectId) {
        if (projectId == null) {
            return List.of();
        }
        List<DashboardSnapshot> snapshots = snapshotRepository.findByRecordedAtBetweenAndProjectIdOrderByRecordedAtAsc(from, to, projectId);

        return snapshots.stream()
                .map(s -> SnapshotDTO.builder()
                        .recordedAt(s.getRecordedAt())
                        .totalNodes(s.getTotalNodes())
                        .activeNodes(s.getActiveNodes())
                        .downNodes(s.getDownNodes())
                        .networkUptime(s.getNetworkUptime())
                        .build())
                .collect(Collectors.toList());
    }
}
