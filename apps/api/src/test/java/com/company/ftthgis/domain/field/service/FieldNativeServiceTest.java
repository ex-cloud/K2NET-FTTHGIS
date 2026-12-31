package com.company.ftthgis.domain.field.service;

import com.company.ftthgis.config.security.SpatialSecurityEvaluator;
import com.company.ftthgis.config.tenant.OrganizationContext;
import com.company.ftthgis.domain.field.dto.FieldNativeDtos.*;
import com.company.ftthgis.domain.field.entity.FieldDeviceToken;
import com.company.ftthgis.domain.field.entity.FieldLiveLocation;
import com.company.ftthgis.domain.field.entity.FieldNativePolicy;
import com.company.ftthgis.domain.field.entity.FieldOfflineTileBundle;
import com.company.ftthgis.domain.field.repository.FieldDeviceTokenRepository;
import com.company.ftthgis.domain.field.repository.FieldLiveLocationRepository;
import com.company.ftthgis.domain.field.repository.FieldNativePolicyRepository;
import com.company.ftthgis.domain.field.repository.FieldOfflineTileBundleRepository;
import com.company.ftthgis.domain.tenant.entity.Organization;
import com.company.ftthgis.domain.tenant.entity.Project;
import com.company.ftthgis.domain.tenant.repository.OrganizationRepository;
import com.company.ftthgis.domain.tenant.repository.ProjectRepository;
import com.company.ftthgis.service.TenantPackageSubscriptionService;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.http.HttpStatus;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.test.util.ReflectionTestUtils;
import org.springframework.web.server.ResponseStatusException;

import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.*;

@ExtendWith(MockitoExtension.class)
class FieldNativeServiceTest {

    @Mock private FieldNativePolicyRepository policyRepository;
    @Mock private FieldDeviceTokenRepository deviceRepository;
    @Mock private FieldLiveLocationRepository liveLocationRepository;
    @Mock private FieldOfflineTileBundleRepository tileBundleRepository;
    @Mock private OrganizationRepository organizationRepository;
    @Mock private ProjectRepository projectRepository;
    @Mock private TenantPackageSubscriptionService packageSubscriptionService;
    @Mock private SpatialSecurityEvaluator spatialSecurityEvaluator;

    private FieldNativeService service;
    private UUID orgId;
    private UUID projectId;
    private UUID userId;
    private Organization org;
    private Project project;

    @BeforeEach
    void setUp() {
        service = new FieldNativeService(
                policyRepository,
                deviceRepository,
                liveLocationRepository,
                tileBundleRepository,
                organizationRepository,
                projectRepository,
                packageSubscriptionService,
                new ObjectMapper()
        );
        ReflectionTestUtils.setField(service, "spatialSecurityEvaluator", spatialSecurityEvaluator);
        ReflectionTestUtils.setField(service, "mobileAppId", "net.kdua.field");
        ReflectionTestUtils.setField(service, "mobileDeepLinkScheme", "k2netfield");
        ReflectionTestUtils.setField(service, "publicBaseDomain", "kdua.net");
        ReflectionTestUtils.setField(service, "pushNotificationEnabled", true);

        orgId = UUID.randomUUID();
        projectId = UUID.randomUUID();
        userId = UUID.randomUUID();
        org = Organization.builder().id(orgId).slug("ops").name("K2NET FTTH GIS").build();
        project = Project.builder().id(projectId).organization(org).name("Bandung Utara").code("BDG").build();
        OrganizationContext.setOrganizationId(orgId);
    }

    @AfterEach
    void tearDown() {
        OrganizationContext.clear();
    }

    @Test
    void defaultClientPolicyEnforcesMockGpsBlockAndWarnRoot() {
        when(policyRepository.findByOrganizationId(orgId)).thenReturn(Optional.empty());

        FieldClientPolicyDto dto = service.getClientPolicy();
        assertEquals("net.kdua.field", dto.appId());
        assertEquals("k2netfield", dto.deepLinkScheme());
        assertEquals("WARN_AND_AUDIT", dto.rootJailbreakPolicy());
        assertEquals("BLOCK", dto.mockGpsPolicy());
        assertEquals(28, dto.minAndroidSdk());
        assertEquals(15, dto.minIosMajor());
        assertTrue(dto.requireScreenLock());
        assertEquals(250, dto.minFreeStorageMb());
    }

