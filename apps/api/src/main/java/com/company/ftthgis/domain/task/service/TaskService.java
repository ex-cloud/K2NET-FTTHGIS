package com.company.ftthgis.domain.task.service;

import com.company.ftthgis.config.logging.AuditRequired;
import com.company.ftthgis.domain.task.dto.*;
import com.company.ftthgis.domain.task.entity.*;
import com.company.ftthgis.domain.task.repository.TaskCommentRepository;
import com.company.ftthgis.domain.task.repository.TaskRepository;
import com.company.ftthgis.domain.tenant.entity.Organization;
import com.company.ftthgis.domain.tenant.repository.OrganizationRepository;
import jakarta.persistence.EntityManager;
import jakarta.persistence.EntityNotFoundException;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.hibernate.Filter;
import org.hibernate.Session;
import org.locationtech.jts.geom.Coordinate;
import org.locationtech.jts.geom.GeometryFactory;
import org.locationtech.jts.geom.PrecisionModel;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.domain.Specification;
import jakarta.persistence.criteria.Predicate;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.data.redis.core.RedisTemplate;
import java.util.ArrayList;
import com.company.ftthgis.domain.user.repository.UserRepository;
import com.company.ftthgis.domain.task.event.TaskCreatedEvent;
import org.springframework.context.ApplicationEventPublisher;

import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.format.DateTimeFormatter;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import java.util.Map;
import java.util.HashMap;


/**
 * Core domain service for Task Management.
 *
 * <h3>Multi-tenancy</h3>
 * <ul>
 *   <li>Non-super-admin: Hibernate {@code organizationFilter} is enabled with the
 *       caller's {@code organizationId} extracted from the JWT, scoping all queries
 *       to that tenant's data only.</li>
 *   <li>Super Admin: filter is NOT enabled — all tasks across all tenants are visible.</li>
 * </ul>
 *
 * <h3>Audit Logging</h3>
 * All mutating methods are annotated with {@code @AuditRequired} (logGroup=OPERATIONS).
 * The {@code AuditAspect} intercepts after successful method execution and forwards
 * a structured event to {@code gateway-audit:5009} asynchronously.
 * A failure in the aspect NEVER rolls back the database transaction.
 */
@Slf4j
@Service
@RequiredArgsConstructor
@Transactional(readOnly = true)
public class TaskService {

    private volatile UUID cachedPlatformRootOrgId;
    private static final GeometryFactory GEO = new GeometryFactory(new PrecisionModel(), 4326);
    private static final List<TaskStatus> TERMINAL_STATUSES = List.of(TaskStatus.RESOLVED, TaskStatus.CLOSED);
    private static final DateTimeFormatter OBS_MONTH_FMT = DateTimeFormatter.ofPattern("MM");

    private final TaskRepository taskRepository;
    private final TaskCommentRepository commentRepository;
    private final OrganizationRepository organizationRepository;
    private final EntityManager entityManager;
    private final UserRepository userRepository;
    private final RedisTemplate<String, Object> redisTemplate;
    private final ApplicationEventPublisher eventPublisher;

    @org.springframework.beans.factory.annotation.Autowired(required = false)
    private com.company.ftthgis.domain.tenant.repository.ProjectRepository projectRepository;

    @org.springframework.beans.factory.annotation.Autowired(required = false)
    private com.company.ftthgis.config.security.SpatialSecurityEvaluator spatialSecurityEvaluator;

    private static final java.util.Set<String> VALID_TICKET_SOURCES = java.util.Set.of(
            "MANUAL", "SELF_CARE_PORTAL", "WA_BOT", "OUTAGE", "OTDR", "PSB", "SYSTEM"
    );

    // ─── Read operations ────────────────────────────────────────────────────────

    /**
     * List all tasks with pagination.
     * Hibernate Filter is activated by the caller before invoking this method
     * (handled in {@link TaskController}).
     */
    public Page<Task> findAll(Pageable pageable) {
        return taskRepository.findAll(pageable);
    }

    /**
     * List tasks filtered by scope — used by studio-admin portal.
     * @param scope the TaskScope to filter on
     * @param pageable pagination parameters
     */
    /**
     * Dynamically resolves the platform root organization UUID via {@code organizations.is_platform_root = true}
     * (SEC-HYGIENE-2026-12-08 / BE-04), cached in-memory and fail-closed if unconfigured.
     */
    public UUID resolvePlatformRootOrgId() {
        return findPlatformRootOrgId()
                .orElseThrow(() -> new IllegalStateException("Platform root organization (is_platform_root = true) is not configured."));
    }

    private Optional<UUID> findPlatformRootOrgId() {
        UUID cached = this.cachedPlatformRootOrgId;
        if (cached != null) {
            return Optional.of(cached);
        }
        if (organizationRepository != null) {
            var rootOpt = organizationRepository.findFirstByIsPlatformRootTrue();
            if (rootOpt.isPresent() && rootOpt.get().getId() != null) {
                this.cachedPlatformRootOrgId = rootOpt.get().getId();
                return Optional.of(this.cachedPlatformRootOrgId);
            }
        }
        return Optional.empty();
    }

    private boolean isPlatformRootOrg(UUID orgId) {
        return orgId != null && findPlatformRootOrgId().map(orgId::equals).orElse(false);
    }

    public Page<Task> findByScope(TaskScope scope, Pageable pageable) {
        return taskRepository.findByScope(scope, pageable);
    }

    public Page<Task> findByScopeAndStatus(TaskScope scope, TaskStatus status, Pageable pageable) {
        return taskRepository.findByScopeAndStatus(scope, status, pageable);
    }

    public Page<Task> findByStatus(TaskStatus status, Pageable pageable) {
        return taskRepository.findByStatus(status, pageable);
    }

    /**
     * List tasks matching either of two scopes — used to show studio-admin all relevant tasks
     * (PLATFORM_INTERNAL + TENANT_TO_PLATFORM combined view).
     */
    public Page<Task> findByScopeIn(List<TaskScope> scopes, Pageable pageable) {
        return taskRepository.findByScopeIn(scopes, pageable);
    }

