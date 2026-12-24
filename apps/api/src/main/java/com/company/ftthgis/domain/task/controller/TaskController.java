package com.company.ftthgis.domain.task.controller;

import com.company.ftthgis.domain.task.dto.*;
import com.company.ftthgis.domain.task.entity.Task;
import com.company.ftthgis.domain.task.entity.TaskComment;
import com.company.ftthgis.domain.task.entity.TaskScope;
import com.company.ftthgis.domain.task.service.TaskService;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Pageable;
import org.springframework.data.domain.Sort;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.*;

import java.util.List;
import java.util.Map;
import java.util.UUID;

/**
 * REST controller for Task Management endpoints.
 *
 * <h3>Authorization</h3>
 * <ul>
 *   <li>All read and write endpoints require PBAC permissions (Keycloak JWT)</li>
 *   <li>DELETE is restricted to {@code ROLE_SUPER_ADMIN} only</li>
 * </ul>
 *
 * <h3>Multi-tenancy</h3>
 * The controller activates the Hibernate organization filter for non-super-admin
 * callers before delegating to TaskService, ensuring data isolation per tenant.
 *
 * @deprecated Since v3.0.0. Platform Admin operations are partitioned into
 * {@link com.company.ftthgis.api.system.WorkspaceController} (/api/v1/system/workspace/**) for internal planning
 * and {@link com.company.ftthgis.api.system.SupportTicketController} (/api/v1/system/support/**) for B2B escalations.
 * This controller remains active for backward-compatibility with studio-tenant and legacy clients.
 */
@Deprecated
@RestController
@RequestMapping("/api/v1/tasks")
@RequiredArgsConstructor
public class TaskController {

    private final TaskService taskService;

    @org.springframework.beans.factory.annotation.Autowired(required = false)
    private com.company.ftthgis.config.security.SpatialSecurityEvaluator spatialSecurityEvaluator;

    private void assertProjectAccess(UUID projectId, String... permissions) {
        if (projectId == null || spatialSecurityEvaluator == null) return;
        for (String perm : permissions) {
            if (spatialSecurityEvaluator.hasProjectPermission(projectId, perm)) return;
        }
        throw new org.springframework.security.access.AccessDeniedException("Not authorized to access tickets for target project");
    }

    private java.time.LocalDateTime resolveDateRangeSince(String dateRange) {
        if (dateRange == null || dateRange.isBlank() || "ALL".equalsIgnoreCase(dateRange)) {
            return null;
        }
        return switch (dateRange.trim().toLowerCase()) {
            case "24h" -> java.time.LocalDateTime.now().minusHours(24);
            case "7d" -> java.time.LocalDateTime.now().minusDays(7);
            case "30d" -> java.time.LocalDateTime.now().minusDays(30);
            case "90d" -> java.time.LocalDateTime.now().minusDays(90);
            default -> null;
        };
    }

    // ─── List tasks (paginated) ─────────────────────────────────────────────────

    private static final java.util.Set<String> ALLOWED_SORT_FIELDS = java.util.Set.of(
            "createdAt", "updatedAt", "dueDate", "priority", "status", "title", "type"
    );

