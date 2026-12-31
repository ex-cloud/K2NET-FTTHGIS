package com.company.ftthgis.domain.field.service;

import com.company.ftthgis.config.logging.AuditRequired;
import com.company.ftthgis.config.security.SpatialSecurityEvaluator;
import com.company.ftthgis.config.tenant.OrganizationContext;
import com.company.ftthgis.domain.bss.entity.SubscriberSubscription;
import com.company.ftthgis.domain.bss.repository.SubscriberSubscriptionRepository;
import com.company.ftthgis.domain.cad.dto.CadAnnotationDto;
import com.company.ftthgis.domain.cad.service.CadAnnotationService;
import com.company.ftthgis.domain.field.dto.FieldOpsDtos.*;
import com.company.ftthgis.domain.field.entity.FieldCustomerSignoff;
import com.company.ftthgis.domain.field.entity.FieldSyncReceipt;
import com.company.ftthgis.domain.field.entity.FieldWorkLog;
import com.company.ftthgis.domain.field.entity.FieldWorkOrderMaterial;
import com.company.ftthgis.domain.field.repository.FieldCustomerSignoffRepository;
import com.company.ftthgis.domain.field.repository.FieldSyncReceiptRepository;
import com.company.ftthgis.domain.field.repository.FieldWorkLogRepository;
import com.company.ftthgis.domain.field.repository.FieldWorkOrderMaterialRepository;
import com.company.ftthgis.domain.network.entity.ODP;
import com.company.ftthgis.domain.network.repository.ODPRepository;
import com.company.ftthgis.domain.storage.dto.TenantFileManagerDtos.FileBinaryPayload;
import com.company.ftthgis.domain.storage.dto.TenantFileManagerDtos.VaultFileItemResponse;
import com.company.ftthgis.domain.storage.service.TenantFileManagerService;
import com.company.ftthgis.domain.task.entity.Task;
import com.company.ftthgis.domain.task.entity.TaskStatus;
import com.company.ftthgis.domain.task.repository.TaskRepository;
import com.company.ftthgis.domain.tenant.entity.Organization;
import com.company.ftthgis.domain.tenant.entity.Project;
import com.company.ftthgis.domain.tenant.repository.OrganizationRepository;
import com.company.ftthgis.domain.tenant.repository.ProjectRepository;
import com.company.ftthgis.domain.warehouse.entity.CpeOntAsset;
import com.company.ftthgis.domain.warehouse.entity.WarehouseItem;
import com.company.ftthgis.domain.warehouse.repository.CpeOntAssetRepository;
import com.company.ftthgis.domain.warehouse.repository.WarehouseItemRepository;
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