    /**
     * Cross-tenant support bridge: Fetch B2B support tickets across all tenants.
     * Strictly restricted to TENANT_TO_PLATFORM scope for platform support administrators.
     */
    public Page<Task> findCrossTenantSupportTickets(Pageable pageable) {
        disableOrgFilter();
        return taskRepository.findByScope(TaskScope.TENANT_TO_PLATFORM, pageable);
    }

    /** Fetch all tasks with points for spatial map integration. */
    public List<Task> findAllWithLocation() {
        return taskRepository.findAllWithLocation();
    }

    public List<Task> findAllWithLocation(UUID projectId) {
        if (projectId != null) {
            return taskRepository.findAllWithLocationByProjectId(projectId);
        }
        return taskRepository.findAllWithLocation();
    }

    /**
     * Multi-dimensional server-side filtered task listing (V121 / ADR-0044).
     * Strictly scoped by organization filter + optional projectId, statusGroup/status, priority, source, dateRange, search.
     */
    public Page<Task> findFilteredTasks(
            TaskScope scope,
            UUID projectId,
            String statusGroup,
            TaskStatus exactStatus,
            TaskPriority priority,
            String source,
            LocalDateTime since,
            String search,
            Pageable pageable
    ) {
        Specification<Task> spec = (root, query, cb) -> {
            List<Predicate> preds = new ArrayList<>();
            if (scope != null) {
                preds.add(cb.equal(root.get("scope"), scope));
            }
            if (projectId != null) {
                preds.add(cb.equal(root.get("projectId"), projectId));
            }
            if (exactStatus != null) {
                preds.add(cb.equal(root.get("status"), exactStatus));
            } else if (statusGroup != null && !statusGroup.isBlank() && !"ALL".equalsIgnoreCase(statusGroup)) {
                if ("ACTIVE".equalsIgnoreCase(statusGroup) || "OPEN".equalsIgnoreCase(statusGroup)) {
                    preds.add(cb.not(root.get("status").in(TERMINAL_STATUSES)));
                } else if ("RESOLVED".equalsIgnoreCase(statusGroup) || "CLOSED".equalsIgnoreCase(statusGroup)) {
                    preds.add(root.get("status").in(TERMINAL_STATUSES));
                }
            }
            if (priority != null) {
                preds.add(cb.equal(root.get("priority"), priority));
            }
            if (source != null && !source.isBlank() && !"ALL".equalsIgnoreCase(source)) {
                String cleanSource = source.trim().toUpperCase();
                if ("SELF_CARE".equals(cleanSource)) {
                    preds.add(root.get("ticketSource").in(List.of("SELF_CARE_PORTAL", "WA_BOT")));
                } else if ("OUTAGE_OTDR".equals(cleanSource)) {
                    preds.add(root.get("ticketSource").in(List.of("OUTAGE", "OTDR")));
                } else {
                    preds.add(cb.equal(root.get("ticketSource"), cleanSource));
                }
            }
            if (since != null) {
                preds.add(cb.greaterThanOrEqualTo(root.get("createdAt"), since));
            }
            if (search != null && !search.isBlank()) {
                String like = "%" + search.trim().toLowerCase() + "%";
                preds.add(cb.or(
                        cb.like(cb.lower(root.get("title")), like),
                        cb.like(cb.lower(cb.coalesce(root.get("description"), "")), like),
                        cb.like(cb.lower(cb.coalesce(root.get("obsidianRef"), "")), like),
                        cb.like(cb.lower(cb.coalesce(root.get("referenceId"), "")), like)
                ));
            }
            return cb.and(preds.toArray(new Predicate[0]));
        };
        return taskRepository.findAll(spec, pageable);
    }

    /** Project-scoped KPI counts for Layer-2 Trouble Ticket Management (V121). */
    public Map<String, Long> getProjectTicketsSummary(UUID orgId, UUID projectId) {
        long total = taskRepository.countProjectTickets(orgId, projectId);
        long open = taskRepository.countProjectTicketsByStatusIn(
                orgId, projectId, List.of(TaskStatus.BACKLOG, TaskStatus.TODO, TaskStatus.WAITING_ON_CLIENT));
        long inProgress = taskRepository.countProjectTicketsByStatusIn(
                orgId, projectId, List.of(TaskStatus.IN_PROGRESS));
        long resolved = taskRepository.countProjectTicketsByStatusIn(
                orgId, projectId, TERMINAL_STATUSES);
        Map<String, Long> res = new HashMap<>();
        res.put("total", total);
        res.put("open", open);
        res.put("inProgress", inProgress);
        res.put("resolved", resolved);
        return res;
    }

    /** Soft-archive resolved/closed tickets older than N days (preserves SLA & Envers audit history). */
    @Transactional
    @AuditRequired(
            action = "TICKETS_ARCHIVED_RESOLVED",
            resourceType = "TASK",
            logGroup = "OPERATIONS",
            category = "TASK",
            severity = "INFO"
    )
    public int archiveResolvedTickets(UUID orgId, UUID projectId, int olderThanDays, String actor) {
        int safeDays = Math.max(1, Math.min(olderThanDays, 3650));
        LocalDateTime now = LocalDateTime.now();
        LocalDateTime cutoff = now.minusDays(safeDays);
        int archived = taskRepository.archiveResolvedTicketsBefore(
                orgId, projectId, cutoff, now, actor != null ? actor : "system-janitor");
        log.info("[TaskService] Soft-archived {} resolved tickets orgId={} projectId={} olderThanDays={}",
                archived, orgId, projectId, safeDays);
        return archived;
    }

