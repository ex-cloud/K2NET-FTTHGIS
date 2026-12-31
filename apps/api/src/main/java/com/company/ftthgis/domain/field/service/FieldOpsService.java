package com.company.ftthgis.domain.field.service;

import com.company.ftthgis.config.logging.AuditRequired;
import com.company.ftthgis.config.security.SpatialSecurityEvaluator;
import com.company.ftthgis.config.tenant.OrganizationContext;
import com.company.ftthgis.domain.bss.entity.SubscriberSubscription;
import com.company.ftthgis.domain.bss.repository.SubscriberSubscriptionRepository;
import com.company.ftthgis.domain.cad.dto.CadAnnotationDto;
import com.company.ftthgis.domain.cad.service.CadAnnotationService;
import com.company.ftthgis.domain.field.dto.FieldOpsDtos.*;
import com.company.ftthgis.domain.field.entity.FieldSyncReceipt;
import com.company.ftthgis.domain.field.entity.FieldWorkLog;
import com.company.ftthgis.domain.field.repository.FieldSyncReceiptRepository;
import com.company.ftthgis.domain.field.repository.FieldWorkLogRepository;
import com.company.ftthgis.domain.network.entity.ODP;
import com.company.ftthgis.domain.network.repository.ODPRepository;
import com.company.ftthgis.domain.task.entity.Task;
import com.company.ftthgis.domain.task.entity.TaskStatus;
import com.company.ftthgis.domain.task.repository.TaskRepository;
import com.company.ftthgis.domain.tenant.entity.Organization;
import com.company.ftthgis.domain.tenant.entity.Project;
import com.company.ftthgis.domain.tenant.repository.OrganizationRepository;
import com.company.ftthgis.domain.tenant.repository.ProjectRepository;
import com.company.ftthgis.domain.warehouse.entity.CpeOntAsset;
import com.company.ftthgis.domain.warehouse.repository.CpeOntAssetRepository;
import com.company.ftthgis.domain.warehouse.service.WarehouseService;
import com.company.ftthgis.service.TenantPackageSubscriptionService;
import jakarta.persistence.EntityNotFoundException;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.data.domain.PageRequest;
import org.springframework.http.HttpStatus;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.TransactionDefinition;
import org.springframework.transaction.UnexpectedRollbackException;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.util.StringUtils;
import org.springframework.web.server.ResponseStatusException;

import java.time.LocalDateTime;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.*;
import java.util.function.Supplier;

@Service
@RequiredArgsConstructor
@Transactional
@Slf4j
public class FieldOpsService {

    public static final String FIELD_TECH_FEATURE_KEY = "feature.mobility.field_technician";
    public static final double GEOFENCE_WARNING_METERS = 250.0;

    private static final double EARTH_RADIUS_METERS = 6_371_000.0;
    private static final int MAX_OFFLINE_TASKS = 200;
    private static final int MAX_OFFLINE_ONTS = 300;
    private static final int MAX_OFFLINE_SUBSCRIPTIONS = 300;
    private static final List<TaskStatus> TERMINAL_TASK_STATUSES = List.of(TaskStatus.RESOLVED, TaskStatus.CLOSED);
    private static final Set<String> VALID_ACTIONS = Set.of(
            "CHECK_IN", "OPTICAL_MEASUREMENT", "ONT_SCAN_INSTALL", "SURVEY_PHOTO", "STATUS_UPDATE", "CHECK_OUT"
    );

    private final FieldWorkLogRepository workLogRepository;
    private final FieldSyncReceiptRepository syncReceiptRepository;
    private final OrganizationRepository organizationRepository;
    private final ProjectRepository projectRepository;
    private final TaskRepository taskRepository;
    private final ODPRepository odpRepository;
    private final CpeOntAssetRepository ontAssetRepository;
    private final WarehouseService warehouseService;
    private final CadAnnotationService cadAnnotationService;
    private final TenantPackageSubscriptionService packageSubscriptionService;

    @Autowired(required = false)
    private SpatialSecurityEvaluator spatialSecurityEvaluator;

    @Autowired(required = false)
    private SubscriberSubscriptionRepository subscriberSubscriptionRepository;

    @Autowired(required = false)
    private PlatformTransactionManager transactionManager;

    // ── 1. Download Offline Pack (Scoped to Organization + Authorized Projects) ──

