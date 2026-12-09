package com.company.ftthgis.domain.network.service;

import com.company.ftthgis.config.tenant.OrganizationContext;
import com.company.ftthgis.config.tenant.TenantContext;
import com.company.ftthgis.domain.network.dto.FiberCableDto;
import com.company.ftthgis.domain.network.dto.ODCDto;
import com.company.ftthgis.domain.network.dto.ODPDto;
import com.company.ftthgis.domain.network.entity.FiberCable;
import com.company.ftthgis.domain.network.entity.ODC;
import com.company.ftthgis.domain.network.entity.ODP;
import com.company.ftthgis.domain.network.mapper.NetworkMapper;
import com.company.ftthgis.domain.network.repository.FiberCableRepository;
import com.company.ftthgis.domain.network.repository.NetworkNodeRepository;
import com.company.ftthgis.domain.network.repository.ODCRepository;
import com.company.ftthgis.domain.network.repository.ODPRepository;
import com.company.ftthgis.domain.network.repository.OLTRepository;
import com.company.ftthgis.domain.tenant.entity.Project;
import com.company.ftthgis.domain.tenant.repository.OrganizationRepository;
import com.company.ftthgis.domain.tenant.repository.ProjectRepository;
import com.company.ftthgis.service.ProjectQuotaService;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

import java.util.Optional;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
@DisplayName("Wave 3.3 Inventory Services Unit Test Suite")
class InventoryProjectFilteringTest {

    @Mock private FiberCableRepository fiberCableRepository;
    @Mock private NetworkMapper networkMapper;
    @Mock private ProjectRepository projectRepository;
    @Mock private ODCRepository odcRepository;
    @Mock private OLTRepository oltRepository;
    @Mock private ODPRepository odpRepository;
    @Mock private StatusPropagationService statusPropagationService;
    @Mock private NetworkNodeRepository networkNodeRepository;
    @Mock private OrganizationRepository organizationRepository;
    @Mock private ProjectQuotaService projectQuotaService;

    @AfterEach
    void tearDown() {
        TenantContext.clear();
        OrganizationContext.clear();
    }

    @Test
    @DisplayName("FiberCableService.createCable generates valid SRID 4326 LineString when geom is omitted")
    void testCreateCableGeneratesDefaultLineString() {
        FiberCableService service = new FiberCableService(fiberCableRepository, networkMapper, projectRepository);
        UUID projectId = UUID.randomUUID();
        Project project = Project.builder().id(projectId).name("Cluster Dago").build();

        when(fiberCableRepository.existsByCode("CBL-FDR-01")).thenReturn(false);
        when(projectRepository.findById(projectId)).thenReturn(Optional.of(project));
        when(fiberCableRepository.save(any(FiberCable.class))).thenAnswer(inv -> {
            FiberCable saved = inv.getArgument(0);
            saved.setId(UUID.randomUUID());
            return saved;
        });
        when(networkMapper.toFiberCableDto(any(FiberCable.class))).thenAnswer(inv -> {
            FiberCable saved = inv.getArgument(0);
            FiberCableDto dto = new FiberCableDto();
            dto.setId(saved.getId());
            dto.setCode(saved.getCode());
            dto.setFiberCount(saved.getFiberCount());
            dto.setStatus(saved.getStatus());
            dto.setLengthMeters(saved.getLengthMeters());
            dto.setProjectId(saved.getProject() != null ? saved.getProject().getId() : null);
            return dto;
        });

        FiberCableDto req = new FiberCableDto();
        req.setCode("CBL-FDR-01");
        req.setFiberCount(48);
        req.setLengthMeters(250.0);
        req.setLat(-6.9175);
        req.setLng(107.6191);
        req.setProjectId(projectId);

        FiberCableDto created = service.createCable(req);

        ArgumentCaptor<FiberCable> captor = ArgumentCaptor.forClass(FiberCable.class);
        verify(fiberCableRepository).save(captor.capture());
        FiberCable persisted = captor.getValue();

        assertThat(persisted.getGeometry()).isNotNull();
        assertThat(persisted.getGeometry().getSRID()).isEqualTo(4326);
        assertThat(persisted.getGeometry().getNumPoints()).isEqualTo(2);
        assertThat(persisted.getStatus()).isEqualTo("ACTIVE");
        assertThat(created.getProjectId()).isEqualTo(projectId);
    }

    @Test
    @DisplayName("ODPService.createOdp tolerates slug in TenantContext and defaults usedPort to 0")
    void testCreateOdpSafeTenantSlugAndDefaultUsedPort() {
        TenantContext.setTenantId("ops");
        ODPService service = new ODPService(
                odpRepository, odcRepository, statusPropagationService,
                networkNodeRepository, projectRepository, organizationRepository, projectQuotaService
        );
        UUID projectId = UUID.randomUUID();
        Project project = Project.builder().id(projectId).name("FTTH GIS PROJECT").build();

        when(odpRepository.existsByCode("ODP-DGO-01")).thenReturn(false);
        when(projectRepository.findById(projectId)).thenReturn(Optional.of(project));
        when(odpRepository.save(any(ODP.class))).thenAnswer(inv -> {
            ODP saved = inv.getArgument(0);
            saved.setId(UUID.randomUUID());
            return saved;
        });

        ODPDto req = new ODPDto();
        req.setCode("ODP-DGO-01");
        req.setTotalPort(16);
        req.setLat(-6.9175);
        req.setLng(107.6191);
        req.setProjectId(projectId);

        ODPDto created = service.createOdp(req);
        assertThat(created.getUsedPort()).isEqualTo(0);
        assertThat(created.getTotalPort()).isEqualTo(16);
        assertThat(created.getProjectId()).isEqualTo(projectId);
    }

    @Test
    @DisplayName("ODCService.createOdc tolerates slug in TenantContext and populates projectId in DTO")
    void testCreateOdcSafeTenantSlug() {
        TenantContext.setTenantId("ops");
        ODCService service = new ODCService(
                odcRepository, oltRepository, statusPropagationService,
                networkNodeRepository, projectRepository, organizationRepository
        );
        UUID projectId = UUID.randomUUID();
        Project project = Project.builder().id(projectId).name("FTTH GIS PROJECT").build();

        when(odcRepository.existsByCode("ODC-DGO-01")).thenReturn(false);
        when(projectRepository.findById(projectId)).thenReturn(Optional.of(project));
        when(odcRepository.save(any(ODC.class))).thenAnswer(inv -> {
            ODC saved = inv.getArgument(0);
            saved.setId(UUID.randomUUID());
            return saved;
        });

        ODCDto req = new ODCDto();
        req.setCode("ODC-DGO-01");
        req.setName("ODC Dago Utara");
        req.setCapacity(144);
        req.setLat(-6.9175);
        req.setLng(107.6191);
        req.setProjectId(projectId);

        ODCDto created = service.createOdc(req);
        assertThat(created.getProjectId()).isEqualTo(projectId);
        assertThat(created.getCapacity()).isEqualTo(144);
    }
}
