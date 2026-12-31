package com.company.ftthgis.api.field;

import com.company.ftthgis.domain.field.dto.FieldNativeDtos.*;
import com.company.ftthgis.domain.field.service.FieldNativeService;
import com.company.ftthgis.domain.storage.dto.TenantFileManagerDtos.FileBinaryPayload;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.http.CacheControl;
import org.springframework.http.ContentDisposition;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.*;

import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.UUID;

@RestController
@RequestMapping("/api/v1/field")
@RequiredArgsConstructor
public class FieldNativeController {

    private final FieldNativeService fieldNativeService;

    @GetMapping("/native/client-policy")
    @PreAuthorize("@tenantSecurity.hasEffectivePermission('field.ops.use') or @tenantSecurity.hasEffectivePermission('security.policy.view')")
    public ResponseEntity<FieldClientPolicyDto> getClientPolicy() {
        return ResponseEntity.ok()
                .cacheControl(CacheControl.noStore())
                .body(fieldNativeService.getClientPolicy());
    }

    @GetMapping("/native/version-check")
    @PreAuthorize("@tenantSecurity.hasEffectivePermission('field.ops.use') or @tenantSecurity.hasEffectivePermission('security.policy.view')")
    public ResponseEntity<FieldAppVersionCheckDto> checkAppVersion(
            @RequestParam(defaultValue = "ANDROID") String platform,
            @RequestParam(defaultValue = "1.0.0") String currentVersion,
            @RequestParam(required = false) String currentPatch) {
        return ResponseEntity.ok()
                .cacheControl(CacheControl.noStore())
                .body(fieldNativeService.checkAppVersion(platform, currentVersion, currentPatch));
    }

    @PutMapping("/native/client-policy")
    @PreAuthorize("@tenantSecurity.hasEffectivePermission('security.policy.manage')")
    public ResponseEntity<FieldClientPolicyDto> updateClientPolicy(
            @Valid @RequestBody UpdateFieldNativePolicyRequest request) {
        return ResponseEntity.ok(fieldNativeService.updateClientPolicy(request));
    }

    @PostMapping("/devices/register")
    @PreAuthorize("@tenantSecurity.hasEffectivePermission('field.ops.use')")
    public ResponseEntity<FieldDeviceDto> registerDevice(
            @AuthenticationPrincipal Jwt jwt,
            @Valid @RequestBody RegisterFieldDeviceRequest request) {
        return ResponseEntity.ok(fieldNativeService.registerDevice(request, resolveActorUuid(jwt), resolveActorLabel(jwt)));
    }

    @GetMapping("/devices")
    @PreAuthorize("@tenantSecurity.hasEffectivePermission('security.policy.view') or @tenantSecurity.hasEffectivePermission('team.view') or @tenantSecurity.hasEffectivePermission('ticket.view')")
    public ResponseEntity<List<FieldDeviceDto>> listDevices() {
        return ResponseEntity.ok(fieldNativeService.listDevices());
    }

    @DeleteMapping("/devices/{deviceId}")
    @PreAuthorize("@tenantSecurity.hasEffectivePermission('security.policy.manage') or @tenantSecurity.hasEffectivePermission('team.manage')")
    public ResponseEntity<FieldDeviceDto> revokeDevice(
            @AuthenticationPrincipal Jwt jwt,
            @PathVariable UUID deviceId,
            @RequestBody(required = false) RevokeFieldDeviceRequest request) {
        String reason = request != null ? request.reason() : null;
        return ResponseEntity.ok(fieldNativeService.revokeDevice(deviceId, resolveActorLabel(jwt), reason));
    }

    @PostMapping("/devices/{deviceId}/test-push")
    @PreAuthorize("@tenantSecurity.hasEffectivePermission('security.policy.manage') or @tenantSecurity.hasEffectivePermission('team.manage')")
    public ResponseEntity<FieldPushTestResultDto> testPushDevice(@PathVariable UUID deviceId) {
        return ResponseEntity.ok(fieldNativeService.testPushDevice(deviceId));
    }

