package com.company.ftthgis.domain.field.dto;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;

import java.time.OffsetDateTime;
import java.util.List;
import java.util.UUID;

public final class FieldNativeDtos {

    private FieldNativeDtos() {}

    public record FieldClientPolicyDto(
            String appId,
            String deepLinkScheme,
            String minAndroidVersion,
            String minIosVersion,
            int minAndroidSdk,
            int minIosMajor,
            String rootJailbreakPolicy,
            String mockGpsPolicy,
            boolean requireScreenLock,
            boolean requireBiometricUnlock,
            int minFreeStorageMb,
            int gpsPingIntervalSeconds,
            int gpsLowBatteryIntervalSeconds,
            int liveLocationTtlHours,
            boolean pushNotificationEnabled
    ) {}

    public record UpdateFieldNativePolicyRequest(
            String minAndroidVersion,
            String minIosVersion,
            Integer minAndroidSdk,
            Integer minIosMajor,
            String rootJailbreakPolicy,
            String mockGpsPolicy,
            Boolean requireScreenLock,
            Boolean requireBiometricUnlock,
            Integer minFreeStorageMb,
            Integer gpsPingIntervalSeconds,
            Integer gpsLowBatteryIntervalSeconds,
            Integer liveLocationTtlHours
    ) {}

    public record RegisterFieldDeviceRequest(
            @NotBlank @Size(max = 16) String platform,
            @NotBlank @Size(max = 128) String deviceFingerprint,
            @NotBlank @Size(max = 160) String deviceName,
            @Size(max = 64) String osVersion,
            Integer osApiLevelOrMajor,
            @Size(max = 32) String appVersion,
            @Size(max = 512) String pushToken,
            Boolean screenLockEnabled,
            Boolean biometricAvailable,
            Boolean rootedOrJailbroken,
            Boolean emulatorDetected,
            Boolean mockLocationAppDetected,
            Integer freeStorageMb,
            @Size(max = 32) String attestationProvider
    ) {}

    public record FieldDeviceDto(
            UUID id,
            UUID userId,
            String actorLabel,
            String platform,
            String deviceFingerprint,
            String deviceName,
            String osVersion,
            String appVersion,
            boolean hasPushToken,
            String postureStatus,
            List<String> postureFlags,
            String attestationProvider,
            OffsetDateTime lastSeenAt,
            OffsetDateTime revokedAt,
            String revokedBy,
            String revokeReason
    ) {}

    public record RevokeFieldDeviceRequest(
            @Size(max = 255) String reason
    ) {}

    public record FieldLiveLocationPingRequest(
            @NotNull UUID projectId,
            UUID deviceId,
            @NotNull Double latitude,
            @NotNull Double longitude,
            Double accuracyMeters,
            Double heading,
            Double speedMps,
            Integer batteryPct,
            String dutyStatus,
            Boolean mockLocationDetected,
            OffsetDateTime recordedAt
    ) {}

    public record FieldLiveLocationDto(
            UUID id,
            UUID projectId,
            UUID technicianUserId,
            String technicianLabel,
            UUID deviceId,
            double latitude,
            double longitude,
            Double accuracyMeters,
            Double heading,
            Double speedMps,
            Integer batteryPct,
            String dutyStatus,
            boolean mockLocationDetected,
            OffsetDateTime recordedAt,
            OffsetDateTime expiresAt
    ) {}

    public record RegisterOfflineTileBundleRequest(
            @NotNull UUID projectId,
            @NotBlank @Size(max = 160) String name,
            @NotBlank @Size(max = 512) String pmtilesObjectKey,
            String bboxGeojson,
            Long sizeBytes,
            Integer minZoom,
            Integer maxZoom,
            @Size(max = 32) String bundleVersion,
            @Size(max = 64) String sha256Checksum
    ) {}

    public record FieldOfflineTileBundleDto(
            UUID id,
            UUID projectId,
            String name,
            String pmtilesObjectKey,
            String bboxGeojson,
            long sizeBytes,
            int minZoom,
            int maxZoom,
            String bundleVersion,
            String sha256Checksum
    ) {}

    public record FieldOnboardingQrDto(
            String tenantSlug,
            String tenantName,
            String workspaceUrl,
            String appId,
            String deepLinkScheme,
            String deepLinkOnboardingUri,
            OffsetDateTime issuedAt
    ) {}

    public record FieldPushTestResultDto(
            UUID deviceId,
            String platform,
            String mode,
            String status,
            String provider,
            int deliveredCount,
            int failedCount,
            int invalidTokensCleaned,
            String message
    ) {}

    public record FieldAppVersionCheckDto(
            String appId,
            String platform,
            String currentVersion,
            String currentPatch,
            String minRequiredVersion,
            String latestVersion,
            String latestPatch,
            String releaseChannel,
            String releaseNotes,
            String updateStatus, // UP_TO_DATE | PATCH_AVAILABLE | BINARY_UPDATE_AVAILABLE | FORCE_UPDATE_REQUIRED
            boolean forceUpdate,
            String storeOrApkUrl,
            String patchBundleUrl,
            String patchBundleSha256,
            OffsetDateTime checkedAt
    ) {}
}
