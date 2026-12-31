package com.company.ftthgis.domain.field.service;

import com.company.ftthgis.config.logging.AuditRequired;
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
import com.company.ftthgis.domain.storage.dto.TenantFileManagerDtos.FileBinaryPayload;
import com.company.ftthgis.domain.storage.service.TenantFileManagerService;
import com.company.ftthgis.domain.tenant.entity.Organization;
import com.company.ftthgis.domain.tenant.entity.Project;
import com.company.ftthgis.domain.tenant.repository.OrganizationRepository;
import com.company.ftthgis.domain.tenant.repository.ProjectRepository;
import com.company.ftthgis.service.TenantPackageSubscriptionService;
import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.persistence.EntityNotFoundException;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.data.domain.PageRequest;
import org.springframework.http.HttpStatus;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.util.StringUtils;
import org.springframework.web.server.ResponseStatusException;

import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.*;

/**
 * Native Mobile App (Android & iOS) Backend Engine — V125 / ADR-0047.
 * Handles per-tenant Device Eligibility & Security Posture Policies, Registered Device Tokens & Remote Revoke,
 * Anti-Fake-GPS Live Technician Locations (24h TTL), Offline PMTiles Bundles, & White-Label QR Onboarding.
 */
@Service
@RequiredArgsConstructor
@Transactional
@Slf4j
public class FieldNativeService {

    private static final Set<String> VALID_PLATFORMS = Set.of("ANDROID", "IOS", "WEB_PWA");
    private static final Set<String> VALID_DUTY_STATUSES = Set.of("ON_DUTY", "EN_ROUTE", "ON_SITE", "OFF_DUTY");
    private static final Set<String> VALID_ROOT_POLICIES = Set.of("WARN_AND_AUDIT", "BLOCK");
    private static final Set<String> VALID_MOCK_GPS_POLICIES = Set.of("BLOCK", "WARN_AND_AUDIT");
    private static final Set<String> VALID_ATTESTATION = Set.of("NONE", "PLAY_INTEGRITY", "APP_ATTEST");
    // Speed threshold (m/s) above which a jump between consecutive GPS pings is flagged as teleportation (~250 km/h)
    private static final double MAX_PLAUSIBLE_SPEED_MPS = 70.0;

    private final FieldNativePolicyRepository policyRepository;
    private final FieldDeviceTokenRepository deviceRepository;
    private final FieldLiveLocationRepository liveLocationRepository;
    private final FieldOfflineTileBundleRepository tileBundleRepository;
    private final OrganizationRepository organizationRepository;
    private final ProjectRepository projectRepository;
    private final TenantPackageSubscriptionService packageSubscriptionService;
    private final ObjectMapper objectMapper;

    @Autowired(required = false)
    private SpatialSecurityEvaluator spatialSecurityEvaluator;

    @Autowired(required = false)
    private TenantFileManagerService fileManagerService;

    @Autowired(required = false)
    private FieldPushNotificationService fieldPushNotificationService;

    @Value("${app.mobile.app-id:net.kdua.field}")
    private String mobileAppId;

    @Value("${app.mobile.deep-link-scheme:k2netfield}")
    private String mobileDeepLinkScheme;

    @Value("${app.mobile.public-base-domain:kdua.net}")
    private String publicBaseDomain;

    @Value("${app.mobile.push-enabled:true}")
    private boolean pushNotificationEnabled;

    @Value("${app.mobile.release.latest-android-version:1.0.0}")
    private String latestAndroidVersion;

    @Value("${app.mobile.release.latest-ios-version:1.0.0}")
    private String latestIosVersion;

    @Value("${app.mobile.release.latest-patch-version:1.0.0+0}")
    private String latestPatchVersion;

    @Value("${app.mobile.release.channel:stable}")
    private String releaseChannel;

    @Value("${app.mobile.release.notes:}")
    private String releaseNotes;

    @Value("${app.mobile.release.android-download-url:}")
    private String androidDownloadUrl;

    @Value("${app.mobile.release.ios-store-url:}")
    private String iosStoreUrl;

    @Value("${app.mobile.release.patch-bundle-url:}")
    private String patchBundleUrl;

    @Value("${app.mobile.release.patch-bundle-sha256:}")
    private String patchBundleSha256;

    // ── 1. Client Eligibility & Security Policy (Per-Tenant, 0 Hardcode) ────

    @Transactional(readOnly = true)
    public FieldClientPolicyDto getClientPolicy() {
        UUID orgId = requireOrgId();
        FieldNativePolicy p = resolveEffectivePolicy(orgId);
        return toPolicyDto(p);
    }

