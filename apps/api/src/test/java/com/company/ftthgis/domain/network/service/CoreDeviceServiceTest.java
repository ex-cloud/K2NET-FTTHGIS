package com.company.ftthgis.domain.network.service;

import com.company.ftthgis.config.security.SpatialSecurityEvaluator;
import com.company.ftthgis.config.tenant.OrganizationContext;
import com.company.ftthgis.domain.network.dto.CoreDeviceDto;
import com.company.ftthgis.domain.network.entity.Asset;
import com.company.ftthgis.domain.network.entity.AssetCategory;
import com.company.ftthgis.domain.network.repository.AssetCategoryRepository;
import com.company.ftthgis.domain.network.repository.AssetRepository;
import com.company.ftthgis.domain.tenant.entity.Organization;
import com.company.ftthgis.domain.tenant.entity.Project;
import com.company.ftthgis.domain.tenant.repository.OrganizationRepository;
import com.company.ftthgis.domain.tenant.repository.ProjectRepository;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

import java.util.List;
import java.util.Optional;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
@DisplayName("CoreDeviceService Unit Test Suite")
class CoreDeviceServiceTest {

    @Mock
    private AssetRepository assetRepository;
    @Mock
    private AssetCategoryRepository assetCategoryRepository;
    @Mock
    private OrganizationRepository organizationRepository;
    @Mock
    private ProjectRepository projectRepository;
    @Mock
    private SpatialSecurityEvaluator spatialSecurityEvaluator;

    @InjectMocks
    private CoreDeviceService coreDeviceService;

    @AfterEach
    void tearDown() {
        OrganizationContext.clear();
    }

    @Test
    @DisplayName("listDevices returns filtered routers for active org and project")
    void testListRoutersFiltered() {
        UUID orgId = UUID.randomUUID();
        UUID projectId = UUID.randomUUID();
        OrganizationContext.setOrganizationId(orgId);

        Project project = Project.builder().id(projectId).name("Cluster A").build();
        Asset r1 = Asset.builder()
                .id(UUID.randomUUID())
                .name("MikroTik CCR2216 Core")
                .serialNumber("RTR-01::10.10.0.1::BGP_CORE")
                .status("ACTIVE")
                .project(project)
                .build();
        Asset r2 = Asset.builder()
                .id(UUID.randomUUID())
                .name("Cisco Edge Switch")
                .serialNumber("RTR-02::10.10.0.2::AGGREGATION")
                .status("MAINTENANCE")
                .project(project)
                .build();

        when(spatialSecurityEvaluator.hasProjectPermission(projectId, "network.view")).thenReturn(true);
        when(assetRepository.findByOrganizationIdAndProjectIdAndCategorySlugOrderByCreatedAtDesc(
                orgId, projectId, CoreDeviceService.CATEGORY_ROUTER
        )).thenReturn(List.of(r1, r2));

        List<CoreDeviceDto> result = coreDeviceService.listDevices(
                CoreDeviceService.CATEGORY_ROUTER, projectId, "10.10.0.1", "ACTIVE"
        );

        assertThat(result).hasSize(1);
        assertThat(result.get(0).getName()).isEqualTo("MikroTik CCR2216 Core");
        assertThat(result.get(0).getIp()).isEqualTo("10.10.0.1");
        assertThat(result.get(0).getRole()).isEqualTo("BGP_CORE");
    }

    @Test
    @DisplayName("createDevice auto-provisions core-server category and saves tenant-scoped Asset")
    void testCreateServer() {
        UUID orgId = UUID.randomUUID();
        UUID projectId = UUID.randomUUID();
        Organization org = Organization.builder().id(orgId).slug("ops").name("K2NET").build();
        Project project = Project.builder().id(projectId).name("Cluster A").organization(org).build();
        AssetCategory serverCat = AssetCategory.builder().id(UUID.randomUUID()).slug(CoreDeviceService.CATEGORY_SERVER).name("Core Server").build();

        when(spatialSecurityEvaluator.hasProjectPermission(projectId, "network.manage")).thenReturn(true);
        when(projectRepository.findById(projectId)).thenReturn(Optional.of(project));
        when(assetCategoryRepository.findBySlug(CoreDeviceService.CATEGORY_SERVER)).thenReturn(Optional.empty());
        when(assetCategoryRepository.save(any(AssetCategory.class))).thenReturn(serverCat);
        when(assetRepository.findBySerialNumber(any())).thenReturn(Optional.empty());
        when(assetRepository.save(any(Asset.class))).thenAnswer(inv -> {
            Asset a = inv.getArgument(0);
            a.setId(UUID.randomUUID());
            return a;
        });

        CoreDeviceDto req = CoreDeviceDto.builder()
                .projectId(projectId)
                .code("SRV-RAD-01")
                .name("FreeRADIUS Primary")
                .ip("10.20.0.10")
                .service("RADIUS Auth")
                .build();

        CoreDeviceDto created = coreDeviceService.createDevice(CoreDeviceService.CATEGORY_SERVER, req);

        assertThat(created.getId()).isNotNull();
        assertThat(created.getDeviceType()).isEqualTo("SERVER");
        assertThat(created.getCode()).isEqualTo("SRV-RAD-01");
        assertThat(created.getIp()).isEqualTo("10.20.0.10");
        assertThat(created.getService()).isEqualTo("RADIUS Auth");
        assertThat(created.getStatus()).isEqualTo("RUNNING");
        verify(assetRepository).save(any(Asset.class));
    }
}
