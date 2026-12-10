package com.company.ftthgis.api.tenant;

import com.company.ftthgis.config.logging.AuditRequired;
import com.company.ftthgis.domain.tenant.entity.Organization;
import com.company.ftthgis.domain.tenant.entity.OrganizationConfig;
import com.company.ftthgis.domain.tenant.entity.Project;
import com.company.ftthgis.domain.tenant.entity.ProjectMember;
import com.company.ftthgis.domain.tenant.repository.OrganizationConfigRepository;
import com.company.ftthgis.domain.tenant.repository.OrganizationMemberRepository;
import com.company.ftthgis.domain.tenant.repository.ProjectMemberRepository;
import com.company.ftthgis.domain.tenant.repository.ProjectRepository;
import com.company.ftthgis.domain.user.entity.Role;
import com.company.ftthgis.domain.user.entity.User;
import com.company.ftthgis.domain.user.repository.RoleRepository;
import com.company.ftthgis.domain.user.repository.UserRepository;
import jakarta.persistence.EntityNotFoundException;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

import java.util.*;

@RestController
@RequestMapping("/api/v1/projects/{projectId}/members")
@RequiredArgsConstructor
public class ProjectMemberController {

    public static final String STRICT_ISOLATION_CONFIG_KEY = "strict_project_isolation";

    private final ProjectRepository projectRepository;
    private final ProjectMemberRepository projectMemberRepository;
    private final OrganizationMemberRepository organizationMemberRepository;
    private final OrganizationConfigRepository organizationConfigRepository;
    private final UserRepository userRepository;
    private final RoleRepository roleRepository;

    public record AssignProjectMemberRequest(UUID userId, Long roleId) {}

    public record UpdateProjectMemberRoleRequest(Long roleId) {}

    public record IsolationModeRequest(boolean strictProjectIsolation) {}

    @GetMapping
    @PreAuthorize("@spatialSecurityEvaluator.hasProjectPermission(#projectId, 'projects.view') or @tenantSecurity.hasEffectivePermission('members.view')")
    @Transactional(readOnly = true)
    public ResponseEntity<List<Map<String, Object>>> listMembers(@PathVariable UUID projectId) {
        Project project = projectRepository.findById(projectId)
                .orElseThrow(() -> new EntityNotFoundException("Project not found: " + projectId));
        UUID orgId = project.getOrganization() != null ? project.getOrganization().getId() : null;

        List<ProjectMember> members = orgId != null
                ? projectMemberRepository.findByOrganizationIdAndProjectId(orgId, projectId)
                : projectMemberRepository.findByProjectId(projectId);

        List<Map<String, Object>> result = new ArrayList<>();
        for (ProjectMember pm : members) {
            result.add(toDto(pm));
        }
        return ResponseEntity.ok(result);
    }

