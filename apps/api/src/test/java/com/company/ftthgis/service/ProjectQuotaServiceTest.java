package com.company.ftthgis.service;

import com.company.ftthgis.api.exception.QuotaExceededException;
import com.company.ftthgis.domain.tenant.entity.Organization;
import com.company.ftthgis.domain.tenant.entity.OrganizationConfig;
import com.company.ftthgis.domain.tenant.entity.Project;
import com.company.ftthgis.domain.tenant.entity.SubscriptionPlan;
import com.company.ftthgis.domain.tenant.repository.OrganizationConfigRepository;
import com.company.ftthgis.domain.tenant.repository.ProjectRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.Mockito;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.test.util.ReflectionTestUtils;

import java.time.LocalDateTime;
import java.util.Optional;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.when;

import com.company.ftthgis.domain.tenant.entity.LicenseStatus;
import com.company.ftthgis.domain.tenant.entity.TenantLicense;
import com.company.ftthgis.domain.tenant.repository.TenantLicenseRepository;

@ExtendWith(MockitoExtension.class)
class ProjectQuotaServiceTest {

    @Mock
    private ProjectRepository projectRepository;

    @Mock
    private OrganizationConfigRepository organizationConfigRepository;

    @Mock
    private TenantLicenseRepository tenantLicenseRepository;

    @Mock
    private com.company.ftthgis.domain.network.repository.NetworkNodeRepository networkNodeRepository;

    @Mock
    private com.company.ftthgis.domain.tenant.repository.TenantPackageSubscriptionRepository tenantPackageSubscriptionRepository;

    @Mock
    private com.fasterxml.jackson.databind.ObjectMapper objectMapper;

    @Mock
    private jakarta.persistence.EntityManager entityManager;

    @InjectMocks
    private ProjectQuotaService projectQuotaService;

    private Organization org;
    private SubscriptionPlan plan;
    private UUID orgId;

    @BeforeEach
    void setUp() {
        orgId = UUID.randomUUID();
        plan = SubscriptionPlan.builder()
                .name("PRO")
                .maxProjects(6)
                .maxArchivedProjects(6)
                .maxOlts(6)
                .maxStorageGb(100)
                .apiRateLimitRpm(8000)
                .build();

        org = Organization.builder()
                .id(orgId)
                .name("PT Sukses Network")
                .slug("sukses-net")
                .subscriptionPlan(plan)
                .status(Organization.OrganizationStatus.ACTIVE)
                .build();
    }

    @Test
    void testAssertCanActivateSuccessWhenBelowQuota() {
        when(organizationConfigRepository.findByOrganizationAndConfigKeyIgnoreCase(any(), eq("max_projects")))
                .thenReturn(Optional.empty());
        when(organizationConfigRepository.findByOrganizationAndConfigKeyIgnoreCase(any(), eq("max_olts")))
                .thenReturn(Optional.empty());
        when(projectRepository.countByOrganizationIdAndStatus(orgId, Project.ProjectStatus.ACTIVE))
                .thenReturn(3L);

        assertDoesNotThrow(() -> projectQuotaService.assertCanActivate(org));
    }

    @Test
    void testAssertCanActivateThrowsQuotaExceededExceptionWhenLimitReached() {
        when(organizationConfigRepository.findByOrganizationAndConfigKeyIgnoreCase(any(), eq("max_projects")))
                .thenReturn(Optional.empty());
        when(organizationConfigRepository.findByOrganizationAndConfigKeyIgnoreCase(any(), eq("max_olts")))
                .thenReturn(Optional.empty());
        when(projectRepository.countByOrganizationIdAndStatus(orgId, Project.ProjectStatus.ACTIVE))
                .thenReturn(6L);

        QuotaExceededException ex = assertThrows(QuotaExceededException.class,
                () -> projectQuotaService.assertCanActivate(org));

        assertEquals("PROJECT_QUOTA_EXCEEDED", ex.getErrorCode());
        assertEquals(6, ex.getCurrent());
        assertEquals(6, ex.getMax());
    }

    @Test
    void testAssertCanArchiveSuccessWhenBelowLimit() {
        when(organizationConfigRepository.findByOrganizationAndConfigKeyIgnoreCase(any(), eq("max_archived_projects")))
                .thenReturn(Optional.empty());
        when(projectRepository.countByOrganizationIdAndStatus(orgId, Project.ProjectStatus.ARCHIVED))
                .thenReturn(2L);

        assertDoesNotThrow(() -> projectQuotaService.assertCanArchive(org));
    }

