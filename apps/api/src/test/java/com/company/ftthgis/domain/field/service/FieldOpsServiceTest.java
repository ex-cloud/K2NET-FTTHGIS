package com.company.ftthgis.domain.field.service;

import com.company.ftthgis.config.security.SpatialSecurityEvaluator;
import com.company.ftthgis.config.tenant.OrganizationContext;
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
import java.math.BigDecimal;
import java.time.Instant;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.http.HttpStatus;
import org.springframework.test.util.ReflectionTestUtils;
import org.springframework.web.server.ResponseStatusException;

import java.time.OffsetDateTime;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

@ExtendWith(MockitoExtension.class)
class FieldOpsServiceTest {

    @Mock private FieldWorkLogRepository workLogRepository;
    @Mock private FieldSyncReceiptRepository syncReceiptRepository;
    @Mock private OrganizationRepository organizationRepository;
    @Mock private ProjectRepository projectRepository;
    @Mock private TaskRepository taskRepository;
    @Mock private ODPRepository odpRepository;
    @Mock private CpeOntAssetRepository ontAssetRepository;
    @Mock private WarehouseService warehouseService;
    @Mock private CadAnnotationService cadAnnotationService;
    @Mock private TenantPackageSubscriptionService packageSubscriptionService;
    @Mock private SpatialSecurityEvaluator spatialSecurityEvaluator;
    @Mock private WarehouseItemRepository warehouseItemRepository;
    @Mock private FieldWorkOrderMaterialRepository materialRepository;
    @Mock private FieldCustomerSignoffRepository signoffRepository;
    @Mock private TenantFileManagerService fileManagerService;
    @Mock private FieldBaaExportClient baaExportClient;

    @InjectMocks
    private FieldOpsService service;

    private UUID orgId;
    private UUID projectId;
    private UUID actorId;
    private Organization org;
    private Project project;

    @BeforeEach
    void setUp() {
        orgId = UUID.randomUUID();
        projectId = UUID.randomUUID();
        actorId = UUID.randomUUID();
        org = Organization.builder().id(orgId).slug("ops").name("K2NET Ops").build();
        project = Project.builder().id(projectId).organization(org).name("Bandung").code("BDG").status(Project.ProjectStatus.ACTIVE).build();
        OrganizationContext.setOrganizationId(orgId);
        ReflectionTestUtils.setField(service, "spatialSecurityEvaluator", spatialSecurityEvaluator);
        ReflectionTestUtils.setField(service, "warehouseItemRepository", warehouseItemRepository);
        ReflectionTestUtils.setField(service, "materialRepository", materialRepository);
        ReflectionTestUtils.setField(service, "signoffRepository", signoffRepository);
        ReflectionTestUtils.setField(service, "fileManagerService", fileManagerService);
        ReflectionTestUtils.setField(service, "baaExportClient", baaExportClient);
    }

    @AfterEach
    void tearDown() {
        OrganizationContext.clear();
    }

    @Test
    void haversineMetersComputesAccurateDistanceAndGeofenceThreshold() {
        double near = FieldOpsService.haversineMeters(-6.9175, 107.6191, -6.9178, 107.6192);
        double far = FieldOpsService.haversineMeters(-6.9175, 107.6191, -6.9210, 107.6191);
        assertTrue(near < 60.0, "Nearby points should be under 60m");
        assertTrue(far > FieldOpsService.GEOFENCE_WARNING_METERS, "400m separation should trigger >250m threshold");
    }