    @Transactional(readOnly = true)
    public FieldOfflinePackDto getOfflinePack(UUID requestedProjectId) {
        UUID orgId = requireOrgId();
        assertFieldOpsEntitlement(orgId);
        Organization org = organizationRepository.findById(orgId)
                .orElseThrow(() -> new EntityNotFoundException("Organization not found: " + orgId));

        List<Project> activeProjects = projectRepository.findByOrganizationIdAndStatus(orgId, Project.ProjectStatus.ACTIVE);
        List<Project> authorizedProjects = activeProjects.stream()
                .filter(p -> hasProjectFieldAccess(p.getId()))
                .toList();

        List<Project> targetProjects;
        UUID selectedProjectId = null;
        if (requestedProjectId != null) {
            Project match = authorizedProjects.stream()
                    .filter(p -> p.getId().equals(requestedProjectId))
                    .findFirst()
                    .orElseThrow(() -> new AccessDeniedException("Not authorized to download offline pack for target project."));
            targetProjects = List.of(match);
            selectedProjectId = match.getId();
        } else {
            targetProjects = authorizedProjects;
            if (authorizedProjects.size() == 1) {
                selectedProjectId = authorizedProjects.get(0).getId();
            }
        }

        List<FieldOfflineProjectItem> projectItems = authorizedProjects.stream()
                .map(p -> new FieldOfflineProjectItem(
                        p.getId(),
                        p.getName(),
                        p.getCode(),
                        p.getStatus() != null ? p.getStatus().name() : "ACTIVE"))
                .toList();

        List<FieldOfflineTaskItem> tasks = new ArrayList<>();
        List<FieldOfflineOdpItem> odps = new ArrayList<>();
        int perProjectTaskCap = targetProjects.isEmpty() ? 0 : Math.max(25, MAX_OFFLINE_TASKS / targetProjects.size());

        for (Project proj : targetProjects) {
            List<Task> projectTasks = taskRepository.findActiveProjectTasksForField(
                    orgId, proj.getId(), TERMINAL_TASK_STATUSES, PageRequest.of(0, perProjectTaskCap));
            for (Task t : projectTasks) {
                if (tasks.size() >= MAX_OFFLINE_TASKS) break;
                tasks.add(new FieldOfflineTaskItem(
                        t.getId(),
                        t.getProjectId(),
                        t.getTitle(),
                        t.getDescription(),
                        t.getStatus() != null ? t.getStatus().name() : TaskStatus.TODO.name(),
                        t.getPriority() != null ? t.getPriority().name() : "NORMAL",
                        t.getTicketSource(),
                        t.getAssigneeId(),
                        t.getLocationGeom() != null ? t.getLocationGeom().getY() : null,
                        t.getLocationGeom() != null ? t.getLocationGeom().getX() : null,
                        t.getDueDate(),
                        t.getCreatedAt()
                ));
            }

            List<ODP> projectOdps = odpRepository.findByOrganizationIdAndProjectIdOrderByCodeAsc(orgId, proj.getId());
            for (ODP o : projectOdps) {
                int total = o.getTotalPort() != null ? o.getTotalPort() : 8;
                int used = o.getUsedPort() != null ? o.getUsedPort() : 0;
                odps.add(new FieldOfflineOdpItem(
                        o.getId(),
                        proj.getId(),
                        o.getCode(),
                        o.getStatus(),
                        o.getAddress(),
                        total,
                        used,
                        Math.max(0, total - used),
                        o.getGeom() != null ? o.getGeom().getY() : null,
                        o.getGeom() != null ? o.getGeom().getX() : null
                ));
            }
        }

        List<FieldOfflineOntItem> onts = ontAssetRepository.findByOrganizationIdOrderByCreatedAtDesc(orgId).stream()
                .filter(o -> "IN_WAREHOUSE".equalsIgnoreCase(o.getStatus()) || "ASSIGNED_TECH".equalsIgnoreCase(o.getStatus()))
                .limit(MAX_OFFLINE_ONTS)
                .map(o -> new FieldOfflineOntItem(
                        o.getId(),
                        o.getSerialNumber(),
                        o.getMacAddress(),
                        o.getVendor(),
                        o.getModel(),
                        o.getStatus(),
                        o.getAssignedTechnician(),
                        o.getProject() != null ? o.getProject().getId() : null,
                        o.getWarehouseLocation()
                ))
                .toList();

        List<FieldOfflineSubscriptionItem> subscriptions = new ArrayList<>();
        if (subscriberSubscriptionRepository != null && !targetProjects.isEmpty()) {
            int perProjectSubCap = Math.max(30, MAX_OFFLINE_SUBSCRIPTIONS / targetProjects.size());
            for (Project proj : targetProjects) {
                List<SubscriberSubscription> projSubs = subscriberSubscriptionRepository.findNonTerminatedForFieldPack(
                        orgId, proj.getId(), PageRequest.of(0, perProjectSubCap));
                for (SubscriberSubscription s : projSubs) {
                    if (subscriptions.size() >= MAX_OFFLINE_SUBSCRIPTIONS) break;
                    subscriptions.add(new FieldOfflineSubscriptionItem(
                            s.getId(),
                            s.getProject() != null ? s.getProject().getId() : proj.getId(),
                            s.getContractNumber(),
                            s.getCustomer() != null ? s.getCustomer().getName() : s.getContractNumber(),
                            s.getPlan() != null ? s.getPlan().getName() : null,
                            s.getStatus(),
                            s.getOntSerialNumber()
                    ));
                }
            }
        }

        return new FieldOfflinePackDto(
                org.getId(),
                org.getSlug(),
                org.getName(),
                selectedProjectId,
                OffsetDateTime.now(ZoneOffset.UTC),
                GEOFENCE_WARNING_METERS,
                projectItems,
                tasks,
                odps,
                onts,
                subscriptions
        );
    }