    @Test
    void testAssertCanArchiveThrowsQuotaExceededExceptionWhenArchiveLimitReached() {
        when(organizationConfigRepository.findByOrganizationAndConfigKeyIgnoreCase(any(), eq("max_archived_projects")))
                .thenReturn(Optional.empty());
        when(projectRepository.countByOrganizationIdAndStatus(orgId, Project.ProjectStatus.ARCHIVED))
                .thenReturn(6L);

        QuotaExceededException ex = assertThrows(QuotaExceededException.class,
                () -> projectQuotaService.assertCanArchive(org));

        assertEquals("ARCHIVE_QUOTA_EXCEEDED", ex.getErrorCode());
        assertEquals(6, ex.getCurrent());
        assertEquals(6, ex.getMax());
    }

    @Test
    void testConfigOverrideTakesPrecedenceOverBasePlan() {
        OrganizationConfig overrideConfig = OrganizationConfig.builder()
                .configKey("max_projects")
                .configValue("10")
                .build();

        when(organizationConfigRepository.findByOrganizationAndConfigKeyIgnoreCase(any(), eq("max_projects")))
                .thenReturn(Optional.of(overrideConfig));

        int effectiveMax = projectQuotaService.getEffectiveMaxProjects(org);
        assertEquals(10, effectiveMax);
    }

    @Test
    void testBoosterIncreasesActiveLimit() {
        org.setBoosterOlts(4);
        org.setBoosterExpiresAt(LocalDateTime.now().plusDays(5));

        when(organizationConfigRepository.findByOrganizationAndConfigKeyIgnoreCase(any(), eq("max_projects")))
                .thenReturn(Optional.empty());
        when(organizationConfigRepository.findByOrganizationAndConfigKeyIgnoreCase(any(), eq("max_olts")))
                .thenReturn(Optional.empty());

        int effectiveMax = projectQuotaService.getEffectiveMaxProjects(org);
        assertEquals(10, effectiveMax); // 6 base + 4 booster
    }

    @Test
    void testLicenseOverrideTakesPrecedenceOverPlanAndBooster() {
        TenantLicense license = TenantLicense.builder()
                .status(LicenseStatus.ACTIVE)
                .overrideMaxProjects(25)
                .build();

        when(tenantLicenseRepository.findFirstByOrganizationIdAndStatusOrderByCreatedAtDesc(orgId, LicenseStatus.ACTIVE))
                .thenReturn(Optional.of(license));

        int effectiveMax = projectQuotaService.getEffectiveMaxProjects(org);
        assertEquals(25, effectiveMax); // Prioritas tertinggi: 25 dari lisensi
    }

    @Test
    void testLicenseOdpOverrideTakesPrecedenceOverPlan() {
        TenantLicense license = TenantLicense.builder()
                .status(LicenseStatus.ACTIVE)
                .overrideMaxOdps(15000)
                .build();

        when(tenantLicenseRepository.findFirstByOrganizationIdAndStatusOrderByCreatedAtDesc(orgId, LicenseStatus.ACTIVE))
                .thenReturn(Optional.of(license));

        int effectiveMax = projectQuotaService.getEffectiveMaxOdps(org);
        assertEquals(15000, effectiveMax); // Prioritas tertinggi: 15000 dari lisensi
    }

    @Test
    void testAssertCanCreateOltSuccessWhenBelowLimit() {
        when(organizationConfigRepository.findByOrganizationAndConfigKeyIgnoreCase(any(), eq("max_olts")))
                .thenReturn(Optional.empty());
        when(organizationConfigRepository.findByOrganizationAndConfigKeyIgnoreCase(any(), eq("max_projects")))
                .thenReturn(Optional.empty());
        when(networkNodeRepository.countByOrganizationIdAndNodeType(orgId, "OLT"))
                .thenReturn(2L);

        // Max projects/olts is 6 from PRO plan, current used is 2
        assertDoesNotThrow(() -> projectQuotaService.assertCanCreateOlt(org));
    }

    @Test
    void testAssertCanCreateOltThrowsQuotaExceededExceptionWhenLimitReached() {
        when(organizationConfigRepository.findByOrganizationAndConfigKeyIgnoreCase(any(), eq("max_olts")))
                .thenReturn(Optional.empty());
        when(organizationConfigRepository.findByOrganizationAndConfigKeyIgnoreCase(any(), eq("max_projects")))
                .thenReturn(Optional.empty());
        when(networkNodeRepository.countByOrganizationIdAndNodeType(orgId, "OLT"))
                .thenReturn(6L);

        QuotaExceededException ex = assertThrows(QuotaExceededException.class,
                () -> projectQuotaService.assertCanCreateOlt(org));

        assertEquals("OLT_QUOTA_EXCEEDED", ex.getErrorCode());
        assertEquals(6, ex.getCurrent());
        assertEquals(6, ex.getMax());
    }