    @GetMapping
    @PreAuthorize("hasAuthority('ticket.view') or @tenantSecurity.hasEffectivePermission('ticket.view')")
    public ResponseEntity<Page<Task>> list(
            @AuthenticationPrincipal Jwt jwt,
            @RequestParam(defaultValue = "0") int page,
            @RequestParam(defaultValue = "20") int size,
            @RequestParam(defaultValue = "createdAt") String sort,
            @RequestParam(defaultValue = "DESC") Sort.Direction direction,
            @RequestParam(required = false) String scope,
            @RequestParam(required = false) String status,
            @RequestParam(required = false) String statusGroup,
            @RequestParam(required = false) String priority,
            @RequestParam(required = false) String source,
            @RequestParam(required = false) String dateRange,
            @RequestParam(required = false) String search,
            @RequestParam(required = false) UUID projectId
    ) {
        int safePage = Math.max(0, page);
        int safeSize = Math.max(1, Math.min(size, 100));
        String safeSort = (sort != null && ALLOWED_SORT_FIELDS.contains(sort)) ? sort : "createdAt";
        Pageable pageable = PageRequest.of(safePage, safeSize, Sort.by(direction, safeSort));
        boolean superAdmin = isSuperAdmin(jwt);

        if (projectId != null) {
            assertProjectAccess(projectId, "ticket.view", "network.view");
        }

        com.company.ftthgis.domain.task.entity.TaskStatus parsedStatus = null;
        if (status != null && !status.isBlank() && !"ALL".equalsIgnoreCase(status.trim())) {
            try {
                parsedStatus = com.company.ftthgis.domain.task.entity.TaskStatus.valueOf(status.trim().toUpperCase());
            } catch (IllegalArgumentException ignored) {
                // ignore unknown status value
            }
        }

        com.company.ftthgis.domain.task.entity.TaskPriority parsedPriority = null;
        if (priority != null && !priority.isBlank() && !"ALL".equalsIgnoreCase(priority.trim())) {
            try {
                parsedPriority = com.company.ftthgis.domain.task.entity.TaskPriority.valueOf(priority.trim().toUpperCase());
            } catch (IllegalArgumentException ignored) {
                // ignore unknown priority value
            }
        }

        java.time.LocalDateTime since = resolveDateRangeSince(dateRange);
        boolean hasAdvancedFilter = projectId != null
                || (statusGroup != null && !statusGroup.isBlank() && !"ALL".equalsIgnoreCase(statusGroup))
                || parsedPriority != null
                || (source != null && !source.isBlank() && !"ALL".equalsIgnoreCase(source))
                || since != null
                || (search != null && !search.isBlank());

        // scope filter: if provided, filter by that scope (and optional projectId/status/priority/source/date/search)
        if (scope != null && !scope.isBlank()) {
            try {
                TaskScope taskScope = TaskScope.valueOf(scope.toUpperCase());
                // Cross-tenant support bridge: platform super admin viewing tenant escalations
                if (superAdmin && taskScope == TaskScope.TENANT_TO_PLATFORM) {
                    return ResponseEntity.ok(taskService.findCrossTenantSupportTickets(pageable));
                }
                applyTenantFilter(jwt);
                if (hasAdvancedFilter) {
                    return ResponseEntity.ok(taskService.findFilteredTasks(
                            taskScope, projectId, statusGroup, parsedStatus, parsedPriority, source, since, search, pageable));
                }
                if (parsedStatus != null) {
                    return ResponseEntity.ok(taskService.findByScopeAndStatus(taskScope, parsedStatus, pageable));
                }
                return ResponseEntity.ok(taskService.findByScope(taskScope, pageable));
            } catch (IllegalArgumentException ignored) {
                // fall through to default
            }
        }

        applyTenantFilter(jwt);
        if (hasAdvancedFilter && !superAdmin) {
            return ResponseEntity.ok(taskService.findFilteredTasks(
                    null, projectId, statusGroup, parsedStatus, parsedPriority, source, since, search, pageable));
        }
        // Super Admin default: show PLATFORM_INTERNAL + TENANT_TO_PLATFORM combined
        if (superAdmin) {
            return ResponseEntity.ok(taskService.findByScopeIn(
                    List.of(TaskScope.PLATFORM_INTERNAL, TaskScope.TENANT_TO_PLATFORM), pageable));
        }
        if (parsedStatus != null) {
            return ResponseEntity.ok(taskService.findByStatus(parsedStatus, pageable));
        }
        return ResponseEntity.ok(taskService.findAll(pageable));
    }

    @GetMapping("/project-summary")
    @PreAuthorize("hasAuthority('ticket.view') or @tenantSecurity.hasEffectivePermission('ticket.view')")
    public ResponseEntity<Map<String, Long>> projectSummary(
            @AuthenticationPrincipal Jwt jwt,
            @RequestParam UUID projectId
    ) {
        assertProjectAccess(projectId, "ticket.view", "network.view");
        applyTenantFilter(jwt);
        UUID orgId = extractOrgId(jwt);
        return ResponseEntity.ok(taskService.getProjectTicketsSummary(orgId, projectId));
    }