    // ── 2. Idempotent Offline Sync Batch Engine ──────────────────────────────

    @Transactional(propagation = Propagation.NOT_SUPPORTED)
    @AuditRequired(action = "FIELD_OFFLINE_SYNC_BATCH", resourceType = "FIELD_WORK_LOG", logGroup = "OPERATIONS", scope = "PROJECT", category = "FIELD_OPS")
    public FieldSyncBatchResponse syncBatch(FieldSyncBatchRequest request, UUID actorUserId, String actorLabel) {
        UUID orgId = requireOrgId();
        assertFieldOpsEntitlement(orgId);
        Organization org = organizationRepository.findById(orgId)
                .orElseThrow(() -> new EntityNotFoundException("Organization not found: " + orgId));

        if (request == null || request.mutations() == null || request.mutations().isEmpty()) {
            throw new IllegalArgumentException("At least one offline mutation is required.");
        }

        int applied = 0;
        int conflicts = 0;
        int duplicates = 0;
        int rejected = 0;
        List<FieldSyncMutationResult> results = new ArrayList<>();

        for (FieldSyncMutationRequest m : request.mutations()) {
            FieldSyncMutationResult res = processSingleMutationIsolated(orgId, org.getSlug(), actorUserId, actorLabel, m);
            results.add(res);
            if (res.duplicate()) {
                duplicates++;
            } else if ("APPLIED".equals(res.status())) {
                applied++;
            } else if ("CONFLICT_PRESERVED".equals(res.status())) {
                conflicts++;
            } else {
                rejected++;
            }
        }

        return new FieldSyncBatchResponse(
                request.mutations().size(),
                applied,
                conflicts,
                duplicates,
                rejected,
                OffsetDateTime.now(ZoneOffset.UTC),
                results
        );
    }

    private FieldSyncMutationResult processSingleMutationIsolated(
            UUID orgId,
            String orgSlug,
            UUID actorUserId,
            String actorLabel,
            FieldSyncMutationRequest m) {
        String normalizedAction = normalizeAction(m.actionType());
        String actionLabel = normalizedAction != null ? normalizedAction : String.valueOf(m.actionType());
        try {
            return executeInNewTransaction(() ->
                    processSingleMutation(orgId, orgSlug, actorUserId, actorLabel, m));
        } catch (ResponseStatusException ex) {
            String reason = StringUtils.hasText(ex.getReason()) ? ex.getReason() : ex.getMessage();
            log.warn("Field mutation {} ({}) rejected with status {}: {}", m.clientMutationId(), actionLabel, ex.getStatusCode(), reason);
            return executeInNewTransaction(() ->
                    recordRejected(orgId, actorUserId, m.clientMutationId(), actionLabel, reason));
        } catch (IllegalArgumentException | EntityNotFoundException | AccessDeniedException ex) {
            String reason = StringUtils.hasText(ex.getMessage()) ? ex.getMessage() : "Rejected by domain validation.";
            log.warn("Field mutation {} ({}) rejected: {}", m.clientMutationId(), actionLabel, reason);
            return executeInNewTransaction(() ->
                    recordRejected(orgId, actorUserId, m.clientMutationId(), actionLabel, reason));
        } catch (UnexpectedRollbackException ex) {
            String reason = "Mutation failed validation and was safely isolated from the sync batch.";
            log.warn("Field mutation {} ({}) rolled back cleanly in isolated transaction: {}", m.clientMutationId(), actionLabel, ex.getMessage());
            return executeInNewTransaction(() ->
                    recordRejected(orgId, actorUserId, m.clientMutationId(), actionLabel, reason));
        }
    }

