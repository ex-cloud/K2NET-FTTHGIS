package com.company.ftthgis.api.tenant;

import com.company.ftthgis.domain.tenant.entity.Project;
import com.company.ftthgis.domain.tenant.repository.ProjectRepository;
import com.company.ftthgis.domain.user.repository.UserRepository;
import com.company.ftthgis.service.ProjectService;
import lombok.RequiredArgsConstructor;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.oauth2.jwt.Jwt;
import com.company.ftthgis.config.security.ApiTokenPrincipal;
import com.company.ftthgis.config.security.PlatformRealmValidator;
import org.springframework.web.bind.annotation.*;

import java.util.List;
import java.util.Map;
import java.util.UUID;

@RestController
@RequestMapping("/api/v1/organizations/{orgSlug}/projects")
@RequiredArgsConstructor
public class ProjectController {

    private final ProjectRepository projectRepository;
    private final ProjectService projectService;
    private final UserRepository userRepository;
    @org.springframework.beans.factory.annotation.Autowired(required = false)
    private PlatformRealmValidator platformRealmValidator = new PlatformRealmValidator();

    @GetMapping
    @PreAuthorize("@tenantSecurity.isOwner(#orgSlug) and hasAuthority('projects.view')")
    public ResponseEntity<List<Project>> getProjectsByOrg(@PathVariable String orgSlug) {
        Authentication auth = SecurityContextHolder.getContext().getAuthentication();
        if (auth == null) {
            return ResponseEntity.status(401).build();
        }
        if (auth.getPrincipal() instanceof ApiTokenPrincipal apiPrincipal) {
            if ("PAT".equalsIgnoreCase(apiPrincipal.tokenType()) && apiPrincipal.ownerUserId() != null) {
                List<Project> specificProjects = projectRepository.findByOrganizationSlugAndUserId(
                        orgSlug, apiPrincipal.ownerUserId());
                if (specificProjects != null && !specificProjects.isEmpty()) {
                    return ResponseEntity.ok(enrichList(specificProjects));
                }
            }
            return ResponseEntity.ok(enrichList(projectRepository.findByOrganizationSlug(orgSlug)));
        }
        if (!(auth.getPrincipal() instanceof Jwt)) {
            return ResponseEntity.status(401).build();
        }
        
        Jwt jwt = (Jwt) auth.getPrincipal();
        
        // 1. Super Admin bypass
        var realmAccess = jwt.getClaimAsMap("realm_access");
        if (realmAccess != null && realmAccess.containsKey("roles")) {
            @SuppressWarnings("unchecked")
            List<String> roles = (List<String>) realmAccess.get("roles");
            boolean isSuperAdmin = roles.stream().anyMatch(r -> r.equalsIgnoreCase("super_admin"));
            String issuer = jwt.getIssuer() != null ? jwt.getIssuer().toString() : "";
            boolean isFromSystemRealm = platformRealmValidator != null
                    ? platformRealmValidator.isPlatformRealm(issuer)
                    : issuer.contains("/realms/ftth-realm");
            if (isSuperAdmin && isFromSystemRealm) {
                return ResponseEntity.ok(enrichList(projectRepository.findByOrganizationSlug(orgSlug)));
            }
        }

        // 2. Tenant Admin check
        try {
            UUID userId = UUID.fromString(jwt.getSubject());
            var userOpt = userRepository.findById(userId);
            if (userOpt.isPresent()) {
                var user = userOpt.get();
                if (user.getRole() != null && 
                    ("TENT-01".equals(user.getRole().getCode()) || "admin".equalsIgnoreCase(user.getRole().getName()))) {
                    return ResponseEntity.ok(enrichList(projectRepository.findByOrganizationSlug(orgSlug)));
                }
                
                // 3. Regular user - return joined projects if restricted to specific projects,
                // or all organization projects if user has org-wide access ("All Projects" scope)
                List<Project> specificProjects = projectRepository.findByOrganizationSlugAndUserId(orgSlug, userId);
                if (specificProjects != null && !specificProjects.isEmpty()) {
                    return ResponseEntity.ok(enrichList(specificProjects));
                }
                return ResponseEntity.ok(enrichList(projectRepository.findByOrganizationSlug(orgSlug)));
            }
        } catch (Exception e) {
            return ResponseEntity.status(500).build();
        }
        
        return ResponseEntity.ok(List.of());
    }

