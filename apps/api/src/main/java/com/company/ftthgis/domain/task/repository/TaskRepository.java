package com.company.ftthgis.domain.task.repository;

import com.company.ftthgis.domain.task.entity.Task;
import com.company.ftthgis.domain.task.entity.TaskPriority;
import com.company.ftthgis.domain.task.entity.TaskScope;
import com.company.ftthgis.domain.task.entity.TaskStatus;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.JpaSpecificationExecutor;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.stereotype.Repository;

import java.time.LocalDateTime;
import java.util.List;
import java.util.UUID;

@Repository
public interface TaskRepository extends JpaRepository<Task, UUID>, JpaSpecificationExecutor<Task> {

    /** All tasks for a tenant, paginated. Hibernate Filter handles org scoping. */
    Page<Task> findAll(Pageable pageable);

    /** Count tasks not in terminal states — for KPI summary card. */
    @Query("SELECT COUNT(t) FROM Task t WHERE t.status NOT IN :terminalStatuses")
    long countOpenTasks(@Param("terminalStatuses") List<TaskStatus> terminalStatuses);

    /** Count tasks by scope not in terminal states — for scope-isolated KPI card. */
    @Query("SELECT COUNT(t) FROM Task t WHERE t.scope = :scope AND t.status NOT IN :terminalStatuses")
    long countOpenTasksByScope(
            @Param("scope") TaskScope scope,
            @Param("terminalStatuses") List<TaskStatus> terminalStatuses
    );

    /** Count URGENT tasks not in terminal states — for KPI alert badge. */
    @Query("SELECT COUNT(t) FROM Task t WHERE t.priority = :priority AND t.status NOT IN :terminalStatuses")
    long countByPriorityAndStatusNotIn(
            @Param("priority") TaskPriority priority,
            @Param("terminalStatuses") List<TaskStatus> terminalStatuses
    );

    /** Count URGENT tasks by scope not in terminal states. */
    @Query("SELECT COUNT(t) FROM Task t WHERE t.scope = :scope AND t.priority = :priority AND t.status NOT IN :terminalStatuses")
    long countByScopeAndPriorityAndStatusNotIn(
            @Param("scope") TaskScope scope,
            @Param("priority") TaskPriority priority,
            @Param("terminalStatuses") List<TaskStatus> terminalStatuses
    );

    /** Count tasks resolved today — for KPI resolved counter. */
    @Query("SELECT COUNT(t) FROM Task t WHERE t.status = 'RESOLVED' AND t.resolvedAt >= :startOfDay")
    long countResolvedToday(@Param("startOfDay") LocalDateTime startOfDay);

    /** Count tasks by scope resolved today. */
    @Query("SELECT COUNT(t) FROM Task t WHERE t.scope = :scope AND t.status = 'RESOLVED' AND t.resolvedAt >= :startOfDay")
    long countResolvedTodayByScope(
            @Param("scope") TaskScope scope,
            @Param("startOfDay") LocalDateTime startOfDay
    );

    @Query("SELECT t FROM Task t WHERE t.organization.id = :orgId AND t.scope = 'TENANT_INTERNAL' AND t.referenceType = 'CUSTOMER' AND t.referenceId = :customerId ORDER BY t.createdAt DESC")
    List<Task> findSubscriberTicketsByOrgAndCustomer(
            @Param("orgId") UUID orgId,
            @Param("customerId") String customerId
    );

    @Query("SELECT t FROM Task t WHERE t.organization.id = :orgId AND t.projectId = :projectId AND t.deletedAt IS NULL AND t.scope = 'TENANT_INTERNAL' AND t.status NOT IN :terminalStatuses ORDER BY t.createdAt DESC")
    List<Task> findActiveProjectTasksForField(
            @Param("orgId") UUID orgId,
            @Param("projectId") UUID projectId,
            @Param("terminalStatuses") List<TaskStatus> terminalStatuses,
            Pageable pageable
    );

    @Query("SELECT COUNT(t) FROM Task t WHERE t.organization.id = :orgId AND t.scope = 'TENANT_INTERNAL' AND t.referenceType = 'CUSTOMER' AND t.referenceId = :customerId AND t.status NOT IN ('RESOLVED', 'CLOSED')")
    long countOpenSubscriberTicketsByOrgAndCustomer(
            @Param("orgId") UUID orgId,
            @Param("customerId") String customerId
    );

    @Query("SELECT COUNT(t) FROM Task t WHERE t.organization.id = :orgId AND t.scope = 'TENANT_INTERNAL' AND t.referenceType = 'CUSTOMER' AND t.status NOT IN ('RESOLVED', 'CLOSED')")
    long countOpenSubscriberTicketsByOrg(@Param("orgId") UUID orgId);

    /** Count per-org and per-type for sequence generation (obsidianRef). */
    @Query("SELECT COUNT(t) FROM Task t WHERE t.organization.id = :orgId AND t.type = :type AND YEAR(t.createdAt) = :year AND MONTH(t.createdAt) = :month")
    long countTasksForMonth(
            @Param("orgId") UUID orgId,
            @Param("type") com.company.ftthgis.domain.task.entity.TaskType type,
            @Param("year") int year,
            @Param("month") int month
    );