    @Test
    void syncBatchIsIdempotentOnDuplicateClientMutationId() {
        UUID mutationId = UUID.randomUUID();
        UUID logId = UUID.randomUUID();

        when(packageSubscriptionService.hasActiveFeature(orgId, FieldOpsService.FIELD_TECH_FEATURE_KEY)).thenReturn(true);
        when(organizationRepository.findById(orgId)).thenReturn(Optional.of(org));
        when(syncReceiptRepository.findByOrganizationIdAndClientMutationId(orgId, mutationId))
                .thenReturn(Optional.of(FieldSyncReceipt.builder()
                        .organizationId(orgId)
                        .clientMutationId(mutationId)
                        .mutationType("CHECK_IN")
                        .resultStatus("APPLIED")
                        .targetResourceId(projectId)
                        .processedAt(OffsetDateTime.now())
                        .build()));
        when(workLogRepository.findByOrganizationIdAndClientMutationId(orgId, mutationId))
                .thenReturn(Optional.of(FieldWorkLog.builder().id(logId).distanceToTargetMeters(42.0).geofenceWarning(false).build()));

        FieldSyncMutationRequest req = new FieldSyncMutationRequest(
                mutationId, projectId, null, "CHECK_IN",
                -6.9175, 107.6191, 8.0, -6.9176, 107.6191,
                null, null, null, null, null, null, null, null, "Retry test", OffsetDateTime.now()
        );
        FieldSyncBatchResponse resp = service.syncBatch(new FieldSyncBatchRequest(List.of(req)), actorId, "tech@ops.kdua.net");

        assertEquals(1, resp.duplicateCount());
        assertEquals(0, resp.appliedCount());
        assertTrue(resp.results().get(0).duplicate());
        verify(workLogRepository, never()).save(any());
    }

    @Test
    void syncBatchPreservesLogWhenTicketAlreadyClosedByNoc() {
        UUID mutationId = UUID.randomUUID();
        UUID taskId = UUID.randomUUID();
        Task closedTask = Task.builder().id(taskId).organization(org).projectId(projectId).status(TaskStatus.CLOSED).title("LOS ODP-01").build();

        when(packageSubscriptionService.hasActiveFeature(orgId, FieldOpsService.FIELD_TECH_FEATURE_KEY)).thenReturn(true);
        when(organizationRepository.findById(orgId)).thenReturn(Optional.of(org));
        when(syncReceiptRepository.findByOrganizationIdAndClientMutationId(orgId, mutationId)).thenReturn(Optional.empty());
        when(projectRepository.findById(projectId)).thenReturn(Optional.of(project));
        when(spatialSecurityEvaluator.isCurrentUserPlatformAdmin()).thenReturn(false);
        when(spatialSecurityEvaluator.hasProjectPermission(projectId, "field.ops.use")).thenReturn(true);
        when(taskRepository.findById(taskId)).thenReturn(Optional.of(closedTask));
        when(workLogRepository.save(any())).thenAnswer(inv -> {
            FieldWorkLog l = inv.getArgument(0);
            l.setId(UUID.randomUUID());
            return l;
        });

        FieldSyncMutationRequest req = new FieldSyncMutationRequest(
                mutationId, projectId, taskId, "STATUS_UPDATE",
                -6.9175, 107.6191, 10.0, -6.9210, 107.6191,
                null, "RESOLVED", null, null, null, null, null, null, "Offline resolve", OffsetDateTime.now()
        );
        FieldSyncBatchResponse resp = service.syncBatch(new FieldSyncBatchRequest(List.of(req)), actorId, "tech@ops.kdua.net");

        assertEquals(1, resp.conflictPreservedCount());
        assertEquals("CONFLICT_PRESERVED", resp.results().get(0).status());
        assertTrue(resp.results().get(0).geofenceWarning());
        assertEquals(TaskStatus.CLOSED, closedTask.getStatus());
        verify(taskRepository, never()).save(any());
    }

    @Test
    void syncBatchRejectsPathTraversalPhotoObjectKey() {
        UUID mutationId = UUID.randomUUID();
        when(packageSubscriptionService.hasActiveFeature(orgId, FieldOpsService.FIELD_TECH_FEATURE_KEY)).thenReturn(true);
        when(organizationRepository.findById(orgId)).thenReturn(Optional.of(org));
        when(syncReceiptRepository.findByOrganizationIdAndClientMutationId(orgId, mutationId)).thenReturn(Optional.empty());
        when(projectRepository.findById(projectId)).thenReturn(Optional.of(project));
        when(spatialSecurityEvaluator.isCurrentUserPlatformAdmin()).thenReturn(true);

        FieldSyncMutationRequest req = new FieldSyncMutationRequest(
                mutationId, projectId, null, "SURVEY_PHOTO",
                -6.9175, 107.6191, 5.0, null, null,
                null, null, null, null, null, "tenants/other-tenant/../secrets.jpg",
                "PHOTO_PIN", "Pole Survey", "note", OffsetDateTime.now()
        );
        FieldSyncBatchResponse resp = service.syncBatch(new FieldSyncBatchRequest(List.of(req)), actorId, "tech@ops.kdua.net");

        assertEquals(1, resp.rejectedCount());
        assertEquals("REJECTED", resp.results().get(0).status());
        verify(cadAnnotationService, never()).create(any());
    }

