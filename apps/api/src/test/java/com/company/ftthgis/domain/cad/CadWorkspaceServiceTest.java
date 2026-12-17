package com.company.ftthgis.domain.cad;

import com.company.ftthgis.config.tenant.OrganizationContext;
import com.company.ftthgis.domain.cad.dto.CadCommitRequestDto;
import com.company.ftthgis.domain.cad.dto.CadDesignWorkspaceDto;
import com.company.ftthgis.domain.cad.dto.CadSpatialAutomationDto;
import com.company.ftthgis.domain.cad.entity.CadDesignWorkspace;
import com.company.ftthgis.domain.cad.repository.CadDesignWorkspaceRepository;
import com.company.ftthgis.domain.cad.service.CadSpatialAutomationService;
import com.company.ftthgis.domain.cad.service.CadWorkspaceService;
import com.company.ftthgis.domain.cad.service.CadZoneService;
import com.company.ftthgis.domain.network.dto.FiberCableDto;
import com.company.ftthgis.domain.network.dto.NetworkPoleDto;
import com.company.ftthgis.domain.network.dto.ODCDto;
import com.company.ftthgis.domain.network.dto.ODPDto;
import com.company.ftthgis.domain.network.entity.NetworkPop;
import com.company.ftthgis.domain.network.repository.NetworkPopRepository;
import com.company.ftthgis.domain.network.repository.OLTRepository;
import com.company.ftthgis.domain.network.service.*;
import com.company.ftthgis.domain.tenant.entity.Organization;
import com.company.ftthgis.domain.tenant.entity.Project;
import com.company.ftthgis.domain.tenant.repository.ProjectRepository;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.web.server.ResponseStatusException;

import java.math.BigDecimal;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.*;

@ExtendWith(MockitoExtension.class)
class CadWorkspaceServiceTest {

    @Mock private CadDesignWorkspaceRepository workspaceRepository;
    @Mock private ProjectRepository projectRepository;
    @Mock private NetworkPopRepository popRepository;
    @Mock private OLTRepository oltRepository;
    @Mock private NetworkPopService networkPopService;
    @Mock private NetworkPoleService networkPoleService;
    @Mock private JointClosureService jointClosureService;
    @Mock private ODCService odcService;
    @Mock private ODPService odpService;
    @Mock private HomepassFeasibilityService homepassFeasibilityService;
    @Mock private FiberCableService fiberCableService;
    @Mock private CadSpatialAutomationService spatialAutomationService;
    @Mock private CadZoneService cadZoneService;

    @InjectMocks
    private CadWorkspaceService service;

    private UUID orgId;
    private UUID projectId;
    private Organization org;
    private Project project;

    @BeforeEach
    void setUp() {
        orgId = UUID.randomUUID();
        projectId = UUID.randomUUID();
        org = new Organization();
        org.setId(orgId);
        project = new Project();
        project.setId(projectId);
        project.setOrganization(org);
        OrganizationContext.setOrganizationId(orgId);
    }

    @AfterEach
    void tearDown() {
        OrganizationContext.clear();
    }

    @Test
    void createWorkspace_rejectsDuplicateCodeInSameProject() {
        when(projectRepository.findById(projectId)).thenReturn(Optional.of(project));
        when(workspaceRepository.existsByOrganizationIdAndProjectIdAndCodeIgnoreCase(orgId, projectId, "DES-2026-01"))
                .thenReturn(true);

        CadDesignWorkspaceDto dto = CadDesignWorkspaceDto.builder()
                .projectId(projectId)
                .code("des-2026-01")
                .name("Cluster Dago Phase 1")
                .build();

        assertThrows(ResponseStatusException.class, () -> service.createWorkspace(dto));
    }

    @Test
    void createWorkspace_rejectsCrossProjectTargetPop() {
        UUID otherProjectId = UUID.randomUUID();
        Project otherProject = new Project();
        otherProject.setId(otherProjectId);
        otherProject.setOrganization(org);

        UUID popId = UUID.randomUUID();
        NetworkPop foreignPop = new NetworkPop();
        foreignPop.setId(popId);
        foreignPop.setOrganization(org);
        foreignPop.setProject(otherProject);

        when(projectRepository.findById(projectId)).thenReturn(Optional.of(project));
        when(workspaceRepository.existsByOrganizationIdAndProjectIdAndCodeIgnoreCase(orgId, projectId, "DES-02"))
                .thenReturn(false);
        when(popRepository.findById(popId)).thenReturn(Optional.of(foreignPop));

        CadDesignWorkspaceDto dto = CadDesignWorkspaceDto.builder()
                .projectId(projectId)
                .code("DES-02")
                .name("Cross Project Test")
                .targetPopId(popId)
                .build();

        assertThrows(AccessDeniedException.class, () -> service.createWorkspace(dto));
    }

