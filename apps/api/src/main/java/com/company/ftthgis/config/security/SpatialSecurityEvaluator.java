package com.company.ftthgis.config.security;

import com.company.ftthgis.domain.network.entity.FiberCable;
import com.company.ftthgis.domain.network.entity.NetworkNode;
import com.company.ftthgis.domain.network.repository.FiberCableRepository;
import com.company.ftthgis.domain.network.repository.NetworkNodeRepository;
import com.company.ftthgis.domain.task.repository.TaskRepository;
import com.company.ftthgis.domain.tenant.entity.ProjectMember;
import com.company.ftthgis.domain.tenant.repository.ProjectMemberRepository;
import com.company.ftthgis.domain.user.entity.User;
import com.company.ftthgis.domain.user.repository.UserRepository;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.stereotype.Component;

import java.util.Optional;
import java.util.UUID;

/**
 * Lapis 3: ABAC Spatial & Row-Level Authorization Evaluator (Pola A Mandiri).
 *
 * <p>Mengevaluasi izin mutasi resource spasial dan jaringan secara terpadu (Base Role OR Project Role)
 * tanpa bergantung pada header client {@code X-Project-ID}.
 */
@Component("spatialSecurityEvaluator")
@RequiredArgsConstructor
@Slf4j
public class SpatialSecurityEvaluator {

    private final ProjectMemberRepository projectMemberRepository;
    private final NetworkNodeRepository networkNodeRepository;
    private final FiberCableRepository fiberCableRepository;
    private final TaskRepository taskRepository;
    private final TenantSecurity tenantSecurity;
    private final com.company.ftthgis.domain.tenant.repository.ProjectRepository projectRepository;
    private final PlatformRealmValidator platformRealmValidator;

    @org.springframework.beans.factory.annotation.Autowired(required = false)
    private com.company.ftthgis.domain.network.repository.NetworkPopRepository networkPopRepository;

    @org.springframework.beans.factory.annotation.Autowired(required = false)
    private com.company.ftthgis.domain.network.repository.NetworkPoleRepository networkPoleRepository;

    @org.springframework.beans.factory.annotation.Autowired(required = false)
    private com.company.ftthgis.domain.network.repository.UtilityPolePermitRepository utilityPolePermitRepository;

    @org.springframework.beans.factory.annotation.Autowired(required = false)
    private com.company.ftthgis.domain.network.repository.JointClosureRepository jointClosureRepository;

    @org.springframework.beans.factory.annotation.Autowired(required = false)
    private com.company.ftthgis.domain.network.repository.OtdrFaultTraceRepository otdrFaultTraceRepository;

    @org.springframework.beans.factory.annotation.Autowired(required = false)
    private com.company.ftthgis.domain.network.repository.HomepassRepository homepassRepository;

    @org.springframework.beans.factory.annotation.Autowired(required = false)
    private com.company.ftthgis.domain.tenant.repository.OrganizationConfigRepository organizationConfigRepository;

