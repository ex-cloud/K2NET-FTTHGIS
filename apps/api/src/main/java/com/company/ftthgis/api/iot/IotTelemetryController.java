package com.company.ftthgis.api.iot;

import com.company.ftthgis.domain.iot.dto.IotTelemetryDeviceDto;
import com.company.ftthgis.domain.iot.dto.IotTelemetryReadingDto;
import com.company.ftthgis.domain.iot.service.IotTelemetryService;
import lombok.RequiredArgsConstructor;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.web.PageableDefault;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.*;

import java.util.Map;
import java.util.UUID;

@RestController
@RequestMapping("/api/v1/iot")
@RequiredArgsConstructor
public class IotTelemetryController {

    private final IotTelemetryService iotService;

    @org.springframework.beans.factory.annotation.Autowired(required = false)
    private com.company.ftthgis.config.security.SpatialSecurityEvaluator spatialSecurityEvaluator;

    private void assertProjectAccess(UUID projectId, String... permissions) {
        if (projectId == null || spatialSecurityEvaluator == null) return;
        for (String perm : permissions) {
            if (spatialSecurityEvaluator.hasProjectPermission(projectId, perm)) return;
        }
        throw new org.springframework.security.access.AccessDeniedException("Not authorized to access IoT telemetry for target project");
    }

    @GetMapping("/summary")
    @PreAuthorize("@tenantSecurity.hasEffectivePermission('iot.view') or @tenantSecurity.hasEffectivePermission('network.view')")
    public ResponseEntity<Map<String, Object>> getSummary(@RequestParam UUID projectId) {
        assertProjectAccess(projectId, "iot.view", "network.view");
        return ResponseEntity.ok(iotService.getProjectSummary(projectId));
    }

    @GetMapping("/devices")
    @PreAuthorize("@tenantSecurity.hasEffectivePermission('iot.view') or @tenantSecurity.hasEffectivePermission('network.view')")
    public ResponseEntity<Page<IotTelemetryDeviceDto>> listDevices(
            @RequestParam UUID projectId,
            @RequestParam(required = false) String assetType,
            @RequestParam(required = false) String status,
            @PageableDefault(size = 50) Pageable pageable) {
        assertProjectAccess(projectId, "iot.view", "network.view");
        return ResponseEntity.ok(iotService.listDevices(projectId, assetType, status, pageable));
    }

    @PostMapping("/devices")
    @PreAuthorize("@tenantSecurity.hasEffectivePermission('iot.manage') or @tenantSecurity.hasEffectivePermission('network.manage')")
    public ResponseEntity<IotTelemetryDeviceDto> registerDevice(@RequestBody IotTelemetryDeviceDto dto) {
        assertProjectAccess(dto != null ? dto.getProjectId() : null, "iot.manage", "network.manage");
        return ResponseEntity.status(HttpStatus.CREATED).body(iotService.registerDevice(dto));
    }

    @PutMapping("/devices/{id}")
    @PreAuthorize("@tenantSecurity.hasEffectivePermission('iot.manage') or @tenantSecurity.hasEffectivePermission('network.manage')")
    public ResponseEntity<IotTelemetryDeviceDto> updateDevice(@PathVariable UUID id, @RequestBody IotTelemetryDeviceDto dto) {
        return ResponseEntity.ok(iotService.updateDevice(id, dto));
    }

    @PostMapping("/devices/{id}/rotate-token")
    @PreAuthorize("@tenantSecurity.hasEffectivePermission('iot.manage') or @tenantSecurity.hasEffectivePermission('network.manage')")
    public ResponseEntity<IotTelemetryDeviceDto> rotateToken(@PathVariable UUID id) {
        return ResponseEntity.ok(iotService.rotateDeviceToken(id));
    }

    @PostMapping("/devices/{id}/poll")
    @PreAuthorize("@tenantSecurity.hasEffectivePermission('iot.manage') or @tenantSecurity.hasEffectivePermission('network.manage')")
    public ResponseEntity<IotTelemetryDeviceDto> pollDevice(@PathVariable UUID id) {
        return ResponseEntity.ok(iotService.pollDeviceSnmp(id));
    }

    @PostMapping("/devices/{id}/readings")
    @PreAuthorize("@tenantSecurity.hasEffectivePermission('iot.manage') or @tenantSecurity.hasEffectivePermission('network.manage')")
    public ResponseEntity<IotTelemetryDeviceDto> recordReading(
            @PathVariable UUID id,
            @RequestBody IotTelemetryReadingDto payload) {
        return ResponseEntity.status(HttpStatus.CREATED).body(iotService.recordManualReading(id, payload));
    }

    @DeleteMapping("/devices/{id}")
    @PreAuthorize("@tenantSecurity.hasEffectivePermission('iot.manage') or @tenantSecurity.hasEffectivePermission('network.manage')")
    public ResponseEntity<Void> deleteDevice(@PathVariable UUID id) {
        iotService.deleteDevice(id);
        return ResponseEntity.noContent().build();
    }

    @GetMapping("/readings")
    @PreAuthorize("@tenantSecurity.hasEffectivePermission('iot.view') or @tenantSecurity.hasEffectivePermission('network.view')")
    public ResponseEntity<Page<IotTelemetryReadingDto>> listReadings(
            @RequestParam UUID projectId,
            @RequestParam(required = false) UUID deviceId,
            @PageableDefault(size = 50) Pageable pageable) {
        assertProjectAccess(projectId, "iot.view", "network.view");
        return ResponseEntity.ok(iotService.listReadings(projectId, deviceId, pageable));
    }
}