    @Test
    void saveDraft_rejectsArchivedWorkspace() {
        UUID wsId = UUID.randomUUID();
        CadDesignWorkspace ws = CadDesignWorkspace.builder()
                .id(wsId).organization(org).project(project).code("DES-OLD").name("Old").status("ARCHIVED").build();

        when(workspaceRepository.findByIdAndOrganizationId(wsId, orgId)).thenReturn(Optional.of(ws));
        when(projectRepository.findById(projectId)).thenReturn(Optional.of(project));

        CadCommitRequestDto.CadDraftSaveRequest req = CadCommitRequestDto.CadDraftSaveRequest.builder()
                .draftJson("[]").plannedNodesCount(1).plannedCablesCount(0)
                .plannedLengthMeters(BigDecimal.ZERO).estimatedBoqIdr(BigDecimal.ZERO).build();

        assertThrows(ResponseStatusException.class, () -> service.saveDraft(wsId, req));
    }

    @Test
    void commitWorkspace_resolvesTempIdsTopologicallyAndMarksCommitted() {
        UUID wsId = UUID.randomUUID();
        UUID realOdcId = UUID.randomUUID();
        UUID realOdpId = UUID.randomUUID();
        UUID realCableId = UUID.randomUUID();

        CadDesignWorkspace ws = CadDesignWorkspace.builder()
                .id(wsId).organization(org).project(project).code("DES-DGO-01").name("Dago HLD")
                .designStage("HLD").status("APPROVED").committedAssetsCount(0).build();

        ODCDto odcRes = new ODCDto();
        odcRes.setId(realOdcId);
        odcRes.setCode("ODC-NEW-1");
        ODPDto odpRes = new ODPDto();
        odpRes.setId(realOdpId);
        odpRes.setCode("ODP-NEW-1");
        FiberCableDto cableRes = new FiberCableDto();
        cableRes.setId(realCableId);
        cableRes.setCode("CAB-DIST-1");

        when(workspaceRepository.findByIdAndOrganizationId(wsId, orgId)).thenReturn(Optional.of(ws));
        when(projectRepository.findById(projectId)).thenReturn(Optional.of(project));
        when(odcService.createOdc(any(ODCDto.class))).thenReturn(odcRes);
        when(odpService.createOdp(any(ODPDto.class))).thenReturn(odpRes);
        when(fiberCableService.createCable(any(FiberCableDto.class))).thenReturn(cableRes);
        when(workspaceRepository.save(any(CadDesignWorkspace.class))).thenAnswer(inv -> inv.getArgument(0));

        // Intentionally put ODP before ODC in request to verify topological ordering ODC -> ODP
        CadCommitRequestDto req = CadCommitRequestDto.builder()
                .nodes(List.of(
                        CadCommitRequestDto.CadDraftNodePayload.builder()
                                .clientTempId("tmp-odp-1").kind("ODP").code("ODP-NEW-1")
                                .parentRefId("tmp-odc-1").parentRefCode("ODC-NEW-1")
                                .lng(107.611).lat(-6.892).totalPort(16).build(),
                        CadCommitRequestDto.CadDraftNodePayload.builder()
                                .clientTempId("tmp-odc-1").kind("ODC").code("ODC-NEW-1")
                                .lng(107.610).lat(-6.891).capacity(48).build()
                ))
                .cables(List.of(
                        CadCommitRequestDto.CadDraftCablePayload.builder()
                                .clientTempId("tmp-cab-1").code("CAB-DIST-1").cableType("DISTRIBUTION")
                                .fiberCount(24).lengthMeters(145.5)
                                .fromRefCode("ODC-NEW-1").toRefCode("ODP-NEW-1")
                                .coordinates(List.of(new double[]{107.610, -6.891}, new double[]{107.611, -6.892}))
                                .build()
                ))
                .build();

        CadCommitRequestDto.CadCommitResultDto result = service.commitWorkspace(wsId, req);

        assertEquals(3, result.getCommittedCount());
        assertEquals(realOdcId, result.getIdMap().get("tmp-odc-1"));
        assertEquals(realOdpId, result.getIdMap().get("tmp-odp-1"));
        assertEquals(realCableId, result.getIdMap().get("tmp-cab-1"));
        assertEquals("COMMITTED", result.getWorkspace().getStatus());
        assertEquals(3, result.getWorkspace().getCommittedAssetsCount());

        // Verify ODP received resolved realOdcId from tmp-odc-1!
        ArgumentCaptor<ODPDto> odpCaptor = ArgumentCaptor.forClass(ODPDto.class);
        verify(odpService).createOdp(odpCaptor.capture());
        assertEquals(realOdcId, odpCaptor.getValue().getOdcId());
    }

