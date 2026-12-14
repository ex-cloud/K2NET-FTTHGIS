package com.company.ftthgis.domain.network;

import com.company.ftthgis.api.exception.QuotaExceededException;
import com.company.ftthgis.config.security.SpatialSecurityEvaluator;
import com.company.ftthgis.domain.network.dto.FiberSpliceDto;
import com.company.ftthgis.domain.network.dto.UtilityPolePermitDto;
import com.company.ftthgis.domain.network.entity.FiberCable;
import com.company.ftthgis.domain.network.entity.FiberCore;
import com.company.ftthgis.domain.network.repository.*;
import com.company.ftthgis.domain.network.service.FiberSpliceService;
import com.company.ftthgis.domain.network.service.NetworkPoleService;
import com.company.ftthgis.domain.network.service.TelcordiaSorParser;
import com.company.ftthgis.domain.tenant.entity.*;
import com.company.ftthgis.domain.tenant.repository.*;
import com.company.ftthgis.service.PackageEligibilityService;
import com.company.ftthgis.service.ProjectQuotaService;
import com.company.ftthgis.service.TenantPackageSubscriptionService;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.data.redis.core.RedisTemplate;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.test.util.ReflectionTestUtils;

import java.io.ByteArrayOutputStream;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.charset.StandardCharsets;
import java.time.LocalDate;
import java.util.*;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.*;

@ExtendWith(MockitoExtension.class)
class Fase2OspHierarchyAndEntitlementTest {

    @Mock private PlatformPackageRepository packageRepository;
    @Mock private TenantPackageSubscriptionRepository subscriptionRepository;
    @Mock private OrganizationRepository organizationRepository;
    @Mock private TenantLicenseRepository tenantLicenseRepository;
    @Mock private BillingInvoiceRepository billingInvoiceRepository;
    @Mock private PackageEligibilityService eligibilityService;
    @Mock private ProjectQuotaService projectQuotaService;
    @Mock private RedisTemplate<String, Object> redisTemplate;

    @Mock private FiberSpliceRepository spliceRepository;
    @Mock private FiberCoreRepository coreRepository;
    @Mock private SplitterPortRepository portRepository;
    @Mock private SpatialSecurityEvaluator spatialSecurityEvaluator;

    @Mock private NetworkPoleRepository poleRepository;
    @Mock private UtilityPolePermitRepository permitRepository;
    @Mock private JointClosureRepository jointClosureRepository;
    @Mock private ProjectRepository projectRepository;

    @Mock private ProjectQuotaService quotaMockRepoDep;
    @Mock private OrganizationConfigRepository organizationConfigRepository;
    @Mock private NetworkNodeRepository networkNodeRepository;
    @Mock private HomepassRepository homepassRepository;
    @Mock private jakarta.persistence.EntityManager entityManager;

    @Test
    @DisplayName("Telcordia SR-4731 v2.0 .SOR binary parser extracts wavelength, fault distance, and loss")
    void sorParserExtractsValidMetrics() throws Exception {
        byte[] fxd = buildFxdParamsBlock(15500, 146800);
        // 1500m at IOR 1.468 -> oneWayTime = 1500 / (299792458 / 1.468) / 1e-10 ≈ 73451 units (0.1ns)
        byte[] keyEvents = buildKeyEventsBlock(73451L, 1850, -32000, 4120);
        byte[] sorBytes = buildSorV2File(fxd, keyEvents);

        TelcordiaSorParser.SorParseResult res = TelcordiaSorParser.parse(sorBytes);
        assertEquals("SR-4731 v2.0", res.formatVersion());
        assertEquals(1550, res.wavelengthNm());
        assertTrue(res.faultDistanceMeters() > 1495.0 && res.faultDistanceMeters() < 1505.0);
        assertEquals(4.12, res.totalLossDb());
        assertEquals(-32.0, res.reflectanceDb());
    }