    @Test
    void registerDeviceBlocksDeviceWithoutOsScreenLock() {
        when(packageSubscriptionService.hasActiveFeature(orgId, FieldOpsService.FIELD_TECH_FEATURE_KEY)).thenReturn(true);
        when(organizationRepository.findById(orgId)).thenReturn(Optional.of(org));
        when(policyRepository.findByOrganizationId(orgId)).thenReturn(Optional.empty());
        when(deviceRepository.findByOrganizationIdAndUserIdAndDeviceFingerprint(orgId, userId, "fp-nolock"))
                .thenReturn(Optional.empty());
        when(deviceRepository.save(any())).thenAnswer(inv -> {
            FieldDeviceToken d = inv.getArgument(0);
            if (d.getId() == null) d.setId(UUID.randomUUID());
            return d;
        });

        RegisterFieldDeviceRequest req = new RegisterFieldDeviceRequest(
                "ANDROID", "fp-nolock", "Redmi Note 12", "14", 34, "1.0.0",
                "fcm-token-1", false, false, false, false, false, 1200, "NONE"
        );

        ResponseStatusException ex = assertThrows(ResponseStatusException.class,
                () -> service.registerDevice(req, userId, "tech@ops.kdua.net"));
        assertEquals(HttpStatus.FORBIDDEN, ex.getStatusCode());
        assertTrue(ex.getReason() != null && ex.getReason().contains("DEVICE_INELIGIBLE"));
    }

    @Test
    void registerDeviceWarnsAndAuditsRootedDeviceUnderDefaultPolicy() {
        when(packageSubscriptionService.hasActiveFeature(orgId, FieldOpsService.FIELD_TECH_FEATURE_KEY)).thenReturn(true);
        when(organizationRepository.findById(orgId)).thenReturn(Optional.of(org));
        when(policyRepository.findByOrganizationId(orgId)).thenReturn(Optional.empty());
        when(deviceRepository.findByOrganizationIdAndUserIdAndDeviceFingerprint(orgId, userId, "fp-root"))
                .thenReturn(Optional.empty());
        when(deviceRepository.save(any())).thenAnswer(inv -> {
            FieldDeviceToken d = inv.getArgument(0);
            if (d.getId() == null) d.setId(UUID.randomUUID());
            return d;
        });

        RegisterFieldDeviceRequest req = new RegisterFieldDeviceRequest(
                "ANDROID", "fp-root", "Pixel 7", "14", 34, "1.0.0",
                "fcm-token-2", true, true, true, false, false, 1500, "PLAY_INTEGRITY"
        );

        FieldDeviceDto dto = service.registerDevice(req, userId, "tech@ops.kdua.net");
        assertEquals("WARNED", dto.postureStatus());
        assertTrue(dto.postureFlags().contains("ROOT_OR_JAILBREAK_DETECTED"));
        assertTrue(dto.hasPushToken());
    }

    @Test
    void registerDeviceBlocksRevokedDeviceImmediately() {
        FieldDeviceToken revoked = FieldDeviceToken.builder()
                .id(UUID.randomUUID())
                .organization(org)
                .userId(userId)
                .deviceFingerprint("fp-stolen")
                .revokedAt(OffsetDateTime.now(ZoneOffset.UTC))
                .build();

        when(packageSubscriptionService.hasActiveFeature(orgId, FieldOpsService.FIELD_TECH_FEATURE_KEY)).thenReturn(true);
        when(organizationRepository.findById(orgId)).thenReturn(Optional.of(org));
        when(policyRepository.findByOrganizationId(orgId)).thenReturn(Optional.empty());
        when(deviceRepository.findByOrganizationIdAndUserIdAndDeviceFingerprint(orgId, userId, "fp-stolen"))
                .thenReturn(Optional.of(revoked));

        RegisterFieldDeviceRequest req = new RegisterFieldDeviceRequest(
                "ANDROID", "fp-stolen", "Lost Phone", "14", 34, "1.0.0",
                "fcm-token-3", true, true, false, false, false, 1500, "NONE"
        );

        ResponseStatusException ex = assertThrows(ResponseStatusException.class,
                () -> service.registerDevice(req, userId, "tech@ops.kdua.net"));
        assertEquals(HttpStatus.FORBIDDEN, ex.getStatusCode());
        assertTrue(ex.getReason() != null && ex.getReason().contains("DEVICE_REVOKED"));
    }