    /**
     * Evaluasi otorisasi tingkat proyek secara mandiri (Pola A).
     *
     * @param projectId ID proyek target
     * @param permissionCode Kode permission (misal: 'network.manage', 'projects.edit')
     * @return true jika diizinkan, false jika ditolak
     */
    public boolean hasProjectPermission(UUID projectId, String permissionCode) {
        if (projectId == null || permissionCode == null || permissionCode.isBlank()) {
            return false;
        }

        // 🔒 Guard: If the action is a mutation/edit and the project is ARCHIVED, reject write access
        boolean isReadAction = permissionCode.endsWith(".view") || permissionCode.endsWith(".export");
        if (!isReadAction) {
            Optional<com.company.ftthgis.domain.tenant.entity.Project> projOpt = projectRepository.findById(projectId);
            if (projOpt.isPresent() && projOpt.get().getStatus() == com.company.ftthgis.domain.tenant.entity.Project.ProjectStatus.ARCHIVED) {
                log.warn("🛡️ Write permission [{}] rejected: Project {} is ARCHIVED (read-only)", permissionCode, projectId);
                return false;
            }
        }

        Authentication auth = SecurityContextHolder.getContext().getAuthentication();
        if (auth == null) {
            return false;
        }

        // Lapis 1: VIP Bypass for Platform Super Admin
        if (isPlatformSuperAdmin(auth)) {
            return true;
        }

        // Lapis 2: All-Projects Tier within caller's own tenant organization
        boolean hasAllProjects = auth.getAuthorities().stream()
                .anyMatch(a -> a.getAuthority().equalsIgnoreCase("network.manage.all-projects"));
        if (hasAllProjects) {
            return tenantSecurity.canAccessProject(projectId);
        }

        // Lapis 3: Base Role Evaluation (staf internal dengan permission global dan akses ke tenant org)
        // Jika Strict Project Assignment Mode aktif pada organisasi, non-admin wajib terdaftar di project_members!
        boolean hasBaseAuthority = auth.getAuthorities().stream()
                .anyMatch(a -> a.getAuthority().equalsIgnoreCase(permissionCode));
        if (hasBaseAuthority && tenantSecurity.canAccessProject(projectId)) {
            if (!isStrictProjectIsolationEnabled(projectId)) {
                return true;
            }
            UUID strictUserId = extractUserId(auth);
            if (strictUserId != null && projectMemberRepository.existsByUserIdAndProjectId(strictUserId, projectId)) {
                return true;
            }
            log.warn("🛡️ Strict Project Isolation rejected user {} for project {} [{}]: not assigned in project_members",
                    strictUserId, projectId, permissionCode);
            return false;
        }

        // Lapis 4: Project-Scoped Role (kasus vendor/kontraktor luar — TENT-10 atau teknisi dengan project role)
        UUID userId = extractUserId(auth);
        if (userId != null) {
            Optional<ProjectMember> pmOpt = projectMemberRepository.findByUserIdAndProjectId(userId, projectId);
            if (pmOpt.isPresent()) {
                ProjectMember pm = pmOpt.get();
                if (pm.getRole() != null && pm.getRole().getPermissions() != null) {
                    boolean hasPerm = pm.getRole().getPermissions().stream()
                            .anyMatch(p -> p.getCode().equalsIgnoreCase(permissionCode));
                    if (hasPerm) {
                        return tenantSecurity.canAccessProject(projectId);
                    }
                }
            }
        }

        return false;
    }

    /**
     * Evaluasi otorisasi mutasi situs POP / Shelter fisik (NetworkPop).
     */
    public boolean canAccessPop(UUID popId, String permissionCode) {
        if (popId == null || permissionCode == null || permissionCode.isBlank() || networkPopRepository == null) {
            return false;
        }
        Optional<com.company.ftthgis.domain.network.entity.NetworkPop> popOpt = networkPopRepository.findById(popId);
        if (popOpt.isEmpty()) {
            return false;
        }
        com.company.ftthgis.domain.network.entity.NetworkPop pop = popOpt.get();
        if (pop.getProject() == null) {
            return isPlatformSuperAdmin(SecurityContextHolder.getContext().getAuthentication());
        }
        return hasProjectPermission(pop.getProject().getId(), permissionCode);
    }

    public boolean canAccessPole(UUID poleId, String permissionCode) {
        if (poleId == null || permissionCode == null || permissionCode.isBlank() || networkPoleRepository == null) {
            return false;
        }
        return networkPoleRepository.findById(poleId)
                .map(p -> p.getProject() != null
                        ? hasProjectPermission(p.getProject().getId(), permissionCode)
                        : isPlatformSuperAdmin(SecurityContextHolder.getContext().getAuthentication()))
                .orElse(false);
    }

    public boolean canAccessPermit(UUID permitId, String permissionCode) {
        if (permitId == null || permissionCode == null || permissionCode.isBlank() || utilityPolePermitRepository == null) {
            return false;
        }
        return utilityPolePermitRepository.findById(permitId)
                .map(p -> p.getProject() != null
                        ? hasProjectPermission(p.getProject().getId(), permissionCode)
                        : isPlatformSuperAdmin(SecurityContextHolder.getContext().getAuthentication()))
                .orElse(false);
    }