    public Task findById(UUID id) {
        Task task = taskRepository.findById(id)
                .orElseThrow(() -> new EntityNotFoundException("Task tidak ditemukan: " + id));
        // Explicit Tenant Ownership Guard (BUG-SEC-F4-10): Hibernate @Filter does NOT apply to JpaRepository.findById()
        UUID callerOrgId = com.company.ftthgis.config.tenant.OrganizationContext.getOrganizationId();
        if (callerOrgId != null && !isPlatformRootOrg(callerOrgId)) {
            UUID taskOrgId = task.getOrganization() != null ? task.getOrganization().getId() : null;
            if (task.getScope() == TaskScope.PLATFORM_INTERNAL || taskOrgId == null || !callerOrgId.equals(taskOrgId)) {
                log.warn("🚫 Cross-tenant Task BOLA blocked: taskId={}, taskOrg={}, callerOrg={}", id, taskOrgId, callerOrgId);
                throw new EntityNotFoundException("Task tidak ditemukan: " + id);
            }
        }
        if (task.getProjectId() != null && task.getScope() == TaskScope.TENANT_INTERNAL
                && spatialSecurityEvaluator != null
                && !spatialSecurityEvaluator.isCurrentUserPlatformAdmin()
                && !spatialSecurityEvaluator.hasProjectPermission(task.getProjectId(), "ticket.view")
                && !spatialSecurityEvaluator.hasProjectPermission(task.getProjectId(), "network.view")) {
            throw new AccessDeniedException("Not authorized to access task in target project");
        }
        return task;
    }

    /**
     * Unfiltered findById for platform administrator cross-tenant support evaluation.
     * Must be verified by caller to ensure tenant_internal tasks are never leaked.
     */
    public Task findByIdUnfiltered(UUID id) {
        disableOrgFilter();
        return taskRepository.findById(id)
                .orElseThrow(() -> new EntityNotFoundException("Task tidak ditemukan: " + id));
    }

    /**
     * Summary statistics for the Overview KPI card (global or tenant-scoped).
     */
    public TaskSummaryDTO getSummary() {
        return getSummary(null);
    }

    /**
     * Scope-isolated summary statistics for KPI cards.
     * @param scope Optional scope filter (PLATFORM_INTERNAL, TENANT_TO_PLATFORM, etc.)
     */
    public TaskSummaryDTO getSummary(TaskScope scope) {
        if (scope == null) {
            long totalOpen = taskRepository.countOpenTasks(TERMINAL_STATUSES);
            long urgentCount = taskRepository.countByPriorityAndStatusNotIn(TaskPriority.URGENT, TERMINAL_STATUSES);
            LocalDateTime startOfDay = LocalDate.now().atStartOfDay();
            long resolvedToday = taskRepository.countResolvedToday(startOfDay);
            return new TaskSummaryDTO(totalOpen, urgentCount, resolvedToday);
        }
        long totalOpen = taskRepository.countOpenTasksByScope(scope, TERMINAL_STATUSES);
        long urgentCount = taskRepository.countByScopeAndPriorityAndStatusNotIn(scope, TaskPriority.URGENT, TERMINAL_STATUSES);
        LocalDateTime startOfDay = LocalDate.now().atStartOfDay();
        long resolvedToday = taskRepository.countResolvedTodayByScope(scope, startOfDay);
        return new TaskSummaryDTO(totalOpen, urgentCount, resolvedToday);
    }

    /**
     * Cross-tenant KPI summary for B2B tenant support tickets.
     * Scoped exclusively to TENANT_TO_PLATFORM across all tenants.
     */
    public TaskSummaryDTO getSupportTicketsSummary() {
        disableOrgFilter();
        long totalOpen = taskRepository.countOpenTasksByScope(TaskScope.TENANT_TO_PLATFORM, TERMINAL_STATUSES);
        long urgentCount = taskRepository.countByScopeAndPriorityAndStatusNotIn(TaskScope.TENANT_TO_PLATFORM, TaskPriority.URGENT, TERMINAL_STATUSES);
        LocalDateTime startOfDay = LocalDate.now().atStartOfDay();
        long resolvedToday = taskRepository.countResolvedTodayByScope(TaskScope.TENANT_TO_PLATFORM, startOfDay);
        return new TaskSummaryDTO(totalOpen, urgentCount, resolvedToday);
    }

    /**
     * Isolated KPI summary for platform engineering issues (strictly excluding PROJECT container types).
     */
    public TaskSummaryDTO getEngineeringIssuesSummary() {
        long totalOpen = taskRepository.countOpenIssuesByScope(TaskScope.PLATFORM_INTERNAL, TERMINAL_STATUSES);
        long urgentCount = taskRepository.countUrgentIssuesByScope(TaskScope.PLATFORM_INTERNAL, TaskPriority.URGENT, TERMINAL_STATUSES);
        LocalDateTime startOfDay = LocalDate.now().atStartOfDay();
        long resolvedToday = taskRepository.countResolvedIssuesTodayByScope(TaskScope.PLATFORM_INTERNAL, startOfDay);
        return new TaskSummaryDTO(totalOpen, urgentCount, resolvedToday);
    }

    /**
     * Isolated KPI summary for workspace plans, ideas & projects.
     */
    public WorkspacePlansSummaryDTO getWorkspacePlansSummary() {
        long totalPlans = taskRepository.countTotalPlansByScope(TaskScope.PLATFORM_INTERNAL);
        long activeInitiatives = taskRepository.countActivePlansByScope(TaskScope.PLATFORM_INTERNAL, TERMINAL_STATUSES);
        long completedPlans = taskRepository.countCompletedPlansByScope(TaskScope.PLATFORM_INTERNAL, TERMINAL_STATUSES);
        long atRiskCount = taskRepository.countAtRiskPlansByScope(TaskScope.PLATFORM_INTERNAL, LocalDateTime.now(), TERMINAL_STATUSES);
        return new WorkspacePlansSummaryDTO(totalPlans, activeInitiatives, completedPlans, atRiskCount);
    }

    // ─── Mutating operations ────────────────────────────────────────────────────