    @PostMapping("/locations/ping")
    @PreAuthorize("@tenantSecurity.hasEffectivePermission('field.ops.use')")
    public ResponseEntity<FieldLiveLocationDto> pingLiveLocation(
            @AuthenticationPrincipal Jwt jwt,
            @Valid @RequestBody FieldLiveLocationPingRequest request) {
        return ResponseEntity.ok(fieldNativeService.pingLiveLocation(request, resolveActorUuid(jwt), resolveActorLabel(jwt)));
    }

    @GetMapping("/locations/live")
    @PreAuthorize("@tenantSecurity.hasEffectivePermission('ticket.view') or @tenantSecurity.hasEffectivePermission('field.ops.use')")
    public ResponseEntity<List<FieldLiveLocationDto>> listLiveLocations(
            @RequestParam(required = false) UUID projectId) {
        return ResponseEntity.ok(fieldNativeService.listLiveLocations(projectId));
    }

    @GetMapping("/map-bundles")
    @PreAuthorize("@tenantSecurity.hasEffectivePermission('field.ops.use') or @tenantSecurity.hasEffectivePermission('network.view')")
    public ResponseEntity<List<FieldOfflineTileBundleDto>> listMapBundles(
            @RequestParam(required = false) UUID projectId) {
        return ResponseEntity.ok(fieldNativeService.listMapBundles(projectId));
    }

    @PostMapping("/map-bundles")
    @PreAuthorize("@tenantSecurity.hasEffectivePermission('network.manage')")
    public ResponseEntity<FieldOfflineTileBundleDto> registerMapBundle(
            @Valid @RequestBody RegisterOfflineTileBundleRequest request) {
        return ResponseEntity.status(HttpStatus.CREATED).body(fieldNativeService.registerMapBundle(request));
    }

    @GetMapping("/map-bundles/{bundleId}/download")
    @PreAuthorize("@tenantSecurity.hasEffectivePermission('field.ops.use') or @tenantSecurity.hasEffectivePermission('network.view')")
    public ResponseEntity<byte[]> downloadMapBundle(@PathVariable UUID bundleId) {
        FileBinaryPayload payload = fieldNativeService.downloadMapBundle(bundleId);
        HttpHeaders headers = new HttpHeaders();
        headers.setContentType(MediaType.APPLICATION_OCTET_STREAM);
        headers.setContentDisposition(ContentDisposition.attachment().filename(payload.fileName()).build());
        headers.set("X-Content-Type-Options", "nosniff");
        return ResponseEntity.ok()
                .cacheControl(CacheControl.noStore())
                .headers(headers)
                .body(payload.bytes());
    }

    @GetMapping("/onboarding/qr-payload")
    @PreAuthorize("@tenantSecurity.hasEffectivePermission('field.ops.use') or @tenantSecurity.hasEffectivePermission('team.view')")
    public ResponseEntity<FieldOnboardingQrDto> getOnboardingQrPayload() {
        return ResponseEntity.ok()
                .cacheControl(CacheControl.noStore())
                .body(fieldNativeService.getOnboardingQrPayload());
    }

    private UUID resolveActorUuid(Jwt jwt) {
        if (jwt != null && jwt.getSubject() != null && !jwt.getSubject().isBlank()) {
            try {
                return UUID.fromString(jwt.getSubject());
            } catch (IllegalArgumentException ignored) {
                return UUID.nameUUIDFromBytes(jwt.getSubject().getBytes(StandardCharsets.UTF_8));
            }
        }
        return UUID.nameUUIDFromBytes("field-technician".getBytes(StandardCharsets.UTF_8));
    }

    private String resolveActorLabel(Jwt jwt) {
        if (jwt == null) return "field-technician";
        String email = jwt.getClaimAsString("email");
        if (email != null && !email.isBlank()) return email;
        String username = jwt.getClaimAsString("preferred_username");
        if (username != null && !username.isBlank()) return username;
        return jwt.getSubject() != null ? jwt.getSubject() : "field-technician";
    }
}