    @Test
    void syncBatchDelegatesOntScanAndSurveyPhotoCleanly() {
        UUID ontMutId = UUID.randomUUID();
        UUID photoMutId = UUID.randomUUID();
        UUID ontId = UUID.randomUUID();
        UUID annId = UUID.randomUUID();

        when(packageSubscriptionService.hasActiveFeature(orgId, FieldOpsService.FIELD_TECH_FEATURE_KEY)).thenReturn(true);
        when(organizationRepository.findById(orgId)).thenReturn(Optional.of(org));
        when(syncReceiptRepository.findByOrganizationIdAndClientMutationId(eq(orgId), any())).thenReturn(Optional.empty());
        when(projectRepository.findById(projectId)).thenReturn(Optional.of(project));
        when(spatialSecurityEvaluator.isCurrentUserPlatformAdmin()).thenReturn(true);
        when(ontAssetRepository.findByOrganizationIdAndSerialNumberIgnoreCase(orgId, "ZTEG12345678"))
                .thenReturn(Optional.of(CpeOntAsset.builder().id(ontId).serialNumber("ZTEG12345678").status("IN_WAREHOUSE").build()));
        when(cadAnnotationService.create(any())).thenReturn(CadAnnotationDto.builder().id(annId).build());
        when(workLogRepository.save(any())).thenAnswer(inv -> {
            FieldWorkLog l = inv.getArgument(0);
            l.setId(UUID.randomUUID());
            return l;
        });

        FieldSyncMutationRequest ontReq = new FieldSyncMutationRequest(
                ontMutId, projectId, null, "ONT_SCAN_INSTALL",
                -6.9175, 107.6191, 5.0, null, null,
                null, null, "ZTEG12345678", "ASSIGNED_TECH", null, null, null, null, "Claimed ONT", OffsetDateTime.now()
        );
        FieldSyncMutationRequest photoReq = new FieldSyncMutationRequest(
                photoMutId, projectId, null, "SURVEY_PHOTO",
                -6.9175, 107.6191, 5.0, null, null,
                null, null, null, null, null, "tenants/ops/field/evidence/pole-01.jpg",
                "PHOTO_PIN", "Tiang Baru 01", "Foto survei GPS", OffsetDateTime.now()
        );

        FieldSyncBatchResponse resp = service.syncBatch(new FieldSyncBatchRequest(List.of(ontReq, photoReq)), actorId, "tech@ops.kdua.net");

        assertEquals(2, resp.appliedCount());
        verify(warehouseService).transitionOntLifecycle(eq(ontId), eq("ASSIGNED_TECH"), eq("tech@ops.kdua.net"), eq(projectId), isNull(), anyString());
        verify(cadAnnotationService).create(any(CadAnnotationDto.class));
    }

    @Test
    void getOfflinePackReturns402WhenPackageNotEntitled() {
        when(packageSubscriptionService.hasActiveFeature(orgId, FieldOpsService.FIELD_TECH_FEATURE_KEY)).thenReturn(false);

        ResponseStatusException ex = assertThrows(ResponseStatusException.class, () -> service.getOfflinePack(projectId));
        assertEquals(HttpStatus.PAYMENT_REQUIRED, ex.getStatusCode());
    }