    @PostMapping
    @PreAuthorize("@spatialSecurityEvaluator.hasProjectPermission(#projectId, 'project.members.manage') or @tenantSecurity.hasEffectivePermission('members.manage')")
    @Transactional
    @AuditRequired(
        action = "PROJECT_MEMBER_ASSIGNED",
        resourceType = "PROJECT_MEMBER",
        logGroup = "SECURITY",
        scope = "PROJECT",
        category = "ACCESS_CONTROL",
        projectIdExpression = "#projectId.toString()"
    )
    public ResponseEntity<Map<String, Object>> assignMember(
            @PathVariable UUID projectId,
            @RequestBody AssignProjectMemberRequest request) {
        if (request == null || request.userId() == null || request.roleId() == null) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "userId and roleId are required");
        }
        Project project = projectRepository.findById(projectId)
                .orElseThrow(() -> new EntityNotFoundException("Project not found: " + projectId));
        Organization org = project.getOrganization();
        if (org == null) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Project organization missing");
        }

        // Strict Multi-Tenant Guard: user MUST belong to this exact organization
        if (!organizationMemberRepository.existsByUserIdAndOrganizationId(request.userId(), org.getId())) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN,
                    "User is not a member of this organization and cannot be assigned to this project.");
        }

        User user = userRepository.findById(request.userId())
                .orElseThrow(() -> new EntityNotFoundException("User not found: " + request.userId()));
        Role role = validateTenantRole(request.roleId(), org.getId());

        Optional<ProjectMember> existing = projectMemberRepository.findByUserIdAndProjectId(user.getId(), projectId);
        ProjectMember member = existing.orElseGet(ProjectMember::new);
        member.setOrganization(org);
        member.setProject(project);
        member.setUser(user);
        member.setRole(role);
        member = projectMemberRepository.save(member);

        return ResponseEntity.status(existing.isPresent() ? HttpStatus.OK : HttpStatus.CREATED).body(toDto(member));
    }

    @PutMapping("/{memberId}")
    @PreAuthorize("@spatialSecurityEvaluator.hasProjectPermission(#projectId, 'project.members.manage') or @tenantSecurity.hasEffectivePermission('members.manage')")
    @Transactional
    @AuditRequired(
        action = "PROJECT_MEMBER_ROLE_UPDATED",
        resourceType = "PROJECT_MEMBER",
        logGroup = "SECURITY",
        scope = "PROJECT",
        category = "ACCESS_CONTROL",
        resourceIdExpression = "#memberId.toString()",
        projectIdExpression = "#projectId.toString()"
    )
    public ResponseEntity<Map<String, Object>> updateMemberRole(
            @PathVariable UUID projectId,
            @PathVariable UUID memberId,
            @RequestBody UpdateProjectMemberRoleRequest request) {
        if (request == null || request.roleId() == null) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "roleId is required");
        }
        ProjectMember member = projectMemberRepository.findById(memberId)
                .orElseThrow(() -> new EntityNotFoundException("Project member not found: " + memberId));
        if (member.getProject() == null || !projectId.equals(member.getProject().getId())) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Project member does not belong to target project");
        }
        UUID orgId = member.getOrganization() != null ? member.getOrganization().getId() : null;
        Role role = validateTenantRole(request.roleId(), orgId);
        member.setRole(role);
        member = projectMemberRepository.save(member);
        return ResponseEntity.ok(toDto(member));
    }

    @DeleteMapping("/{memberId}")
    @PreAuthorize("@spatialSecurityEvaluator.hasProjectPermission(#projectId, 'project.members.manage') or @tenantSecurity.hasEffectivePermission('members.manage')")
    @Transactional
    @AuditRequired(
        action = "PROJECT_MEMBER_REMOVED",
        resourceType = "PROJECT_MEMBER",
        logGroup = "SECURITY",
        scope = "PROJECT",
        category = "ACCESS_CONTROL",
        severity = "WARN",
        resourceIdExpression = "#memberId.toString()",
        projectIdExpression = "#projectId.toString()"
    )
    public ResponseEntity<Void> removeMember(
            @PathVariable UUID projectId,
            @PathVariable UUID memberId) {
        ProjectMember member = projectMemberRepository.findById(memberId)
                .orElseThrow(() -> new EntityNotFoundException("Project member not found: " + memberId));
        if (member.getProject() == null || !projectId.equals(member.getProject().getId())) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Project member does not belong to target project");
        }
        projectMemberRepository.delete(member);
        return ResponseEntity.noContent().build();
    }

    @GetMapping("/isolation-mode")
    @PreAuthorize("@spatialSecurityEvaluator.hasProjectPermission(#projectId, 'projects.view') or @tenantSecurity.hasEffectivePermission('members.view')")
    @Transactional(readOnly = true)
    public ResponseEntity<Map<String, Object>> getIsolationMode(@PathVariable UUID projectId) {
        Project project = projectRepository.findById(projectId)
                .orElseThrow(() -> new EntityNotFoundException("Project not found: " + projectId));
        boolean strict = false;
        if (project.getOrganization() != null) {
            strict = organizationConfigRepository
                    .findByOrganizationIdAndConfigKeyIgnoreCase(project.getOrganization().getId(), STRICT_ISOLATION_CONFIG_KEY)
                    .map(c -> c.isActive() && "true".equalsIgnoreCase(c.getConfigValue()))
                    .orElse(false);
        }
        return ResponseEntity.ok(Map.of(
                "strictProjectIsolation", strict,
                "projectId", projectId
        ));
    }

    @PutMapping("/isolation-mode")
    @PreAuthorize("@spatialSecurityEvaluator.hasProjectPermission(#projectId, 'project.members.manage') or @tenantSecurity.hasEffectivePermission('members.manage')")
    @Transactional
    @AuditRequired(
        action = "STRICT_PROJECT_ISOLATION_UPDATED",
        resourceType = "ORGANIZATION_CONFIG",
        logGroup = "SECURITY",
        scope = "PROJECT",
        category = "ACCESS_CONTROL",
        projectIdExpression = "#projectId.toString()"
    )
    public ResponseEntity<Map<String, Object>> setIsolationMode(
            @PathVariable UUID projectId,
            @RequestBody IsolationModeRequest request) {
        Project project = projectRepository.findById(projectId)
                .orElseThrow(() -> new EntityNotFoundException("Project not found: " + projectId));
        Organization org = project.getOrganization();
        if (org == null) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Project organization missing");
        }
        boolean enabled = request != null && request.strictProjectIsolation();
        OrganizationConfig config = organizationConfigRepository
                .findByOrganizationAndConfigKeyIgnoreCase(org, STRICT_ISOLATION_CONFIG_KEY)
                .orElseGet(() -> OrganizationConfig.builder()
                        .organization(org)
                        .configKey(STRICT_ISOLATION_CONFIG_KEY)
                        .description("Require explicit project_members assignment for non-admin staff per project/POP")
                        .build());
        config.setConfigValue(String.valueOf(enabled));
        config.setActive(true);
        organizationConfigRepository.save(config);

        return ResponseEntity.ok(Map.of(
                "strictProjectIsolation", enabled,
                "projectId", projectId
        ));
    }

    private Role validateTenantRole(Long roleId, UUID orgId) {
        Role role = roleRepository.findById(roleId)
                .orElseThrow(() -> new EntityNotFoundException("Role not found: " + roleId));
        // Scope Air-Gap: strictly forbid assigning SYSTEM roles to project members
        if (!"TENANT".equalsIgnoreCase(role.getScope())) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN,
                    "Scope Air-Gap violation: only TENANT-scoped roles can be assigned to project members.");
        }
        if (role.getOrganization() != null && orgId != null && !orgId.equals(role.getOrganization().getId())) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN,
                    "Cross-tenant role assignment is forbidden.");
        }
        return role;
    }

    private Map<String, Object> toDto(ProjectMember pm) {
        Map<String, Object> map = new LinkedHashMap<>();
        map.put("id", pm.getId());
        map.put("projectId", pm.getProject() != null ? pm.getProject().getId() : null);
        if (pm.getUser() != null) {
            map.put("userId", pm.getUser().getId());
            map.put("username", pm.getUser().getUsername());
            map.put("email", pm.getUser().getEmail());
            map.put("fullName", pm.getUser().getFullName() != null ? pm.getUser().getFullName() : pm.getUser().getUsername());
        }
        if (pm.getRole() != null) {
            map.put("roleId", pm.getRole().getId());
            map.put("roleName", pm.getRole().getName());
            map.put("roleDisplayName", pm.getRole().getDisplayName() != null ? pm.getRole().getDisplayName() : pm.getRole().getName());
            map.put("roleCode", pm.getRole().getCode());
        }
        map.put("assignedAt", pm.getCreatedAt());
        return map;
    }
}