    @Test
    @DisplayName("Telcordia .SOR parser fails loudly on malformed or empty payload")
    void sorParserRejectsInvalidBinary() {
        assertThrows(IllegalArgumentException.class, () -> TelcordiaSorParser.parse(new byte[]{1, 2, 3}));
        assertThrows(IllegalArgumentException.class, () -> TelcordiaSorParser.parse("NOT_A_SOR_FILE_CONTENT_12345".getBytes(StandardCharsets.UTF_8)));
    }

    @Test
    @DisplayName("hasActiveFeature evaluates included_in_tiers JSONB + isPlatformRoot dynamically")
    void hasActiveFeatureEvaluatesTierInclusionAndPlatformRoot() {
        TenantPackageSubscriptionService svc = new TenantPackageSubscriptionService(
                packageRepository, subscriptionRepository, organizationRepository,
                tenantLicenseRepository, billingInvoiceRepository, eligibilityService,
                redisTemplate, projectQuotaService);

        UUID entOrgId = UUID.randomUUID();
        UUID starterOrgId = UUID.randomUUID();
        UUID opsOrgId = UUID.randomUUID();

        SubscriptionPlan enterprisePlan = SubscriptionPlan.builder().id(UUID.randomUUID()).name("ENTERPRISE").build();
        SubscriptionPlan starterPlan = SubscriptionPlan.builder().id(UUID.randomUUID()).name("STARTER").build();

        Organization entOrg = Organization.builder().id(entOrgId).slug("ent-isp").subscriptionPlan(enterprisePlan).isPlatformRoot(false).build();
        Organization starterOrg = Organization.builder().id(starterOrgId).slug("starter-isp").subscriptionPlan(starterPlan).isPlatformRoot(false).build();
        Organization opsOrg = Organization.builder().id(opsOrgId).slug("ops").subscriptionPlan(starterPlan).isPlatformRoot(true).build();

        PlatformPackage otdrPkg = PlatformPackage.builder()
                .id(UUID.randomUUID())
                .code("PKG_AI_OTDR")
                .featureKey("feature.gis.ai_otdr_localizer")
                .includedInTiers("[\"ENTERPRISE\"]")
                .build();

        when(subscriptionRepository.findActiveSubscriptionsByOrganizationId(any(), any())).thenReturn(Collections.emptyList());
        when(packageRepository.findAll()).thenReturn(List.of(otdrPkg));
        when(organizationRepository.findById(entOrgId)).thenReturn(Optional.of(entOrg));
        when(organizationRepository.findById(starterOrgId)).thenReturn(Optional.of(starterOrg));
        when(organizationRepository.findById(opsOrgId)).thenReturn(Optional.of(opsOrg));

        assertTrue(svc.hasActiveFeature(entOrgId, "feature.gis.ai_otdr_localizer"));
        assertFalse(svc.hasActiveFeature(starterOrgId, "feature.gis.ai_otdr_localizer"));
        assertTrue(svc.hasActiveFeature(opsOrgId, "feature.gis.ai_otdr_localizer"));
    }

    @Test
    @DisplayName("FiberSpliceService rejects cross-project cable splicing")
    void fiberSpliceRejectsCrossProjectCables() {
        FiberSpliceService spliceService = new FiberSpliceService(spliceRepository, coreRepository, portRepository);
        ReflectionTestUtils.setField(spliceService, "spatialSecurityEvaluator", spatialSecurityEvaluator);

        UUID cableAId = UUID.randomUUID();
        UUID cableBId = UUID.randomUUID();
        UUID coreAId = UUID.randomUUID();
        UUID coreBId = UUID.randomUUID();

        Project pA = Project.builder().id(UUID.randomUUID()).code("PRJ-A").name("A").build();
        Project pB = Project.builder().id(UUID.randomUUID()).code("PRJ-B").name("B").build();

        FiberCable cabA = FiberCable.builder().id(cableAId).code("CBL-A").project(pA).build();
        FiberCable cabB = FiberCable.builder().id(cableBId).code("CBL-B").project(pB).build();

        FiberCore coreA = new FiberCore();
        coreA.setId(coreAId);
        coreA.setCable(cabA);

        FiberCore coreB = new FiberCore();
        coreB.setId(coreBId);
        coreB.setCable(cabB);

        when(coreRepository.findById(coreAId)).thenReturn(Optional.of(coreA));
        when(coreRepository.findById(coreBId)).thenReturn(Optional.of(coreB));
        when(spatialSecurityEvaluator.canAccessCable(cableAId, "network.manage")).thenReturn(true);
        when(spatialSecurityEvaluator.canAccessCable(cableBId, "network.manage")).thenReturn(true);

        FiberSpliceDto req = new FiberSpliceDto();
        req.setFromCoreId(coreAId);
        req.setToCoreId(coreBId);

        assertThrows(AccessDeniedException.class, () -> spliceService.createSplice(req));
    }