    private <T> T executeInNewTransaction(Supplier<T> action) {
        if (transactionManager == null) {
            return action.get();
        }
        TransactionTemplate template = new TransactionTemplate(transactionManager);
        template.setPropagationBehavior(TransactionDefinition.PROPAGATION_REQUIRES_NEW);
        return template.execute(status -> action.get());
    }

    private FieldSyncMutationResult processSingleMutation(
            UUID orgId,
            String orgSlug,
            UUID actorUserId,
            String actorLabel,
            FieldSyncMutationRequest m) {
        UUID mutationId = m.clientMutationId();
        String action = normalizeAction(m.actionType());

        // 1. Idempotency Guard: return prior receipt without re-applying side effects
        Optional<FieldSyncReceipt> existingReceipt = syncReceiptRepository
                .findByOrganizationIdAndClientMutationId(orgId, mutationId);
        if (existingReceipt.isPresent()) {
            FieldSyncReceipt receipt = existingReceipt.get();
            Optional<FieldWorkLog> priorLog = workLogRepository.findByOrganizationIdAndClientMutationId(orgId, mutationId);
            return new FieldSyncMutationResult(
                    mutationId,
                    receipt.getMutationType(),
                    receipt.getResultStatus(),
                    true,
                    priorLog.map(FieldWorkLog::getId).orElse(null),
                    receipt.getTargetResourceId(),
                    priorLog.map(FieldWorkLog::getDistanceToTargetMeters).orElse(null),
                    priorLog.map(l -> Boolean.TRUE.equals(l.getGeofenceWarning())).orElse(false),
                    "Duplicate mutation ignored (already synchronized)."
            );
        }

        if (action == null) {
            return recordRejected(orgId, actorUserId, mutationId, String.valueOf(m.actionType()), "Unsupported field actionType.");
        }

        // 2. Strict Tenant + Project Isolation Guard
        Project project = projectRepository.findById(m.projectId())
                .filter(p -> p.getOrganization() != null && orgId.equals(p.getOrganization().getId()))
                .orElse(null);
        if (project == null || !hasProjectFieldAccess(project.getId())) {
            return recordRejected(orgId, actorUserId, mutationId, action, "Forbidden: project not found or not assigned to technician.");
        }

        // 3. Validate Coordinates & Optical Rx dBm
        if (!isValidOptionalCoords(m.latitude(), m.longitude())) {
            return recordRejected(orgId, actorUserId, mutationId, action, "Invalid WGS84 GPS coordinates.");
        }
        if (m.opticalRxDbm() != null && (m.opticalRxDbm() < -50.0 || m.opticalRxDbm() > 15.0)) {
            return recordRejected(orgId, actorUserId, mutationId, action, "Optical Rx dBm out of valid GPON range (-50 to +15 dBm).");
        }

        // 4. Validate Optional Photo Object Key (Anti-Traversal + Tenant Boundary)
        String sanitizedPhotoKey = null;
        if (StringUtils.hasText(m.photoObjectKey())) {
            sanitizedPhotoKey = sanitizePhotoKey(m.photoObjectKey(), orgSlug);
            if (sanitizedPhotoKey == null) {
                return recordRejected(orgId, actorUserId, mutationId, action, "Invalid photoObjectKey outside tenant storage boundary.");
            }
        }

        // 5. Resolve Optional Task & Target Coordinates for Haversine 250m Geofence Check
        Task task = null;
        if (m.taskId() != null) {
            task = taskRepository.findById(m.taskId())
                    .filter(t -> t.getOrganization() != null && orgId.equals(t.getOrganization().getId()))
                    .filter(t -> t.getProjectId() == null || project.getId().equals(t.getProjectId()))
                    .orElse(null);
            if (task == null) {
                return recordRejected(orgId, actorUserId, mutationId, action, "Target task not found in authorized project.");
            }
        }

        Double refLat = m.targetLatitude() != null ? m.targetLatitude()
                : (task != null && task.getLocationGeom() != null ? task.getLocationGeom().getY() : null);
        Double refLng = m.targetLongitude() != null ? m.targetLongitude()
                : (task != null && task.getLocationGeom() != null ? task.getLocationGeom().getX() : null);

        Double distanceMeters = null;
        boolean geofenceWarning = false;
        if (m.latitude() != null && m.longitude() != null && refLat != null && refLng != null) {
            distanceMeters = Math.round(haversineMeters(m.latitude(), m.longitude(), refLat, refLng) * 10.0) / 10.0;
            geofenceWarning = distanceMeters > GEOFENCE_WARNING_METERS;
        }

        // 6. Execute Domain Side-Effects per Action Type
        // NOTE: Do NOT catch RuntimeExceptions from @Transactional delegates (WarehouseService/CadAnnotationService)
        // inside this transaction; let them unwind this REQUIRES_NEW transaction cleanly so processSingleMutationIsolated
        // records a REJECTED receipt in a fresh transaction without poisoning the rest of the batch.
        String syncStatus = "APPLIED";
        UUID targetResourceId = task != null ? task.getId() : project.getId();
        String message = "Synchronized successfully.";

        switch (action) {
            case "CHECK_IN" -> {
                if (task != null) {
                    if (TERMINAL_TASK_STATUSES.contains(task.getStatus())) {
                        syncStatus = "CONFLICT_PRESERVED";
                        message = "Ticket already " + task.getStatus().name() + " by NOC; check-in preserved in audit log.";
                    } else if (task.getStatus() == TaskStatus.TODO || task.getStatus() == TaskStatus.BACKLOG) {
                        task.setStatus(TaskStatus.IN_PROGRESS);
                        taskRepository.save(task);
                        message = geofenceWarning
                                ? "Checked in (geofence warning: " + distanceMeters + "m > 250m) and task moved to IN_PROGRESS."
                                : "Checked in and task moved to IN_PROGRESS.";
                    }
                }
            }
            case "CHECK_OUT" -> message = "Field check-out recorded.";
            case "OPTICAL_MEASUREMENT" -> {
                if (m.opticalRxDbm() == null) {
                    return recordRejected(orgId, actorUserId, mutationId, action, "opticalRxDbm is required for OPTICAL_MEASUREMENT.");
                }
                if (task != null && !TERMINAL_TASK_STATUSES.contains(task.getStatus())) {
                    appendFieldNoteToTask(task, String.format(Locale.US, "[Field Optical Rx] %.2f dBm%s",
                            m.opticalRxDbm(), StringUtils.hasText(m.notes()) ? " — " + m.notes().trim() : ""));
                }
                message = String.format(Locale.US, "Optical measurement %.2f dBm recorded.", m.opticalRxDbm());
            }
            case "STATUS_UPDATE" -> {
                if (task == null) {
                    return recordRejected(orgId, actorUserId, mutationId, action, "taskId is required for STATUS_UPDATE.");
                }
                if (TERMINAL_TASK_STATUSES.contains(task.getStatus())) {
                    syncStatus = "CONFLICT_PRESERVED";
                    message = "Conflict resolved safely: ticket already " + task.getStatus().name() + " by NOC; field log preserved.";
                } else if (StringUtils.hasText(m.targetStatus())) {
                    TaskStatus next = parseTechnicianTargetStatus(m.targetStatus());
                    if (next == null) {
                        return recordRejected(orgId, actorUserId, mutationId, action, "Invalid targetStatus for field technician.");
                    }
                    task.setStatus(next);
                    if (next == TaskStatus.RESOLVED) {
                        task.setResolvedAt(LocalDateTime.now());
                    }
                    if (m.opticalRxDbm() != null) {
                        appendFieldNoteToTask(task, String.format(Locale.US, "[Field Optical Rx] %.2f dBm", m.opticalRxDbm()));
                    }
                    if (StringUtils.hasText(m.notes())) {
                        appendFieldNoteToTask(task, "[Field Update] " + m.notes().trim());
                    }
                    taskRepository.save(task);
                    message = "Ticket status updated to " + next.name() + ".";
                }
            }
            case "ONT_SCAN_INSTALL" -> {
                if (!StringUtils.hasText(m.ontSerialNumber())) {
                    return recordRejected(orgId, actorUserId, mutationId, action, "ontSerialNumber is required for ONT_SCAN_INSTALL.");
                }
                String sn = m.ontSerialNumber().trim();
                Optional<CpeOntAsset> ontOpt = ontAssetRepository.findByOrganizationIdAndSerialNumberIgnoreCase(orgId, sn);
                if (ontOpt.isEmpty()) {
                    return recordRejected(orgId, actorUserId, mutationId, action, "ONT serial number not found in tenant warehouse: " + sn);
                }
                CpeOntAsset ont = ontOpt.get();
                targetResourceId = ont.getId();
                String desiredStatus = StringUtils.hasText(m.ontTargetStatus())
                        ? m.ontTargetStatus().trim().toUpperCase(Locale.ROOT)
                        : (m.subscriptionId() != null ? "INSTALLED_SUBSCRIBER" : "ASSIGNED_TECH");

                if ("INSTALLED_SUBSCRIBER".equals(desiredStatus) && m.subscriptionId() == null) {
                    return recordRejected(orgId, actorUserId, mutationId, action,
                            "Subscriber contract (subscriptionId) is required to install an ONT at a subscriber.");
                }

                if (!desiredStatus.equalsIgnoreCase(ont.getStatus())) {
                    warehouseService.transitionOntLifecycle(
                            ont.getId(),
                            desiredStatus,
                            StringUtils.hasText(actorLabel) ? actorLabel : actorUserId.toString(),
                            project.getId(),
                            m.subscriptionId(),
                            StringUtils.hasText(m.notes()) ? m.notes().trim() : "Synced from Field Ops PWA"
                    );
                    message = "ONT " + sn + " transitioned to " + desiredStatus + ".";
                } else {
                    message = "ONT " + sn + " already in status " + desiredStatus + "; field scan logged.";
                }
                if (task != null && !TERMINAL_TASK_STATUSES.contains(task.getStatus())) {
                    appendFieldNoteToTask(task, "[ONT Scanned] S/N: " + sn + " (" + desiredStatus + ")");
                }
            }
            case "SURVEY_PHOTO" -> {
                if (m.latitude() == null || m.longitude() == null) {
                    return recordRejected(orgId, actorUserId, mutationId, action, "GPS latitude and longitude are required for SURVEY_PHOTO.");
                }
                CadAnnotationDto annDto = CadAnnotationDto.builder()
                        .projectId(project.getId())
                        .title(StringUtils.hasText(m.surveyTitle()) ? m.surveyTitle().trim() : "Field Survey Photo")
                        .body(StringUtils.hasText(m.notes()) ? m.notes().trim() : "Captured via Field Ops PWA")
                        .category(StringUtils.hasText(m.surveyCategory()) ? m.surveyCategory().trim() : "PHOTO_PIN")
                        .photoObjectKey(sanitizedPhotoKey)
                        .lat(m.latitude())
                        .lng(m.longitude())
                        .build();
                CadAnnotationDto createdAnn = cadAnnotationService.create(annDto);
                targetResourceId = createdAnn.getId();
                message = "Survey photo pin synchronized to GIS CAD annotations.";
            }
            default -> {
                return recordRejected(orgId, actorUserId, mutationId, action, "Unsupported field actionType.");
            }
        }

        // 7. Persist Work Log & Idempotency Receipt
        OffsetDateTime now = OffsetDateTime.now(ZoneOffset.UTC);
        Organization managedOrg = project.getOrganization();
        FieldWorkLog savedLog = workLogRepository.save(FieldWorkLog.builder()
                .organization(managedOrg)
                .projectId(project.getId())
                .taskId(task != null ? task.getId() : null)
                .technicianUserId(actorUserId)
                .actionType(action)
                .latitude(m.latitude())
                .longitude(m.longitude())
                .gpsAccuracyMeters(m.gpsAccuracyMeters())
                .distanceToTargetMeters(distanceMeters)
                .geofenceWarning(geofenceWarning)
                .opticalRxDbm(m.opticalRxDbm())
                .ontSerialNumber(StringUtils.hasText(m.ontSerialNumber()) ? m.ontSerialNumber().trim() : null)
                .photoObjectKey(sanitizedPhotoKey)
                .notes(StringUtils.hasText(m.notes()) ? m.notes().trim() : null)
                .deviceRecordedAt(m.deviceRecordedAt() != null ? m.deviceRecordedAt() : now)
                .syncedAt(now)
                .syncStatus(syncStatus)
                .clientMutationId(mutationId)
                .build());

        syncReceiptRepository.save(FieldSyncReceipt.builder()
                .organizationId(orgId)
                .actorUserId(actorUserId)
                .clientMutationId(mutationId)
                .mutationType(action)
                .targetResourceId(targetResourceId)
                .resultStatus(syncStatus)
                .resultMessage(message)
                .processedAt(now)
                .build());

        return new FieldSyncMutationResult(
                mutationId,
                action,
                syncStatus,
                false,
                savedLog.getId(),
                targetResourceId,
                distanceMeters,
                geofenceWarning,
                message
        );
    }