    @Transactional(readOnly = true)
    public FieldAppVersionCheckDto checkAppVersion(String platform, String currentVersion, String currentPatch) {
        UUID orgId = requireOrgId();
        FieldNativePolicy policy = resolveEffectivePolicy(orgId);
        String normPlatform = StringUtils.hasText(platform)
                ? platform.trim().toUpperCase(Locale.ROOT)
                : "ANDROID";
        if (!VALID_PLATFORMS.contains(normPlatform)) {
            normPlatform = "ANDROID";
        }

        String curVer = StringUtils.hasText(currentVersion) ? currentVersion.trim() : "1.0.0";
        String curPatch = StringUtils.hasText(currentPatch) ? currentPatch.trim() : (curVer + "+0");
        boolean isIos = "IOS".equals(normPlatform);

        String minRequired = isIos
                ? (StringUtils.hasText(policy.getMinIosVersion()) ? policy.getMinIosVersion().trim() : "1.0.0")
                : (StringUtils.hasText(policy.getMinAndroidVersion()) ? policy.getMinAndroidVersion().trim() : "1.0.0");
        String latestVer = isIos
                ? (StringUtils.hasText(latestIosVersion) ? latestIosVersion.trim() : "1.0.0")
                : (StringUtils.hasText(latestAndroidVersion) ? latestAndroidVersion.trim() : "1.0.0");
        String latestPatch = StringUtils.hasText(latestPatchVersion) ? latestPatchVersion.trim() : (latestVer + "+0");
        String storeUrl = isIos
                ? (StringUtils.hasText(iosStoreUrl) ? iosStoreUrl.trim() : null)
                : (StringUtils.hasText(androidDownloadUrl) ? androidDownloadUrl.trim() : null);
        String patchUrl = StringUtils.hasText(patchBundleUrl) ? patchBundleUrl.trim() : null;
        String patchSha = StringUtils.hasText(patchBundleSha256) ? patchBundleSha256.trim() : null;

        String status;
        boolean forceUpdate = false;
        if (compareSemVer(curVer, minRequired) < 0) {
            status = "FORCE_UPDATE_REQUIRED";
            forceUpdate = true;
        } else if (compareSemVer(curVer, latestVer) < 0) {
            status = "BINARY_UPDATE_AVAILABLE";
        } else if (!curPatch.equalsIgnoreCase(latestPatch) && comparePatchStrings(curPatch, latestPatch) < 0) {
            status = "PATCH_AVAILABLE";
        } else {
            status = "UP_TO_DATE";
        }

        return new FieldAppVersionCheckDto(
                StringUtils.hasText(mobileAppId) ? mobileAppId.trim() : "net.kdua.field",
                normPlatform,
                curVer,
                curPatch,
                minRequired,
                latestVer,
                latestPatch,
                StringUtils.hasText(releaseChannel) ? releaseChannel.trim() : "stable",
                StringUtils.hasText(releaseNotes) ? releaseNotes.trim() : "",
                status,
                forceUpdate,
                storeUrl,
                patchUrl,
                patchSha,
                OffsetDateTime.now(ZoneOffset.UTC)
        );
    }

    static int compareSemVer(String a, String b) {
        int[] pa = parseSemVerTriplet(a);
        int[] pb = parseSemVerTriplet(b);
        for (int i = 0; i < 3; i++) {
            if (pa[i] != pb[i]) return Integer.compare(pa[i], pb[i]);
        }
        return 0;
    }

    private static int comparePatchStrings(String a, String b) {
        String[] splitA = a.split("\\+", 2);
        String[] splitB = b.split("\\+", 2);
        int cmpBase = compareSemVer(splitA[0], splitB[0]);
        if (cmpBase != 0) return cmpBase;
        int buildA = splitA.length > 1 ? parseSafeInt(splitA[1]) : 0;
        int buildB = splitB.length > 1 ? parseSafeInt(splitB[1]) : 0;
        return Integer.compare(buildA, buildB);
    }

    private static int[] parseSemVerTriplet(String raw) {
        int[] out = new int[]{0, 0, 0};
        if (!StringUtils.hasText(raw)) return out;
        String cleaned = raw.trim().replaceFirst("^[vV]", "").split("[+-]", 2)[0];
        String[] parts = cleaned.split("\\.");
        for (int i = 0; i < Math.min(3, parts.length); i++) {
            out[i] = parseSafeInt(parts[i]);
        }
        return out;
    }

    private static int parseSafeInt(String s) {
        try {
            return Integer.parseInt(s.replaceAll("[^0-9]", ""));
        } catch (Exception ignored) {
            return 0;
        }
    }