    public boolean canAccessClosure(UUID closureId, String permissionCode) {
        if (closureId == null || permissionCode == null || permissionCode.isBlank() || jointClosureRepository == null) {
            return false;
        }
        return jointClosureRepository.findById(closureId)
                .map(jc -> jc.getProject() != null
                        ? hasProjectPermission(jc.getProject().getId(), permissionCode)
                        : isPlatformSuperAdmin(SecurityContextHolder.getContext().getAuthentication()))
                .orElse(false);
    }

    public boolean canAccessOtdrTrace(UUID traceId, String permissionCode) {
        if (traceId == null || permissionCode == null || permissionCode.isBlank() || otdrFaultTraceRepository == null) {
            return false;
        }
        return otdrFaultTraceRepository.findById(traceId)
                .map(t -> t.getProject() != null
                        ? hasProjectPermission(t.getProject().getId(), permissionCode)
                        : isPlatformSuperAdmin(SecurityContextHolder.getContext().getAuthentication()))
                .orElse(false);
    }

    public boolean canAccessHomepass(UUID homepassId, String permissionCode) {
        if (homepassId == null || permissionCode == null || permissionCode.isBlank() || homepassRepository == null) {
            return false;
        }
        return homepassRepository.findById(homepassId)
                .map(h -> h.getProject() != null
                        ? hasProjectPermission(h.getProject().getId(), permissionCode)
                        : isPlatformSuperAdmin(SecurityContextHolder.getContext().getAuthentication()))
                .orElse(false);
    }

    private boolean isStrictProjectIsolationEnabled(UUID projectId) {
        if (organizationConfigRepository == null || projectRepository == null || projectId == null) {
            return false;
        }
        return projectRepository.findById(projectId)
                .map(com.company.ftthgis.domain.tenant.entity.Project::getOrganization)
                .filter(org -> org != null && org.getId() != null)
                .flatMap(org -> organizationConfigRepository.findByOrganizationIdAndConfigKeyIgnoreCase(
                        org.getId(), com.company.ftthgis.api.tenant.ProjectMemberController.STRICT_ISOLATION_CONFIG_KEY))
                .map(cfg -> cfg.isActive() && "true".equalsIgnoreCase(cfg.getConfigValue()))
                .orElse(false);
    }

    /**
     * Evaluasi otorisasi mutasi node jaringan (OLT, ODC, ODP, Customer).
     */
    public boolean canAccessNode(UUID nodeId, String permissionCode) {
        if (nodeId == null || permissionCode == null || permissionCode.isBlank()) {
            return false;
        }

        Optional<NetworkNode> nodeOpt = networkNodeRepository.findById(nodeId);
        if (nodeOpt.isEmpty()) {
            return false;
        }

        NetworkNode node = nodeOpt.get();
        Authentication auth = SecurityContextHolder.getContext().getAuthentication();

        // Cek JIT Task Assignment: Teknisi darurat yang ditugaskan menangani tiket aset ini (BE-06: org-scoped)
        if (auth != null && node.getCode() != null) {
            String sub = auth.getName();
            if (sub != null) {
                UUID nodeOrgId = node.getOrganization() != null ? node.getOrganization().getId() : null;
                boolean hasActiveTask = nodeOrgId != null
                        ? taskRepository.existsActiveAssignmentForOrg(nodeOrgId, sub, node.getCode())
                        : taskRepository.existsActiveAssignment(sub, node.getCode());
                if (hasActiveTask) {
                    log.debug("🛡️ SpatialSecurity: JIT access granted for node {} via active task assignment for user {}", node.getCode(), sub);
                    return true;
                }
            }
        }

        if (node.getProject() == null) {
            return isPlatformSuperAdmin(auth);
        }

        return hasProjectPermission(node.getProject().getId(), permissionCode);
    }