    @PostMapping("/archive-resolved")
    @PreAuthorize("hasAuthority('ticket.update') or hasAuthority('ticket.delete') or @tenantSecurity.hasEffectivePermission('ticket.update')")
    public ResponseEntity<Map<String, Object>> archiveResolved(
            @AuthenticationPrincipal Jwt jwt,
            @RequestParam UUID projectId,
            @RequestParam(defaultValue = "30") int olderThanDays
    ) {
        assertProjectAccess(projectId, "ticket.update", "ticket.delete", "network.manage");
        applyTenantFilter(jwt);
        UUID orgId = extractOrgId(jwt);
        String actor = jwt != null && jwt.getSubject() != null ? jwt.getSubject() : "tenant-admin";
        int archived = taskService.archiveResolvedTickets(orgId, projectId, olderThanDays, actor);
        return ResponseEntity.ok(Map.of(
                "archivedCount", archived,
                "projectId", projectId.toString(),
                "olderThanDays", olderThanDays
        ));
    }

    @GetMapping("/geojson")
    @PreAuthorize("hasAuthority('ticket.view') or @tenantSecurity.hasEffectivePermission('ticket.view')")
    public ResponseEntity<Map<String, Object>> getGeoJson(
            @AuthenticationPrincipal Jwt jwt,
            @RequestParam(required = false) UUID projectId
    ) {
        if (projectId != null) {
            assertProjectAccess(projectId, "ticket.view", "network.view");
        }
        applyTenantFilter(jwt);
        java.util.List<Task> tasks = taskService.findAllWithLocation(projectId);

        java.util.List<Map<String, Object>> features = tasks.stream().map(task -> {
            Map<String, Object> feature = new java.util.HashMap<>();
            feature.put("type", "Feature");
            feature.put("geometry", task.getLocationGeom());

            Map<String, Object> props = new java.util.HashMap<>();
            props.put("id", task.getId());
            props.put("type", task.getType());
            props.put("status", task.getStatus());
            props.put("priority", task.getPriority());
            props.put("scope", task.getScope());
            props.put("title", task.getTitle());
            props.put("description", task.getDescription());
            props.put("assigneeId", task.getAssigneeId());
            props.put("referenceType", task.getReferenceType());
            props.put("referenceId", task.getReferenceId());
            props.put("obsidianRef", task.getObsidianRef());
            props.put("dueDate", task.getDueDate());
            feature.put("properties", props);

            return feature;
        }).collect(java.util.stream.Collectors.toList());

        Map<String, Object> geoJson = new java.util.HashMap<>();
        geoJson.put("type", "FeatureCollection");
        geoJson.put("features", features);

        return ResponseEntity.ok(geoJson);
    }

    // ─── Get single task ────────────────────────────────────────────────────────

    @GetMapping("/{id}")
    @PreAuthorize("hasAuthority('ticket.view') or @tenantSecurity.hasEffectivePermission('ticket.view')")
    public ResponseEntity<Task> getById(
            @AuthenticationPrincipal Jwt jwt,
            @PathVariable UUID id
    ) {
        boolean superAdmin = isSuperAdmin(jwt);
        if (superAdmin) {
            Task task = taskService.findByIdUnfiltered(id);
            // Strict IDOR Air-Gap Guard: Super Admin cannot read TENANT_INTERNAL tasks directly (impersonation required)
            if (task.getScope() == TaskScope.TENANT_INTERNAL) {
                throw new jakarta.persistence.EntityNotFoundException("Task tidak ditemukan: " + id);
            }
            return ResponseEntity.ok(task);
        }

        applyTenantFilter(jwt);
        Task task = taskService.findById(id);
        // Strict IDOR Guard: Tenant user cannot read PLATFORM_INTERNAL tasks
        if (task.getScope() == TaskScope.PLATFORM_INTERNAL) {
            throw new jakarta.persistence.EntityNotFoundException("Task tidak ditemukan: " + id);
        }
        return ResponseEntity.ok(task);
    }

    // ─── Get sub-tasks of a task ────────────────────────────────────────────────