    @Test
    void syncBatchIsolatesRejectedOntInstallWithoutPoisoningOtherMutations() {
        UUID badOntMutId = UUID.randomUUID();
        UUID goodPhotoMutId = UUID.randomUUID();
        UUID ontId = UUID.randomUUID();
        UUID annId = UUID.randomUUID();

        when(packageSubscriptionService.hasActiveFeature(orgId, FieldOpsService.FIELD_TECH_FEATURE_KEY)).thenReturn(true);
        when(organizationRepository.findById(orgId)).thenReturn(Optional.of(org));
        when(syncReceiptRepository.findByOrganizationIdAndClientMutationId(eq(orgId), any())).thenReturn(Optional.empty());
        when(projectRepository.findById(projectId)).thenReturn(Optional.of(project));
        when(spatialSecurityEvaluator.isCurrentUserPlatformAdmin()).thenReturn(true);
        when(ontAssetRepository.findByOrganizationIdAndSerialNumberIgnoreCase(orgId, "HWTC123"))
                .thenReturn(Optional.of(CpeOntAsset.builder().id(ontId).serialNumber("HWTC123").status("IN_WAREHOUSE").build()));
        when(cadAnnotationService.create(any())).thenReturn(CadAnnotationDto.builder().id(annId).build());
        when(workLogRepository.save(any())).thenAnswer(inv -> {
            FieldWorkLog l = inv.getArgument(0);
            l.setId(UUID.randomUUID());
            return l;
        });

        FieldSyncMutationRequest badOntReq = new FieldSyncMutationRequest(
                badOntMutId, projectId, null, "ONT_SCAN_INSTALL",
                -6.9175, 107.6191, 5.0, null, null,
                null, null, "HWTC123", "INSTALLED_SUBSCRIBER", null, null, null, null, "Missing subscriptionId", OffsetDateTime.now()
        );
        FieldSyncMutationRequest goodPhotoReq = new FieldSyncMutationRequest(
                goodPhotoMutId, projectId, null, "SURVEY_PHOTO",
                -6.9175, 107.6191, 5.0, null, null,
                null, null, null, null, null, "tenants/ops/field/evidence/sukarajin.jpg",
                "PHOTO_PIN", "Sukarajin", "Foto survei GPS", OffsetDateTime.now()
        );

        FieldSyncBatchResponse resp = service.syncBatch(new FieldSyncBatchRequest(List.of(badOntReq, goodPhotoReq)), actorId, "tech@ops.kdua.net");

        assertEquals(2, resp.totalReceived());
        assertEquals(1, resp.rejectedCount());
        assertEquals(1, resp.appliedCount());
        assertEquals("REJECTED", resp.results().get(0).status());
        assertTrue(resp.results().get(0).message().contains("subscriptionId"));
        assertEquals("APPLIED", resp.results().get(1).status());
        verify(warehouseService, never()).transitionOntLifecycle(any(), any(), any(), any(), any(), any());
        verify(cadAnnotationService).create(any(CadAnnotationDto.class));
    }

    @Test
    void lookupOntBySerialSupportsPrefixFallbackWhenExactMatchMissing() {
        UUID ontId = UUID.randomUUID();
        when(packageSubscriptionService.hasActiveFeature(orgId, FieldOpsService.FIELD_TECH_FEATURE_KEY)).thenReturn(true);
        when(ontAssetRepository.findByOrganizationIdAndSerialNumberIgnoreCase(orgId, "hw")).thenReturn(Optional.empty());
        when(ontAssetRepository.findByOrganizationIdOrderByCreatedAtDesc(orgId))
                .thenReturn(List.of(CpeOntAsset.builder().id(ontId).serialNumber("HWTC123").vendor("HUAWEI").model("HG82456").status("IN_WAREHOUSE").build()));

        FieldOntLookupDto dto = service.lookupOntBySerial("hw");
        assertTrue(dto.found());
        assertEquals("HWTC123", dto.serialNumber());
        assertEquals("HUAWEI", dto.vendor());
    }

    @Test
    void syncBatchStatusUpdateRecordsOpticalRxAndOptionalEvidencePhoto() {
        UUID mutId = UUID.randomUUID();
        UUID taskId = UUID.randomUUID();
        Task openTask = Task.builder()
                .id(taskId)
                .organization(org)
                .projectId(projectId)
                .status(TaskStatus.IN_PROGRESS)
                .title("Splice Dropcore ODP-01")
                .build();

        when(packageSubscriptionService.hasActiveFeature(orgId, FieldOpsService.FIELD_TECH_FEATURE_KEY)).thenReturn(true);
        when(organizationRepository.findById(orgId)).thenReturn(Optional.of(org));
        when(syncReceiptRepository.findByOrganizationIdAndClientMutationId(orgId, mutId)).thenReturn(Optional.empty());
        when(projectRepository.findById(projectId)).thenReturn(Optional.of(project));
        when(spatialSecurityEvaluator.isCurrentUserPlatformAdmin()).thenReturn(true);
        when(taskRepository.findById(taskId)).thenReturn(Optional.of(openTask));
        when(workLogRepository.save(any())).thenAnswer(inv -> {
            FieldWorkLog l = inv.getArgument(0);
            l.setId(UUID.randomUUID());
            return l;
        });

        FieldSyncMutationRequest req = new FieldSyncMutationRequest(
                mutId, projectId, taskId, "STATUS_UPDATE",
                -6.9175, 107.6191, 8.0, -6.9176, 107.6191,
                -19.2, "RESOLVED", null, null, null,
                "tenants/ops/cad-annotations/p1/resolve-evidence.jpg",
                null, null, "Splice restored cleanly", OffsetDateTime.now()
        );

        FieldSyncBatchResponse resp = service.syncBatch(new FieldSyncBatchRequest(List.of(req)), actorId, "tech@ops.kdua.net");

        assertEquals(1, resp.appliedCount());
        assertEquals(TaskStatus.RESOLVED, openTask.getStatus());
        assertNotNull(openTask.getResolvedAt());
        assertTrue(openTask.getDescription().contains("[Field Optical Rx] -19.20 dBm"));
        assertTrue(openTask.getDescription().contains("[Field Update] Splice restored cleanly"));
        verify(workLogRepository).save(argThat(l ->
                Double.valueOf(-19.2).equals(l.getOpticalRxDbm())
                        && "tenants/ops/cad-annotations/p1/resolve-evidence.jpg".equals(l.getPhotoObjectKey())
        ));
    }

