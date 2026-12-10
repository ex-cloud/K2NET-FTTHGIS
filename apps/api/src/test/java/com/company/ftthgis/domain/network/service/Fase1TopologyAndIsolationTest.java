package com.company.ftthgis.domain.network.service;

import com.company.ftthgis.api.exception.QuotaExceededException;
import com.company.ftthgis.api.tenant.ProjectMemberController;
import com.company.ftthgis.config.security.PlatformRealmValidator;
import com.company.ftthgis.config.security.SpatialSecurityEvaluator;
import com.company.ftthgis.config.security.TenantSecurity;
import com.company.ftthgis.domain.network.dto.CustomerDto;
import com.company.ftthgis.domain.network.dto.ODCDto;
import com.company.ftthgis.domain.network.dto.ODPDto;
import com.company.ftthgis.domain.network.entity.*;
import com.company.ftthgis.domain.network.repository.*;
import com.company.ftthgis.domain.task.repository.TaskRepository;
import com.company.ftthgis.domain.tenant.entity.Organization;
import com.company.ftthgis.domain.tenant.entity.OrganizationConfig;
import com.company.ftthgis.domain.tenant.entity.Project;
import com.company.ftthgis.domain.tenant.entity.SubscriptionPlan;
import com.company.ftthgis.domain.tenant.repository.*;
import com.company.ftthgis.service.GeocodingService;
import com.company.ftthgis.service.ProjectQuotaService;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.test.util.ReflectionTestUtils;

import java.util.List;
import java.util.Optional;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.*;

class Fase1TopologyAndIsolationTest {

    @AfterEach
    void clearSecurity() {
        SecurityContextHolder.clearContext();
    }

    @Test
    void odcCrossProjectOltLinkMustBeRejected() {
        ODCRepository odcRepo = mock(ODCRepository.class);
        OLTRepository oltRepo = mock(OLTRepository.class);
        StatusPropagationService prop = mock(StatusPropagationService.class);
        NetworkNodeRepository nodeRepo = mock(NetworkNodeRepository.class);
        ProjectRepository projRepo = mock(ProjectRepository.class);
        OrganizationRepository orgRepo = mock(OrganizationRepository.class);

        ODCService service = new ODCService(odcRepo, oltRepo, prop, nodeRepo, projRepo, orgRepo);

        UUID orgId = UUID.randomUUID();
        UUID projA = UUID.randomUUID();
        UUID projB = UUID.randomUUID();
        Organization org = new Organization();
        org.setId(orgId);
        Project pA = new Project();
        pA.setId(projA);
        pA.setOrganization(org);
        Project pB = new Project();
        pB.setId(projB);
        pB.setOrganization(org);

        OLT oltInA = new OLT();
        oltInA.setId(UUID.randomUUID());
        oltInA.setProject(pA);
        oltInA.setOrganization(org);

        when(projRepo.findById(projB)).thenReturn(Optional.of(pB));
        when(oltRepo.findById(oltInA.getId())).thenReturn(Optional.of(oltInA));

        ODCDto dto = new ODCDto();
        dto.setCode("ODC-CROSS-01");
        dto.setName("Cross ODC");
        dto.setCapacity(48);
        dto.setProjectId(projB);
        dto.setOltId(oltInA.getId());

        IllegalArgumentException ex = assertThrows(IllegalArgumentException.class, () -> service.createOdc(dto));
        assertTrue(ex.getMessage().contains("Cross-project"));
    }

