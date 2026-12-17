package com.company.ftthgis.domain.cad;

import com.company.ftthgis.config.tenant.OrganizationContext;
import com.company.ftthgis.domain.cad.dto.CadZoneDto;
import com.company.ftthgis.domain.cad.entity.CadZone;
import com.company.ftthgis.domain.cad.repository.CadZoneRepository;
import com.company.ftthgis.domain.cad.service.CadZoneService;
import com.company.ftthgis.domain.tenant.entity.Organization;
import com.company.ftthgis.domain.tenant.entity.Project;
import com.company.ftthgis.domain.tenant.repository.ProjectRepository;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.web.server.ResponseStatusException;

import java.util.List;
import java.util.Optional;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.*;

@ExtendWith(MockitoExtension.class)
class CadZoneServiceTest {

    @Mock private CadZoneRepository zoneRepository;
    @Mock private ProjectRepository projectRepository;

    @InjectMocks
    private CadZoneService service;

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
    void createZone_autoClosesPolygonAndComputesArea() {
        when(projectRepository.findById(projectId)).thenReturn(Optional.of(project));
        when(zoneRepository.existsByOrganizationIdAndProjectIdAndCodeIgnoreCase(orgId, projectId, "ZN-RW01")).thenReturn(false);
        when(zoneRepository.save(any(CadZone.class))).thenAnswer(inv -> {
            CadZone z = inv.getArgument(0);
            z.setId(UUID.randomUUID());
            return z;
        });

        CadZoneDto res = service.createZone(CadZoneDto.builder()
                .projectId(projectId)
                .code("ZN-RW01")
                .name("RW 01 Asep Berlian")
                .zoneType("CLUSTER_BOUNDARY")
                .coordinates(List.of(
                        new double[]{107.636, -6.905},
                        new double[]{107.638, -6.905},
                        new double[]{107.638, -6.903},
                        new double[]{107.636, -6.903}
                ))
                .build());

        assertNotNull(res.getId());
        assertEquals("ZN-RW01", res.getCode());
        assertEquals(5, res.getCoordinates().size());
        assertTrue(res.getAreaSqm() > 10000);
        assertTrue(res.getPerimeterM() > 400);
    }

    @Test
    void createZone_rejectsDuplicateCode() {
        when(projectRepository.findById(projectId)).thenReturn(Optional.of(project));
        when(zoneRepository.existsByOrganizationIdAndProjectIdAndCodeIgnoreCase(orgId, projectId, "ZN-DUP")).thenReturn(true);

        assertThrows(ResponseStatusException.class, () -> service.createZone(CadZoneDto.builder()
                .projectId(projectId).code("ZN-DUP")
                .coordinates(List.of(new double[]{0, 0}, new double[]{1, 0}, new double[]{1, 1}))
                .build()));
    }

    @Test
    void createZone_blocksCrossTenantProject() {
        Organization otherOrg = new Organization();
        otherOrg.setId(UUID.randomUUID());
        Project foreign = new Project();
        foreign.setId(projectId);
        foreign.setOrganization(otherOrg);
        when(projectRepository.findById(projectId)).thenReturn(Optional.of(foreign));

        assertThrows(AccessDeniedException.class, () -> service.createZone(CadZoneDto.builder()
                .projectId(projectId).code("ZN-X")
                .coordinates(List.of(new double[]{0, 0}, new double[]{1, 0}, new double[]{1, 1}))
                .build()));
    }
}