    /** Count per-year and per-scope for sequence generation (ISS-YYYY-XXXX, TKT-YYYY-XXXX). */
    @Query("SELECT COUNT(t) FROM Task t WHERE t.scope = :scope AND YEAR(t.createdAt) = :year")
    long countTasksForYear(
            @Param("scope") TaskScope scope,
            @Param("year") int year
    );

    /** Fetch all tasks having non-null geometry for spatial map integration. */
    @Query("SELECT t FROM Task t WHERE t.locationGeom IS NOT NULL")
    List<Task> findAllWithLocation();

    /** Fetch project-scoped tasks having non-null geometry (V121). */
    @Query("SELECT t FROM Task t WHERE t.locationGeom IS NOT NULL AND t.projectId = :projectId")
    List<Task> findAllWithLocationByProjectId(@Param("projectId") UUID projectId);

    /** Project-scoped counts for Trouble Ticket Management KPI cards (V121). */
    @Query("SELECT COUNT(t) FROM Task t WHERE t.organization.id = :orgId AND t.scope = 'TENANT_INTERNAL' AND t.projectId = :projectId")
    long countProjectTickets(@Param("orgId") UUID orgId, @Param("projectId") UUID projectId);

    @Query("SELECT COUNT(t) FROM Task t WHERE t.organization.id = :orgId AND t.scope = 'TENANT_INTERNAL' AND t.projectId = :projectId AND t.status IN :statuses")
    long countProjectTicketsByStatusIn(
            @Param("orgId") UUID orgId,
            @Param("projectId") UUID projectId,
            @Param("statuses") List<TaskStatus> statuses
    );

    /** Soft-archive resolved/closed tickets older than cutoff for a specific project (V121). */
    @org.springframework.data.jpa.repository.Modifying
    @Query("UPDATE Task t SET t.deletedAt = :now, t.deletedBy = :actor " +
           "WHERE t.organization.id = :orgId AND t.scope = 'TENANT_INTERNAL' " +
           "AND (:projectId IS NULL OR t.projectId = :projectId) " +
           "AND t.status IN ('RESOLVED', 'CLOSED') " +
           "AND COALESCE(t.resolvedAt, t.updatedAt, t.createdAt) < :cutoff " +
           "AND t.deletedAt IS NULL")
    int archiveResolvedTicketsBefore(
            @Param("orgId") UUID orgId,
            @Param("projectId") UUID projectId,
            @Param("cutoff") LocalDateTime cutoff,
            @Param("now") LocalDateTime now,
            @Param("actor") String actor
    );

    // ── Scope-based queries (Phase 5: Portal Isolation) ──────────────────────

    /** Filter tasks by a single scope value — paginated. Hibernate Filter scopes by org if active. */
    Page<Task> findByScope(TaskScope scope, Pageable pageable);

    /** Filter tasks by scope and status — used by Field Task Dispatcher (FE-03). */
    Page<Task> findByScopeAndStatus(TaskScope scope, TaskStatus status, Pageable pageable);

    /** Filter tasks by status — paginated. */
    Page<Task> findByStatus(TaskStatus status, Pageable pageable);

    /** Filter tasks matching any of the given scopes — used by studio-admin combined view. */
    Page<Task> findByScopeIn(List<TaskScope> scopes, Pageable pageable);

    /** Filter tasks by scope and specific task type (e.g. Workspace Projects). */
    Page<Task> findByScopeAndType(TaskScope scope, com.company.ftthgis.domain.task.entity.TaskType type, Pageable pageable);

    /** Filter tasks by scope excluding a task type (e.g. Engineering Issues excluding Projects). */
    Page<Task> findByScopeAndTypeNot(TaskScope scope, com.company.ftthgis.domain.task.entity.TaskType type, Pageable pageable);

    /** Find all sub-tasks belonging to a parent task. */
    List<Task> findByParentTaskId(UUID parentTaskId);

    /** JIT emergency access check for spatial asset modifications. */
    @Query("SELECT COUNT(t) > 0 FROM Task t WHERE t.assigneeId = :assigneeId AND t.referenceId = :referenceId AND t.status NOT IN ('RESOLVED', 'CLOSED')")
    boolean existsActiveAssignment(@Param("assigneeId") String assigneeId, @Param("referenceId") String referenceId);

    /** Org-scoped JIT emergency access check (BE-06: prevents cross-tenant code collision). */
    @Query("SELECT COUNT(t) > 0 FROM Task t WHERE t.organization.id = :orgId AND t.assigneeId = :assigneeId AND t.referenceId = :referenceId AND t.status NOT IN ('RESOLVED', 'CLOSED')")
    boolean existsActiveAssignmentForOrg(
            @Param("orgId") UUID orgId,
            @Param("assigneeId") String assigneeId,
            @Param("referenceId") String referenceId
    );