    @GetMapping("/{id}/subtasks")
    @PreAuthorize("hasAuthority('ticket.view') or @tenantSecurity.hasEffectivePermission('ticket.view')")
    public ResponseEntity<List<Task>> getSubTasks(
            @AuthenticationPrincipal Jwt jwt,
            @PathVariable UUID id
    ) {
        applyTenantFilter(jwt);
        return ResponseEntity.ok(taskService.findSubTasks(id));
    }

    // ─── Overview KPI summary ───────────────────────────────────────────────────

    @GetMapping("/summary")
    @PreAuthorize("hasAuthority('ticket.view') or @tenantSecurity.hasEffectivePermission('ticket.view')")
    public ResponseEntity<TaskSummaryDTO> summary(
            @AuthenticationPrincipal Jwt jwt,
            @RequestParam(required = false) String scope
    ) {
        boolean superAdmin = isSuperAdmin(jwt);
        TaskScope taskScope = null;
        if (scope != null && !scope.isBlank()) {
            try {
                taskScope = TaskScope.valueOf(scope.toUpperCase());
            } catch (IllegalArgumentException ignored) {}
        }

        if (superAdmin && taskScope == TaskScope.TENANT_TO_PLATFORM) {
            return ResponseEntity.ok(taskService.getSupportTicketsSummary());
        }

        applyTenantFilter(jwt);
        return ResponseEntity.ok(taskService.getSummary(taskScope));
    }

    // ─── Create task ────────────────────────────────────────────────────────────

    @PostMapping
    @PreAuthorize("hasAuthority('ticket.create') or @tenantSecurity.hasEffectivePermission('ticket.create')")
    public ResponseEntity<Task> create(
            @AuthenticationPrincipal Jwt jwt,
            @Valid @RequestBody CreateTaskRequest request
    ) {
        if (request.projectId() != null) {
            assertProjectAccess(request.projectId(), "ticket.create", "network.manage");
        }
        String reporterId = jwt.getSubject();
        UUID orgId = extractOrgId(jwt);
        boolean superAdmin = isSuperAdmin(jwt);
        applyTenantFilter(jwt);
        Task created = taskService.create(request, reporterId, orgId, superAdmin);
        return ResponseEntity.status(HttpStatus.CREATED).body(created);
    }

    // ─── Update task ────────────────────────────────────────────────────────────

    @PutMapping("/{id}")
    @PreAuthorize("hasAuthority('ticket.update') or hasAuthority('task.update') or @tenantSecurity.hasEffectivePermission('ticket.update')")
    public ResponseEntity<Task> update(
            @AuthenticationPrincipal Jwt jwt,
            @PathVariable UUID id,
            @RequestBody UpdateTaskRequest request
    ) {
        applyTenantFilter(jwt);
        return ResponseEntity.ok(taskService.update(id, request));
    }

    // ─── Assign task ────────────────────────────────────────────────────────────

    @PutMapping("/{id}/assign")
    @PreAuthorize("hasAuthority('ticket.assign') or @tenantSecurity.hasEffectivePermission('ticket.assign')")
    public ResponseEntity<Task> assign(
            @AuthenticationPrincipal Jwt jwt,
            @PathVariable UUID id,
            @RequestParam String assigneeId
    ) {
        applyTenantFilter(jwt);
        return ResponseEntity.ok(taskService.assignTask(id, assigneeId));
    }

    // ─── Resolve task ───────────────────────────────────────────────────────────

    @PutMapping("/{id}/resolve")
    @PreAuthorize("hasAuthority('ticket.update') or hasAuthority('task.update') or @tenantSecurity.hasEffectivePermission('ticket.update')")
    public ResponseEntity<Task> resolve(
            @AuthenticationPrincipal Jwt jwt,
            @PathVariable UUID id
    ) {
        applyTenantFilter(jwt);
        return ResponseEntity.ok(taskService.resolveTask(id));
    }

    // ─── Delete task ────────────────────────────────────────────────────────────