    @Test
    void pingLiveLocationBlocksMockGpsAndTeleportationSpoofing() {
        when(packageSubscriptionService.hasActiveFeature(orgId, FieldOpsService.FIELD_TECH_FEATURE_KEY)).thenReturn(true);
        when(projectRepository.findById(projectId)).thenReturn(Optional.of(project));
        when(spatialSecurityEvaluator.isCurrentUserPlatformAdmin()).thenReturn(true);
        when(policyRepository.findByOrganizationId(orgId)).thenReturn(Optional.empty());

        // 1. Explicit Mock GPS Provider flag -> 422 MOCK_GPS_BLOCKED
        FieldLiveLocationPingRequest mockReq = new FieldLiveLocationPingRequest(
                projectId, null, -6.9039, 107.6382, 5.0, 0.0, 0.0, 85, "ON_DUTY", true, OffsetDateTime.now(ZoneOffset.UTC)
        );
        ResponseStatusException ex1 = assertThrows(ResponseStatusException.class,
                () -> service.pingLiveLocation(mockReq, userId, "tech@ops.kdua.net"));
        assertEquals(HttpStatus.UNPROCESSABLE_ENTITY, ex1.getStatusCode());
        assertTrue(ex1.getReason() != null && ex1.getReason().contains("MOCK_GPS_BLOCKED"));

        // 2. Teleportation spoofing (Bandung -> Jakarta ~120 km in 30 seconds) -> 422 MOCK_GPS_BLOCKED
        OffsetDateTime t0 = OffsetDateTime.now(ZoneOffset.UTC).minusSeconds(30);
        when(liveLocationRepository.findFirstByOrganizationIdAndTechnicianUserIdOrderByRecordedAtDesc(orgId, userId))
                .thenReturn(Optional.of(FieldLiveLocation.builder()
                        .latitude(-6.9039).longitude(107.6382).recordedAt(t0).build()));

        FieldLiveLocationPingRequest teleportReq = new FieldLiveLocationPingRequest(
                projectId, null, -6.2088, 106.8456, 8.0, 0.0, 0.0, 84, "EN_ROUTE", false, t0.plusSeconds(30)
        );
        ResponseStatusException ex2 = assertThrows(ResponseStatusException.class,
                () -> service.pingLiveLocation(teleportReq, userId, "tech@ops.kdua.net"));
        assertEquals(HttpStatus.UNPROCESSABLE_ENTITY, ex2.getStatusCode());
        verify(liveLocationRepository, never()).save(any());
    }

    @Test
    void pingLiveLocationEnforcesStrictProjectIsolation() {
        when(packageSubscriptionService.hasActiveFeature(orgId, FieldOpsService.FIELD_TECH_FEATURE_KEY)).thenReturn(true);
        when(projectRepository.findById(projectId)).thenReturn(Optional.of(project));
        when(spatialSecurityEvaluator.isCurrentUserPlatformAdmin()).thenReturn(false);
        when(spatialSecurityEvaluator.hasProjectPermission(projectId, "field.ops.use")).thenReturn(false);
        when(spatialSecurityEvaluator.hasProjectPermission(projectId, "ticket.update")).thenReturn(false);

        FieldLiveLocationPingRequest req = new FieldLiveLocationPingRequest(
                projectId, null, -6.9039, 107.6382, 5.0, 0.0, 0.0, 90, "ON_DUTY", false, OffsetDateTime.now(ZoneOffset.UTC)
        );
        assertThrows(AccessDeniedException.class, () -> service.pingLiveLocation(req, userId, "tech@ops.kdua.net"));
    }