    /** Count total tasks by scope (across all tenants when org filter is disabled). */
    long countByScope(TaskScope scope);

    /** Count total tasks by scope matching given status list. */
    long countByScopeAndStatusIn(TaskScope scope, List<TaskStatus> statuses);

    /** Count open engineering issues excluding PROJECT container type. */
    @Query("SELECT COUNT(t) FROM Task t WHERE t.scope = :scope AND t.type != com.company.ftthgis.domain.task.entity.TaskType.PROJECT AND t.status NOT IN :terminalStatuses")
    long countOpenIssuesByScope(
            @Param("scope") TaskScope scope,
            @Param("terminalStatuses") List<TaskStatus> terminalStatuses
    );

    /** Count URGENT engineering issues excluding PROJECT container type. */
    @Query("SELECT COUNT(t) FROM Task t WHERE t.scope = :scope AND t.type != com.company.ftthgis.domain.task.entity.TaskType.PROJECT AND t.priority = :priority AND t.status NOT IN :terminalStatuses")
    long countUrgentIssuesByScope(
            @Param("scope") TaskScope scope,
            @Param("priority") TaskPriority priority,
            @Param("terminalStatuses") List<TaskStatus> terminalStatuses
    );

    /** Count resolved engineering issues today excluding PROJECT container type. */
    @Query("SELECT COUNT(t) FROM Task t WHERE t.scope = :scope AND t.type != com.company.ftthgis.domain.task.entity.TaskType.PROJECT AND t.status = 'RESOLVED' AND t.resolvedAt >= :startOfDay")
    long countResolvedIssuesTodayByScope(
            @Param("scope") TaskScope scope,
            @Param("startOfDay") LocalDateTime startOfDay
    );

    /** Count total workspace plans/projects. */
    @Query("SELECT COUNT(t) FROM Task t WHERE t.scope = :scope AND t.type = com.company.ftthgis.domain.task.entity.TaskType.PROJECT")
    long countTotalPlansByScope(@Param("scope") TaskScope scope);

    /** Count active workspace plans/projects (not in terminal statuses). */
    @Query("SELECT COUNT(t) FROM Task t WHERE t.scope = :scope AND t.type = com.company.ftthgis.domain.task.entity.TaskType.PROJECT AND t.status NOT IN :terminalStatuses")
    long countActivePlansByScope(
            @Param("scope") TaskScope scope,
            @Param("terminalStatuses") List<TaskStatus> terminalStatuses
    );

    /** Count completed workspace plans/projects (in terminal statuses). */
    @Query("SELECT COUNT(t) FROM Task t WHERE t.scope = :scope AND t.type = com.company.ftthgis.domain.task.entity.TaskType.PROJECT AND t.status IN :terminalStatuses")
    long countCompletedPlansByScope(
            @Param("scope") TaskScope scope,
            @Param("terminalStatuses") List<TaskStatus> terminalStatuses
    );

    /** Count at-risk workspace plans/projects (URGENT or overdue and not completed). */
    @Query("SELECT COUNT(t) FROM Task t WHERE t.scope = :scope AND t.type = com.company.ftthgis.domain.task.entity.TaskType.PROJECT AND (t.priority = com.company.ftthgis.domain.task.entity.TaskPriority.URGENT OR (t.dueDate IS NOT NULL AND t.dueDate < :now)) AND t.status NOT IN :terminalStatuses")
    long countAtRiskPlansByScope(
            @Param("scope") TaskScope scope,
            @Param("now") LocalDateTime now,
            @Param("terminalStatuses") List<TaskStatus> terminalStatuses
    );

    /** Count total tasks by scope and specific priority. */
    long countByScopeAndPriority(TaskScope scope, TaskPriority priority);

    /** Count total tasks by scope, priority, and terminal status list. */
    long countByScopeAndPriorityAndStatusIn(TaskScope scope, TaskPriority priority, List<TaskStatus> statuses);

    /** Count total tasks by scope and priority list. */
    long countByScopeAndPriorityIn(TaskScope scope, List<TaskPriority> priorities);

    /** Count total tasks by scope, priority list, and not in terminal status list. */
    long countByScopeAndPriorityInAndStatusNotIn(TaskScope scope, List<TaskPriority> priorities, List<TaskStatus> statuses);

    /** Count total tasks by scope, priority list, and in terminal status list. */
    long countByScopeAndPriorityInAndStatusIn(TaskScope scope, List<TaskPriority> priorities, List<TaskStatus> statuses);

    /** Find resolved tasks with timestamps to compute real average resolution time. */
    @Query("SELECT t FROM Task t WHERE t.scope = :scope AND t.status IN :terminalStatuses AND t.resolvedAt IS NOT NULL AND t.createdAt IS NOT NULL")
    List<Task> findResolvedTasksWithTimestamps(
            @Param("scope") TaskScope scope,
            @Param("terminalStatuses") List<TaskStatus> terminalStatuses
    );
}


