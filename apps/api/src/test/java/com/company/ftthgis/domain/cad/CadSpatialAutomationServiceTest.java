package com.company.ftthgis.domain.cad;

import com.company.ftthgis.config.tenant.OrganizationContext;
import com.company.ftthgis.domain.cad.dto.CadSpatialAutomationDto.*;
import com.company.ftthgis.domain.cad.service.CadSpatialAutomationService;
import com.company.ftthgis.domain.network.dto.FiberCableDto;
import com.company.ftthgis.domain.network.dto.JointClosureDto;
import com.company.ftthgis.domain.network.entity.FiberCable;
import com.company.ftthgis.domain.network.entity.NetworkPole;
import com.company.ftthgis.domain.network.repository.*;
import com.company.ftthgis.domain.network.service.FiberCableService;
import com.company.ftthgis.domain.network.service.JointClosureService;
import com.company.ftthgis.domain.tenant.entity.Organization;
import com.company.ftthgis.domain.tenant.entity.Project;
import com.company.ftthgis.domain.tenant.repository.ProjectRepository;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.locationtech.jts.geom.Coordinate;
import org.locationtech.jts.geom.GeometryFactory;
import org.locationtech.jts.geom.PrecisionModel;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.security.access.AccessDeniedException;

import java.util.List;
import java.util.Optional;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.*;

@ExtendWith(MockitoExtension.class)
class CadSpatialAutomationServiceTest {

    private static final GeometryFactory GF = new GeometryFactory(new PrecisionModel(), 4326);

    @Mock private ProjectRepository projectRepository;
    @Mock private NetworkNodeRepository networkNodeRepository;
    @Mock private NetworkPopRepository popRepository;
    @Mock private NetworkPoleRepository poleRepository;
    @Mock private JointClosureRepository closureRepository;
    @Mock private HomepassRepository homepassRepository;
    @Mock private FiberCableRepository fiberCableRepository;
    @Mock private FiberCableService fiberCableService;
    @Mock private JointClosureService jointClosureService;

    @InjectMocks
    private CadSpatialAutomationService service;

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
    void snapRoute_fallsBackCleanlyWhenRestTemplateNotConfigured() {
        when(projectRepository.findById(projectId)).thenReturn(Optional.of(project));

        SnapRouteResponse res = service.snapRoute(SnapRouteRequest.builder()
                .projectId(projectId)
                .coordinates(List.of(new double[]{107.610, -6.890}, new double[]{107.611, -6.891}))
                .build());

        assertFalse(res.isSnapped());
        assertEquals("freehand_fallback", res.getProvider());
        assertTrue(res.getDistanceMeters() > 100);
    }

    @Test
    void updateAssetGeometry_blocksCrossProjectRedline() {
        UUID otherProjectId = UUID.randomUUID();
        Project other = new Project();
        other.setId(otherProjectId);
        other.setOrganization(org);

        UUID poleId = UUID.randomUUID();
        NetworkPole foreignPole = new NetworkPole();
        foreignPole.setId(poleId);
        foreignPole.setCode("POLE-X");
        foreignPole.setOrganization(org);
        foreignPole.setProject(other);

        when(projectRepository.findById(projectId)).thenReturn(Optional.of(project));
        when(poleRepository.findById(poleId)).thenReturn(Optional.of(foreignPole));

        assertThrows(AccessDeniedException.class, () -> service.updateAssetGeometry(RedlineGeometryRequest.builder()
                .projectId(projectId).assetType("POLE").assetId(poleId).lng(107.612).lat(-6.892).build()));
    }

    @Test
    void splitCableAtClosure_createsSiblingCableAndJointClosure() {
        UUID cableId = UUID.randomUUID();
        UUID newCableId = UUID.randomUUID();
        UUID jcId = UUID.randomUUID();

        FiberCable cable = new FiberCable();
        cable.setId(cableId);
        cable.setCode("CAB-DST-01");
        cable.setRoadType("DISTRIBUTION");
        cable.setFiberCount(24);
        cable.setStatus("ACTIVE");
        cable.setOrganization(org);
        cable.setProject(project);
        cable.setGeometry(GF.createLineString(new Coordinate[]{
                new Coordinate(107.610, -6.890),
                new Coordinate(107.612, -6.890),
        }));

        FiberCableDto createdB = new FiberCableDto();
        createdB.setId(newCableId);
        createdB.setCode("CAB-DST-01-B123");

        when(projectRepository.findById(projectId)).thenReturn(Optional.of(project));
        when(fiberCableRepository.findById(cableId)).thenReturn(Optional.of(cable));
        when(fiberCableService.createCable(any(FiberCableDto.class))).thenReturn(createdB);
        when(jointClosureService.createClosure(any(JointClosureDto.class)))
                .thenReturn(JointClosureDto.builder().id(jcId).code("JC-SPL-01").build());

        SplitCableResponse res = service.splitCableAtClosure(SplitCableRequest.builder()
                .projectId(projectId).cableId(cableId).splitLng(107.611).splitLat(-6.8902).closureCode("JC-SPL-01").build());

        assertEquals(cableId, res.getOriginalCableId());
        assertEquals(newCableId, res.getNewCableId());
        assertEquals(jcId, res.getClosureId());
        assertTrue(res.getSegmentAMeters() > 90 && res.getSegmentBMeters() > 90);
        // Verify perpendicular projection snapped the split point directly onto y = -6.890
        assertEquals(-6.890, cable.getGeometry().getEndPoint().getY(), 1e-6);
        verify(fiberCableRepository).save(cable);
    }

    @Test
    void updateAssetGeometry_relocatesSameProjectPoleCleanly() {
        UUID poleId = UUID.randomUUID();
        NetworkPole pole = new NetworkPole();
        pole.setId(poleId);
        pole.setCode("POLE-01");
        pole.setOrganization(org);
        pole.setProject(project);

        when(projectRepository.findById(projectId)).thenReturn(Optional.of(project));
        when(poleRepository.findById(poleId)).thenReturn(Optional.of(pole));
        when(poleRepository.save(any(NetworkPole.class))).thenAnswer(inv -> inv.getArgument(0));

        RedlineGeometryResponse res = service.updateAssetGeometry(RedlineGeometryRequest.builder()
                .projectId(projectId).assetType("POLE").assetId(poleId).lng(107.615).lat(-6.895).build());

        assertEquals(poleId, res.getAssetId());
        assertEquals("POLE-01", res.getCode());
        assertNotNull(pole.getGeom());
        assertEquals(107.615, pole.getGeom().getX(), 1e-6);
        assertEquals(-6.895, pole.getGeom().getY(), 1e-6);
    }
}