    @Test
    void syncBatchMaterialUsageDeductsWarehouseStockAndRecordsCogs() {
        UUID mutId = UUID.randomUUID();
        UUID taskId = UUID.randomUUID();
        UUID itemId = UUID.randomUUID();
        Task openTask = Task.builder().id(taskId).organization(org).projectId(projectId).status(TaskStatus.IN_PROGRESS).title("PSB Baru").build();
        WarehouseItem dropcore = WarehouseItem.builder()
                .id(itemId)
                .organization(org)
                .sku("DC-1C")
                .name("Kabel Dropcore 1 Core")
                .category("DROP_CABLE")
                .unit("METER")
                .quantityOnHand(500)
                .unitCostIdr(BigDecimal.valueOf(1500))
                .build();

        when(packageSubscriptionService.hasActiveFeature(orgId, FieldOpsService.FIELD_TECH_FEATURE_KEY)).thenReturn(true);
        when(organizationRepository.findById(orgId)).thenReturn(Optional.of(org));
        when(syncReceiptRepository.findByOrganizationIdAndClientMutationId(orgId, mutId)).thenReturn(Optional.empty());
        when(projectRepository.findById(projectId)).thenReturn(Optional.of(project));
        when(spatialSecurityEvaluator.isCurrentUserPlatformAdmin()).thenReturn(true);
        when(taskRepository.findById(taskId)).thenReturn(Optional.of(openTask));
        when(warehouseItemRepository.findByIdAndOrganizationId(itemId, orgId)).thenReturn(Optional.of(dropcore));
        when(workLogRepository.save(any())).thenAnswer(inv -> {
            FieldWorkLog l = inv.getArgument(0);
            l.setId(UUID.randomUUID());
            return l;
        });

        FieldSyncMutationRequest req = new FieldSyncMutationRequest(
                mutId, projectId, taskId, "MATERIAL_USAGE",
                -6.9039, 107.6382, 5.0, null, null,
                null, null, null, null, null, null, null, null, "Tarik dropcore 85m", OffsetDateTime.now(),
                null, null, null, List.of(new FieldMaterialLineRequest(itemId, 85))
        );

        FieldSyncBatchResponse resp = service.syncBatch(new FieldSyncBatchRequest(List.of(req)), actorId, "tech@ops.kdua.net");

        assertEquals(1, resp.appliedCount());
        verify(warehouseService).adjustStock(eq(itemId), eq(-85), startsWith("WO-"), anyString());
        verify(materialRepository).save(argThat(m ->
                Integer.valueOf(85).equals(m.getQuantityUsed())
                        && BigDecimal.valueOf(127500).compareTo(m.getTotalCostIdr()) == 0
        ));
        assertTrue(openTask.getDescription().contains("[Field BoM] DC-1C x85 METER"));
    }

