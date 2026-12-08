package com.company.ftthgis.api.network;

import com.company.ftthgis.domain.network.dto.CoreDeviceDto;
import com.company.ftthgis.domain.network.service.CoreDeviceService;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.*;

import java.util.List;
import java.util.UUID;

/**
 * REST Controller for Project Core Devices (Core Routers & Servers).
 * Persisted cleanly via Asset + AssetCategory (zero schema migration) with full PBAC protection.
 */
@RestController
@RequestMapping("/api/v1/network")
@RequiredArgsConstructor
public class CoreDeviceController {

    private final CoreDeviceService coreDeviceService;

    @GetMapping("/routers")
    @PreAuthorize("hasAuthority('network.view')")
    public ResponseEntity<List<CoreDeviceDto>> listRouters(
            @RequestParam(required = false) UUID projectId,
            @RequestParam(required = false) String search,
            @RequestParam(required = false) String status) {
        return ResponseEntity.ok(
                coreDeviceService.listDevices(CoreDeviceService.CATEGORY_ROUTER, projectId, search, status)
        );
    }

    @PostMapping("/routers")
    @PreAuthorize("@spatialSecurityEvaluator.hasProjectPermission(#dto.projectId, 'network.manage')")
    public ResponseEntity<CoreDeviceDto> createRouter(@RequestBody CoreDeviceDto dto) {
        return ResponseEntity.status(HttpStatus.CREATED)
                .body(coreDeviceService.createDevice(CoreDeviceService.CATEGORY_ROUTER, dto));
    }

    @DeleteMapping("/routers/{id}")
    @PreAuthorize("hasAuthority('network.manage')")
    public ResponseEntity<Void> deleteRouter(@PathVariable UUID id) {
        coreDeviceService.deleteDevice(CoreDeviceService.CATEGORY_ROUTER, id);
        return ResponseEntity.noContent().build();
    }

    @GetMapping("/servers")
    @PreAuthorize("hasAuthority('network.view')")
    public ResponseEntity<List<CoreDeviceDto>> listServers(
            @RequestParam(required = false) UUID projectId,
            @RequestParam(required = false) String search,
            @RequestParam(required = false) String status) {
        return ResponseEntity.ok(
                coreDeviceService.listDevices(CoreDeviceService.CATEGORY_SERVER, projectId, search, status)
        );
    }

    @PostMapping("/servers")
    @PreAuthorize("@spatialSecurityEvaluator.hasProjectPermission(#dto.projectId, 'network.manage')")
    public ResponseEntity<CoreDeviceDto> createServer(@RequestBody CoreDeviceDto dto) {
        return ResponseEntity.status(HttpStatus.CREATED)
                .body(coreDeviceService.createDevice(CoreDeviceService.CATEGORY_SERVER, dto));
    }

    @DeleteMapping("/servers/{id}")
    @PreAuthorize("hasAuthority('network.manage')")
    public ResponseEntity<Void> deleteServer(@PathVariable UUID id) {
        coreDeviceService.deleteDevice(CoreDeviceService.CATEGORY_SERVER, id);
        return ResponseEntity.noContent().build();
    }
}