    @Transactional
    @AuditRequired(
            action = "TASK_CREATED",
            resourceType = "TASK",
            logGroup = "OPERATIONS",
            category = "TASK",
            resourceIdExpression = "#result != null && #result.obsidianRef != null && !#result.obsidianRef.isBlank() ? #result.obsidianRef : (#result != null && #result.id != null ? #result.id.toString() : '')"
    )
    public Task create(CreateTaskRequest request, String reporterId, UUID organizationId, boolean isSuperAdmin) {
        Organization org = organizationRepository.findById(organizationId)
                .orElseThrow(() -> new EntityNotFoundException("Organization tidak ditemukan: " + organizationId));

        // ── Air-Gap Guard: Super Admin cannot create TENANT_INTERNAL tasks ──────
        // Only a genuine tenant caller (with a real organization_id JWT claim) may do so.
        TaskScope resolvedScope = resolveScope(request.scope(), isSuperAdmin);

        UUID resolvedProjectId = request.projectId();
        if (resolvedProjectId == null && "PROJECT".equalsIgnoreCase(request.referenceType())
                && request.referenceId() != null && !request.referenceId().isBlank()) {
            try {
                resolvedProjectId = UUID.fromString(request.referenceId().trim());
            } catch (IllegalArgumentException ignored) {
                resolvedProjectId = null;
            }
        }
        // Verify projectId belongs to caller organization (prevents cross-tenant project_id spoofing)
        if (resolvedProjectId != null && projectRepository != null) {
            UUID pid = resolvedProjectId;
            boolean belongsToOrg = projectRepository.findById(pid)
                    .map(p -> p.getOrganization() != null && organizationId.equals(p.getOrganization().getId()))
                    .orElse(false);
            if (!belongsToOrg) {
                throw new AccessDeniedException("Target project does not belong to the active organization");
            }
        }

        String rawSource = request.ticketSource() != null ? request.ticketSource().trim().toUpperCase() : "MANUAL";
        String resolvedSource = VALID_TICKET_SOURCES.contains(rawSource) ? rawSource : "MANUAL";

        Task task = Task.builder()
                .type(request.type())
                .status(TaskStatus.TODO)
                .priority(request.priority() != null ? request.priority() : TaskPriority.NORMAL)
                .title(request.title())
                .description(request.description())
                .reporterId(reporterId)
                .assigneeId(request.assigneeId())
                .organization(org)
                .projectId(resolvedProjectId)
                .ticketSource(resolvedSource)
                .referenceType(request.referenceType())
                .referenceId(request.referenceId())
                .parentTaskId(request.parentTaskId())
                .dueDate(request.dueDate())
                .locationGeom(toPoint(request.coordinates()))
                .scope(resolvedScope)
                .build();

        // Auto-generate or assign Obsidian reference
        if (request.obsidianRef() != null && !request.obsidianRef().isBlank()) {
            task.setObsidianRef(request.obsidianRef().trim());
        } else if (request.parentTaskId() != null) {
            taskRepository.findById(request.parentTaskId()).ifPresent(parent -> {
                if (parent.getObsidianRef() != null) {
                    task.setObsidianRef(parent.getObsidianRef());
                }
            });
        }
        if (task.getObsidianRef() == null || task.getObsidianRef().isBlank()) {
            task.setObsidianRef(generateReferenceCode(task.getType(), task.getScope(), organizationId, task.getReferenceType()));
        }

        Task saved = taskRepository.save(task);
        log.info("[TaskService] Created {} task id={} orgId={} scope={}",
                request.type(), saved.getId(), organizationId, resolvedScope);

        // Publish to Redis "obsidian:sync" queue for gateway-task worker
        publishSyncEvent(saved);

        // Publish event for SSE notification pipeline
        eventPublisher.publishEvent(new TaskCreatedEvent(this, saved));

        // Dispatch Zero-PII native mobile push if task is assigned to a field technician
        if (fieldPushNotificationService != null && saved.getAssigneeId() != null && !saved.getAssigneeId().isBlank()) {
            fieldPushNotificationService.triggerTaskAssigned(saved);
        }

        return saved;
    }

    @Transactional
    @AuditRequired(
            action = "TASK_STATUS_CHANGED",
            resourceType = "TASK",
            logGroup = "OPERATIONS",
            category = "TASK",
            resourceIdExpression = "#id.toString()"
    )
    public Task update(UUID id, UpdateTaskRequest request) {
        Task task = findById(id);
        String previousAssigneeId = task.getAssigneeId();

        if (request.title() != null) task.setTitle(request.title());
        if (request.description() != null) task.setDescription(request.description());
        if (request.priority() != null) task.setPriority(request.priority());
        if (request.assigneeId() != null) task.setAssigneeId(request.assigneeId());
        if (request.referenceType() != null) task.setReferenceType(request.referenceType());
        if (request.referenceId() != null) task.setReferenceId(request.referenceId());
        if (request.dueDate() != null) task.setDueDate(request.dueDate());
        if (request.coordinates() != null) task.setLocationGeom(toPoint(request.coordinates()));

        // Auto-set resolvedAt timestamp when status transitions to RESOLVED
        if (request.status() != null) {
            task.setStatus(request.status());
            if (request.status() == TaskStatus.RESOLVED && task.getResolvedAt() == null) {
                task.setResolvedAt(LocalDateTime.now());
            }
        }

        Task saved = taskRepository.save(task);
        publishSyncEvent(saved);
        if (fieldPushNotificationService != null
                && saved.getAssigneeId() != null
                && !saved.getAssigneeId().isBlank()
                && !saved.getAssigneeId().equals(previousAssigneeId)) {
            fieldPushNotificationService.triggerTaskAssigned(saved);
        }
        if (aiKnowledgeEventPublisher != null
                && saved.getScope() == TaskScope.TENANT_INTERNAL
                && saved.getOrganization() != null
                && (saved.getStatus() == TaskStatus.RESOLVED || saved.getStatus() == TaskStatus.CLOSED)) {
            aiKnowledgeEventPublisher.publishIncidentResolved(
                    saved.getOrganization().getId(),
                    saved.getProjectId(),
                    "ticket:" + saved.getId()
            );
        }
        return saved;
    }

