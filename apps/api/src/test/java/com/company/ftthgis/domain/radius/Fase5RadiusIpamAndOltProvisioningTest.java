package com.company.ftthgis.domain.radius;

import com.company.ftthgis.config.security.SpatialSecurityEvaluator;
import com.company.ftthgis.config.tenant.OrganizationContext;
import com.company.ftthgis.domain.bss.repository.SubscriberSubscriptionRepository;
import com.company.ftthgis.domain.ipam.dto.IpamAllocationDto;
import com.company.ftthgis.domain.ipam.dto.IpamPoolDto;
import com.company.ftthgis.domain.ipam.dto.NetworkVlanDto;
import com.company.ftthgis.domain.ipam.entity.IpamIpPool;
import com.company.ftthgis.domain.ipam.repository.IpamIpAllocationRepository;
import com.company.ftthgis.domain.ipam.repository.IpamIpPoolRepository;
import com.company.ftthgis.domain.ipam.repository.NetworkVlanRepository;
import com.company.ftthgis.domain.ipam.service.IpamVlanService;
import com.company.ftthgis.domain.network.dto.OntProvisioningJobDto;
import com.company.ftthgis.domain.network.entity.OLT;
import com.company.ftthgis.domain.network.entity.OntProvisioningJob;
import com.company.ftthgis.domain.network.repository.NetworkPopRepository;
import com.company.ftthgis.domain.network.repository.OLTRepository;
import com.company.ftthgis.domain.network.repository.OltPonPortRepository;
import com.company.ftthgis.domain.network.repository.OntProvisioningJobRepository;
import com.company.ftthgis.domain.network.service.OntProvisioningService;
import com.company.ftthgis.domain.radius.dto.RadiusNasDeviceDto;
import com.company.ftthgis.domain.radius.entity.RadiusNasDevice;
import com.company.ftthgis.domain.radius.repository.RadiusCoaLogRepository;
import com.company.ftthgis.domain.radius.repository.RadiusNasDeviceRepository;
import com.company.ftthgis.domain.radius.service.RadiusGatewayClient;
import com.company.ftthgis.domain.radius.service.RadiusService;
import com.company.ftthgis.domain.tenant.entity.Organization;
import com.company.ftthgis.domain.tenant.entity.Project;
import com.company.ftthgis.domain.tenant.entity.SubscriptionPlan;
import com.company.ftthgis.domain.tenant.repository.OrganizationRepository;
import com.company.ftthgis.domain.tenant.repository.ProjectRepository;
import com.company.ftthgis.service.TenantPackageSubscriptionService;
import com.company.ftthgis.util.SecretEncryptionUtil;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.test.util.ReflectionTestUtils;
import org.springframework.web.client.RestTemplate;
import org.springframework.web.server.ResponseStatusException;

import java.util.*;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

@ExtendWith(MockitoExtension.class)
class Fase5RadiusIpamAndOltProvisioningTest {

    @Mock private RadiusNasDeviceRepository nasRepository;
    @Mock private RadiusCoaLogRepository coaLogRepository;
    @Mock private SubscriberSubscriptionRepository subscriptionRepository;
    @Mock private OrganizationRepository organizationRepository;
    @Mock private ProjectRepository projectRepository;
    @Mock private NetworkPopRepository popRepository;
    @Mock private TenantPackageSubscriptionService packageSubscriptionService;
    @Mock private RadiusGatewayClient radiusGatewayClient;
    @Mock private JdbcTemplate jdbcTemplate;
    @Mock private SpatialSecurityEvaluator spatialSecurityEvaluator;

    @Mock private IpamIpPoolRepository poolRepository;
    @Mock private IpamIpAllocationRepository allocationRepository;
    @Mock private NetworkVlanRepository vlanRepository;

    @Mock private OntProvisioningJobRepository ontJobRepository;
    @Mock private OLTRepository oltRepository;
    @Mock private OltPonPortRepository ponPortRepository;
    @Mock private RestTemplate restTemplate;

    private SecretEncryptionUtil secretEncryptionUtil;
    private RadiusService radiusService;
    private IpamVlanService ipamVlanService;
    private OntProvisioningService ontProvisioningService;

    private UUID orgAId;
    private UUID orgBId;
    private Organization orgA;
    private Project popA;
    private Project popB;