    @AuditRequired(action = "FIELD_NATIVE_POLICY_UPDATED", resourceType = "FIELD_NATIVE_POLICY", logGroup = "SECURITY", scope = "ORGANIZATION", category = "FIELD_OPS")
    public FieldClientPolicyDto updateClientPolicy(UpdateFieldNativePolicyRequest req) {
        UUID orgId = requireOrgId();
        Organization org = organizationRepository.findById(orgId)
                .orElseThrow(() -> new EntityNotFoundException("Organization not found."));
        FieldNativePolicy p = policyRepository.findByOrganizationId(orgId)
                .orElseGet(() -> FieldNativePolicy.builder().organization(org).build());

        if (req != null) {
            if (StringUtils.hasText(req.minAndroidVersion())) p.setMinAndroidVersion(req.minAndroidVersion().trim());
            if (StringUtils.hasText(req.minIosVersion())) p.setMinIosVersion(req.minIosVersion().trim());
            if (req.minAndroidSdk() != null && req.minAndroidSdk() >= 24 && req.minAndroidSdk() <= 40) {
                p.setMinAndroidSdk(req.minAndroidSdk());
            }
            if (req.minIosMajor() != null && req.minIosMajor() >= 13 && req.minIosMajor() <= 30) {
                p.setMinIosMajor(req.minIosMajor());
            }
            if (StringUtils.hasText(req.rootJailbreakPolicy())) {
                String norm = req.rootJailbreakPolicy().trim().toUpperCase(Locale.ROOT);
                if (!VALID_ROOT_POLICIES.contains(norm)) {
                    throw new IllegalArgumentException("Invalid rootJailbreakPolicy: " + norm);
                }
                p.setRootJailbreakPolicy(norm);
            }
            if (StringUtils.hasText(req.mockGpsPolicy())) {
                String norm = req.mockGpsPolicy().trim().toUpperCase(Locale.ROOT);
                if (!VALID_MOCK_GPS_POLICIES.contains(norm)) {
                    throw new IllegalArgumentException("Invalid mockGpsPolicy: " + norm);
                }
                p.setMockGpsPolicy(norm);
            }
            if (req.requireScreenLock() != null) p.setRequireScreenLock(req.requireScreenLock());
            if (req.requireBiometricUnlock() != null) p.setRequireBiometricUnlock(req.requireBiometricUnlock());
            if (req.minFreeStorageMb() != null && req.minFreeStorageMb() >= 50 && req.minFreeStorageMb() <= 5000) {
                p.setMinFreeStorageMb(req.minFreeStorageMb());
            }
            if (req.gpsPingIntervalSeconds() != null && req.gpsPingIntervalSeconds() >= 15 && req.gpsPingIntervalSeconds() <= 600) {
                p.setGpsPingIntervalSeconds(req.gpsPingIntervalSeconds());
            }
            if (req.gpsLowBatteryIntervalSeconds() != null && req.gpsLowBatteryIntervalSeconds() >= 30 && req.gpsLowBatteryIntervalSeconds() <= 1800) {
                p.setGpsLowBatteryIntervalSeconds(req.gpsLowBatteryIntervalSeconds());
            }
            if (req.liveLocationTtlHours() != null && req.liveLocationTtlHours() >= 1 && req.liveLocationTtlHours() <= 168) {
                p.setLiveLocationTtlHours(req.liveLocationTtlHours());
            }
        }
        return toPolicyDto(policyRepository.save(p));
    }

    // ── 2. Device Eligibility Registration, Posture Audit & Remote Revoke ───