    /**
     * Evaluasi otorisasi mutasi kabel serat optik (FiberCable).
     */
    public boolean canAccessCable(UUID cableId, String permissionCode) {
        if (cableId == null || permissionCode == null || permissionCode.isBlank()) {
            return false;
        }

        Optional<FiberCable> cableOpt = fiberCableRepository.findById(cableId);
        if (cableOpt.isEmpty()) {
            return false;
        }

        FiberCable cable = cableOpt.get();
        Authentication auth = SecurityContextHolder.getContext().getAuthentication();

        // Cek JIT Task Assignment: Teknisi darurat yang ditugaskan menangani tiket kabel ini (BE-06: org-scoped)
        if (auth != null && cable.getCode() != null) {
            String sub = auth.getName();
            if (sub != null) {
                UUID cableOrgId = cable.getOrganization() != null ? cable.getOrganization().getId() : null;
                boolean hasActiveTask = cableOrgId != null
                        ? taskRepository.existsActiveAssignmentForOrg(cableOrgId, sub, cable.getCode())
                        : taskRepository.existsActiveAssignment(sub, cable.getCode());
                if (hasActiveTask) {
                    log.debug("🛡️ SpatialSecurity: JIT access granted for cable {} via active task assignment for user {}", cable.getCode(), sub);
                    return true;
                }
            }
        }

        if (cable.getProject() == null) {
            return isPlatformSuperAdmin(auth);
        }

        return hasProjectPermission(cable.getProject().getId(), permissionCode);
    }

    /**
     * Evaluasi otorisasi berdasarkan business code aset (OLT/ODC/ODP/CUSTOMER/CABLE) — BUG-SEC-F4-06.
     */
    public boolean canAccessAssetByCode(String type, String code, String permissionCode) {
        if (code == null || code.isBlank() || permissionCode == null || permissionCode.isBlank()) {
            return false;
        }
        Authentication auth = SecurityContextHolder.getContext().getAuthentication();
        if (isPlatformSuperAdmin(auth)) {
            return true;
        }
        UUID callerOrgId = com.company.ftthgis.config.tenant.OrganizationContext.getOrganizationId();
        String trimmedCode = code.trim();
        if ("CABLE".equalsIgnoreCase(type)) {
            Optional<FiberCable> cableOpt = callerOrgId != null
                    ? fiberCableRepository.findFirstByOrganizationIdAndCode(callerOrgId, trimmedCode)
                    : fiberCableRepository.findByCode(trimmedCode);
            if (cableOpt.isEmpty()) {
                return false;
            }
            return canAccessCable(cableOpt.get().getId(), permissionCode);
        }
        Optional<NetworkNode> nodeOpt = callerOrgId != null
                ? networkNodeRepository.findFirstByOrganizationIdAndCode(callerOrgId, trimmedCode)
                : networkNodeRepository.findByCode(trimmedCode);
        if (nodeOpt.isPresent()) {
            return canAccessNode(nodeOpt.get().getId(), permissionCode);
        }
        Optional<FiberCable> cableOpt = callerOrgId != null
                ? fiberCableRepository.findFirstByOrganizationIdAndCode(callerOrgId, trimmedCode)
                : fiberCableRepository.findByCode(trimmedCode);
        return cableOpt.filter(fiberCable -> canAccessCable(fiberCable.getId(), permissionCode)).isPresent();
    }

    public boolean isCurrentUserPlatformAdmin() {
        return isPlatformSuperAdmin(SecurityContextHolder.getContext().getAuthentication());
    }

    private boolean isPlatformSuperAdmin(Authentication auth) {
        if (auth == null) return false;
        if (auth.getPrincipal() instanceof Jwt jwt) {
            String issuer = jwt.getIssuer() != null ? jwt.getIssuer().toString() : "";
            if (platformRealmValidator != null) {
                if (!platformRealmValidator.isPlatformRealm(issuer)) {
                    return false;
                }
            } else if (!issuer.contains("/realms/ftth-realm")) {
                return false;
            }
        }
        return auth.getAuthorities().stream()
                .anyMatch(a -> a.getAuthority().toLowerCase().replaceFirst("^role_", "").equals("super_admin"));
    }

    private UUID extractUserId(Authentication auth) {
        if (auth == null) return null;
        try {
            if (auth.getPrincipal() instanceof Jwt jwt) {
                String sub = jwt.getSubject();
                if (sub != null) {
                    return UUID.fromString(sub);
                }
            } else if (auth.getName() != null) {
                return UUID.fromString(auth.getName());
            }
        } catch (Exception ignored) {
        }
        return null;
    }
}