    @Test
    void registerMapBundleRejectsPathTraversalAndNonPmtilesExtension() {
        when(packageSubscriptionService.hasActiveFeature(orgId, FieldOpsService.FIELD_TECH_FEATURE_KEY)).thenReturn(true);
        when(projectRepository.findById(projectId)).thenReturn(Optional.of(project));
        when(spatialSecurityEvaluator.isCurrentUserPlatformAdmin()).thenReturn(true);

        RegisterOfflineTileBundleRequest badReq = new RegisterOfflineTileBundleRequest(
                projectId, "Bandung Map", "tenants/other-isp/bandung.pmtiles", null, 1024L, 10, 18, "1.0.0", null
        );
        assertThrows(IllegalArgumentException.class, () -> service.registerMapBundle(badReq));

        RegisterOfflineTileBundleRequest validReq = new RegisterOfflineTileBundleRequest(
                projectId, "Bandung Map", "tenants/ops/field/maps/bandung.pmtiles", null, 20_480_000L, 10, 18, "1.0.0", "abc123"
        );
        when(tileBundleRepository.save(any())).thenAnswer(inv -> {
            FieldOfflineTileBundle b = inv.getArgument(0);
            b.setId(UUID.randomUUID());
            return b;
        });

        FieldOfflineTileBundleDto saved = service.registerMapBundle(validReq);
        assertEquals("Bandung Map", saved.name());
        assertEquals("tenants/ops/field/maps/bandung.pmtiles", saved.pmtilesObjectKey());
    }

    @Test
    void getOnboardingQrPayloadReturnsDynamicWhiteLabelTenantUri() {
        when(packageSubscriptionService.hasActiveFeature(orgId, FieldOpsService.FIELD_TECH_FEATURE_KEY)).thenReturn(true);
        when(organizationRepository.findById(orgId)).thenReturn(Optional.of(org));

        FieldOnboardingQrDto qr = service.getOnboardingQrPayload();
        assertEquals("ops", qr.tenantSlug());
        assertEquals("K2NET FTTH GIS", qr.tenantName());
        assertEquals("https://ops.kdua.net", qr.workspaceUrl());
        assertEquals("net.kdua.field", qr.appId());
        assertEquals("k2netfield://onboard?tenant=ops&host=ops.kdua.net", qr.deepLinkOnboardingUri());
    }

    @Test
    void checkAppVersionEvaluatesUpToDatePatchBinaryAndForceUpdate() {
        FieldNativePolicy policy = FieldNativePolicy.builder()
                .minAndroidVersion("1.1.0")
                .minIosVersion("1.0.0")
                .build();
        when(policyRepository.findByOrganizationId(orgId)).thenReturn(Optional.of(policy));
        ReflectionTestUtils.setField(service, "latestAndroidVersion", "1.2.0");
        ReflectionTestUtils.setField(service, "latestIosVersion", "1.0.0");
        ReflectionTestUtils.setField(service, "latestPatchVersion", "1.2.0+3");
        ReflectionTestUtils.setField(service, "releaseChannel", "stable");
        ReflectionTestUtils.setField(service, "releaseNotes", "Bugfix & GPS accuracy patch");
        ReflectionTestUtils.setField(service, "androidDownloadUrl", "https://ops.kdua.net/downloads/k2net-field.apk");
        ReflectionTestUtils.setField(service, "patchBundleUrl", "https://ops.kdua.net/patches/1.2.0-p3.json");
        ReflectionTestUtils.setField(service, "patchBundleSha256", "abc123sha");

        // 1. Below minAndroidVersion -> FORCE_UPDATE_REQUIRED
        FieldAppVersionCheckDto force = service.checkAppVersion("ANDROID", "1.0.5", "1.0.5+0");
        assertEquals("FORCE_UPDATE_REQUIRED", force.updateStatus());
        assertTrue(force.forceUpdate());

        // 2. Meets minAndroidVersion but behind latestAndroidVersion -> BINARY_UPDATE_AVAILABLE
        FieldAppVersionCheckDto binary = service.checkAppVersion("ANDROID", "1.1.0", "1.1.0+0");
        assertEquals("BINARY_UPDATE_AVAILABLE", binary.updateStatus());
        assertFalse(binary.forceUpdate());

        // 3. Latest binary version, behind patch build -> PATCH_AVAILABLE
        FieldAppVersionCheckDto patch = service.checkAppVersion("ANDROID", "1.2.0", "1.2.0+1");
        assertEquals("PATCH_AVAILABLE", patch.updateStatus());
        assertEquals("1.2.0+3", patch.latestPatch());

        // 4. Fully current -> UP_TO_DATE
        FieldAppVersionCheckDto ok = service.checkAppVersion("ANDROID", "1.2.0", "1.2.0+3");
        assertEquals("UP_TO_DATE", ok.updateStatus());
    }
}