    @DeleteMapping("/{id}")
    @PreAuthorize("hasRole('super_admin') or hasAuthority('system.trash.manage')")
    public ResponseEntity<Void> delete(
            @AuthenticationPrincipal Jwt jwt,
            @PathVariable UUID id
    ) {
        applyTenantFilter(jwt);
        taskService.delete(id);
        return ResponseEntity.noContent().build();
    }

    // ─── Add comment ────────────────────────────────────────────────────────────

    @PostMapping("/{id}/comments")
    @PreAuthorize("hasAuthority('ticket.update') or hasAuthority('ticket.create') or @tenantSecurity.hasEffectivePermission('ticket.update')")
    public ResponseEntity<TaskComment> addComment(
            @AuthenticationPrincipal Jwt jwt,
            @PathVariable UUID id,
            @Valid @RequestBody CreateCommentRequest request
    ) {
        applyTenantFilter(jwt);
        String authorId = jwt.getSubject();
        TaskComment comment = taskService.addComment(id, request, authorId);
        return ResponseEntity.status(HttpStatus.CREATED).body(comment);
    }

    // ─── Private helpers ────────────────────────────────────────────────────────

    /**
     * Enable the Hibernate tenant filter based on the caller's JWT organization.
     * Non-super-admin: scoped to their organization ID claim.
     * Super Admin platform actions: dynamically resolved via organizations.is_platform_root = true (BE-04).
     */
    private void applyTenantFilter(Jwt jwt) {
        String orgId = jwt.getClaim("organization_id");
        if (orgId != null && !orgId.isBlank()) {
            taskService.enableOrgFilter(orgId);
            return;
        }
        UUID ctxOrgId = com.company.ftthgis.config.tenant.OrganizationContext.getOrganizationId();
        if (ctxOrgId != null) {
            taskService.enableOrgFilter(ctxOrgId.toString());
            return;
        }
        if (isSuperAdmin(jwt)) {
            taskService.enableOrgFilter(taskService.resolvePlatformRootOrgId().toString());
        }
    }

    /**
     * Extract organization UUID from JWT claims or resolved OrganizationContext.
     * Kong injects organization_id from Keycloak token payload; OrganizationStatusFilter
     * populates OrganizationContext when resolved via subdomain/membership.
     */
    private UUID extractOrgId(Jwt jwt) {
        String orgId = jwt.getClaim("organization_id");
        if (orgId != null && !orgId.isBlank()) {
            return UUID.fromString(orgId);
        }
        UUID ctxOrgId = com.company.ftthgis.config.tenant.OrganizationContext.getOrganizationId();
        if (ctxOrgId != null) {
            return ctxOrgId;
        }
        if (isSuperAdmin(jwt)) {
            return taskService.resolvePlatformRootOrgId();
        }
        throw new IllegalStateException("organization_id tidak ditemukan di JWT");
    }

    /**
     * Check if the caller has Super Admin role in their JWT or mapped authorities.
     * Supports both {@code super_admin} and {@code ROLE_SUPER_ADMIN} role name conventions.
     */
    private boolean isSuperAdmin(Jwt jwt) {
        // 1. Try root claim "roles"
        List<String> roles = jwt.getClaimAsStringList("roles");
        if (roles != null && roles.stream().anyMatch(r -> r.toLowerCase().replaceFirst("^role_", "").equals("super_admin"))) {
            return true;
        }

        // 2. Try realm_access.roles
        Map<String, Object> realmAccess = jwt.getClaim("realm_access");
        if (realmAccess != null && realmAccess.get("roles") instanceof List<?> list) {
            if (list.stream().anyMatch(r -> String.valueOf(r).toLowerCase().replaceFirst("^role_", "").equals("super_admin"))) {
                return true;
            }
        }

        // 3. Fallback to current authenticated authorities
        try {
            org.springframework.security.core.Authentication auth =
                    org.springframework.security.core.context.SecurityContextHolder.getContext().getAuthentication();
            if (auth != null) {
                return auth.getAuthorities().stream()
                        .map(org.springframework.security.core.GrantedAuthority::getAuthority)
                        .anyMatch(a -> a.toLowerCase().replaceFirst("^role_", "").equals("super_admin"));
            }
        } catch (Exception ignored) {}

        return false;
    }
}