    @Test
    void odpLinkUpdatesOdcUsedCapacityAtomicallyAndRejectsCrossProject() {
        ODPRepository odpRepo = mock(ODPRepository.class);
        ODCRepository odcRepo = mock(ODCRepository.class);
        StatusPropagationService prop = mock(StatusPropagationService.class);
        NetworkNodeRepository nodeRepo = mock(NetworkNodeRepository.class);
        ProjectRepository projRepo = mock(ProjectRepository.class);
        OrganizationRepository orgRepo = mock(OrganizationRepository.class);
        ProjectQuotaService quota = mock(ProjectQuotaService.class);

        ODPService service = new ODPService(odpRepo, odcRepo, prop, nodeRepo, projRepo, orgRepo, quota);

        UUID orgId = UUID.randomUUID();
        UUID projA = UUID.randomUUID();
        UUID projB = UUID.randomUUID();
        Organization org = new Organization();
        org.setId(orgId);
        Project pA = new Project();
        pA.setId(projA);
        pA.setOrganization(org);
        Project pB = new Project();
        pB.setId(projB);
        pB.setOrganization(org);

        ODC odcInA = new ODC();
        odcInA.setId(UUID.randomUUID());
        odcInA.setProject(pA);
        odcInA.setOrganization(org);
        odcInA.setUsedCapacity(2);

        when(projRepo.findById(projA)).thenReturn(Optional.of(pA));
        when(projRepo.findById(projB)).thenReturn(Optional.of(pB));
        when(odcRepo.findById(odcInA.getId())).thenReturn(Optional.of(odcInA));
        when(odpRepo.save(any(ODP.class))).thenAnswer(inv -> inv.getArgument(0));

        // 1. Cross-project link fails
        ODPDto badDto = new ODPDto();
        badDto.setCode("ODP-BAD-01");
        badDto.setProjectId(projB);
        badDto.setOdcId(odcInA.getId());
        assertThrows(IllegalArgumentException.class, () -> service.createOdp(badDto));

        // 2. Same-project link succeeds and increments ODC usedCapacity 2 -> 3
        ODPDto goodDto = new ODPDto();
        goodDto.setCode("ODP-GOOD-01");
        goodDto.setProjectId(projA);
        goodDto.setOdcId(odcInA.getId());
        goodDto.setTotalPort(16);
        service.createOdp(goodDto);
        assertEquals(3, odcInA.getUsedCapacity());
    }

    @Test
    void customerLinkEnforcesPortCapacityAndSplitterUniqueness() {
        CustomerRepository custRepo = mock(CustomerRepository.class);
        ODPRepository odpRepo = mock(ODPRepository.class);
        StatusPropagationService prop = mock(StatusPropagationService.class);
        GeocodingService geo = mock(GeocodingService.class);
        NetworkNodeRepository nodeRepo = mock(NetworkNodeRepository.class);
        ProjectRepository projRepo = mock(ProjectRepository.class);
        OrganizationRepository orgRepo = mock(OrganizationRepository.class);

        CustomerService service = new CustomerService(custRepo, odpRepo, prop, geo, nodeRepo, projRepo, orgRepo);

        UUID projId = UUID.randomUUID();
        Organization org = new Organization();
        org.setId(UUID.randomUUID());
        Project proj = new Project();
        proj.setId(projId);
        proj.setOrganization(org);

        ODP fullOdp = new ODP();
        fullOdp.setId(UUID.randomUUID());
        fullOdp.setCode("ODP-FULL-01");
        fullOdp.setProject(proj);
        fullOdp.setOrganization(org);
        fullOdp.setTotalPort(8);
        fullOdp.setUsedPort(8);

        when(projRepo.findById(projId)).thenReturn(Optional.of(proj));
        when(odpRepo.findById(fullOdp.getId())).thenReturn(Optional.of(fullOdp));

        CustomerDto fullDto = new CustomerDto();
        fullDto.setCode("CUST-01");
        fullDto.setName("Budi");
        fullDto.setProjectId(projId);
        fullDto.setOdpId(fullOdp.getId());
        fullDto.setLng(107.61);
        fullDto.setLat(-6.89);

        IllegalArgumentException ex = assertThrows(IllegalArgumentException.class, () -> service.createCustomer(fullDto));
        assertTrue(ex.getMessage().contains("no available splitter ports"));

        // Now free a port and test duplicate splitter port number rejection
        fullOdp.setUsedPort(5);
        when(custRepo.existsByOdpIdAndSplitterPortNumber(fullOdp.getId(), 3)).thenReturn(true);
        fullDto.setSplitterPortNumber(3);
        IllegalArgumentException dupEx = assertThrows(IllegalArgumentException.class, () -> service.createCustomer(fullDto));
        assertTrue(dupEx.getMessage().contains("already occupied"));

        // Free splitter port #4 -> succeeds and increments usedPort 5 -> 6
        when(custRepo.existsByOdpIdAndSplitterPortNumber(fullOdp.getId(), 4)).thenReturn(false);
        when(custRepo.save(any(Customer.class))).thenAnswer(inv -> inv.getArgument(0));
        fullDto.setSplitterPortNumber(4);
        CustomerDto saved = service.createCustomer(fullDto);
        assertEquals(6, fullOdp.getUsedPort());
        assertEquals(4, saved.getSplitterPortNumber());
    }