    @Transactional
    @AuditRequired(
            action = "TASK_ASSIGNED",
            resourceType = "TASK",
            logGroup = "OPERATIONS",
            category = "TASK",
            resourceIdExpression = "#id.toString()"
    )
    public Task assignTask(UUID id, String assigneeId) {
        Task task = findById(id);
        task.setAssigneeId(assigneeId);
        Task saved = taskRepository.save(task);
        publishSyncEvent(saved);
        if (fieldPushNotificationService != null && saved.getAssigneeId() != null && !saved.getAssigneeId().isBlank()) {
            fieldPushNotificationService.triggerTaskAssigned(saved);
        }
        return saved;
    }

    @org.springframework.beans.factory.annotation.Autowired(required = false)
    private com.company.ftthgis.domain.ai.service.AiKnowledgeEventPublisher aiKnowledgeEventPublisher;

    @org.springframework.beans.factory.annotation.Autowired(required = false)
    private com.company.ftthgis.domain.field.service.FieldPushNotificationService fieldPushNotificationService;

    @Transactional
    @AuditRequired(
            action = "TASK_RESOLVED",
            resourceType = "TASK",
            logGroup = "OPERATIONS",
            category = "TASK",
            resourceIdExpression = "#id.toString()"
    )
    public Task resolveTask(UUID id) {
        Task task = findById(id);
        task.setStatus(TaskStatus.RESOLVED);
        task.setResolvedAt(LocalDateTime.now());
        Task saved = taskRepository.save(task);
        publishSyncEvent(saved);
        if (aiKnowledgeEventPublisher != null && saved.getScope() == TaskScope.TENANT_INTERNAL && saved.getOrganization() != null) {
            aiKnowledgeEventPublisher.publishIncidentResolved(
                    saved.getOrganization().getId(),
                    saved.getProjectId(),
                    "ticket:" + saved.getId()
            );
        }
        return saved;
    }

    @Transactional
    @AuditRequired(
            action = "TASK_DELETED",
            resourceType = "TASK",
            logGroup = "OPERATIONS",
            severity = "WARN",
            category = "TASK",
            resourceIdExpression = "#id.toString()"
    )
    public void delete(UUID id) {
        Task task = findById(id);
        List<Task> subtasks = taskRepository.findByParentTaskId(id);
        if (subtasks != null && !subtasks.isEmpty()) {
            log.info("[TaskService] Cascade deleting {} subtasks for parent task id={}", subtasks.size(), id);
            taskRepository.deleteAll(subtasks);
        }
        taskRepository.delete(task);
        log.warn("[TaskService] Deleted task id={}", id);
    }

    @Transactional
    @AuditRequired(
            action = "TASK_COMMENT_ADDED",
            resourceType = "TASK_COMMENT",
            logGroup = "OPERATIONS",
            category = "TASK",
            resourceIdExpression = "#taskId.toString()"
    )
    public TaskComment addComment(UUID taskId, CreateCommentRequest request, String authorId) {
        Task task = findById(taskId);
        TaskComment comment = TaskComment.builder()
                .task(task)
                .authorId(authorId)
                .content(request.content())
                .build();
        return commentRepository.save(comment);
    }

    @Transactional(readOnly = true)
    public List<Task> findSubTasks(UUID parentTaskId) {
        findById(parentTaskId); // Verify caller owns parent task before returning subtasks (BUG-SEC-F4-10)
        return taskRepository.findByParentTaskId(parentTaskId);
    }

    // ─── Hibernate Filter management ────────────────────────────────────────────

    /**
     * Enable the Hibernate organization filter.
     * Must be called before any query for non-super-admin users.
     */
    public void enableOrgFilter(String organizationId) {
        Session session = entityManager.unwrap(Session.class);
        Filter filter = session.enableFilter("organizationFilter");
        filter.setParameter("organizationId", organizationId);
    }

    /**
     * Disable the Hibernate organization filter.
     * Used for Super Admin to view all tenants' tasks.
     */
    public void disableOrgFilter() {
        Session session = entityManager.unwrap(Session.class);
        session.disableFilter("organizationFilter");
    }

    // ─── Private helpers ────────────────────────────────────────────────────────

    /**
     * Build a PostGIS Point from optional [lng, lat] coordinates array.
     * Returns null if coordinates are not provided.
     */
    private org.locationtech.jts.geom.Point toPoint(Double[] coordinates) {
        if (coordinates == null || coordinates.length < 2) return null;
        return GEO.createPoint(new Coordinate(coordinates[0], coordinates[1]));
    }

    /**
     * Generate canonical reference codes:
     * - Projects: {@code PRJ-YYYY-MM-NNN} (e.g. PRJ-2026-10-001)
     * - Plans: {@code PLN-YYYY-MM-NNN}
     * - Ideas: {@code IDEA-YYYY-MM-NNN}
     * - Docs: {@code DOC-YYYY-MM-NNN}
     * - B2B Tenant Support Tickets: {@code TKT-YYYY-NNNN} (e.g. TKT-2026-0001)
     * - Platform Engineering Issues: {@code ISS-YYYY-NNNN} (e.g. ISS-2026-0001)
     */
    public String generateReferenceCode(TaskType type, TaskScope scope, UUID orgId) {
        return generateReferenceCode(type, scope, orgId, null);
    }

    public String generateReferenceCode(TaskType type, TaskScope scope, UUID orgId, String referenceType) {
        int year = LocalDate.now().getYear();
        if (type == TaskType.PROJECT) {
            int month = LocalDate.now().getMonthValue();
            long seq = taskRepository.countTasksForMonth(orgId, TaskType.PROJECT, year, month) + 1;
            String prefix = "PRJ";
            if (referenceType != null && !referenceType.isBlank()) {
                switch (referenceType.trim().toUpperCase()) {
                    case "IDEA" -> prefix = "IDEA";
                    case "PLAN" -> prefix = "PLN";
                    case "DOC" -> prefix = "DOC";
                    default -> prefix = "PRJ";
                }
            }
            return String.format("%s-%d-%s-%03d", prefix, year, OBS_MONTH_FMT.format(LocalDate.now()), seq);
        } else if (scope == TaskScope.TENANT_TO_PLATFORM) {
            long seq = taskRepository.countTasksForYear(TaskScope.TENANT_TO_PLATFORM, year) + 1;
            return String.format("TKT-%d-%04d", year, seq);
        } else {
            long seq = taskRepository.countTasksForYear(TaskScope.PLATFORM_INTERNAL, year) + 1;
            return String.format("ISS-%d-%04d", year, seq);
        }
    }