import java.math.BigDecimal;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.time.LocalDateTime;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.*;
import java.util.function.Supplier;
import java.util.stream.Collectors;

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
    private static final int MAX_OFFLINE_CONSUMABLES = 300;
    private static final List<TaskStatus> TERMINAL_TASK_STATUSES = List.of(TaskStatus.RESOLVED, TaskStatus.CLOSED);
    private static final Set<String> VALID_ACTIONS = Set.of(
            "CHECK_IN", "OPTICAL_MEASUREMENT", "ONT_SCAN_INSTALL", "SURVEY_PHOTO",
            "STATUS_UPDATE", "CHECK_OUT", "CUSTOMER_SIGNOFF", "MATERIAL_USAGE"
    );
    private static final Set<String> VALID_SIGNER_RELATIONS = Set.of(
            "SUBSCRIBER", "FAMILY", "BUILDING_PIC", "OTHER"
    );
    private static final Set<String> VALID_MEASUREMENT_SOURCES = Set.of(
            "MANUAL", "BLE_OPM", "BLE_OTDR"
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

    @Autowired(required = false)
    private WarehouseItemRepository warehouseItemRepository;

    @Autowired(required = false)
    private FieldWorkOrderMaterialRepository materialRepository;

    @Autowired(required = false)
    private FieldCustomerSignoffRepository signoffRepository;

    @Autowired(required = false)
    private TenantFileManagerService fileManagerService;

    @Autowired(required = false)
    private FieldBaaExportClient baaExportClient;

    @Autowired(required = false)
    private FieldNativeService fieldNativeService;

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

        Set<UUID> allowedProjectIds = targetProjects.stream().map(Project::getId).collect(Collectors.toSet());
        boolean warehouseEntitled = packageSubscriptionService == null
                || packageSubscriptionService.hasActiveFeature(orgId, WarehouseService.WAREHOUSE_FEATURE_KEY);
        List<FieldOfflineConsumableItem> consumables = (warehouseItemRepository == null || !warehouseEntitled)
                ? List.of()
                : warehouseItemRepository.findByOrganizationIdOrderByNameAsc(orgId).stream()
                        .filter(i -> i.getQuantityOnHand() != null && i.getQuantityOnHand() > 0)
                        .filter(i -> i.getProject() == null || allowedProjectIds.contains(i.getProject().getId()))
                        .limit(MAX_OFFLINE_CONSUMABLES)
                        .map(i -> new FieldOfflineConsumableItem(
                                i.getId(),
                                i.getProject() != null ? i.getProject().getId() : null,
                                i.getSku(),
                                i.getName(),
                                i.getCategory(),
                                i.getUnit(),
                                i.getQuantityOnHand(),
                                i.getUnitCostIdr() != null ? i.getUnitCostIdr() : BigDecimal.ZERO,
                                i.getWarehouseLocation()
                        ))
                        .toList();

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
                subscriptions,
                consumables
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

        // Process non-signoff mutations (MATERIAL_USAGE, OPTICAL_MEASUREMENT, ONT_SCAN_INSTALL, etc.)
        // BEFORE CUSTOMER_SIGNOFF within the same batch so the auto-generated BAA PDF always includes
        // every material line, optical reading, and ONT serial captured in that offline session.
        List<FieldSyncMutationRequest> orderedMutations = new ArrayList<>(request.mutations());
        orderedMutations.sort(Comparator.comparingInt(m ->
                "CUSTOMER_SIGNOFF".equalsIgnoreCase(String.valueOf(m.actionType()).trim()) ? 1 : 0));

        for (FieldSyncMutationRequest m : orderedMutations) {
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

        // 3. Validate Coordinates, Anti-Mock GPS, Revoked Device & Optical Rx dBm
        if (m.deviceId() != null && fieldNativeService != null && fieldNativeService.isDeviceRevoked(orgId, m.deviceId())) {
            return recordRejected(orgId, actorUserId, mutationId, action, "DEVICE_REVOKED: Device revoked by Tenant Admin; local wipe required.");
        }
        if (Boolean.TRUE.equals(m.mockLocationDetected())) {
            boolean blockMockGps = fieldNativeService == null || fieldNativeService.isMockGpsBlocked(orgId);
            if (blockMockGps) {
                log.warn("🚫 [ANTI-MOCK-GPS] Blocked field mutation {} ({}) from user={} org={}", mutationId, action, actorLabel, orgSlug);
                return recordRejected(orgId, actorUserId, mutationId, action, "MOCK_GPS_BLOCKED: Fake or spoofed GPS location detected and rejected by tenant security policy.");
            }
        }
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
                if (m.subscriptionId() != null && subscriberSubscriptionRepository != null) {
                    SubscriberSubscription targetSub = subscriberSubscriptionRepository
                            .findByIdAndOrganizationId(m.subscriptionId(), orgId)
                            .orElseThrow(() -> new IllegalArgumentException("Subscriber contract not found: " + m.subscriptionId()));
                    if (targetSub.getProject() != null && !project.getId().equals(targetSub.getProject().getId())) {
                        return recordRejected(orgId, actorUserId, mutationId, action,
                                "Forbidden: subscriber contract belongs to another project.");
                    }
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
            case "MATERIAL_USAGE" -> {
                if (task == null) {
                    return recordRejected(orgId, actorUserId, mutationId, action, "taskId is required for MATERIAL_USAGE.");
                }
                if (m.materials() == null || m.materials().isEmpty()) {
                    return recordRejected(orgId, actorUserId, mutationId, action, "At least one material item is required for MATERIAL_USAGE.");
                }
                if (warehouseItemRepository == null || materialRepository == null) {
                    return recordRejected(orgId, actorUserId, mutationId, action, "Warehouse material integration is not available.");
                }
                OffsetDateTime recordedAt = m.deviceRecordedAt() != null ? m.deviceRecordedAt() : OffsetDateTime.now(ZoneOffset.UTC);
                String woRef = "WO-" + task.getId().toString().substring(0, 8).toUpperCase(Locale.ROOT);
                // Aggregate duplicate warehouseItemId entries within one mutation to prevent split rows & cap bypass
                Map<UUID, Integer> qtyByItemId = new LinkedHashMap<>();
                for (FieldMaterialLineRequest line : m.materials()) {
                    if (line == null || line.warehouseItemId() == null || line.quantityUsed() == null
                            || line.quantityUsed() <= 0 || line.quantityUsed() > 10_000) {
                        return recordRejected(orgId, actorUserId, mutationId, action, "Invalid material quantity (allowed: 1..10000).");
                    }
                    int mergedQty = qtyByItemId.getOrDefault(line.warehouseItemId(), 0) + line.quantityUsed();
                    if (mergedQty > 10_000) {
                        return recordRejected(orgId, actorUserId, mutationId, action, "Aggregated material quantity exceeds maximum (10000).");
                    }
                    qtyByItemId.put(line.warehouseItemId(), mergedQty);
                }

                List<String> summaryParts = new ArrayList<>();
                for (Map.Entry<UUID, Integer> entry : qtyByItemId.entrySet()) {
                    UUID itemId = entry.getKey();
                    int qty = entry.getValue();
                    WarehouseItem item = warehouseItemRepository.findByIdAndOrganizationId(itemId, orgId)
                            .orElseThrow(() -> new IllegalArgumentException("Warehouse item not found: " + itemId));
                    if (item.getProject() != null && !project.getId().equals(item.getProject().getId())) {
                        throw new AccessDeniedException("Forbidden: warehouse item '" + item.getSku() + "' belongs to another project.");
                    }
                    String moveNote = StringUtils.hasText(m.notes())
                            ? "Field BoM (" + woRef + "): " + m.notes().trim()
                            : "Field BoM deduction for " + woRef;
                    warehouseService.adjustStock(item.getId(), -qty, woRef, moveNote);

                    BigDecimal unitCost = item.getUnitCostIdr() != null ? item.getUnitCostIdr() : BigDecimal.ZERO;
                    BigDecimal totalCost = unitCost.multiply(BigDecimal.valueOf(qty));
                    materialRepository.save(FieldWorkOrderMaterial.builder()
                            .organization(project.getOrganization())
                            .projectId(project.getId())
                            .taskId(task.getId())
                            .warehouseItemId(item.getId())
                            .itemSku(item.getSku())
                            .itemName(item.getName())
                            .unit(item.getUnit())
                            .quantityUsed(qty)
                            .unitCostIdr(unitCost)
                            .totalCostIdr(totalCost)
                            .notes(StringUtils.hasText(m.notes()) ? m.notes().trim() : null)
                            .recordedByUserId(actorUserId)
                            .recordedAt(recordedAt)
                            .clientMutationId(mutationId)
                            .build());
                    summaryParts.add(item.getSku() + " x" + qty + " " + item.getUnit());
                }
                if (!TERMINAL_TASK_STATUSES.contains(task.getStatus())) {
                    appendFieldNoteToTask(task, "[Field BoM] " + String.join(", ", summaryParts));
                }
                // If a Customer Sign-Off already exists for this task, refresh its BAA PDF so BoM & COGS stay 100% synced
                if (signoffRepository != null) {
                    List<FieldCustomerSignoff> priorSignoffs = signoffRepository.findByOrganizationIdAndTaskIdOrderBySignedAtDesc(orgId, task.getId());
                    if (!priorSignoffs.isEmpty()) {
                        refreshSignoffBaaPdfQuietly(project.getOrganization(), project, task, priorSignoffs.get(0), actorLabel);
                    }
                }
                targetResourceId = task.getId();
                message = "Deducted " + summaryParts.size() + " material item(s) from warehouse: " + String.join(", ", summaryParts) + ".";
            }
            case "CUSTOMER_SIGNOFF" -> {
                if (!StringUtils.hasText(m.signerName())) {
                    return recordRejected(orgId, actorUserId, mutationId, action, "signerName is required for CUSTOMER_SIGNOFF.");
                }
                String rawSigKey = StringUtils.hasText(m.signatureObjectKey()) ? m.signatureObjectKey() : m.photoObjectKey();
                String cleanSigKey = StringUtils.hasText(rawSigKey) ? sanitizePhotoKey(rawSigKey, orgSlug) : null;
                if (cleanSigKey == null) {
                    return recordRejected(orgId, actorUserId, mutationId, action, "Valid tenant-scoped signatureObjectKey is required for CUSTOMER_SIGNOFF.");
                }
                String relation = StringUtils.hasText(m.signerRelation())
                        ? m.signerRelation().trim().toUpperCase(Locale.ROOT)
                        : "SUBSCRIBER";
                if (!VALID_SIGNER_RELATIONS.contains(relation)) {
                    relation = "SUBSCRIBER";
                }
                SubscriberSubscription matchedSub = null;
                if (m.subscriptionId() != null && subscriberSubscriptionRepository != null) {
                    matchedSub = subscriberSubscriptionRepository.findByIdAndOrganizationId(m.subscriptionId(), orgId)
                            .orElseThrow(() -> new IllegalArgumentException("Subscriber contract not found: " + m.subscriptionId()));
                    if (matchedSub.getProject() != null && !project.getId().equals(matchedSub.getProject().getId())) {
                        return recordRejected(orgId, actorUserId, mutationId, action,
                                "Forbidden: subscriber contract belongs to another project.");
                    }
                }

                byte[] sigBytes = null;
                if (fileManagerService != null) {
                    try {
                        FileBinaryPayload sigPayload = fileManagerService.fetchObjectBinaryForOrganization(project.getOrganization(), cleanSigKey);
                        if (sigPayload != null && sigPayload.bytes() != null && sigPayload.bytes().length > 0) {
                            sigBytes = sigPayload.bytes();
                        }
                    } catch (Exception ex) {
                        log.warn("Unable to read signature binary '{}' for SHA-256/PDF embedding: {}", cleanSigKey, ex.getMessage());
                    }
                }
                String sha256 = computeSha256Hex(sigBytes != null ? sigBytes : (cleanSigKey + "|" + mutationId).getBytes(StandardCharsets.UTF_8));
                OffsetDateTime signedAt = m.deviceRecordedAt() != null ? m.deviceRecordedAt() : OffsetDateTime.now(ZoneOffset.UTC);

                FieldCustomerSignoff signoff = FieldCustomerSignoff.builder()
                        .organization(project.getOrganization())
                        .projectId(project.getId())
                        .taskId(task != null ? task.getId() : null)
                        .subscriptionId(matchedSub != null ? matchedSub.getId() : m.subscriptionId())
                        .signerName(m.signerName().trim())
                        .signerRelation(relation)
                        .signatureObjectKey(cleanSigKey)
                        .signatureSha256(sha256)
                        .latitude(m.latitude())
                        .longitude(m.longitude())
                        .notes(StringUtils.hasText(m.notes()) ? m.notes().trim() : null)
                        .signedAt(signedAt)
                        .recordedByUserId(actorUserId)
                        .clientMutationId(mutationId)
                        .build();

                if (signoffRepository != null) {
                    signoff = signoffRepository.save(signoff);
                    String pdfKey = tryRenderAndArchiveBaaPdf(project.getOrganization(), project, task, matchedSub, signoff, sigBytes, actorLabel);
                    if (StringUtils.hasText(pdfKey)) {
                        signoff.setBaaPdfObjectKey(pdfKey);
                        signoff = signoffRepository.save(signoff);
                    }
                    targetResourceId = signoff.getId();
                }
                sanitizedPhotoKey = cleanSigKey;
                if (task != null && !TERMINAL_TASK_STATUSES.contains(task.getStatus())) {
                    appendFieldNoteToTask(task, "[Customer e-Sign] Signed by " + signoff.getSignerName() + " (" + relation + ")");
                }
                message = StringUtils.hasText(signoff.getBaaPdfObjectKey())
                        ? "Customer e-Sign verified & BAA PDF archived to Vault."
                        : "Customer e-Sign recorded (SHA-256 verified).";
            }
            default -> {
                return recordRejected(orgId, actorUserId, mutationId, action, "Unsupported field actionType.");
            }
        }

        // 7. Persist Work Log & Idempotency Receipt
        OffsetDateTime now = OffsetDateTime.now(ZoneOffset.UTC);
        Organization managedOrg = project.getOrganization();
        String measurementSource = StringUtils.hasText(m.measurementSource())
                ? m.measurementSource().trim().toUpperCase(Locale.ROOT)
                : "MANUAL";
        if (!VALID_MEASUREMENT_SOURCES.contains(measurementSource)) {
            measurementSource = "MANUAL";
        }
        String measurementDeviceName = StringUtils.hasText(m.measurementDeviceName())
                ? m.measurementDeviceName().trim()
                : null;
        if (measurementDeviceName != null && measurementDeviceName.length() > 128) {
            measurementDeviceName = measurementDeviceName.substring(0, 128);
        }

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
                .measurementSource(measurementSource)
                .measurementDeviceName(measurementDeviceName)
                .mockLocationDetected(Boolean.TRUE.equals(m.mockLocationDetected()))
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

    // ── 5. Field Ops v2 Task Summary (Logs + Material BoM + e-Sign BAA) ─────

    @Transactional(readOnly = true)
    public FieldTaskSummaryDto getTaskSummary(UUID taskId) {
        UUID orgId = requireOrgId();
        Task task = taskRepository.findById(taskId)
                .filter(t -> t.getOrganization() != null && orgId.equals(t.getOrganization().getId()))
                .orElseThrow(() -> new EntityNotFoundException("Task not found: " + taskId));
        if (task.getProjectId() != null && !hasProjectReadAccess(task.getProjectId())) {
            throw new AccessDeniedException("Not authorized to view field summary for target project.");
        }

        List<FieldWorkLogDto> logs = workLogRepository
                .findByOrganizationIdAndTaskIdOrderByDeviceRecordedAtDesc(orgId, taskId, PageRequest.of(0, 100))
                .stream()
                .map(this::toWorkLogDto)
                .toList();

        List<FieldWorkOrderMaterialDto> materials = materialRepository == null
                ? List.of()
                : materialRepository.findByOrganizationIdAndTaskIdOrderByRecordedAtDesc(orgId, taskId)
                        .stream()
                        .map(this::toMaterialDto)
                        .toList();

        BigDecimal totalCost = materials.stream()
                .map(m -> m.totalCostIdr() != null ? m.totalCostIdr() : BigDecimal.ZERO)
                .reduce(BigDecimal.ZERO, BigDecimal::add);

        List<FieldCustomerSignoffDto> signoffs = signoffRepository == null
                ? List.of()
                : signoffRepository.findByOrganizationIdAndTaskIdOrderBySignedAtDesc(orgId, taskId)
                        .stream()
                        .map(this::toSignoffDto)
                        .toList();

        return new FieldTaskSummaryDto(taskId, logs, materials, totalCost, signoffs);
    }

    @Transactional(readOnly = true)
    public FileBinaryPayload downloadSignoffBaaPdf(UUID signoffId) {
        UUID orgId = requireOrgId();
        if (signoffRepository == null || fileManagerService == null) {
            throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, "BAA PDF storage service unavailable.");
        }
        FieldCustomerSignoff signoff = signoffRepository.findByIdAndOrganizationId(signoffId, orgId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Customer signoff not found."));
        if (!hasProjectReadAccess(signoff.getProjectId())) {
            throw new AccessDeniedException("Not authorized to download BAA PDF for target project.");
        }
        if (!StringUtils.hasText(signoff.getBaaPdfObjectKey())) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "BAA PDF has not been generated yet. Try regenerating.");
        }
        Organization org = organizationRepository.findById(orgId)
                .orElseThrow(() -> new EntityNotFoundException("Organization not found."));
        return fileManagerService.fetchObjectBinaryForOrganization(org, signoff.getBaaPdfObjectKey());
    }

    @AuditRequired(action = "FIELD_BAA_PDF_REGENERATED", resourceType = "FIELD_CUSTOMER_SIGNOFF", logGroup = "OPERATIONS", scope = "PROJECT", category = "FIELD_OPS")
    public FieldCustomerSignoffDto regenerateSignoffBaaPdf(UUID signoffId, String actorLabel) {
        UUID orgId = requireOrgId();
        if (signoffRepository == null) {
            throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, "Signoff service unavailable.");
        }
        FieldCustomerSignoff signoff = signoffRepository.findByIdAndOrganizationId(signoffId, orgId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Customer signoff not found."));
        if (!hasProjectFieldAccess(signoff.getProjectId())) {
            throw new AccessDeniedException("Not authorized to regenerate BAA PDF for target project.");
        }
        Organization org = organizationRepository.findById(orgId)
                .orElseThrow(() -> new EntityNotFoundException("Organization not found."));
        Project project = projectRepository.findById(signoff.getProjectId()).orElse(null);
        Task task = signoff.getTaskId() != null ? taskRepository.findById(signoff.getTaskId()).orElse(null) : null;
        SubscriberSubscription sub = (signoff.getSubscriptionId() != null && subscriberSubscriptionRepository != null)
                ? subscriberSubscriptionRepository.findByIdAndOrganizationId(signoff.getSubscriptionId(), orgId).orElse(null)
                : null;

        byte[] sigBytes = null;
        if (fileManagerService != null && StringUtils.hasText(signoff.getSignatureObjectKey())) {
            try {
                FileBinaryPayload sigPayload = fileManagerService.fetchObjectBinaryForOrganization(org, signoff.getSignatureObjectKey());
                sigBytes = sigPayload != null ? sigPayload.bytes() : null;
            } catch (Exception ex) {
                log.warn("Could not fetch signature binary for BAA regeneration: {}", ex.getMessage());
            }
        }
        String pdfKey = tryRenderAndArchiveBaaPdf(org, project, task, sub, signoff, sigBytes, actorLabel);
        if (!StringUtils.hasText(pdfKey)) {
            throw new ResponseStatusException(HttpStatus.BAD_GATEWAY, "Failed to render BAA PDF via export gateway.");
        }
        signoff.setBaaPdfObjectKey(pdfKey);
        return toSignoffDto(signoffRepository.save(signoff));
    }

    private void refreshSignoffBaaPdfQuietly(
            Organization org,
            Project project,
            Task task,
            FieldCustomerSignoff signoff,
            String actorLabel) {
        try {
            SubscriberSubscription sub = (signoff.getSubscriptionId() != null && subscriberSubscriptionRepository != null)
                    ? subscriberSubscriptionRepository.findByIdAndOrganizationId(signoff.getSubscriptionId(), org.getId()).orElse(null)
                    : null;
            byte[] sigBytes = null;
            if (fileManagerService != null && StringUtils.hasText(signoff.getSignatureObjectKey())) {
                FileBinaryPayload sigPayload = fileManagerService.fetchObjectBinaryForOrganization(org, signoff.getSignatureObjectKey());
                sigBytes = sigPayload != null ? sigPayload.bytes() : null;
            }
            String oldPdfKey = signoff.getBaaPdfObjectKey();
            String newPdfKey = tryRenderAndArchiveBaaPdf(org, project, task, sub, signoff, sigBytes, actorLabel);
            if (StringUtils.hasText(newPdfKey)) {
                signoff.setBaaPdfObjectKey(newPdfKey);
                signoffRepository.save(signoff);
                if (StringUtils.hasText(oldPdfKey) && !oldPdfKey.equals(newPdfKey) && fileManagerService != null) {
                    fileManagerService.deleteObjectQuietlyForOrganization(org, oldPdfKey);
                }
            }
        } catch (Exception ex) {
            log.warn("Non-fatal: failed auto-refreshing BAA PDF for signoff {} after MATERIAL_USAGE: {}", signoff.getId(), ex.getMessage());
        }
    }

    private String tryRenderAndArchiveBaaPdf(
            Organization org,
            Project project,
            Task task,
            SubscriberSubscription sub,
            FieldCustomerSignoff signoff,
            byte[] sigBytes,
            String actorLabel) {
        if (baaExportClient == null || fileManagerService == null) {
            return null;
        }
        try {
            String woRef = task != null
                    ? task.getId().toString().substring(0, 8).toUpperCase(Locale.ROOT)
                    : signoff.getId().toString().substring(0, 8).toUpperCase(Locale.ROOT);

            List<FieldWorkLog> taskLogs = task != null
                    ? workLogRepository.findByOrganizationIdAndTaskIdOrderByDeviceRecordedAtDesc(org.getId(), task.getId(), PageRequest.of(0, 20))
                    : List.of();
            Double latestRx = taskLogs.stream().map(FieldWorkLog::getOpticalRxDbm).filter(Objects::nonNull).findFirst().orElse(null);
            String latestOnt = taskLogs.stream().map(FieldWorkLog::getOntSerialNumber).filter(StringUtils::hasText).findFirst()
                    .orElse(sub != null ? sub.getOntSerialNumber() : null);

            List<FieldWorkOrderMaterial> mats = (task != null && materialRepository != null)
                    ? materialRepository.findByOrganizationIdAndTaskIdOrderByRecordedAtDesc(org.getId(), task.getId())
                    : List.of();
            List<Map<String, Object>> matMaps = mats.stream().map(mat -> {
                Map<String, Object> m = new LinkedHashMap<>();
                m.put("sku", mat.getItemSku());
                m.put("name", mat.getItemName());
                m.put("unit", mat.getUnit());
                m.put("quantity", mat.getQuantityUsed());
                m.put("unitCostIdr", mat.getUnitCostIdr() != null ? mat.getUnitCostIdr().doubleValue() : 0.0);
                m.put("totalCostIdr", mat.getTotalCostIdr() != null ? mat.getTotalCostIdr().doubleValue() : 0.0);
                return m;
            }).toList();
            double totalMatCost = mats.stream()
                    .map(mat -> mat.getTotalCostIdr() != null ? mat.getTotalCostIdr().doubleValue() : 0.0)
                    .reduce(0.0, Double::sum);

            Map<String, Object> payload = new LinkedHashMap<>();
            payload.put("tenantName", org.getName());
            payload.put("tenantSlug", org.getSlug());
            payload.put("workOrderRef", woRef);
            payload.put("taskTitle", task != null ? task.getTitle() : "Field Installation & Activation");
            payload.put("projectName", project != null ? project.getName() : "-");
            payload.put("contractNumber", sub != null ? sub.getContractNumber() : "-");
            payload.put("customerName", sub != null && sub.getCustomer() != null ? sub.getCustomer().getName() : signoff.getSignerName());
            payload.put("planName", sub != null && sub.getPlan() != null ? sub.getPlan().getName() : "-");
            payload.put("ontSerialNumber", latestOnt != null ? latestOnt : "-");
            payload.put("opticalRxDbm", latestRx);
            payload.put("technicianLabel", StringUtils.hasText(actorLabel) ? actorLabel : signoff.getRecordedByUserId().toString());
            payload.put("signerName", signoff.getSignerName());
            payload.put("signerRelation", signoff.getSignerRelation());
            payload.put("signedAt", signoff.getSignedAt() != null ? signoff.getSignedAt().toString() : OffsetDateTime.now(ZoneOffset.UTC).toString());
            payload.put("gpsCoords", (signoff.getLatitude() != null && signoff.getLongitude() != null)
                    ? String.format(Locale.US, "%.6f, %.6f", signoff.getLatitude(), signoff.getLongitude())
                    : "-");
            payload.put("signatureSha256", signoff.getSignatureSha256());
            payload.put("signaturePngBase64", sigBytes != null ? Base64.getEncoder().encodeToString(sigBytes) : "");
            payload.put("notes", signoff.getNotes() != null ? signoff.getNotes() : "");
            payload.put("materials", matMaps);
            payload.put("totalMaterialCostIdr", totalMatCost);

            byte[] pdfBytes = baaExportClient.renderFieldBaaPdf(org.getSlug(), payload);
            if (pdfBytes == null || pdfBytes.length < 100) {
                return null;
            }
            String filename = "BAA-WO-" + woRef + "-" + signoff.getId().toString().substring(0, 6).toUpperCase(Locale.ROOT) + ".pdf";
            String displayName = "Berita Acara Aktivasi (WO #" + woRef + ") - " + signoff.getSignerName();
            String shaPrefix = signoff.getSignatureSha256() != null
                    ? signoff.getSignatureSha256().substring(0, Math.min(16, signoff.getSignatureSha256().length()))
                    : "-";
            VaultFileItemResponse archived = fileManagerService.uploadBytesForOrganization(
                    org,
                    project,
                    filename,
                    "application/pdf",
                    pdfBytes,
                    "documents/technical",
                    displayName,
                    "Automated Field Ops BAA PDF (SHA-256 e-Sign: " + shaPrefix + ")",
                    List.of("BAA", "FIELD_OPS", "ACTIVATION"),
                    false
            );
            return archived != null ? archived.key() : null;
        } catch (Exception ex) {
            log.warn("Non-fatal: BAA PDF archive failed for signoff {}: {}", signoff.getId(), ex.getMessage());
            return null;
        }
    }

    private String computeSha256Hex(byte[] input) {
        try {
            MessageDigest md = MessageDigest.getInstance("SHA-256");
            byte[] hash = md.digest(input);
            StringBuilder sb = new StringBuilder(hash.length * 2);
            for (byte b : hash) {
                sb.append(String.format("%02x", b));
            }
            return sb.toString();
        } catch (Exception ex) {
            return UUID.randomUUID().toString().replace("-", "") + UUID.randomUUID().toString().replace("-", "");
        }
    }

    private FieldWorkOrderMaterialDto toMaterialDto(FieldWorkOrderMaterial m) {
        return new FieldWorkOrderMaterialDto(
                m.getId(),
                m.getProjectId(),
                m.getTaskId(),
                m.getWarehouseItemId(),
                m.getItemSku(),
                m.getItemName(),
                m.getUnit(),
                m.getQuantityUsed(),
                m.getUnitCostIdr(),
                m.getTotalCostIdr(),
                m.getNotes(),
                m.getRecordedByUserId(),
                m.getRecordedAt()
        );
    }

    private FieldCustomerSignoffDto toSignoffDto(FieldCustomerSignoff s) {
        return new FieldCustomerSignoffDto(
                s.getId(),
                s.getProjectId(),
                s.getTaskId(),
                s.getSubscriptionId(),
                s.getSignerName(),
                s.getSignerRelation(),
                s.getSignatureObjectKey(),
                s.getSignatureSha256(),
                s.getBaaPdfObjectKey(),
                s.getLatitude(),
                s.getLongitude(),
                s.getNotes(),
                s.getSignedAt(),
                s.getRecordedByUserId()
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
                l.getMeasurementSource() != null ? l.getMeasurementSource() : "MANUAL",
                l.getMeasurementDeviceName(),
                Boolean.TRUE.equals(l.getMockLocationDetected()),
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