    @Test
    void commitWorkspace_appliesStagedMovesAndSplitsAtomically() {
        UUID wsId = UUID.randomUUID();
        UUID odcId = UUID.randomUUID();
        UUID cableId = UUID.randomUUID();
        UUID newClosureId = UUID.randomUUID();

        CadDesignWorkspace ws = CadDesignWorkspace.builder()
                .id(wsId).organization(org).project(project).code("DES-ASB-01").name("As-Built Revision")
                .designStage("AS_BUILT").status("DRAFT").committedAssetsCount(0).build();

        when(workspaceRepository.findByIdAndOrganizationId(wsId, orgId)).thenReturn(Optional.of(ws));
        when(projectRepository.findById(projectId)).thenReturn(Optional.of(project));
        when(spatialAutomationService.updateAssetGeometry(any(CadSpatialAutomationDto.RedlineGeometryRequest.class)))
                .thenReturn(CadSpatialAutomationDto.RedlineGeometryResponse.builder()
                        .assetId(odcId).assetType("ODC").code("ODC-01").lng(107.638).lat(-6.903).build());
        when(spatialAutomationService.splitCableAtClosure(any(CadSpatialAutomationDto.SplitCableRequest.class)))
                .thenReturn(CadSpatialAutomationDto.SplitCableResponse.builder()
                        .originalCableId(cableId).closureId(newClosureId).closureCode("JC-SPL-99").build());
        when(workspaceRepository.save(any(CadDesignWorkspace.class))).thenAnswer(inv -> inv.getArgument(0));

        CadCommitRequestDto req = CadCommitRequestDto.builder()
                .moves(List.of(CadCommitRequestDto.CadDraftMovePayload.builder()
                        .clientTempId("mv-1").assetId(odcId).assetType("ODC").code("ODC-01")
                        .lng(107.638).lat(-6.903).build()))
                .splits(List.of(CadCommitRequestDto.CadDraftSplitPayload.builder()
                        .clientTempId("sp-1").cableId(cableId).splitLng(107.639).splitLat(-6.904)
                        .closureCode("JC-SPL-99").closureType("INLINE").build()))
                .build();

        CadCommitRequestDto.CadCommitResultDto result = service.commitWorkspace(wsId, req);

        assertEquals(2, result.getCommittedCount());
        assertEquals(1, result.getCreatedByType().get("MOVE"));
        assertEquals(1, result.getCreatedByType().get("SPLIT"));
        assertEquals("AS_BUILT", result.getWorkspace().getStatus());
        verify(spatialAutomationService).updateAssetGeometry(any());
        verify(spatialAutomationService).splitCableAtClosure(any());
    }