    @Test
    void syncBatchCustomerSignoffArchivesBaaPdfToVault() {
        UUID mutId = UUID.randomUUID();
        UUID taskId = UUID.randomUUID();
        Task openTask = Task.builder().id(taskId).organization(org).projectId(projectId).status(TaskStatus.IN_PROGRESS).title("Aktivasi Baru").build();

        when(packageSubscriptionService.hasActiveFeature(orgId, FieldOpsService.FIELD_TECH_FEATURE_KEY)).thenReturn(true);
        when(organizationRepository.findById(orgId)).thenReturn(Optional.of(org));
        when(syncReceiptRepository.findByOrganizationIdAndClientMutationId(orgId, mutId)).thenReturn(Optional.empty());
        when(projectRepository.findById(projectId)).thenReturn(Optional.of(project));
        when(spatialSecurityEvaluator.isCurrentUserPlatformAdmin()).thenReturn(true);
        when(taskRepository.findById(taskId)).thenReturn(Optional.of(openTask));
        when(fileManagerService.fetchObjectBinaryForOrganization(eq(org), eq("tenants/ops/cad-annotations/p1/sig.png")))
                .thenReturn(new FileBinaryPayload(new byte[]{(byte) 0x89, 0x50, 0x4E, 0x47, 1, 2, 3, 4}, "image/png", "sig.png"));
        when(signoffRepository.save(any())).thenAnswer(inv -> {
            FieldCustomerSignoff s = inv.getArgument(0);
            if (s.getId() == null) s.setId(UUID.randomUUID());
            return s;
        });
        when(workLogRepository.findByOrganizationIdAndTaskIdOrderByDeviceRecordedAtDesc(eq(orgId), eq(taskId), any())).thenReturn(List.of());
        when(materialRepository.findByOrganizationIdAndTaskIdOrderByRecordedAtDesc(orgId, taskId)).thenReturn(List.of());
        byte[] fakePdf = ("%PDF-1.4\n" + "0".repeat(200)).getBytes();
        when(baaExportClient.renderFieldBaaPdf(eq("ops"), anyMap())).thenReturn(fakePdf);
        when(fileManagerService.uploadBytesForOrganization(eq(org), eq(project), anyString(), eq("application/pdf"), eq(fakePdf), eq("documents/technical"), anyString(), anyString(), anyList(), eq(false)))
                .thenReturn(new VaultFileItemResponse(UUID.randomUUID(), "tenants/ops/documents/technical/BAA-test.pdf", "BAA-test.pdf", "BAA", "documents/technical", "DOCUMENT", "application/pdf", fakePdf.length, "sha", null, List.of("BAA"), projectId, project.getName(), true, "Field Ops BAA", false, true, "sys", Instant.now()));
        when(workLogRepository.save(any())).thenAnswer(inv -> {
            FieldWorkLog l = inv.getArgument(0);
            l.setId(UUID.randomUUID());
            return l;
        });

        FieldSyncMutationRequest req = new FieldSyncMutationRequest(
                mutId, projectId, taskId, "CUSTOMER_SIGNOFF",
                -6.9039, 107.6382, 5.0, null, null,
                null, null, null, null, null, "tenants/ops/cad-annotations/p1/sig.png", null, null, "Instalasi selesai", OffsetDateTime.now(),
                "Budi Santoso", "SUBSCRIBER", "tenants/ops/cad-annotations/p1/sig.png", null
        );

        FieldSyncBatchResponse resp = service.syncBatch(new FieldSyncBatchRequest(List.of(req)), actorId, "tech@ops.kdua.net");

        assertEquals(1, resp.appliedCount());
        assertTrue(resp.results().get(0).message().contains("BAA PDF archived"));
        verify(baaExportClient).renderFieldBaaPdf(eq("ops"), anyMap());
        verify(fileManagerService).uploadBytesForOrganization(eq(org), eq(project), anyString(), eq("application/pdf"), eq(fakePdf), eq("documents/technical"), anyString(), anyString(), anyList(), eq(false));
    }