    @Test
    void testEffectiveMaxOltsWithLicenseOverride() {
        TenantLicense license = TenantLicense.builder()
                .status(LicenseStatus.ACTIVE)
                .overrideMaxProjects(10)
                .build();

        when(tenantLicenseRepository.findFirstByOrganizationIdAndStatusOrderByCreatedAtDesc(orgId, LicenseStatus.ACTIVE))
                .thenReturn(Optional.of(license));

        int effectiveMax = projectQuotaService.getEffectiveMaxOlts(org);
        assertEquals(10, effectiveMax);
    }

    @Test
    void testAssertCanAllocateOdpsSuccessWhenBelowLimit() {
        when(organizationConfigRepository.findByOrganizationAndConfigKeyIgnoreCase(any(), eq("max_odps")))
                .thenReturn(Optional.empty());
        when(networkNodeRepository.countBillableOdpsByOrganizationId(orgId))
                .thenReturn(1000L);

        // Limit is 2500 from PRO plan, allocate 500 -> 1500 <= 2500
        assertDoesNotThrow(() -> projectQuotaService.assertCanAllocateOdps(org, 500));
    }

    @Test
    void testAssertCanAllocateOdpsThrowsQuotaExceededExceptionWhenLimitReached() {
        when(organizationConfigRepository.findByOrganizationAndConfigKeyIgnoreCase(any(), eq("max_odps")))
                .thenReturn(Optional.empty());
        when(networkNodeRepository.countBillableOdpsByOrganizationId(orgId))
                .thenReturn(2490L);

        // 2490 + 20 = 2510 > 2500
        QuotaExceededException ex = assertThrows(QuotaExceededException.class,
                () -> projectQuotaService.assertCanAllocateOdps(org, 20));

        assertEquals("ODP_QUOTA_EXCEEDED", ex.getErrorCode());
        assertEquals(2510, ex.getCurrent());
        assertEquals(2500, ex.getMax());
    }

    @Test
    void testEffectiveMaxStorageGbWithBasePlanAndLicenseOverride() {
        // PRO default is 100 GB
        when(organizationConfigRepository.findByOrganizationAndConfigKeyIgnoreCase(any(), eq("max_storage_gb")))
                .thenReturn(Optional.empty());
        int defaultProStorage = projectQuotaService.getEffectiveMaxStorageGb(org);
        assertEquals(100, defaultProStorage);

        // License override to 250 GB
        TenantLicense license = TenantLicense.builder()
                .status(LicenseStatus.ACTIVE)
                .overrideMaxStorageGb(250)
                .build();
        when(tenantLicenseRepository.findFirstByOrganizationIdAndStatusOrderByCreatedAtDesc(orgId, LicenseStatus.ACTIVE))
                .thenReturn(Optional.of(license));

        int overriddenStorage = projectQuotaService.getEffectiveMaxStorageGb(org);
        assertEquals(250, overriddenStorage);
    }

    @Test
    void testAssertCanUploadBytesSuccessWhenBelowLimit() {
        when(organizationConfigRepository.findByOrganizationAndConfigKeyIgnoreCase(any(), eq("max_storage_gb")))
                .thenReturn(Optional.empty());
        // PRO max is 100 GB. Current used: 10 GB. Uploading 50 MB.
        long currentUsedBytes = 10L * 1024L * 1024L * 1024L;
        long uploadBytes = 50L * 1024L * 1024L;

        assertDoesNotThrow(() -> projectQuotaService.assertCanUploadBytes(org, uploadBytes, currentUsedBytes));
    }

    @Test
    void testAssertCanUploadBytesThrowsQuotaExceededExceptionWhenLimitReached() {
        when(organizationConfigRepository.findByOrganizationAndConfigKeyIgnoreCase(any(), eq("max_storage_gb")))
                .thenReturn(Optional.empty());
        // PRO max is 100 GB (~102400 MB). Current used: 99.9 GB. Uploading 200 MB.
        long maxBytes = 100L * 1024L * 1024L * 1024L;
        long currentUsedBytes = maxBytes - (50L * 1024L * 1024L); // 50MB free
        long uploadBytes = 200L * 1024L * 1024L; // exceeds free space

        QuotaExceededException ex = assertThrows(QuotaExceededException.class,
                () -> projectQuotaService.assertCanUploadBytes(org, uploadBytes, currentUsedBytes));

        assertEquals("STORAGE_QUOTA_EXCEEDED", ex.getErrorCode());
    }