    @Test
    void popQuotaThrowsWhenOrgLimitReached() {
        ProjectRepository projRepo = mock(ProjectRepository.class);
        OrganizationConfigRepository cfgRepo = mock(OrganizationConfigRepository.class);
        NetworkNodeRepository nodeRepo = mock(NetworkNodeRepository.class);
        TenantLicenseRepository licRepo = mock(TenantLicenseRepository.class);
        TenantPackageSubscriptionRepository pkgRepo = mock(TenantPackageSubscriptionRepository.class);
        NetworkPopRepository popRepo = mock(NetworkPopRepository.class);

        ProjectQuotaService quota = new ProjectQuotaService(
                projRepo, cfgRepo, nodeRepo, licRepo, pkgRepo,
                new com.fasterxml.jackson.databind.ObjectMapper(), null);
        ReflectionTestUtils.setField(quota, "networkPopRepository", popRepo);

        SubscriptionPlan starter = new SubscriptionPlan();
        starter.setName("STARTER");
        starter.setMaxPops(3);
        Organization org = new Organization();
        org.setId(UUID.randomUUID());
        org.setName("ISP Starter");
        org.setSubscriptionPlan(starter);

        when(licRepo.findFirstByOrganizationIdAndStatusOrderByCreatedAtDesc(any(), any())).thenReturn(Optional.empty());
        when(cfgRepo.findByOrganizationAndConfigKeyIgnoreCase(any(), any())).thenReturn(Optional.empty());
        when(popRepo.countByOrganizationId(org.getId())).thenReturn(3L);

        QuotaExceededException ex = assertThrows(QuotaExceededException.class, () -> quota.assertCanCreatePop(org));
        assertTrue(ex.getMessage().contains("POP site quota exceeded"));
    }

    @Test
    void strictProjectIsolationBlocksUnassignedStaffButAllowsAssignedAndAdmin() {
        ProjectMemberRepository pmRepo = mock(ProjectMemberRepository.class);
        NetworkNodeRepository nodeRepo = mock(NetworkNodeRepository.class);
        FiberCableRepository cableRepo = mock(FiberCableRepository.class);
        TaskRepository taskRepo = mock(TaskRepository.class);
        TenantSecurity tenantSecurity = mock(TenantSecurity.class);
        ProjectRepository projRepo = mock(ProjectRepository.class);
        PlatformRealmValidator realmValidator = mock(PlatformRealmValidator.class);
        OrganizationConfigRepository cfgRepo = mock(OrganizationConfigRepository.class);

        SpatialSecurityEvaluator evaluator = new SpatialSecurityEvaluator(
                pmRepo, nodeRepo, cableRepo, taskRepo, tenantSecurity, projRepo, realmValidator);
        ReflectionTestUtils.setField(evaluator, "organizationConfigRepository", cfgRepo);

        UUID orgId = UUID.randomUUID();
        UUID projB = UUID.randomUUID();
        UUID techUserId = UUID.randomUUID();

        Organization org = new Organization();
        org.setId(orgId);
        Project projectB = new Project();
        projectB.setId(projB);
        projectB.setOrganization(org);
        projectB.setStatus(Project.ProjectStatus.ACTIVE);

        OrganizationConfig strictCfg = OrganizationConfig.builder()
                .organization(org)
                .configKey(ProjectMemberController.STRICT_ISOLATION_CONFIG_KEY)
                .configValue("true")
                .isActive(true)
                .build();

        when(projRepo.findById(projB)).thenReturn(Optional.of(projectB));
        when(tenantSecurity.canAccessProject(projB)).thenReturn(true);
        when(cfgRepo.findByOrganizationIdAndConfigKeyIgnoreCase(orgId, ProjectMemberController.STRICT_ISOLATION_CONFIG_KEY))
                .thenReturn(Optional.of(strictCfg));

        // 1. Technician with base network.view NOT assigned to Project B -> BLOCKED (false)
        SecurityContextHolder.getContext().setAuthentication(
                new UsernamePasswordAuthenticationToken(techUserId.toString(), "n/a",
                        List.of(new SimpleGrantedAuthority("network.view"))));
        when(pmRepo.existsByUserIdAndProjectId(techUserId, projB)).thenReturn(false);
        assertFalse(evaluator.hasProjectPermission(projB, "network.view"));

        // 2. Same technician explicitly assigned in project_members -> ALLOWED (true)
        when(pmRepo.existsByUserIdAndProjectId(techUserId, projB)).thenReturn(true);
        assertTrue(evaluator.hasProjectPermission(projB, "network.view"));

        // 3. Tenant Admin with network.manage.all-projects -> ALLOWED even without row in project_members
        when(pmRepo.existsByUserIdAndProjectId(techUserId, projB)).thenReturn(false);
        SecurityContextHolder.getContext().setAuthentication(
                new UsernamePasswordAuthenticationToken(techUserId.toString(), "n/a",
                        List.of(new SimpleGrantedAuthority("network.manage.all-projects"))));
        assertTrue(evaluator.hasProjectPermission(projB, "network.view"));
    }
}