    @BeforeEach
    void setUp() {
        secretEncryptionUtil = new SecretEncryptionUtil("fase5-test-encryption-key-with-32-plus-chars-0001", "test");
        radiusService = new RadiusService(
                nasRepository, coaLogRepository, subscriptionRepository, organizationRepository,
                projectRepository, popRepository, secretEncryptionUtil, packageSubscriptionService,
                radiusGatewayClient, jdbcTemplate);
        ReflectionTestUtils.setField(radiusService, "spatialSecurityEvaluator", spatialSecurityEvaluator);
        ReflectionTestUtils.setField(radiusService, "defaultWireguardEndpoint", "radius.kdua.net:51820");
        ReflectionTestUtils.setField(radiusService, "radiusWireguardServerIp", "10.200.0.1");
        ReflectionTestUtils.setField(radiusService, "defaultWireguardServerPubkey", "SERVER_PUB_KEY_TEST");

        ipamVlanService = new IpamVlanService(
                poolRepository, allocationRepository, vlanRepository,
                organizationRepository, projectRepository, popRepository);

        ontProvisioningService = new OntProvisioningService(
                ontJobRepository, oltRepository, ponPortRepository, subscriptionRepository,
                secretEncryptionUtil, restTemplate);
        ReflectionTestUtils.setField(ontProvisioningService, "spatialSecurityEvaluator", spatialSecurityEvaluator);
        ReflectionTestUtils.setField(ontProvisioningService, "oltGatewayUrl", "http://127.0.0.1:59999");

        orgAId = UUID.randomUUID();
        orgBId = UUID.randomUUID();

        SubscriptionPlan plan = new SubscriptionPlan();
        plan.setName("PRO");
        plan.setMaxRadiusNas(2);

        orgA = new Organization();
        orgA.setId(orgAId);
        orgA.setName("PT Nusantara Fiber");
        orgA.setSlug("nusantarafiber");
        orgA.setSubscriptionPlan(plan);

        popA = new Project();
        popA.setId(UUID.randomUUID());
        popA.setOrganization(orgA);
        popA.setName("POP Dago");

        popB = new Project();
        popB.setId(UUID.randomUUID());
        popB.setOrganization(orgA);
        popB.setName("POP Antapani");

        OrganizationContext.setOrganizationId(orgAId);
    }

    @AfterEach
    void tearDown() {
        OrganizationContext.clear();
        SecurityContextHolder.clearContext();
    }

    @Test
    void createNasEnforcesQuotaEncryptsSecretAndGeneratesMikrotikScript() {
        when(packageSubscriptionService.hasActiveFeature(orgAId, RadiusService.RADIUS_FEATURE_KEY)).thenReturn(true);
        when(spatialSecurityEvaluator.hasProjectPermission(popA.getId(), "radius.manage")).thenReturn(true);
        when(organizationRepository.findById(orgAId)).thenReturn(Optional.of(orgA));
        when(projectRepository.findById(popA.getId())).thenReturn(Optional.of(popA));
        when(nasRepository.countByOrganizationId(orgAId)).thenReturn(1L);
        when(nasRepository.existsByOrganizationIdAndNameIgnoreCase(orgAId, "CCR2116-DAGO")).thenReturn(false);
        when(nasRepository.existsByWireguardIpIgnoreCase(anyString())).thenReturn(false);
        when(radiusGatewayClient.generateWireGuardKeys("nusantarafiber"))
                .thenReturn(new RadiusGatewayClient.WireGuardKeys("PRIV_WG_KEY_32B", "PUB_WG_KEY_32B"));
        when(nasRepository.save(any(RadiusNasDevice.class))).thenAnswer(inv -> {
            RadiusNasDevice n = inv.getArgument(0);
            n.setId(UUID.randomUUID());
            return n;
        });

        RadiusNasDeviceDto saved = radiusService.createNasDevice(RadiusNasDeviceDto.builder()
                .projectId(popA.getId())
                .name("CCR2116-DAGO")
                .vendor("MIKROTIK")
                .sharedSecret("super-secret-nas-99")
                .coaPort(3799)
                .build());

        assertNull(saved.getSharedSecret(), "Plaintext sharedSecret must never be returned in DTO");
        assertTrue(saved.isHasSharedSecret());
        assertTrue(saved.getWireguardIp().startsWith("10.200."));

        // Quota exceeded (2/2) -> standardized QuotaExceededException (RADIUS_NAS_QUOTA_EXCEEDED)
        when(nasRepository.countByOrganizationId(orgAId)).thenReturn(2L);
        com.company.ftthgis.api.exception.QuotaExceededException quotaEx = assertThrows(
                com.company.ftthgis.api.exception.QuotaExceededException.class, () ->
                radiusService.createNasDevice(RadiusNasDeviceDto.builder().projectId(popA.getId()).name("CCR-EXTRA").build()));
        assertEquals("RADIUS_NAS_QUOTA_EXCEEDED", quotaEx.getErrorCode());
        assertTrue(quotaEx.getMessage().contains("PKG_BOOSTER_POP_RADIUS"));
    }

    @Test
    void coaDisconnectBlocksCrossPopAccessForUnauthorizedNoc() {
        UUID nasId = UUID.randomUUID();
        RadiusNasDevice nasPopB = RadiusNasDevice.builder()
                .id(nasId)
                .organization(orgA)
                .project(popB)
                .name("BNG-ANTAPANI")
                .wireguardIp("10.200.10.5")
                .sharedSecretEnc(secretEncryptionUtil.encryptWithAad("sec", orgAId.toString()))
                .build();

        when(packageSubscriptionService.hasActiveFeature(orgAId, RadiusService.RADIUS_FEATURE_KEY)).thenReturn(true);
        when(nasRepository.findByIdAndOrganizationId(nasId, orgAId)).thenReturn(Optional.of(nasPopB));
        when(spatialSecurityEvaluator.hasProjectPermission(popB.getId(), "radius.coa.execute")).thenReturn(false);

        assertThrows(AccessDeniedException.class, () ->
                radiusService.executeManualCoaDisconnect(nasId, "budi01", "sess-1", "10.50.0.10", "DISCONNECT"));
        verify(radiusGatewayClient, never()).executeCoaOrDisconnect(any(), any(), anyInt(), any(), any(), any(), any(), any(), any(), any());
    }