    @Test
    void testAssertCanCreateCustomerThrowsQuotaExceededWhenLimitReached() {
        plan.setMaxCustomers(100);
        when(organizationConfigRepository.findByOrganizationAndConfigKeyIgnoreCase(any(), eq("max_customers")))
                .thenReturn(Optional.empty());
        when(networkNodeRepository.countByOrganizationIdAndNodeType(orgId, "CUSTOMER"))
                .thenReturn(100L);

        QuotaExceededException ex = assertThrows(QuotaExceededException.class,
                () -> projectQuotaService.assertCanCreateCustomer(org));

        assertEquals("CUSTOMER_QUOTA_EXCEEDED", ex.getErrorCode());
        assertEquals(100, ex.getCurrent());
        assertEquals(100, ex.getMax());
    }

    @Test
    void testAssertCanCreateOdcThrowsQuotaExceededWhenLimitReached() {
        plan.setMaxOdcs(10);
        when(organizationConfigRepository.findByOrganizationAndConfigKeyIgnoreCase(any(), eq("max_odcs")))
                .thenReturn(Optional.empty());
        when(networkNodeRepository.countByOrganizationIdAndNodeType(orgId, "ODC"))
                .thenReturn(10L);

        QuotaExceededException ex = assertThrows(QuotaExceededException.class,
                () -> projectQuotaService.assertCanCreateOdc(org));

        assertEquals("ODC_QUOTA_EXCEEDED", ex.getErrorCode());
        assertEquals(10, ex.getCurrent());
        assertEquals(10, ex.getMax());
    }

    @Test
    void testEffectiveMaxMembersUsesPlanAndLicenseOverride() {
        plan.setMaxMembers(35);
        when(organizationConfigRepository.findByOrganizationAndConfigKeyIgnoreCase(any(), eq("max_members")))
                .thenReturn(Optional.empty());
        assertEquals(35, projectQuotaService.getEffectiveMaxMembers(org));

        TenantLicense license = TenantLicense.builder()
                .status(LicenseStatus.ACTIVE)
                .overrideMaxMembers(75)
                .build();
        when(tenantLicenseRepository.findFirstByOrganizationIdAndStatusOrderByCreatedAtDesc(orgId, LicenseStatus.ACTIVE))
                .thenReturn(Optional.of(license));
        assertEquals(75, projectQuotaService.getEffectiveMaxMembers(org));
    }

    @Test
    void testEffectiveMaxPopsAndRadiusNasAddPkgBoosterPopRadius() throws Exception {
        plan.setMaxPops(3);
        plan.setMaxRadiusNas(3);
        com.fasterxml.jackson.databind.ObjectMapper realMapper = new com.fasterxml.jackson.databind.ObjectMapper();
        ReflectionTestUtils.setField(projectQuotaService, "objectMapper", realMapper);

        com.company.ftthgis.domain.tenant.entity.PlatformPackage boosterPkg =
                com.company.ftthgis.domain.tenant.entity.PlatformPackage.builder()
                        .code("PKG_BOOSTER_POP_RADIUS")
                        .name("Micro-Booster +5 POP & +5 RADIUS NAS")
                        .quotaDeltaJson("{\"deltaPops\": 5, \"deltaRadiusNas\": 5}")
                        .build();
        com.company.ftthgis.domain.tenant.entity.TenantPackageSubscription activeSub =
                com.company.ftthgis.domain.tenant.entity.TenantPackageSubscription.builder()
                        .platformPackage(boosterPkg)
                        .build();

        when(tenantPackageSubscriptionRepository.findActiveSubscriptionsByOrganizationId(eq(orgId), any(LocalDateTime.class)))
                .thenReturn(java.util.List.of(activeSub));
        when(organizationConfigRepository.findByOrganizationAndConfigKeyIgnoreCase(any(), eq("max_pops")))
                .thenReturn(Optional.empty());
        when(organizationConfigRepository.findByOrganizationAndConfigKeyIgnoreCase(any(), eq("max_radius_nas")))
                .thenReturn(Optional.empty());

        // Base 3 + Booster 5 = 8 POPs and 8 RADIUS NAS
        assertEquals(8, projectQuotaService.getEffectiveMaxPops(org));
        assertEquals(8, projectQuotaService.getEffectiveMaxRadiusNas(org));

        // Verify active quota deltas expose deltaPops & deltaRadiusNas
        java.util.Map<String, Integer> deltas = projectQuotaService.getActiveQuotaDeltas(orgId);
        assertEquals(5, deltas.get("deltaPops"));
        assertEquals(5, deltas.get("deltaRadiusNas"));

        // Verify license override stacks cleanly with PKG_BOOSTER_POP_RADIUS
        TenantLicense license = TenantLicense.builder()
                .status(LicenseStatus.ACTIVE)
                .overrideMaxPops(10)
                .overrideMaxRadiusNas(12)
                .build();
        when(tenantLicenseRepository.findFirstByOrganizationIdAndStatusOrderByCreatedAtDesc(orgId, LicenseStatus.ACTIVE))
                .thenReturn(Optional.of(license));
        assertEquals(15, projectQuotaService.getEffectiveMaxPops(org));
        assertEquals(17, projectQuotaService.getEffectiveMaxRadiusNas(org));
    }