    @Test
    @DisplayName("NetworkPoleService blocks RoW Permit creation when PKG_PLN_ROW_PERMIT is inactive")
    void networkPoleServiceBlocksPermitsWithoutEntitlement() {
        TenantPackageSubscriptionService subMock = mock(TenantPackageSubscriptionService.class);
        NetworkPoleService poleService = new NetworkPoleService(
                poleRepository, permitRepository, jointClosureRepository,
                projectRepository, subMock, spatialSecurityEvaluator);

        UUID orgId = UUID.randomUUID();
        UUID projectId = UUID.randomUUID();
        Organization org = Organization.builder().id(orgId).slug("starter-org").build();
        Project proj = Project.builder().id(projectId).organization(org).code("P1").name("P1").build();

        when(spatialSecurityEvaluator.isCurrentUserPlatformAdmin()).thenReturn(false);
        when(projectRepository.findById(projectId)).thenReturn(Optional.of(proj));
        when(subMock.hasActiveFeature(orgId, NetworkPoleService.ROW_PERMIT_FEATURE_KEY)).thenReturn(false);

        UtilityPolePermitDto dto = UtilityPolePermitDto.builder()
                .projectId(projectId)
                .permitNumber("PLN-ROW-001")
                .expiryDate(LocalDate.now().plusDays(90))
                .build();

        assertThrows(AccessDeniedException.class, () -> poleService.createPermit(dto));
    }

    @Test
    @DisplayName("ProjectQuotaService enforces 5x effectiveMaxCustomers fair-use homepass limit")
    void projectQuotaEnforcesHomepassFairUseLimit() {
        ProjectQuotaService qs = new ProjectQuotaService(
                projectRepository, organizationConfigRepository, networkNodeRepository,
                tenantLicenseRepository, subscriptionRepository, new ObjectMapper(), entityManager);
        ReflectionTestUtils.setField(qs, "homepassRepository", homepassRepository);

        UUID orgId = UUID.randomUUID();
        SubscriptionPlan plan = SubscriptionPlan.builder().id(UUID.randomUUID()).name("FREE").maxCustomers(50).build();
        Organization org = Organization.builder().id(orgId).name("Free ISP").subscriptionPlan(plan).build();

        when(tenantLicenseRepository.findFirstByOrganizationIdAndStatusOrderByCreatedAtDesc(orgId, LicenseStatus.ACTIVE))
                .thenReturn(Optional.empty());
        when(organizationConfigRepository.findByOrganizationAndConfigKeyIgnoreCase(org, "max_customers"))
                .thenReturn(Optional.empty());
        when(organizationConfigRepository.findByOrganizationAndConfigKeyIgnoreCase(org, "max_homepasses"))
                .thenReturn(Optional.empty());
        when(tenantPackageSubscriptionRepositorySafe()).thenReturn(Collections.emptyList());
        when(homepassRepository.countByOrganizationId(orgId)).thenReturn(250L);

        assertEquals(250, qs.getEffectiveMaxHomepasses(org));
        assertThrows(QuotaExceededException.class, () -> qs.assertCanCreateHomepass(org));
    }