    @Test
    void ipamRejectsOverlappingCidrAndOutOfRangeStaticAllocation() {
        IpamIpPool existing = IpamIpPool.builder()
                .id(UUID.randomUUID())
                .organization(orgA)
                .project(popA)
                .name("PPPoE Pool Dago")
                .cidr("10.50.0.0/24")
                .totalUsableIps(254L)
                .isActive(true)
                .build();

        when(organizationRepository.findById(orgAId)).thenReturn(Optional.of(orgA));
        when(projectRepository.findById(popA.getId())).thenReturn(Optional.of(popA));
        when(poolRepository.existsByOrganizationIdAndNameIgnoreCase(orgAId, "Overlapping Pool")).thenReturn(false);
        when(poolRepository.findAllByOrgAndOptionalProject(orgAId, popA.getId())).thenReturn(List.of(existing));

        // 10.50.0.128/25 overlaps with 10.50.0.0/24 -> 409 CONFLICT
        ResponseStatusException overlapEx = assertThrows(ResponseStatusException.class, () ->
                ipamVlanService.createPool(IpamPoolDto.builder()
                        .projectId(popA.getId())
                        .name("Overlapping Pool")
                        .cidr("10.50.0.128/25")
                        .poolType("STATIC_DEDICATED")
                        .build()));
        assertEquals(HttpStatus.CONFLICT, overlapEx.getStatusCode());

        // Out-of-range IP allocation 10.60.0.5 in 10.50.0.0/24 -> IllegalArgumentException (400)
        when(poolRepository.findByIdAndOrganizationId(existing.getId(), orgAId)).thenReturn(Optional.of(existing));
        assertThrows(IllegalArgumentException.class, () ->
                ipamVlanService.allocateIp(IpamAllocationDto.builder()
                        .poolId(existing.getId())
                        .ipAddress("10.60.0.5")
                        .assignedToType("SUBSCRIBER")
                        .build()));
    }

    @Test
    void vlanRegistryEnforcesRangeAndPerPopUniqueness() {
        assertThrows(IllegalArgumentException.class, () ->
                ipamVlanService.createVlan(NetworkVlanDto.builder()
                        .projectId(popA.getId())
                        .vlanId(4095)
                        .name("Invalid VLAN")
                        .build()));

        when(organizationRepository.findById(orgAId)).thenReturn(Optional.of(orgA));
        when(projectRepository.findById(popA.getId())).thenReturn(Optional.of(popA));
        when(vlanRepository.existsByOrganizationIdAndProjectIdAndVlanId(orgAId, popA.getId(), 210)).thenReturn(true);

        ResponseStatusException dupVlan = assertThrows(ResponseStatusException.class, () ->
                ipamVlanService.createVlan(NetworkVlanDto.builder()
                        .projectId(popA.getId())
                        .vlanId(210)
                        .name("PPPoE Dago")
                        .purpose("PPPOE")
                        .build()));
        assertEquals(HttpStatus.CONFLICT, dupVlan.getStatusCode());
    }

    @Test
    void ontProvisioningGeneratesVendorCliAndBlocksCrossTenantOlt() {
        UUID oltId = UUID.randomUUID();
        OLT oltA = OLT.builder()
                .id(oltId)
                .organization(orgA)
                .project(popA)
                .name("OLT-DAGO-HUAWEI-01")
                .vendor("HUAWEI")
                .ipAddress("10.200.1.10")
                .build();

        when(oltRepository.findById(oltId)).thenReturn(Optional.of(oltA));
        when(spatialSecurityEvaluator.hasProjectPermission(popA.getId(), "olt.provision")).thenReturn(true);
        when(ontJobRepository.save(any(OntProvisioningJob.class))).thenAnswer(inv -> {
            OntProvisioningJob j = inv.getArgument(0);
            j.setId(UUID.randomUUID());
            return j;
        });

        OntProvisioningJobDto job = ontProvisioningService.provisionOnt(
                oltId, null, null, "HWTC11223344", "0/1/2", 5, 210, "LINE-30M", "SRV-30M", true);
        assertEquals("DRY_RUN_GENERATED", job.getStatus());
        assertTrue(job.getCliScript().contains("sn-auth HWTC11223344"));
        assertTrue(job.getCliScript().contains("vlan 210"));

        // Switch context to Org B -> cross-tenant OLT provisioning MUST fail AccessDeniedException
        OrganizationContext.setOrganizationId(orgBId);
        assertThrows(AccessDeniedException.class, () ->
                ontProvisioningService.provisionOnt(oltId, null, null, "HWTC11223344", "0/1/2", 5, 210, "LINE-30M", "SRV-30M", true));
    }
}