    // ── 3. List Field Work Logs (Mobile & Desktop NOC Visibility) ────────────

    @Transactional(readOnly = true)
    public List<FieldWorkLogDto> listWorkLogs(UUID projectId, UUID taskId, int limit) {
        UUID orgId = requireOrgId();
        int safeLimit = Math.max(1, Math.min(limit, 200));
        PageRequest page = PageRequest.of(0, safeLimit);

        List<FieldWorkLog> logs;
        if (taskId != null) {
            Task task = taskRepository.findById(taskId)
                    .filter(t -> t.getOrganization() != null && orgId.equals(t.getOrganization().getId()))
                    .orElseThrow(() -> new EntityNotFoundException("Task not found: " + taskId));
            if (task.getProjectId() != null && !hasProjectReadAccess(task.getProjectId())) {
                throw new AccessDeniedException("Not authorized to view field logs for target project.");
            }
            logs = workLogRepository.findByOrganizationIdAndTaskIdOrderByDeviceRecordedAtDesc(orgId, taskId, page);
        } else if (projectId != null) {
            if (!hasProjectReadAccess(projectId)) {
                throw new AccessDeniedException("Not authorized to view field logs for target project.");
            }
            logs = workLogRepository.findByOrganizationIdAndProjectIdOrderByDeviceRecordedAtDesc(orgId, projectId, page);
        } else {
            logs = workLogRepository.findByOrganizationIdOrderByDeviceRecordedAtDesc(orgId, page).stream()
                    .filter(l -> hasProjectReadAccess(l.getProjectId()))
                    .toList();
        }

        return logs.stream().map(this::toWorkLogDto).toList();
    }