    private List<TenantPackageSubscription> tenantPackageSubscriptionRepositorySafe() {
        return subscriptionRepository.findActiveSubscriptionsByOrganizationId(any(), any());
    }

    private static byte[] buildFxdParamsBlock(int wavelengthTenthsNm, int iorScaled) {
        ByteBuffer b = ByteBuffer.allocate(40).order(ByteOrder.LITTLE_ENDIAN);
        b.putInt(1700000000); // timestamp
        b.put(new byte[]{'k', 'm'}); // units
        b.putShort((short) wavelengthTenthsNm); // actual wavelength (0.1 nm)
        b.putInt(0); // acquisition offset
        b.putInt(0); // acquisition offset distance
        b.putShort((short) 1); // number of pulse widths
        b.putShort((short) 100); // pulse width
        b.putShort((short) 1); // sample spacing
        b.putInt(iorScaled); // IOR scaled by 100000 (offset 18+2 = check offset 18 -> wait let's put at exact offset 18!)
        ByteBuffer exact = ByteBuffer.allocate(40).order(ByteOrder.LITTLE_ENDIAN);
        exact.putInt(0, 1700000000);
        exact.put(4, (byte) 'k');
        exact.put(5, (byte) 'm');
        exact.putShort(6, (short) wavelengthTenthsNm);
        exact.putInt(18, iorScaled);
        return exact.array();
    }

    private static byte[] buildKeyEventsBlock(long time01Ns, int spliceLossMillidB, int reflMillidB, int totalLossMillidB) {
        ByteBuffer b = ByteBuffer.allocate(60).order(ByteOrder.LITTLE_ENDIAN);
        b.putShort((short) 1); // 1 event
        b.putShort((short) 1); // event #1
        b.putInt((int) time01Ns); // one-way travel time (0.1 ns)
        b.putShort((short) 350); // slope 0.35 dB/km
        b.putShort((short) spliceLossMillidB);
        b.putInt(reflMillidB);
        b.put("1E9999".getBytes(StandardCharsets.US_ASCII));
        b.put((byte) 'L');
        b.put((byte) 'S');
        b.putInt(0);
        b.putInt(0);
        b.putInt(0);
        b.putInt(0);
        b.putInt(0);
        b.put((byte) 0); // empty comment null
        b.putInt(totalLossMillidB); // end-to-end loss
        return Arrays.copyOf(b.array(), b.position());
    }

    private static byte[] buildSorV2File(byte[] fxd, byte[] keyEvents) throws Exception {
        ByteArrayOutputStream dir = new ByteArrayOutputStream();
        byte[] fxdEntry = "FxdParams\0".getBytes(StandardCharsets.US_ASCII);
        byte[] keyEntry = "KeyEvents\0".getBytes(StandardCharsets.US_ASCII);

        int mapSize = 4 + 2 + 4 + 2 + fxdEntry.length + 6 + keyEntry.length + 6;
        ByteBuffer hdr = ByteBuffer.allocate(12).order(ByteOrder.LITTLE_ENDIAN);
        hdr.put("Map\0".getBytes(StandardCharsets.US_ASCII));
        hdr.putShort((short) 200);
        hdr.putInt(mapSize);
        hdr.putShort((short) 2);
        dir.write(hdr.array());

        ByteBuffer e1 = ByteBuffer.allocate(fxdEntry.length + 6).order(ByteOrder.LITTLE_ENDIAN);
        e1.put(fxdEntry);
        e1.putShort((short) 200);
        e1.putInt(fxd.length);
        dir.write(e1.array());

        ByteBuffer e2 = ByteBuffer.allocate(keyEntry.length + 6).order(ByteOrder.LITTLE_ENDIAN);
        e2.put(keyEntry);
        e2.putShort((short) 200);
        e2.putInt(keyEvents.length);
        dir.write(e2.array());

        dir.write(fxd);
        dir.write(keyEvents);
        return dir.toByteArray();
    }
}