    @GetMapping("/{projectId}")
    @PreAuthorize("@tenantSecurity.isOwner(#orgSlug) and @tenantSecurity.canAccessProject(#projectId) and hasAuthority('projects.view')")
    public ResponseEntity<Project> getProjectById(@PathVariable String orgSlug, @PathVariable UUID projectId) {
        return projectRepository.findById(projectId)
                .map(p -> {
                    enrichList(List.of(p));
                    return p;
                })
                .map(ResponseEntity::ok)
                .orElse(ResponseEntity.notFound().build());
    }

    private List<Project> enrichList(List<Project> list) {
        if (list == null || list.isEmpty()) {
            return list;
        }
        if (projectService != null) {
            projectService.enrichProjectMetrics(list);
        }
        return list;
    }

    @PostMapping
    @PreAuthorize("@tenantSecurity.isOwner(#orgSlug) and hasAuthority('projects.create')")
    public ResponseEntity<Project> createProject(@PathVariable String orgSlug, @RequestBody Project project) {
        return ResponseEntity.ok(projectService.createProject(orgSlug, project));
    }

    @PutMapping("/{projectId}")
    @PreAuthorize("@tenantSecurity.isOwner(#orgSlug) and @tenantSecurity.canAccessProject(#projectId) and hasAuthority('projects.edit')")
    public ResponseEntity<Project> updateProject(@PathVariable String orgSlug, @PathVariable UUID projectId, @RequestBody Project project) {
        return ResponseEntity.ok(projectService.updateProject(projectId, project));
    }

    @PostMapping("/{projectId}/archive")
    @PreAuthorize("@tenantSecurity.isOwner(#orgSlug) and @tenantSecurity.canAccessProject(#projectId) and hasAuthority('projects.archive')")
    public ResponseEntity<Project> archiveProject(@PathVariable String orgSlug, @PathVariable UUID projectId) {
        Authentication auth = SecurityContextHolder.getContext().getAuthentication();
        String userId = auth != null ? auth.getName() : "system";
        return ResponseEntity.ok(projectService.archiveProject(projectId, userId));
    }

    @PostMapping("/{projectId}/unarchive")
    @PreAuthorize("@tenantSecurity.isOwner(#orgSlug) and @tenantSecurity.canAccessProject(#projectId) and hasAuthority('projects.archive')")
    public ResponseEntity<Project> unarchiveProject(@PathVariable String orgSlug, @PathVariable UUID projectId) {
        Authentication auth = SecurityContextHolder.getContext().getAuthentication();
        String userId = auth != null ? auth.getName() : "system";
        return ResponseEntity.ok(projectService.unarchiveProject(projectId, userId));
    }

    @DeleteMapping("/{projectId}")
    @PreAuthorize("@tenantSecurity.isOwner(#orgSlug) and @tenantSecurity.canAccessProject(#projectId) and hasAuthority('projects.delete')")
    public ResponseEntity<?> deleteProject(@PathVariable String orgSlug, @PathVariable UUID projectId) {
        projectService.deleteProject(projectId);
        return ResponseEntity.ok(Map.of("success", true, "message", "Project deleted"));
    }

    @GetMapping("/{projectId}/export")
    @PreAuthorize("@tenantSecurity.isOwner(#orgSlug) and @tenantSecurity.canAccessProject(#projectId) and hasAuthority('projects.export')")
    public ResponseEntity<?> exportProject(@PathVariable String orgSlug, @PathVariable UUID projectId) {
        return ResponseEntity.ok(projectService.exportProject(projectId));
    }
}