    @AuditRequired(action = "FIELD_DEVICE_REGISTERED", resourceType = "FIELD_DEVICE", logGroup = "SECURITY", scope = "ORGANIZATION", category = "FIELD_OPS")
    public FieldDeviceDto registerDevice(RegisterFieldDeviceRequest req, UUID userId, String actorLabel) {
        UUID orgId = requireOrgId();
        assertFieldOpsEntitlement(orgId);
        Organization org = organizationRepository.findById(orgId)
                .orElseThrow(() -> new EntityNotFoundException("Organization not found."));
        FieldNativePolicy policy = resolveEffectivePolicy(orgId);

        String platform = req.platform().trim().toUpperCase(Locale.ROOT);
        if (!VALID_PLATFORMS.contains(platform)) {
            throw new IllegalArgumentException("Unsupported mobile platform: " + platform);
        }
        String fingerprint = req.deviceFingerprint().trim();

        // Check existing registration & block remotely revoked devices
        Optional<FieldDeviceToken> existingOpt = deviceRepository
                .findByOrganizationIdAndUserIdAndDeviceFingerprint(orgId, userId, fingerprint);
        if (existingOpt.isPresent() && existingOpt.get().getRevokedAt() != null) {
            throw new ResponseStatusException(
                    HttpStatus.FORBIDDEN,
                    "DEVICE_REVOKED: This device has been revoked by your Tenant Admin. Local data must be wiped."
            );
        }

        // Evaluate Device Eligibility & Security Posture against Tenant Policy
        List<String> flags = new ArrayList<>();
        boolean blocked = false;
        String blockReason = null;

        if ("ANDROID".equals(platform) && req.osApiLevelOrMajor() != null && req.osApiLevelOrMajor() < policy.getMinAndroidSdk()) {
            flags.add("OS_BELOW_MIN_ANDROID_SDK_" + policy.getMinAndroidSdk());
            blocked = true;
            blockReason = "Android API level " + req.osApiLevelOrMajor() + " is below minimum required API " + policy.getMinAndroidSdk() + ".";
        }
        if ("IOS".equals(platform) && req.osApiLevelOrMajor() != null && req.osApiLevelOrMajor() < policy.getMinIosMajor()) {
            flags.add("OS_BELOW_MIN_IOS_" + policy.getMinIosMajor());
            blocked = true;
            blockReason = "iOS version " + req.osApiLevelOrMajor() + " is below minimum required iOS " + policy.getMinIosMajor() + ".";
        }
        if (Boolean.TRUE.equals(policy.getRequireScreenLock()) && Boolean.FALSE.equals(req.screenLockEnabled())) {
            flags.add("NO_OS_SCREEN_LOCK");
            blocked = true;
            blockReason = "OS screen lock (PIN/Pattern/Biometric) is required to store offline field data.";
        }
        if (req.freeStorageMb() != null && req.freeStorageMb() < policy.getMinFreeStorageMb()) {
            flags.add("LOW_STORAGE_BELOW_" + policy.getMinFreeStorageMb() + "MB");
            blocked = true;
            blockReason = "Insufficient free storage (" + req.freeStorageMb() + " MB < " + policy.getMinFreeStorageMb() + " MB required).";
        }
        if (Boolean.TRUE.equals(req.rootedOrJailbroken())) {
            flags.add("ROOT_OR_JAILBREAK_DETECTED");
            if ("BLOCK".equalsIgnoreCase(policy.getRootJailbreakPolicy())) {
                blocked = true;
                blockReason = "Rooted/jailbroken device is blocked by tenant mobile security policy.";
            }
        }
        if (Boolean.TRUE.equals(req.emulatorDetected())) {
            flags.add("EMULATOR_DETECTED");
        }
        if (Boolean.TRUE.equals(req.mockLocationAppDetected())) {
            flags.add("MOCK_GPS_APP_DETECTED");
            if ("BLOCK".equalsIgnoreCase(policy.getMockGpsPolicy())) {
                blocked = true;
                blockReason = "Mock GPS / Fake Location provider detected and blocked by tenant security policy.";
            }
        }

        String postureStatus = blocked ? "BLOCKED" : (!flags.isEmpty() ? "WARNED" : "TRUSTED");
        String attestation = StringUtils.hasText(req.attestationProvider())
                ? req.attestationProvider().trim().toUpperCase(Locale.ROOT)
                : "NONE";
        if (!VALID_ATTESTATION.contains(attestation)) {
            attestation = "NONE";
        }

        String cleanPushToken = StringUtils.hasText(req.pushToken()) ? req.pushToken().trim() : null;
        if (cleanPushToken != null) {
            deviceRepository.findByOrganizationIdAndPushTokenAndRevokedAtIsNull(orgId, cleanPushToken)
                    .filter(d -> !d.getDeviceFingerprint().equals(fingerprint) || !d.getUserId().equals(userId))
                    .ifPresent(stale -> {
                        stale.setPushToken(null);
                        deviceRepository.save(stale);
                    });
        }

        OffsetDateTime now = OffsetDateTime.now(ZoneOffset.UTC);
        FieldDeviceToken device = existingOpt.orElseGet(() -> FieldDeviceToken.builder()
                .organization(org)
                .userId(userId)
                .deviceFingerprint(fingerprint)
                .build());

        device.setActorLabel(StringUtils.hasText(actorLabel) ? actorLabel : userId.toString());
        device.setPlatform(platform);
        device.setDeviceName(req.deviceName().trim());
        device.setOsVersion(StringUtils.hasText(req.osVersion()) ? req.osVersion().trim() : null);
        device.setAppVersion(StringUtils.hasText(req.appVersion()) ? req.appVersion().trim() : null);
        device.setPushToken(blocked ? null : cleanPushToken);
        device.setPostureStatus(postureStatus);
        device.setPostureFlagsJson(serializeFlags(flags));
        device.setAttestationProvider(attestation);
        device.setLastSeenAt(now);
        deviceRepository.save(device);

        if (blocked) {
            log.warn("🚫 [MOBILE-POSTURE] Blocked device '{}' (user={}, org={}): {} | flags={}",
                    device.getDeviceName(), actorLabel, org.getSlug(), blockReason, flags);
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "DEVICE_INELIGIBLE: " + blockReason);
        }