    /** List internal platform workspace projects (filtered by type=PROJECT, scope=PLATFORM_INTERNAL). */
    public Page<Task> findProjects(Pageable pageable) {
        return taskRepository.findByScopeAndType(TaskScope.PLATFORM_INTERNAL, TaskType.PROJECT, pageable);
    }

    /** Dynamic filter for Workspace Plans, Ideas & Specs with query parameters. */
    public Page<Task> findWorkspacePlans(
            String search,
            TaskStatus status,
            TaskPriority priority,
            String type,
            String view,
            Pageable pageable
    ) {
        Specification<Task> spec = (root, query, cb) -> {
            List<Predicate> predicates = new ArrayList<>();
            predicates.add(cb.equal(root.get("scope"), TaskScope.PLATFORM_INTERNAL));
            predicates.add(cb.equal(root.get("type"), TaskType.PROJECT));

            if (search != null && !search.isBlank()) {
                String pattern = "%" + search.trim().toLowerCase() + "%";
                predicates.add(cb.or(
                        cb.like(cb.lower(root.get("title")), pattern),
                        cb.like(cb.lower(root.get("obsidianRef")), pattern)
                ));
            }

            if (status != null) {
                predicates.add(cb.equal(root.get("status"), status));
            }

            if (priority != null) {
                predicates.add(cb.equal(root.get("priority"), priority));
            }

            if (type != null && !type.isBlank() && !"ALL".equalsIgnoreCase(type)) {
                predicates.add(cb.equal(cb.upper(root.get("referenceType")), type.trim().toUpperCase()));
            }

            if (view != null && !view.isBlank()) {
                switch (view.toLowerCase()) {
                    case "active", "projects" -> predicates.add(root.get("status").in(TERMINAL_STATUSES).not());
                    case "plans" -> predicates.add(cb.equal(cb.upper(root.get("referenceType")), "PLAN"));
                    case "ideas" -> predicates.add(cb.equal(cb.upper(root.get("referenceType")), "IDEA"));
                    case "docs" -> predicates.add(cb.equal(cb.upper(root.get("referenceType")), "DOC"));
                    case "urgent" -> {
                        predicates.add(root.get("priority").in(TaskPriority.URGENT, TaskPriority.HIGH));
                        predicates.add(root.get("status").in(TERMINAL_STATUSES).not());
                    }
                    case "resolved" -> predicates.add(root.get("status").in(TERMINAL_STATUSES));
                }
            }

            return cb.and(predicates.toArray(new Predicate[0]));
        };

        return taskRepository.findAll(spec, pageable);
    }

    /** List internal platform engineering issues (filtered by type!=PROJECT, scope=PLATFORM_INTERNAL). */
    public Page<Task> findEngineeringIssues(Pageable pageable) {
        return taskRepository.findByScopeAndTypeNot(TaskScope.PLATFORM_INTERNAL, TaskType.PROJECT, pageable);
    }

    /** Dynamic filter for Workspace Engineering Issues with query parameters. */
    public Page<Task> findWorkspaceIssues(
            String search,
            TaskStatus status,
            TaskPriority priority,
            String view,
            String assigneeId,
            Pageable pageable
    ) {
        Specification<Task> spec = (root, query, cb) -> {
            List<Predicate> predicates = new ArrayList<>();
            predicates.add(cb.equal(root.get("scope"), TaskScope.PLATFORM_INTERNAL));
            predicates.add(cb.notEqual(root.get("type"), TaskType.PROJECT));

            if (search != null && !search.isBlank()) {
                String pattern = "%" + search.trim().toLowerCase() + "%";
                predicates.add(cb.or(
                        cb.like(cb.lower(root.get("title")), pattern),
                        cb.like(cb.lower(root.get("obsidianRef")), pattern)
                ));
            }

            if (status != null) {
                predicates.add(cb.equal(root.get("status"), status));
            }

            if (priority != null) {
                predicates.add(cb.equal(root.get("priority"), priority));
            }

            if (assigneeId != null && !assigneeId.isBlank()) {
                if ("__unassigned__".equalsIgnoreCase(assigneeId)) {
                    predicates.add(cb.or(cb.isNull(root.get("assigneeId")), cb.equal(root.get("assigneeId"), "")));
                } else {
                    predicates.add(cb.equal(root.get("assigneeId"), assigneeId));
                }
            }

            if (view != null && !view.isBlank()) {
                switch (view.toLowerCase()) {
                    case "active" -> predicates.add(root.get("status").in(TERMINAL_STATUSES).not());
                    case "urgent" -> {
                        predicates.add(root.get("priority").in(TaskPriority.URGENT, TaskPriority.HIGH));
                        predicates.add(root.get("status").in(TERMINAL_STATUSES).not());
                    }
                    case "no-assignee" -> predicates.add(cb.or(cb.isNull(root.get("assigneeId")), cb.equal(root.get("assigneeId"), "")));
                    case "overdue" -> {
                        predicates.add(cb.isNotNull(root.get("dueDate")));
                        predicates.add(cb.lessThan(root.get("dueDate"), LocalDateTime.now()));
                        predicates.add(root.get("status").in(TERMINAL_STATUSES).not());
                    }
                    case "resolved" -> predicates.add(root.get("status").in(TERMINAL_STATUSES));
                }
            }

            return cb.and(predicates.toArray(new Predicate[0]));
        };

        return taskRepository.findAll(spec, pageable);
    }

