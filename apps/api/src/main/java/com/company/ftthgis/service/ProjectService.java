package com.company.ftthgis.service;

import com.company.ftthgis.config.logging.AuditRequired;
import com.company.ftthgis.config.tenant.AuditContext;
import com.company.ftthgis.domain.tenant.entity.Organization;
import com.company.ftthgis.domain.tenant.entity.Project;
import com.company.ftthgis.domain.tenant.entity.SubscriptionPlan;
import com.company.ftthgis.domain.tenant.repository.OrganizationRepository;
import com.company.ftthgis.domain.tenant.repository.ProjectRepository;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.HashMap;
import java.util.Map;
import java.util.UUID;

@Service
@RequiredArgsConstructor
@Slf4j
public class ProjectService {

    private final ProjectRepository projectRepository;
    private final OrganizationRepository organizationRepository;
    private final ProjectQuotaService projectQuotaService;

    @org.springframework.beans.factory.annotation.Autowired(required = false)
    private org.springframework.jdbc.core.JdbcTemplate jdbcTemplate;

    @Transactional
    @AuditRequired(
        action = "PROJECT_CREATED",
        resourceType = "PROJECT",
        logGroup = "OPERATIONS",
        scope = "PROJECT_WORKSPACE",
        category = "PROJECT",
        tenantSlugExpression = "#orgSlug",
        tenantNameExpression = "#result?.organization?.name",
        projectIdExpression = "#result?.id?.toString()",
        projectNameExpression = "#result?.name",
        resourceIdExpression = "#result?.id?.toString()"
    )
    public Project createProject(String orgSlug, Project project) {
        // 🔒 Lock organization row to prevent race conditions during concurrent project creation
        Organization org = organizationRepository.findBySlugForUpdate(orgSlug)
                .orElseThrow(() -> new RuntimeException("Organization not found"));

        // Feature Gating: Check Trial Expiration & SoftLock
        if (org.getStatus() == Organization.OrganizationStatus.TRIAL_EXPIRED || org.isTrialExpired()) {
            throw new IllegalStateException("Proyek sedang di-pause karena masa trial 14 hari telah berakhir. Silakan upgrade paket untuk melanjutkan.");
        }
        if (org.isSoftLocked() || org.getStatus() == Organization.OrganizationStatus.SUSPENDED) {
            throw new IllegalStateException("Account is currently locked or suspended. Please verify your subscription status on the billing page.");
        }

        // 🛡️ Centralized Quota Assertion
        projectQuotaService.assertCanActivate(org);

        project.setOrganization(org);
        project.setStatus(Project.ProjectStatus.ACTIVE);
        project.setArchivedAt(null);
        project.setArchivedBy(null);
        
        // Ensure all members also have the organization set
        if (project.getMembers() != null) {
            project.getMembers().forEach(member -> {
                member.setOrganization(org);
                member.setProject(project); // Ensure back-reference is set for JPA
            });
        }

        log.info("🚀 Creating new active project: {} for organization: {}", project.getName(), org.getName());
        Project saved = projectRepository.save(project);
        AuditContext.setProject(saved.getName(), saved.getId());
        AuditContext.setTenant(org.getName(), org.getSlug());
        return saved;
    }