    // ── 4. Fast ONT Serial Lookup for Barcode Scanner ────────────────────────

    @Transactional(readOnly = true)
    public FieldOntLookupDto lookupOntBySerial(String rawSerial) {
        UUID orgId = requireOrgId();
        assertFieldOpsEntitlement(orgId);
        if (!StringUtils.hasText(rawSerial)) {
            throw new IllegalArgumentException("Serial number is required.");
        }
        String sn = rawSerial.trim();
        Optional<CpeOntAsset> found = ontAssetRepository.findByOrganizationIdAndSerialNumberIgnoreCase(orgId, sn);
        if (found.isEmpty() && sn.length() >= 2) {
            String lower = sn.toLowerCase(Locale.ROOT);
            List<CpeOntAsset> orgOnts = ontAssetRepository.findByOrganizationIdOrderByCreatedAtDesc(orgId);
            found = orgOnts.stream()
                    .filter(o -> o.getSerialNumber() != null && o.getSerialNumber().toLowerCase(Locale.ROOT).startsWith(lower))
                    .findFirst()
                    .or(() -> orgOnts.stream()
                            .filter(o -> o.getSerialNumber() != null && o.getSerialNumber().toLowerCase(Locale.ROOT).contains(lower))
                            .findFirst());
        }
        if (found.isEmpty()) {
            return new FieldOntLookupDto(false, null, sn, null, null, null, null, null, null, null, null, null, null);
        }
        CpeOntAsset o = found.get();
        return new FieldOntLookupDto(
                true,
                o.getId(),
                o.getSerialNumber(),
                o.getMacAddress(),
                o.getVendor(),
                o.getModel(),
                o.getStatus(),
                o.getAssignedTechnician(),
                o.getProject() != null ? o.getProject().getId() : null,
                o.getCustomer() != null ? o.getCustomer().getId() : null,
                o.getSubscription() != null ? o.getSubscription().getId() : null,
                o.getWarehouseLocation(),
                o.getNotes()
        );
    }