    /**
     * Escalates a B2B tenant support ticket into an internal platform engineering issue.
     * The issue is created in scope PLATFORM_INTERNAL, attached to sentinel platform org,
     * referencing the support ticket, without leaking tenant internal secrets.
     */
    @Transactional
    @AuditRequired(
            action = "TICKET_ESCALATED_TO_ISSUE",
            resourceType = "TASK",
            logGroup = "OPERATIONS",
            category = "SUPPORT",
            resourceIdExpression = "#ticketId.toString()"
    )
    public Task escalateTicketToIssue(
            UUID ticketId,
            String title,
            String description,
            TaskPriority priority,
            String assigneeId,
            String reporterId
    ) {
        disableOrgFilter();
        Task ticket = taskRepository.findById(ticketId)
                .orElseThrow(() -> new EntityNotFoundException("Support Ticket tidak ditemukan: " + ticketId));

        if (ticket.getScope() != TaskScope.TENANT_TO_PLATFORM) {
            throw new IllegalArgumentException("Hanya B2B Support Ticket (TENANT_TO_PLATFORM) yang dapat dieskalasikan ke Engineering Issue.");
        }

        String issueTitle = (title != null && !title.isBlank())
                ? title
                : String.format("[Escalated from %s] %s", ticket.getObsidianRef(), ticket.getTitle());

        String issueDescription = (description != null && !description.isBlank())
                ? description
                : String.format("Dieskalasikan dari B2B Support Ticket: %s\nTenant: %s\n\nDeskripsi Asli:\n%s",
                ticket.getObsidianRef(),
                ticket.getOrganization() != null ? ticket.getOrganization().getName() : "-",
                ticket.getDescription());

        TaskPriority issuePriority = priority != null ? priority : ticket.getPriority();

        CreateTaskRequest issueRequest = new CreateTaskRequest(
                TaskType.TICKET,
                issueTitle,
                issueDescription,
                issuePriority,
                assigneeId,
                "TICKET",
                ticket.getObsidianRef() != null ? ticket.getObsidianRef() : ticket.getId().toString(),
                null,
                null,
                null,
                null,
                TaskScope.PLATFORM_INTERNAL
        );

        UUID rootOrgId = resolvePlatformRootOrgId();
        enableOrgFilter(rootOrgId.toString());
        Task createdIssue = create(issueRequest, reporterId, rootOrgId, true);

        // Tambahkan komentar jejak eskalasi pada Support Ticket
        disableOrgFilter();
        CreateCommentRequest commentReq = new CreateCommentRequest(
                String.format("Tiket ini telah dieskalasikan menjadi Engineering Issue internal: **%s** (%s)",
                        createdIssue.getObsidianRef(), createdIssue.getTitle())
        );
        addComment(ticketId, commentReq, reporterId);

        log.info("[TaskService] Escalated ticket {} ({}) to engineering issue {} ({})",
                ticket.getId(), ticket.getObsidianRef(), createdIssue.getId(), createdIssue.getObsidianRef());

        return createdIssue;
    }

    /**
     * Menghitung metrik SLA untuk antrean Support Ticket (TENANT_TO_PLATFORM).
     */
    public SupportSlaMetricsDTO getSupportSlaMetrics() {
        disableOrgFilter();
        long total = taskRepository.countByScope(TaskScope.TENANT_TO_PLATFORM);
        long open = taskRepository.countOpenTasksByScope(TaskScope.TENANT_TO_PLATFORM, TERMINAL_STATUSES);
        long urgent = taskRepository.countByScopeAndPriorityAndStatusNotIn(
                TaskScope.TENANT_TO_PLATFORM, TaskPriority.URGENT, TERMINAL_STATUSES);
        long resolved = taskRepository.countByScopeAndStatusIn(
                TaskScope.TENANT_TO_PLATFORM, TERMINAL_STATUSES);

        double complianceRate = total > 0
                ? Math.round(((double) (total - urgent) / total * 100.0) * 10.0) / 10.0
                : 100.0;

        // Dynamic calculation of average resolution time from real resolved tasks
        List<Task> resolvedTasks = taskRepository.findResolvedTasksWithTimestamps(
                TaskScope.TENANT_TO_PLATFORM, TERMINAL_STATUSES);
        double avgResolutionHours = 0.0;
        if (resolvedTasks != null && !resolvedTasks.isEmpty()) {
            long totalSeconds = 0;
            long count = 0;
            for (Task t : resolvedTasks) {
                if (t.getCreatedAt() != null && t.getResolvedAt() != null) {
                    long secs = java.time.Duration.between(t.getCreatedAt(), t.getResolvedAt()).getSeconds();
                    if (secs >= 0) {
                        totalSeconds += secs;
                        count++;
                    }
                }
            }
            if (count > 0) {
                avgResolutionHours = Math.round(((double) totalSeconds / count / 3600.0) * 10.0) / 10.0;
            }
        }

        // Sev 1 (Critical - URGENT priority)
        long sev1Total = taskRepository.countByScopeAndPriority(TaskScope.TENANT_TO_PLATFORM, TaskPriority.URGENT);
        long sev1Open = urgent;
        long sev1Resolved = taskRepository.countByScopeAndPriorityAndStatusIn(
                TaskScope.TENANT_TO_PLATFORM, TaskPriority.URGENT, TERMINAL_STATUSES);
        double sev1Rate = sev1Total > 0
                ? Math.round(((double) (sev1Total - sev1Open) / sev1Total * 100.0) * 10.0) / 10.0
                : 100.0;

        // Sev 2 (Major - HIGH priority)
        long sev2Total = taskRepository.countByScopeAndPriority(TaskScope.TENANT_TO_PLATFORM, TaskPriority.HIGH);
        long sev2Open = taskRepository.countByScopeAndPriorityAndStatusNotIn(
                TaskScope.TENANT_TO_PLATFORM, TaskPriority.HIGH, TERMINAL_STATUSES);
        long sev2Resolved = taskRepository.countByScopeAndPriorityAndStatusIn(
                TaskScope.TENANT_TO_PLATFORM, TaskPriority.HIGH, TERMINAL_STATUSES);
        double sev2Rate = sev2Total > 0
                ? Math.round(((double) (sev2Total - sev2Open) / sev2Total * 100.0) * 10.0) / 10.0
                : 100.0;

        // Sev 3 (Normal - NORMAL & LOW priority)
        long sev3Total = taskRepository.countByScopeAndPriorityIn(
                TaskScope.TENANT_TO_PLATFORM, List.of(TaskPriority.NORMAL, TaskPriority.LOW));
        long sev3Open = taskRepository.countByScopeAndPriorityInAndStatusNotIn(
                TaskScope.TENANT_TO_PLATFORM, List.of(TaskPriority.NORMAL, TaskPriority.LOW), TERMINAL_STATUSES);
        long sev3Resolved = taskRepository.countByScopeAndPriorityInAndStatusIn(
                TaskScope.TENANT_TO_PLATFORM, List.of(TaskPriority.NORMAL, TaskPriority.LOW), TERMINAL_STATUSES);
        double sev3Rate = sev3Total > 0
                ? Math.round(((double) (sev3Total - sev3Open) / sev3Total * 100.0) * 10.0) / 10.0
                : 100.0;

        return new SupportSlaMetricsDTO(
                total, open, resolved, urgent, complianceRate, avgResolutionHours,
                sev1Total, sev1Open, sev1Resolved, sev1Rate,
                sev2Total, sev2Open, sev2Resolved, sev2Rate,
                sev3Total, sev3Open, sev3Resolved, sev3Rate
        );
    }