        return toDeviceDto(device);
    }

    @Transactional(readOnly = true)
    public List<FieldDeviceDto> listDevices() {
        UUID orgId = requireOrgId();
        return deviceRepository.findByOrganizationIdOrderByLastSeenAtDesc(orgId).stream()
                .map(this::toDeviceDto)
                .toList();
    }

    @AuditRequired(action = "FIELD_DEVICE_REVOKED", resourceType = "FIELD_DEVICE", logGroup = "SECURITY", scope = "ORGANIZATION", category = "FIELD_OPS")
    public FieldDeviceDto revokeDevice(UUID deviceId, String actorLabel, String reason) {
        UUID orgId = requireOrgId();
        FieldDeviceToken device = deviceRepository.findByIdAndOrganizationId(deviceId, orgId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Registered field device not found."));
        String effectiveReason = StringUtils.hasText(reason) ? reason.trim() : "Revoked by tenant administrator";
        if (fieldPushNotificationService != null && StringUtils.hasText(device.getPushToken())) {
            fieldPushNotificationService.sendSilentRemoteWipePush(device.getOrganization(), device, effectiveReason);
        }
        device.setRevokedAt(OffsetDateTime.now(ZoneOffset.UTC));
        device.setRevokedBy(StringUtils.hasText(actorLabel) ? actorLabel : "admin");
        device.setRevokeReason(effectiveReason);
        device.setPushToken(null);
        return toDeviceDto(deviceRepository.save(device));
    }

    @AuditRequired(action = "FIELD_DEVICE_TEST_PUSH", resourceType = "FIELD_DEVICE", logGroup = "OPERATIONS", scope = "ORGANIZATION", category = "FIELD_OPS")
    public FieldPushTestResultDto testPushDevice(UUID deviceId) {
        UUID orgId = requireOrgId();
        assertFieldOpsEntitlement(orgId);
        FieldDeviceToken device = deviceRepository.findByIdAndOrganizationId(deviceId, orgId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Registered field device not found."));
        if (fieldPushNotificationService == null) {
            throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, "Push notification service unavailable.");
        }
        Organization org = organizationRepository.findById(orgId)
                .orElseThrow(() -> new EntityNotFoundException("Organization not found."));
        return fieldPushNotificationService.sendTestPushToDevice(org, device);
    }

    @Transactional(readOnly = true)
    public boolean isDeviceRevoked(UUID orgId, UUID deviceId) {
        if (deviceId == null) return false;
        return deviceRepository.findByIdAndOrganizationId(deviceId, orgId)
                .map(d -> d.getRevokedAt() != null)
                .orElse(false);
    }

    @Transactional(readOnly = true)
    public boolean isMockGpsBlocked(UUID orgId) {
        FieldNativePolicy policy = resolveEffectivePolicy(orgId);
        return "BLOCK".equalsIgnoreCase(policy.getMockGpsPolicy());
    }

    // ── 3. Anti-Fake-GPS Live Technician Location Ping & NOC Dispatch Feed ──

    public FieldLiveLocationDto pingLiveLocation(FieldLiveLocationPingRequest req, UUID userId, String actorLabel) {
        UUID orgId = requireOrgId();
        assertFieldOpsEntitlement(orgId);

        if (req.deviceId() != null && isDeviceRevoked(orgId, req.deviceId())) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "DEVICE_REVOKED: Remote wipe required.");
        }

        Project project = projectRepository.findById(req.projectId())
                .filter(p -> p.getOrganization() != null && orgId.equals(p.getOrganization().getId()))
                .orElseThrow(() -> new AccessDeniedException("Forbidden: project not found in organization."));
        if (!hasProjectFieldAccess(project.getId())) {
            throw new AccessDeniedException("Forbidden: technician not authorized for target project.");
        }
        if (!isValidCoords(req.latitude(), req.longitude())) {
            throw new IllegalArgumentException("Invalid WGS84 GPS coordinates.");
        }
        if (req.batteryPct() != null && (req.batteryPct() < 0 || req.batteryPct() > 100)) {
            throw new IllegalArgumentException("batteryPct must be between 0 and 100.");
        }

        String dutyStatus = StringUtils.hasText(req.dutyStatus())
                ? req.dutyStatus().trim().toUpperCase(Locale.ROOT)
                : "ON_DUTY";
        if (!VALID_DUTY_STATUSES.contains(dutyStatus)) {
            throw new IllegalArgumentException("Invalid dutyStatus: " + dutyStatus);
        }

        FieldNativePolicy policy = resolveEffectivePolicy(orgId);
        OffsetDateTime now = OffsetDateTime.now(ZoneOffset.UTC);
        OffsetDateTime recordedAt = req.recordedAt() != null ? req.recordedAt() : now;

        boolean mockDetected = Boolean.TRUE.equals(req.mockLocationDetected());
        if (!mockDetected) {
            mockDetected = isTeleportationAnomaly(orgId, userId, req.latitude(), req.longitude(), recordedAt);
        }

        if (mockDetected && "BLOCK".equalsIgnoreCase(policy.getMockGpsPolicy())) {
            log.warn("🚫 [ANTI-MOCK-GPS] Blocked fake/spoofed GPS ping from user={} org={} project={} ({}, {})",
                    actorLabel, orgId, project.getId(), req.latitude(), req.longitude());
            throw new ResponseStatusException(
                    HttpStatus.UNPROCESSABLE_ENTITY,
                    "MOCK_GPS_BLOCKED: Fake or spoofed GPS location detected and rejected by tenant security policy."
            );
        }

        int ttlHours = policy.getLiveLocationTtlHours() != null ? policy.getLiveLocationTtlHours() : 24;
        FieldLiveLocation saved = liveLocationRepository.save(FieldLiveLocation.builder()
                .organization(project.getOrganization())
                .projectId(project.getId())
                .technicianUserId(userId)
                .technicianLabel(StringUtils.hasText(actorLabel) ? actorLabel : userId.toString())
                .deviceId(req.deviceId())
                .latitude(req.latitude())
                .longitude(req.longitude())
                .accuracyMeters(req.accuracyMeters())
                .heading(req.heading())
                .speedMps(req.speedMps())
                .batteryPct(req.batteryPct())
                .dutyStatus(dutyStatus)
                .mockLocationDetected(mockDetected)
                .recordedAt(recordedAt)
                .expiresAt(now.plusHours(ttlHours))
                .build());

        if (req.deviceId() != null) {
            deviceRepository.findByIdAndOrganizationId(req.deviceId(), orgId).ifPresent(d -> {
                d.setLastSeenAt(now);
                deviceRepository.save(d);
            });
        }

        return toLiveLocationDto(saved);
    }

    @Transactional(readOnly = true)
    public List<FieldLiveLocationDto> listLiveLocations(UUID projectId) {
        UUID orgId = requireOrgId();
        if (projectId != null && !hasProjectReadAccess(projectId)) {
            throw new AccessDeniedException("Not authorized to view live technician locations for target project.");
        }
        OffsetDateTime now = OffsetDateTime.now(ZoneOffset.UTC);
        List<FieldLiveLocation> recent = liveLocationRepository.findActiveRecentLocations(
                orgId, projectId, now, PageRequest.of(0, 300));

        // Collapse to the single latest location per technician within authorized projects
        Map<UUID, FieldLiveLocation> latestByTech = new LinkedHashMap<>();
        for (FieldLiveLocation loc : recent) {
            if (!hasProjectReadAccess(loc.getProjectId())) continue;
            latestByTech.putIfAbsent(loc.getTechnicianUserId(), loc);
        }
        return latestByTech.values().stream()
                .filter(l -> !"OFF_DUTY".equalsIgnoreCase(l.getDutyStatus()))
                .map(this::toLiveLocationDto)
                .toList();
    }

    @Scheduled(cron = "0 15 3 * * *")
    public void purgeExpiredLiveLocations() {
        int removed = liveLocationRepository.deleteExpiredBefore(OffsetDateTime.now(ZoneOffset.UTC));
        if (removed > 0) {
            log.info("🧹 [FIELD-GPS-JANITOR] Purged {} expired ephemeral technician location row(s) past TTL.", removed);
        }
    }

    // ── 4. Offline Vector Map Tile Bundles (.pmtiles per Project) ───────────

    @Transactional(readOnly = true)
    public List<FieldOfflineTileBundleDto> listMapBundles(UUID projectId) {
        UUID orgId = requireOrgId();
        assertFieldOpsEntitlement(orgId);
        List<FieldOfflineTileBundle> bundles;
        if (projectId != null) {
            if (!hasProjectReadAccess(projectId)) {
                throw new AccessDeniedException("Not authorized to access offline map bundles for target project.");
            }
            bundles = tileBundleRepository.findByOrganizationIdAndProjectIdOrderByCreatedAtDesc(orgId, projectId);
        } else {
            bundles = tileBundleRepository.findByOrganizationIdOrderByCreatedAtDesc(orgId).stream()
                    .filter(b -> hasProjectReadAccess(b.getProjectId()))
                    .toList();
        }
        return bundles.stream().map(this::toTileBundleDto).toList();
    }

    @AuditRequired(action = "FIELD_MAP_BUNDLE_REGISTERED", resourceType = "FIELD_OFFLINE_TILE_BUNDLE", logGroup = "OPERATIONS", scope = "PROJECT", category = "FIELD_OPS")
    public FieldOfflineTileBundleDto registerMapBundle(RegisterOfflineTileBundleRequest req) {
        UUID orgId = requireOrgId();
        assertFieldOpsEntitlement(orgId);
        Project project = projectRepository.findById(req.projectId())
                .filter(p -> p.getOrganization() != null && orgId.equals(p.getOrganization().getId()))
                .orElseThrow(() -> new EntityNotFoundException("Project not found in organization."));
        if (!hasProjectFieldAccess(project.getId())) {
            throw new AccessDeniedException("Not authorized to register map bundle for target project.");
        }

        String slug = project.getOrganization().getSlug();
        String key = req.pmtilesObjectKey().trim().replace("\\", "/");
        String requiredPrefix = "tenants/" + slug + "/";
        if (key.contains("..") || key.startsWith("/") || !key.startsWith(requiredPrefix)
                || !key.toLowerCase(Locale.ROOT).endsWith(".pmtiles")) {
            throw new IllegalArgumentException("pmtilesObjectKey must be a .pmtiles object inside tenant storage boundary.");
        }

        int minZoom = req.minZoom() != null ? Math.max(0, Math.min(22, req.minZoom())) : 10;
        int maxZoom = req.maxZoom() != null ? Math.max(minZoom, Math.min(22, req.maxZoom())) : 18;
        FieldOfflineTileBundle saved = tileBundleRepository.save(FieldOfflineTileBundle.builder()
                .organization(project.getOrganization())
                .projectId(project.getId())
                .name(req.name().trim())
                .pmtilesObjectKey(key)
                .bboxGeojson(req.bboxGeojson())
                .sizeBytes(req.sizeBytes() != null && req.sizeBytes() >= 0 ? req.sizeBytes() : 0L)
                .minZoom(minZoom)
                .maxZoom(maxZoom)
                .bundleVersion(StringUtils.hasText(req.bundleVersion()) ? req.bundleVersion().trim() : "1.0.0")
                .sha256Checksum(StringUtils.hasText(req.sha256Checksum()) ? req.sha256Checksum().trim() : null)
                .build());
        return toTileBundleDto(saved);
    }

    @Transactional(readOnly = true)
    public FileBinaryPayload downloadMapBundle(UUID bundleId) {
        UUID orgId = requireOrgId();
        assertFieldOpsEntitlement(orgId);
        if (fileManagerService == null) {
            throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, "Storage service unavailable.");
        }
        FieldOfflineTileBundle bundle = tileBundleRepository.findByIdAndOrganizationId(bundleId, orgId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Offline map bundle not found."));
        if (!hasProjectReadAccess(bundle.getProjectId())) {
            throw new AccessDeniedException("Not authorized to download offline map bundle for target project.");
        }
        Organization org = organizationRepository.findById(orgId)
                .orElseThrow(() -> new EntityNotFoundException("Organization not found."));
        return fileManagerService.fetchObjectBinaryForOrganization(org, bundle.getPmtilesObjectKey());
    }

    // ── 5. White-Label Workspace QR Onboarding Payload ──────────────────────

    @Transactional(readOnly = true)
    public FieldOnboardingQrDto getOnboardingQrPayload() {
        UUID orgId = requireOrgId();
        assertFieldOpsEntitlement(orgId);
        Organization org = organizationRepository.findById(orgId)
                .orElseThrow(() -> new EntityNotFoundException("Organization not found."));
        String slug = org.getSlug().trim().toLowerCase(Locale.ROOT);
        String domain = StringUtils.hasText(publicBaseDomain) ? publicBaseDomain.trim() : "kdua.net";
        String workspaceUrl = "https://" + slug + "." + domain;
        String scheme = StringUtils.hasText(mobileDeepLinkScheme) ? mobileDeepLinkScheme.trim() : "k2netfield";
        String appId = StringUtils.hasText(mobileAppId) ? mobileAppId.trim() : "net.kdua.field";
        String deepLink = scheme + "://onboard?tenant=" + URLEncoder.encode(slug, StandardCharsets.UTF_8)
                + "&host=" + URLEncoder.encode(slug + "." + domain, StandardCharsets.UTF_8);

        return new FieldOnboardingQrDto(
                slug,
                org.getName(),
                workspaceUrl,
                appId,
                scheme,
                deepLink,
                OffsetDateTime.now(ZoneOffset.UTC)
        );
    }

    // ── Internal Helpers ────────────────────────────────────────────────────

    private boolean isTeleportationAnomaly(UUID orgId, UUID userId, double lat, double lng, OffsetDateTime recordedAt) {
        Optional<FieldLiveLocation> prevOpt = liveLocationRepository
                .findFirstByOrganizationIdAndTechnicianUserIdOrderByRecordedAtDesc(orgId, userId);
        if (prevOpt.isEmpty()) return false;
        FieldLiveLocation prev = prevOpt.get();
        long elapsedSec = Math.abs(Duration.between(prev.getRecordedAt(), recordedAt).getSeconds());
        if (elapsedSec == 0 || elapsedSec > 600) return false;
        double distMeters = FieldOpsService.haversineMeters(prev.getLatitude(), prev.getLongitude(), lat, lng);
        if (distMeters < 1500.0) return false; // ignore indoor GPS jitter under 1.5 km
        double speedMps = distMeters / (double) elapsedSec;
        return speedMps > MAX_PLAUSIBLE_SPEED_MPS;
    }

    private FieldNativePolicy resolveEffectivePolicy(UUID orgId) {
        return policyRepository.findByOrganizationId(orgId)
                .orElseGet(() -> FieldNativePolicy.builder().build());
    }

    private FieldClientPolicyDto toPolicyDto(FieldNativePolicy p) {
        return new FieldClientPolicyDto(
                StringUtils.hasText(mobileAppId) ? mobileAppId.trim() : "net.kdua.field",
                StringUtils.hasText(mobileDeepLinkScheme) ? mobileDeepLinkScheme.trim() : "k2netfield",
                p.getMinAndroidVersion(),
                p.getMinIosVersion(),
                p.getMinAndroidSdk() != null ? p.getMinAndroidSdk() : 28,
                p.getMinIosMajor() != null ? p.getMinIosMajor() : 15,
                p.getRootJailbreakPolicy(),
                p.getMockGpsPolicy(),
                Boolean.TRUE.equals(p.getRequireScreenLock()),
                Boolean.TRUE.equals(p.getRequireBiometricUnlock()),
                p.getMinFreeStorageMb() != null ? p.getMinFreeStorageMb() : 250,
                p.getGpsPingIntervalSeconds() != null ? p.getGpsPingIntervalSeconds() : 60,
                p.getGpsLowBatteryIntervalSeconds() != null ? p.getGpsLowBatteryIntervalSeconds() : 180,
                p.getLiveLocationTtlHours() != null ? p.getLiveLocationTtlHours() : 24,
                pushNotificationEnabled
        );
    }

    private FieldDeviceDto toDeviceDto(FieldDeviceToken d) {
        return new FieldDeviceDto(
                d.getId(),
                d.getUserId(),
                d.getActorLabel(),
                d.getPlatform(),
                d.getDeviceFingerprint(),
                d.getDeviceName(),
                d.getOsVersion(),
                d.getAppVersion(),
                StringUtils.hasText(d.getPushToken()),
                d.getPostureStatus(),
                deserializeFlags(d.getPostureFlagsJson()),
                d.getAttestationProvider(),
                d.getLastSeenAt(),
                d.getRevokedAt(),
                d.getRevokedBy(),
                d.getRevokeReason()
        );
    }

    private FieldLiveLocationDto toLiveLocationDto(FieldLiveLocation l) {
        return new FieldLiveLocationDto(
                l.getId(),
                l.getProjectId(),
                l.getTechnicianUserId(),
                l.getTechnicianLabel(),
                l.getDeviceId(),
                l.getLatitude(),
                l.getLongitude(),
                l.getAccuracyMeters(),
                l.getHeading(),
                l.getSpeedMps(),
                l.getBatteryPct(),
                l.getDutyStatus(),
                Boolean.TRUE.equals(l.getMockLocationDetected()),
                l.getRecordedAt(),
                l.getExpiresAt()
        );
    }

    private FieldOfflineTileBundleDto toTileBundleDto(FieldOfflineTileBundle b) {
        return new FieldOfflineTileBundleDto(
                b.getId(),
                b.getProjectId(),
                b.getName(),
                b.getPmtilesObjectKey(),
                b.getBboxGeojson(),
                b.getSizeBytes() != null ? b.getSizeBytes() : 0L,
                b.getMinZoom() != null ? b.getMinZoom() : 10,
                b.getMaxZoom() != null ? b.getMaxZoom() : 18,
                b.getBundleVersion(),
                b.getSha256Checksum()
        );
    }

    private String serializeFlags(List<String> flags) {
        try {
            return objectMapper.writeValueAsString(flags == null ? List.of() : flags);
        } catch (Exception ex) {
            return "[]";
        }
    }

    private List<String> deserializeFlags(String json) {
        if (!StringUtils.hasText(json)) return List.of();
        try {
            return objectMapper.readValue(json, new TypeReference<>() {});
        } catch (Exception ex) {
            return List.of();
        }
    }

    private boolean isValidCoords(Double lat, Double lng) {
        return lat != null && lng != null && lat >= -90.0 && lat <= 90.0 && lng >= -180.0 && lng <= 180.0;
    }

    private UUID requireOrgId() {
        UUID orgId = OrganizationContext.getOrganizationId();
        if (orgId == null) {
            throw new AccessDeniedException("Missing organization context.");
        }
        return orgId;
    }

    private void assertFieldOpsEntitlement(UUID orgId) {
        if (packageSubscriptionService != null
                && !packageSubscriptionService.hasActiveFeature(orgId, FieldOpsService.FIELD_TECH_FEATURE_KEY)) {
            throw new ResponseStatusException(
                    HttpStatus.PAYMENT_REQUIRED,
                    "Mobile Field Technician & Offline GIS Pack (PKG_MOBILE_TECH) is required."
            );
        }
    }

    private boolean hasProjectFieldAccess(UUID projectId) {
        if (spatialSecurityEvaluator == null || spatialSecurityEvaluator.isCurrentUserPlatformAdmin()) {
            return true;
        }
        return spatialSecurityEvaluator.hasProjectPermission(projectId, "field.ops.use")
                || spatialSecurityEvaluator.hasProjectPermission(projectId, "ticket.update");
    }

    private boolean hasProjectReadAccess(UUID projectId) {
        if (spatialSecurityEvaluator == null || spatialSecurityEvaluator.isCurrentUserPlatformAdmin()) {
            return true;
        }
        return spatialSecurityEvaluator.hasProjectPermission(projectId, "field.ops.use")
                || spatialSecurityEvaluator.hasProjectPermission(projectId, "ticket.view");
    }
}