    // ── Pure Utilities & Security Helpers ────────────────────────────────────

    public static double haversineMeters(double lat1, double lon1, double lat2, double lon2) {
        double dLat = Math.toRadians(lat2 - lat1);
        double dLon = Math.toRadians(lon2 - lon1);
        double a = Math.sin(dLat / 2.0) * Math.sin(dLat / 2.0)
                + Math.cos(Math.toRadians(lat1)) * Math.cos(Math.toRadians(lat2))
                * Math.sin(dLon / 2.0) * Math.sin(dLon / 2.0);
        double c = 2.0 * Math.atan2(Math.sqrt(a), Math.sqrt(1.0 - a));
        return EARTH_RADIUS_METERS * c;
    }

    private FieldSyncMutationResult recordRejected(
            UUID orgId, UUID actorUserId, UUID mutationId, String action, String reason) {
        syncReceiptRepository.save(FieldSyncReceipt.builder()
                .organizationId(orgId)
                .actorUserId(actorUserId)
                .clientMutationId(mutationId)
                .mutationType(action != null && action.length() <= 32 ? action : "UNKNOWN")
                .resultStatus("REJECTED")
                .resultMessage(reason)
                .processedAt(OffsetDateTime.now(ZoneOffset.UTC))
                .build());
        return new FieldSyncMutationResult(mutationId, action, "REJECTED", false, null, null, null, false, reason);
    }