    @Test
    void testAssertCanCreatePopAndRadiusNasEnforceBoostedQuota() {
        plan.setMaxPops(1);
        plan.setMaxRadiusNas(1);
        com.company.ftthgis.domain.network.repository.NetworkPopRepository popRepo =
                Mockito.mock(com.company.ftthgis.domain.network.repository.NetworkPopRepository.class);
        com.company.ftthgis.domain.radius.repository.RadiusNasDeviceRepository nasRepo =
                Mockito.mock(com.company.ftthgis.domain.radius.repository.RadiusNasDeviceRepository.class);
        ReflectionTestUtils.setField(projectQuotaService, "networkPopRepository", popRepo);
        ReflectionTestUtils.setField(projectQuotaService, "radiusNasDeviceRepository", nasRepo);
        ReflectionTestUtils.setField(projectQuotaService, "objectMapper", new com.fasterxml.jackson.databind.ObjectMapper());

        when(organizationConfigRepository.findByOrganizationAndConfigKeyIgnoreCase(any(), eq("max_pops")))
                .thenReturn(Optional.empty());
        when(organizationConfigRepository.findByOrganizationAndConfigKeyIgnoreCase(any(), eq("max_radius_nas")))
                .thenReturn(Optional.empty());
        when(tenantPackageSubscriptionRepository.findActiveSubscriptionsByOrganizationId(eq(orgId), any(LocalDateTime.class)))
                .thenReturn(java.util.List.of());
        when(popRepo.countByOrganizationId(orgId)).thenReturn(1L);
        when(nasRepo.countByOrganizationId(orgId)).thenReturn(1L);

        QuotaExceededException popEx = assertThrows(QuotaExceededException.class,
                () -> projectQuotaService.assertCanCreatePop(org));
        assertEquals("POP_QUOTA_EXCEEDED", popEx.getErrorCode());
        assertTrue(popEx.getMessage().contains("PKG_BOOSTER_POP_RADIUS"));

        QuotaExceededException nasEx = assertThrows(QuotaExceededException.class,
                () -> projectQuotaService.assertCanCreateRadiusNas(org));
        assertEquals("RADIUS_NAS_QUOTA_EXCEEDED", nasEx.getErrorCode());
        assertTrue(nasEx.getMessage().contains("PKG_BOOSTER_POP_RADIUS"));

        // Now activate PKG_BOOSTER_POP_RADIUS (+5 POP, +5 NAS) -> limit becomes 6, both succeed!
        com.company.ftthgis.domain.tenant.entity.PlatformPackage boosterPkg =
                com.company.ftthgis.domain.tenant.entity.PlatformPackage.builder()
                        .code("PKG_BOOSTER_POP_RADIUS")
                        .quotaDeltaJson("{\"deltaPops\": 5, \"deltaRadiusNas\": 5}")
                        .build();
        com.company.ftthgis.domain.tenant.entity.TenantPackageSubscription activeSub =
                com.company.ftthgis.domain.tenant.entity.TenantPackageSubscription.builder()
                        .platformPackage(boosterPkg)
                        .build();
        when(tenantPackageSubscriptionRepository.findActiveSubscriptionsByOrganizationId(eq(orgId), any(LocalDateTime.class)))
                .thenReturn(java.util.List.of(activeSub));

        assertDoesNotThrow(() -> projectQuotaService.assertCanCreatePop(org));
        assertDoesNotThrow(() -> projectQuotaService.assertCanCreateRadiusNas(org));
    }
}