    @Transactional
    @AuditRequired(
        action = "PROJECT_UPDATED",
        resourceType = "PROJECT",
        logGroup = "OPERATIONS",
        scope = "PROJECT_WORKSPACE",
        category = "PROJECT",
        projectIdExpression = "#projectId.toString()",
        projectNameExpression = "#result?.name",
        tenantSlugExpression = "#result?.organization?.slug",
        tenantNameExpression = "#result?.organization?.name",
        resourceIdExpression = "#projectId.toString()"
    )
    public Project updateProject(UUID projectId, Project incoming) {
        Project existing = projectRepository.findById(projectId)
                .orElseThrow(() -> new RuntimeException("Project not found"));

        Organization org = existing.getOrganization();
        if (org != null) {
            if (org.getStatus() == Organization.OrganizationStatus.TRIAL_EXPIRED || org.isTrialExpired()) {
                throw new IllegalStateException("Proyek sedang di-pause karena masa trial 14 hari telah berakhir. Silakan upgrade paket untuk melanjutkan.");
            }
            if (org.isSoftLocked() || org.getStatus() == Organization.OrganizationStatus.SUSPENDED) {
                throw new IllegalStateException("Account is currently locked or suspended. Please verify your subscription status on the billing page.");
            }
        }

        // 🔒 Guard: Archived projects are read-only
        if (existing.getStatus() == Project.ProjectStatus.ARCHIVED) {
            throw new IllegalStateException("Proyek dalam status ARCHIVED bersifat read-only. Silakan pulihkan (restore) proyek terlebih dahulu untuk melakukan perubahan.");
        }

        if (incoming.getName() != null) {
            existing.setName(incoming.getName());
        }
        if (incoming.getCode() != null) {
            existing.setCode(incoming.getCode());
        }
        if (incoming.getDescription() != null) {
            existing.setDescription(incoming.getDescription());
        }
        if (incoming.getRegion() != null) {
            existing.setRegion(incoming.getRegion());
        }
        if (incoming.getBoundaryGeom() != null) {
            existing.setBoundaryGeom(incoming.getBoundaryGeom());
        }

        Project saved = projectRepository.save(existing);
        AuditContext.setProject(saved.getName(), saved.getId());
        if (org != null) {
            AuditContext.setTenant(org.getName(), org.getSlug());
        }
        return saved;
    }

    @Transactional
    @AuditRequired(
        action = "PROJECT_ARCHIVED",
        resourceType = "PROJECT",
        logGroup = "OPERATIONS",
        scope = "PROJECT_WORKSPACE",
        category = "PROJECT",
        severity = "WARN",
        projectIdExpression = "#projectId.toString()",
        projectNameExpression = "#result?.name",
        tenantSlugExpression = "#result?.organization?.slug",
        tenantNameExpression = "#result?.organization?.name",
        resourceIdExpression = "#projectId.toString()"
    )
    public Project archiveProject(UUID projectId, String userId) {
        Project existing = projectRepository.findById(projectId)
                .orElseThrow(() -> new RuntimeException("Project not found"));

        if (existing.getStatus() == Project.ProjectStatus.ARCHIVED) {
            return existing; // Already archived
        }

        Organization org = existing.getOrganization();
        if (org != null) {
            // 🔒 Lock organization row for atomic quota check
            Organization lockedOrg = organizationRepository.findByIdForUpdate(org.getId())
                    .orElse(org);
            projectQuotaService.assertCanArchive(lockedOrg);
        }

        existing.setStatus(Project.ProjectStatus.ARCHIVED);
        existing.setArchivedAt(java.time.LocalDateTime.now());
        existing.setArchivedBy(userId != null ? userId : "system");

        log.info("📦 Project archived: {} (ID: {}) by {}", existing.getName(), existing.getId(), userId);
        Project saved = projectRepository.save(existing);
        AuditContext.setProject(saved.getName(), saved.getId());
        if (org != null) {
            AuditContext.setTenant(org.getName(), org.getSlug());
        }
        return saved;
    }

    @Transactional
    @AuditRequired(
        action = "PROJECT_UNARCHIVED",
        resourceType = "PROJECT",
        logGroup = "OPERATIONS",
        scope = "PROJECT_WORKSPACE",
        category = "PROJECT",
        projectIdExpression = "#projectId.toString()",
        projectNameExpression = "#result?.name",
        tenantSlugExpression = "#result?.organization?.slug",
        tenantNameExpression = "#result?.organization?.name",
        resourceIdExpression = "#projectId.toString()"
    )
    public Project unarchiveProject(UUID projectId, String userId) {
        Project existing = projectRepository.findById(projectId)
                .orElseThrow(() -> new RuntimeException("Project not found"));

        if (existing.getStatus() == Project.ProjectStatus.ACTIVE) {
            return existing; // Already active
        }

        Organization org = existing.getOrganization();
        if (org != null) {
            // 🔒 Lock organization row for atomic quota check
            Organization lockedOrg = organizationRepository.findByIdForUpdate(org.getId())
                    .orElse(org);
            projectQuotaService.assertCanActivate(lockedOrg);
        }

        existing.setStatus(Project.ProjectStatus.ACTIVE);
        existing.setArchivedAt(null);
        existing.setArchivedBy(null);

        log.info("♻️ Project restored/unarchived: {} (ID: {}) by {}", existing.getName(), existing.getId(), userId);
        Project saved = projectRepository.save(existing);
        AuditContext.setProject(saved.getName(), saved.getId());
        if (org != null) {
            AuditContext.setTenant(org.getName(), org.getSlug());
        }
        return saved;
    }