    /**
     * Publish task synchronization event to Redis "obsidian:sync" queue.
     * Applicable to PROJECT type tasks or HIGH/URGENT ticketing tasks.
     */
    private void publishSyncEvent(Task task) {
        if (task.getType() == TaskType.PROJECT ||
            task.getPriority() == TaskPriority.HIGH ||
            task.getPriority() == TaskPriority.URGENT) {
            try {
                Map<String, Object> payload = buildSyncPayload(task);
                redisTemplate.opsForList().leftPush("obsidian:sync", payload);
                log.info("[TaskService] Published sync event for task id={} ref={}", task.getId(), task.getObsidianRef());
            } catch (Exception e) {
                log.error("[TaskService] Failed to publish sync event for task id={}", task.getId(), e);
            }
        }
    }

    /**
     * Construct a detailed map payload for the Obsidian Sync Worker.
     */
    /**
     * Resolve the effective scope for a new task.
     * Enforces the Air-Gap rule: Super Admin CANNOT create TENANT_INTERNAL tasks.
     */
    private TaskScope resolveScope(TaskScope requested, boolean isSuperAdmin) {
        if (isSuperAdmin) {
            if (requested == TaskScope.TENANT_INTERNAL) {
                throw new AccessDeniedException(
                        "Super Admin tidak diperkenankan membuat task dengan scope TENANT_INTERNAL. " +
                        "Gunakan scope PLATFORM_INTERNAL atau TENANT_TO_PLATFORM.");
            }
            // Default to PLATFORM_INTERNAL if not specified
            return requested != null ? requested : TaskScope.PLATFORM_INTERNAL;
        }
        // Tenant callers: default to TENANT_INTERNAL
        return requested != null ? requested : TaskScope.TENANT_INTERNAL;
    }

    private Map<String, Object> buildSyncPayload(Task task) {
        Map<String, Object> payload = new HashMap<>();

        payload.put("taskId", task.getObsidianRef() != null ? task.getObsidianRef() : task.getId().toString());
        payload.put("taskType", task.getType().name());
        payload.put("status", task.getStatus().name());
        payload.put("priority", task.getPriority().name());
        // Scope determines the Obsidian vault folder destination in gateway-task worker
        payload.put("scope", task.getScope() != null ? task.getScope().name() : TaskScope.PLATFORM_INTERNAL.name());

        Organization org = task.getOrganization();
        String tenantName = "K2NET Platform";
        String tenantSlug = "system";
        if (task.getScope() == TaskScope.TENANT_INTERNAL || task.getScope() == TaskScope.TENANT_TO_PLATFORM) {
            if (org != null) {
                tenantName = org.getName() != null ? org.getName() : "";
                tenantSlug = (org.getSlug() != null && !org.getSlug().isBlank() && !"default".equalsIgnoreCase(org.getSlug()))
                        ? org.getSlug() : "system";
            }
        }
        payload.put("tenantName", tenantName);
        payload.put("tenantSlug", tenantSlug);

        String reporterName = "Belum diketahui";
        if (task.getReporterId() != null) {
            try {
                UUID reporterUuid = UUID.fromString(task.getReporterId());
                reporterName = userRepository.findById(reporterUuid)
                        .map(u -> u.getFullName() != null ? u.getFullName() + " (" + u.getUsername() + ")" : u.getUsername())
                        .orElse(task.getReporterId());
            } catch (Exception e) {
                reporterName = task.getReporterId();
            }
        }
        payload.put("reporterName", reporterName);

        String assigneeName = "Belum ditugaskan";
        if (task.getAssigneeId() != null) {
            try {
                UUID assigneeUuid = UUID.fromString(task.getAssigneeId());
                assigneeName = userRepository.findById(assigneeUuid)
                        .map(u -> u.getFullName() != null ? u.getFullName() + " (" + u.getUsername() + ")" : u.getUsername())
                        .orElse(task.getAssigneeId());
            } catch (Exception e) {
                assigneeName = task.getAssigneeId();
            }
        }
        payload.put("assigneeName", assigneeName);

        payload.put("referenceType", task.getReferenceType() != null ? task.getReferenceType() : "");
        payload.put("referenceId", task.getReferenceId() != null ? task.getReferenceId() : "");
        payload.put("dueDate", task.getDueDate() != null ? task.getDueDate().toLocalDate().toString() : "");
        payload.put("createdAt", task.getCreatedAt() != null ? task.getCreatedAt().toString() : LocalDateTime.now().toString());
        payload.put("title", task.getTitle());
        payload.put("description", task.getDescription() != null ? task.getDescription() : "");
        payload.put("obsidianRef", task.getObsidianRef() != null ? task.getObsidianRef() : "");

        return payload;
    }
}