    @Test
    void syncBatchMaterialUsageBlocksCrossProjectWarehouseItem() {
        UUID mutId = UUID.randomUUID();
        UUID taskId = UUID.randomUUID();
        UUID itemId = UUID.randomUUID();
        Project otherProject = Project.builder().id(UUID.randomUUID()).organization(org).name("Other Area").code("OTH").build();
        Task openTask = Task.builder().id(taskId).organization(org).projectId(projectId).status(TaskStatus.IN_PROGRESS).title("PSB Area 1").build();
        WarehouseItem foreignItem = WarehouseItem.builder()
                .id(itemId)
                .organization(org)
                .project(otherProject)
                .sku("DC-OTH")
                .name("Dropcore Other Project")
                .unit("METER")
                .quantityOnHand(200)
                .unitCostIdr(BigDecimal.valueOf(1500))
                .build();

        when(packageSubscriptionService.hasActiveFeature(orgId, FieldOpsService.FIELD_TECH_FEATURE_KEY)).thenReturn(true);
        when(organizationRepository.findById(orgId)).thenReturn(Optional.of(org));
        when(syncReceiptRepository.findByOrganizationIdAndClientMutationId(orgId, mutId)).thenReturn(Optional.empty());
        when(projectRepository.findById(projectId)).thenReturn(Optional.of(project));
        when(spatialSecurityEvaluator.isCurrentUserPlatformAdmin()).thenReturn(true);
        when(taskRepository.findById(taskId)).thenReturn(Optional.of(openTask));
        when(warehouseItemRepository.findByIdAndOrganizationId(itemId, orgId)).thenReturn(Optional.of(foreignItem));

        FieldSyncMutationRequest req = new FieldSyncMutationRequest(
                mutId, projectId, taskId, "MATERIAL_USAGE",
                -6.9039, 107.6382, 5.0, null, null,
                null, null, null, null, null, null, null, null, "Attempt cross-project deduction", OffsetDateTime.now(),
                null, null, null, List.of(new FieldMaterialLineRequest(itemId, 10))
        );

        FieldSyncBatchResponse resp = service.syncBatch(new FieldSyncBatchRequest(List.of(req)), actorId, "tech@ops.kdua.net");

        assertEquals(1, resp.rejectedCount());
        assertEquals(0, resp.appliedCount());
        assertTrue(resp.results().get(0).message().contains("another project"));
        verify(warehouseService, never()).adjustStock(any(), anyInt(), any(), any());
    }

    @Test
    void syncBatchMaterialUsageAggregatesDuplicateLineItems() {
        UUID mutId = UUID.randomUUID();
        UUID taskId = UUID.randomUUID();
        UUID itemId = UUID.randomUUID();
        Task openTask = Task.builder().id(taskId).organization(org).projectId(projectId).status(TaskStatus.IN_PROGRESS).title("PSB Aggregated").build();
        WarehouseItem clamp = WarehouseItem.builder()
                .id(itemId)
                .organization(org)
                .sku("CLAMP-S")
                .name("S-Clamp")
                .unit("PCS")
                .quantityOnHand(50)
                .unitCostIdr(BigDecimal.valueOf(2500))
                .build();

        when(packageSubscriptionService.hasActiveFeature(orgId, FieldOpsService.FIELD_TECH_FEATURE_KEY)).thenReturn(true);
        when(organizationRepository.findById(orgId)).thenReturn(Optional.of(org));
        when(syncReceiptRepository.findByOrganizationIdAndClientMutationId(orgId, mutId)).thenReturn(Optional.empty());
        when(projectRepository.findById(projectId)).thenReturn(Optional.of(project));
        when(spatialSecurityEvaluator.isCurrentUserPlatformAdmin()).thenReturn(true);
        when(taskRepository.findById(taskId)).thenReturn(Optional.of(openTask));
        when(warehouseItemRepository.findByIdAndOrganizationId(itemId, orgId)).thenReturn(Optional.of(clamp));
        when(workLogRepository.save(any())).thenAnswer(inv -> {
            FieldWorkLog l = inv.getArgument(0);
            l.setId(UUID.randomUUID());
            return l;
        });

        FieldSyncMutationRequest req = new FieldSyncMutationRequest(
                mutId, projectId, taskId, "MATERIAL_USAGE",
                -6.9039, 107.6382, 5.0, null, null,
                null, null, null, null, null, null, null, null, "Duplicate clamp rows", OffsetDateTime.now(),
                null, null, null, List.of(new FieldMaterialLineRequest(itemId, 2), new FieldMaterialLineRequest(itemId, 3))
        );

        FieldSyncBatchResponse resp = service.syncBatch(new FieldSyncBatchRequest(List.of(req)), actorId, "tech@ops.kdua.net");

        assertEquals(1, resp.appliedCount());
        verify(warehouseService, times(1)).adjustStock(eq(itemId), eq(-5), startsWith("WO-"), anyString());
        verify(materialRepository, times(1)).save(argThat(m -> Integer.valueOf(5).equals(m.getQuantityUsed())));
    }
}