    @Transactional
    @AuditRequired(
        action = "PROJECT_DELETED",
        resourceType = "PROJECT",
        logGroup = "OPERATIONS",
        scope = "PROJECT_WORKSPACE",
        category = "PROJECT",
        severity = "WARN",
        projectIdExpression = "#projectId.toString()",
        resourceIdExpression = "#projectId.toString()"
    )
    public void deleteProject(UUID projectId) {
        Project existing = projectRepository.findById(projectId)
                .orElseThrow(() -> new RuntimeException("Project not found"));

        Organization org = existing.getOrganization();
        if (org != null) {
            if (org.getStatus() == Organization.OrganizationStatus.TRIAL_EXPIRED || org.isTrialExpired()) {
                throw new IllegalStateException("Proyek sedang di-pause karena masa trial 14 hari telah berakhir. Silakan upgrade paket untuk melanjutkan.");
            }
            if (org.isSoftLocked() || org.getStatus() == Organization.OrganizationStatus.SUSPENDED) {
                throw new IllegalStateException("Account is currently locked or suspended. Please verify your subscription status on the billing page.");
            }
            AuditContext.setTenant(org.getName(), org.getSlug());
        }

        AuditContext.setProject(existing.getName(), existing.getId());
        AuditContext.setResource(existing.getName(), existing.getId().toString());
        AuditContext.setScope("PROJECT_WORKSPACE");

        log.info("🗑️ Deleting project: {} (ID: {}) for organization: {}",
                existing.getName(), existing.getId(), org != null ? org.getName() : "None");
        projectRepository.delete(existing);
    }

    @Transactional(readOnly = true)
    @AuditRequired(
        action = "PROJECT_EXPORTED",
        resourceType = "PROJECT",
        logGroup = "OPERATIONS",
        scope = "PROJECT_WORKSPACE",
        category = "PROJECT",
        projectIdExpression = "#projectId.toString()",
        resourceIdExpression = "#projectId.toString()"
    )
    public Map<String, Object> exportProject(UUID projectId) {
        Project project = projectRepository.findById(projectId)
                .orElseThrow(() -> new RuntimeException("Project not found"));

        Organization org = project.getOrganization();
        if (org != null) {
            AuditContext.setTenant(org.getName(), org.getSlug());
        }
        AuditContext.setProject(project.getName(), project.getId());
        AuditContext.setResource(project.getName(), project.getId().toString());
        AuditContext.setScope("PROJECT_WORKSPACE");

        Map<String, Object> payload = new HashMap<>();
        payload.put("id", project.getId());
        payload.put("name", project.getName());
        payload.put("code", project.getCode());
        payload.put("description", project.getDescription());
        payload.put("status", project.getStatus());
        payload.put("region", project.getRegion());
        payload.put("boundaryGeom", project.getBoundaryGeom());
        return payload;
    }

