package com.company.ftthgis.domain.field.service;

import com.company.ftthgis.config.security.SpatialSecurityEvaluator;
import com.company.ftthgis.config.tenant.OrganizationContext;
import com.company.ftthgis.domain.cad.dto.CadAnnotationDto;
import com.company.ftthgis.domain.cad.service.CadAnnotationService;
import com.company.ftthgis.domain.field.dto.FieldOpsDtos.*;
import com.company.ftthgis.domain.field.entity.FieldSyncReceipt;
import com.company.ftthgis.domain.field.entity.FieldWorkLog;
import com.company.ftthgis.domain.field.repository.FieldSyncReceiptRepository;
import com.company.ftthgis.domain.field.repository.FieldWorkLogRepository;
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
}