    @Test
    void commitWorkspace_ignoresIncompatibleParentKindAndPreservesNote() {
        UUID wsId = UUID.randomUUID();
        UUID realPoleId = UUID.randomUUID();
        UUID realOdpId = UUID.randomUUID();

        CadDesignWorkspace ws = CadDesignWorkspace.builder()
                .id(wsId).organization(org).project(project).code("DES-SNAP-01").name("Snap Guard")
                .designStage("HLD").status("DRAFT").committedAssetsCount(0).build();

        NetworkPoleDto poleRes = NetworkPoleDto.builder().id(realPoleId).code("CAB-DST-5911-P01").build();
        ODPDto odpRes = new ODPDto();
        odpRes.setId(realOdpId);
        odpRes.setCode("ODP-CAD-2012");

        when(workspaceRepository.findByIdAndOrganizationId(wsId, orgId)).thenReturn(Optional.of(ws));
        when(projectRepository.findById(projectId)).thenReturn(Optional.of(project));
        when(networkPoleService.createPole(any(NetworkPoleDto.class))).thenReturn(poleRes);
        when(odpService.createOdp(any(ODPDto.class))).thenReturn(odpRes);
        when(workspaceRepository.save(any(CadDesignWorkspace.class))).thenAnswer(inv -> inv.getArgument(0));

        CadCommitRequestDto req = CadCommitRequestDto.builder()
                .nodes(List.of(
                        CadCommitRequestDto.CadDraftNodePayload.builder()
                                .clientTempId("tmp-pole-1").kind("POLE").code("CAB-DST-5911-P01")
                                .lng(107.637).lat(-6.903).build(),
                        CadCommitRequestDto.CadDraftNodePayload.builder()
                                .clientTempId("tmp-odp-1").kind("ODP").code("ODP-CAD-2012")
                                .parentRefId("tmp-pole-1").parentRefCode("CAB-DST-5911-P01")
                                .lng(107.637).lat(-6.903).totalPort(16).build()
                ))
                .build();

        service.commitWorkspace(wsId, req);

        ArgumentCaptor<ODPDto> odpCaptor = ArgumentCaptor.forClass(ODPDto.class);
        verify(odpService).createOdp(odpCaptor.capture());
        assertNull(odpCaptor.getValue().getOdcId(), "POLE UUID must never be assigned as ODP.odcId");
        assertTrue(odpCaptor.getValue().getLastNote().contains("CAB-DST-5911-P01"));
    }

    @Test
    void lockedCommittedWorkspace_blocksDirectSaveDeleteAndTransition() {
        UUID wsId = UUID.randomUUID();
        CadDesignWorkspace ws = CadDesignWorkspace.builder()
                .id(wsId).organization(org).project(project).code("DES-LOCK-01").name("Locked Plan")
                .status("COMMITTED").committedAssetsCount(8).build();

        when(workspaceRepository.findByIdAndOrganizationId(wsId, orgId)).thenReturn(Optional.of(ws));
        when(projectRepository.findById(projectId)).thenReturn(Optional.of(project));

        CadCommitRequestDto.CadDraftSaveRequest saveReq = CadCommitRequestDto.CadDraftSaveRequest.builder()
                .draftJson("[]").plannedNodesCount(0).plannedCablesCount(0)
                .plannedLengthMeters(BigDecimal.ZERO).estimatedBoqIdr(BigDecimal.ZERO).build();

        assertThrows(ResponseStatusException.class, () -> service.saveDraft(wsId, saveReq));
        assertThrows(ResponseStatusException.class, () -> service.deleteWorkspace(wsId));
        assertThrows(ResponseStatusException.class, () -> service.transitionStatus(wsId, "DRAFT"));
        assertThrows(ResponseStatusException.class, () -> service.updateWorkspace(wsId, CadDesignWorkspaceDto.builder().name("Hack").build()));
    }

    @Test
    void unlockWorkspace_returnsCommittedToDraftAndRecordsAuditReason() {
        UUID wsId = UUID.randomUUID();
        CadDesignWorkspace ws = CadDesignWorkspace.builder()
                .id(wsId).organization(org).project(project).code("DES-LOCK-02").name("Locked Plan")
                .status("COMMITTED").committedAssetsCount(4).build();

        when(workspaceRepository.findByIdAndOrganizationId(wsId, orgId)).thenReturn(Optional.of(ws));
        when(projectRepository.findById(projectId)).thenReturn(Optional.of(project));
        when(workspaceRepository.save(any(CadDesignWorkspace.class))).thenAnswer(inv -> inv.getArgument(0));

        assertThrows(IllegalArgumentException.class, () -> service.unlockWorkspace(wsId, "no"));
        CadDesignWorkspaceDto unlocked = service.unlockWorkspace(wsId, "Adjust pole route after survey");
        assertEquals("DRAFT", unlocked.getStatus());
        assertTrue(unlocked.getSurveyNotes().contains("Adjust pole route after survey"));
    }
}