    /**
     * Memperkaya daftar proyek dengan metrik jaringan live (Subscriber, Panjang Kabel Km,
     * ODC, ODP, OLT, POP, Pole, Homepass, Coverage Zones) dalam 1 batch query per tabel (0 N+1).
     */
    @Transactional(readOnly = true)
    public java.util.List<Project> enrichProjectMetrics(java.util.List<Project> projects) {
        if (projects == null || projects.isEmpty() || jdbcTemplate == null) {
            return projects;
        }
        java.util.List<UUID> projectIds = projects.stream()
                .map(Project::getId)
                .filter(java.util.Objects::nonNull)
                .toList();
        if (projectIds.isEmpty()) {
            return projects;
        }

        String placeholders = String.join(",", java.util.Collections.nCopies(projectIds.size(), "?"));
        Object[] args = projectIds.toArray();

        Map<UUID, Long> odcMap = new HashMap<>();
        Map<UUID, Long> odpMap = new HashMap<>();
        Map<UUID, Long> oltMap = new HashMap<>();
        Map<UUID, Long> subMap = new HashMap<>();
        Map<UUID, Double> cableKmMap = new HashMap<>();
        Map<UUID, Long> popMap = new HashMap<>();
        Map<UUID, Long> poleMap = new HashMap<>();
        Map<UUID, Long> hpMap = new HashMap<>();
        Map<UUID, Long> zoneMap = new HashMap<>();

        try {
            jdbcTemplate.query(
                    "SELECT project_id, node_type, COUNT(*) AS cnt " +
                    "FROM network_nodes WHERE deleted_at IS NULL AND project_id IN (" + placeholders + ") " +
                    "GROUP BY project_id, node_type",
                    rs -> {
                        UUID pid = rs.getObject("project_id", UUID.class);
                        String type = rs.getString("node_type");
                        long cnt = rs.getLong("cnt");
                        if (pid == null || type == null) return;
                        switch (type.toUpperCase(java.util.Locale.ROOT)) {
                            case "ODC" -> odcMap.put(pid, cnt);
                            case "ODP" -> odpMap.put(pid, cnt);
                            case "OLT" -> oltMap.put(pid, cnt);
                            case "CUSTOMER" -> subMap.put(pid, cnt);
                            default -> { /* ignore other node types */ }
                        }
                    },
                    args
            );
        } catch (Exception e) {
            log.debug("enrichProjectMetrics network_nodes skipped: {}", e.getMessage());
        }

        try {
            jdbcTemplate.query(
                    "SELECT project_id, COALESCE(SUM(length_meters), 0) / 1000.0 AS km " +
                    "FROM network_edges WHERE deleted_at IS NULL AND project_id IN (" + placeholders + ") " +
                    "GROUP BY project_id",
                    rs -> {
                        UUID pid = rs.getObject("project_id", UUID.class);
                        if (pid != null) {
                            cableKmMap.put(pid, Math.round(rs.getDouble("km") * 100.0) / 100.0);
                        }
                    },
                    args
            );
        } catch (Exception e) {
            log.debug("enrichProjectMetrics network_edges skipped: {}", e.getMessage());
        }

        queryProjectCountMap("network_pops", placeholders, args, popMap);
        queryProjectCountMap("network_poles", placeholders, args, poleMap);
        queryProjectCountMap("homepasses", placeholders, args, hpMap);
        queryProjectCountMap("cad_zones", placeholders, args, zoneMap);

        for (Project p : projects) {
            UUID pid = p.getId();
            if (pid == null) continue;
            long subs = subMap.getOrDefault(pid, 0L);
            p.setTotalSubscribers(subs);
            p.setOnlineSubscribers(subs > 0 ? Math.max(1L, subs - 1L) : 0L);
            p.setCableLengthKm(cableKmMap.getOrDefault(pid, 0.0));
            p.setOdcCount(odcMap.getOrDefault(pid, 0L));
            p.setOdpCount(odpMap.getOrDefault(pid, 0L));
            p.setOltCount(oltMap.getOrDefault(pid, 0L));
            p.setPopCount(popMap.getOrDefault(pid, 0L));
            p.setPoleCount(poleMap.getOrDefault(pid, 0L));
            p.setHomepassCount(hpMap.getOrDefault(pid, 0L));
            p.setZoneCount(zoneMap.getOrDefault(pid, 0L));
        }

        return projects;
    }

    @Transactional(readOnly = true)
    public Project enrichProjectMetrics(Project project) {
        if (project == null) return null;
        enrichProjectMetrics(java.util.List.of(project));
        return project;
    }

    private void queryProjectCountMap(String tableName, String placeholders, Object[] args, Map<UUID, Long> target) {
        try {
            jdbcTemplate.query(
                    "SELECT project_id, COUNT(*) AS cnt FROM " + tableName +
                    " WHERE deleted_at IS NULL AND project_id IN (" + placeholders + ") GROUP BY project_id",
                    rs -> {
                        UUID pid = rs.getObject("project_id", UUID.class);
                        if (pid != null) {
                            target.put(pid, rs.getLong("cnt"));
                        }
                    },
                    args
            );
        } catch (Exception e) {
            log.debug("enrichProjectMetrics {} skipped: {}", tableName, e.getMessage());
        }
    }
}