    private void appendFieldNoteToTask(Task task, String line) {
        String existing = task.getDescription() != null ? task.getDescription().trim() : "";
        String combined = existing.isEmpty() ? line : existing + "\n" + line;
        task.setDescription(combined.length() > 4000 ? combined.substring(0, 4000) : combined);
        taskRepository.save(task);
    }

    private TaskStatus parseTechnicianTargetStatus(String raw) {
        try {
            TaskStatus parsed = TaskStatus.valueOf(raw.trim().toUpperCase(Locale.ROOT));
            // Field technicians may progress/wait/resolve tickets (not reopen closed tickets or force-delete)
            if (parsed == TaskStatus.IN_PROGRESS || parsed == TaskStatus.WAITING_ON_CLIENT || parsed == TaskStatus.RESOLVED) {
                return parsed;
            }
            return null;
        } catch (IllegalArgumentException ex) {
            return null;
        }
    }

    private String normalizeAction(String raw) {
        if (!StringUtils.hasText(raw)) return null;
        String upper = raw.trim().toUpperCase(Locale.ROOT);
        return VALID_ACTIONS.contains(upper) ? upper : null;
    }

    private boolean isValidOptionalCoords(Double lat, Double lng) {
        if (lat == null && lng == null) return true;
        if (lat == null || lng == null) return false;
        return lat >= -90.0 && lat <= 90.0 && lng >= -180.0 && lng <= 180.0;
    }

    private String sanitizePhotoKey(String rawKey, String orgSlug) {
        String key = rawKey.trim().replace("\\", "/");
        if (key.contains("..") || key.startsWith("/") || key.length() > 512) {
            return null;
        }
        String requiredPrefix = "tenants/" + (orgSlug != null ? orgSlug.trim() : "") + "/";
        if (!StringUtils.hasText(orgSlug) || !key.startsWith(requiredPrefix)) {
            return null;
        }
        return key;
    }

    private UUID requireOrgId() {
        UUID orgId = OrganizationContext.getOrganizationId();
        if (orgId == null) {
            throw new AccessDeniedException("Missing organization context.");
        }
        return orgId;
    }

    private void assertFieldOpsEntitlement(UUID orgId) {
        if (packageSubscriptionService != null && !packageSubscriptionService.hasActiveFeature(orgId, FIELD_TECH_FEATURE_KEY)) {
            throw new ResponseStatusException(
                    HttpStatus.PAYMENT_REQUIRED,
                    "Mobile Field Technician & Offline GIS Pack (PKG_MOBILE_TECH / feature.mobility.field_technician) is required."
            );
        }
    }

    private boolean hasProjectFieldAccess(UUID projectId) {
        if (spatialSecurityEvaluator == null || spatialSecurityEvaluator.isCurrentUserPlatformAdmin()) {
            return true;
        }
        return spatialSecurityEvaluator.hasProjectPermission(projectId, "field.ops.use")
                || spatialSecurityEvaluator.hasProjectPermission(projectId, "ticket.update");
    }

    private boolean hasProjectReadAccess(UUID projectId) {
        if (spatialSecurityEvaluator == null || spatialSecurityEvaluator.isCurrentUserPlatformAdmin()) {
            return true;
        }
        return spatialSecurityEvaluator.hasProjectPermission(projectId, "field.ops.use")
                || spatialSecurityEvaluator.hasProjectPermission(projectId, "ticket.view");
    }

    private FieldWorkLogDto toWorkLogDto(FieldWorkLog l) {
        return new FieldWorkLogDto(
                l.getId(),
                l.getProjectId(),
                l.getTaskId(),
                l.getTechnicianUserId(),
                l.getActionType(),
                l.getLatitude(),
                l.getLongitude(),
                l.getGpsAccuracyMeters(),
                l.getDistanceToTargetMeters(),
                Boolean.TRUE.equals(l.getGeofenceWarning()),
                l.getOpticalRxDbm(),
                l.getOntSerialNumber(),
                l.getPhotoObjectKey(),
                l.getNotes(),
                l.getDeviceRecordedAt(),
                l.getSyncedAt(),
                l.getSyncStatus(),
                l.getClientMutationId()
        );
    }
}
