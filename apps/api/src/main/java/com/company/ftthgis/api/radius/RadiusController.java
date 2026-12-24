package com.company.ftthgis.api.radius;

import com.company.ftthgis.config.security.RequireSudoMode;
import com.company.ftthgis.domain.radius.dto.RadiusCoaLogDto;
import com.company.ftthgis.domain.radius.dto.RadiusNasDeviceDto;
import com.company.ftthgis.domain.radius.dto.RadiusSessionDto;
import com.company.ftthgis.domain.radius.service.RadiusService;
import lombok.RequiredArgsConstructor;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.web.PageableDefault;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.*;

import java.util.List;
import java.util.Map;
import java.util.UUID;

@RestController
@RequestMapping("/api/v1/radius")
@RequiredArgsConstructor
public class RadiusController {

    private final RadiusService radiusService;

    @org.springframework.beans.factory.annotation.Autowired(required = false)
    private com.company.ftthgis.config.security.SpatialSecurityEvaluator spatialSecurityEvaluator;

    private void assertProjectAccess(UUID projectId, String... permissions) {
        if (projectId == null || spatialSecurityEvaluator == null) return;
        for (String perm : permissions) {
            if (spatialSecurityEvaluator.hasProjectPermission(projectId, perm)) return;
        }
        throw new org.springframework.security.access.AccessDeniedException("Not authorized to access RADIUS data for target project");
    }

    @GetMapping("/summary")
    @PreAuthorize("hasAuthority('radius.view') or hasAuthority('network.view')")
    public ResponseEntity<Map<String, Object>> getSummary(
            @RequestParam(required = false) UUID projectId) {
        assertProjectAccess(projectId, "radius.view", "network.view");
        return ResponseEntity.ok(radiusService.getRadiusSummary(projectId));
    }

    @GetMapping("/nas")
    @PreAuthorize("hasAuthority('radius.view') or hasAuthority('network.view')")
    public ResponseEntity<List<RadiusNasDeviceDto>> listNas(
            @RequestParam(required = false) UUID projectId) {
        assertProjectAccess(projectId, "radius.view", "network.view");
        return ResponseEntity.ok(radiusService.listNasDevices(projectId));
    }

    @PostMapping("/nas")
    @PreAuthorize("hasAuthority('radius.manage') or hasAuthority('network.manage')")
    @RequireSudoMode
    public ResponseEntity<RadiusNasDeviceDto> createNas(@RequestBody RadiusNasDeviceDto request) {
        assertProjectAccess(request != null ? request.getProjectId() : null, "radius.manage", "network.manage");
        return ResponseEntity.status(HttpStatus.CREATED).body(radiusService.createNasDevice(request));
    }

    @PutMapping("/nas/{id}")
    @PreAuthorize("hasAuthority('radius.manage') or hasAuthority('network.manage')")
    @RequireSudoMode
    public ResponseEntity<RadiusNasDeviceDto> updateNas(
            @PathVariable UUID id,
            @RequestBody RadiusNasDeviceDto request) {
        return ResponseEntity.ok(radiusService.updateNasDevice(id, request));
    }

    @DeleteMapping("/nas/{id}")
    @PreAuthorize("hasAuthority('radius.manage') or hasAuthority('network.manage')")
    @RequireSudoMode
    public ResponseEntity<Void> deleteNas(@PathVariable UUID id) {
        radiusService.deleteNasDevice(id);
        return ResponseEntity.noContent().build();
    }

    @GetMapping("/nas/{id}/mikrotik-script")
    @PreAuthorize("hasAuthority('radius.manage') or hasAuthority('network.manage')")
    @RequireSudoMode
    public ResponseEntity<Map<String, Object>> getMikrotikScript(@PathVariable UUID id) {
        return ResponseEntity.ok(radiusService.buildMikrotikSetupScript(id));
    }

    @GetMapping("/sessions")
    @PreAuthorize("hasAuthority('radius.view') or hasAuthority('network.view')")
    public ResponseEntity<List<RadiusSessionDto>> listSessions(
            @RequestParam(required = false) UUID projectId,
            @RequestParam(defaultValue = "false") boolean activeOnly,
            @RequestParam(required = false) String search) {
        assertProjectAccess(projectId, "radius.view", "network.view");
        return ResponseEntity.ok(radiusService.listSessions(projectId, activeOnly, search));
    }

    @GetMapping("/coa-logs")
    @PreAuthorize("hasAuthority('radius.view') or hasAuthority('network.view')")
    public ResponseEntity<Page<RadiusCoaLogDto>> listCoaLogs(
            @RequestParam(required = false) UUID projectId,
            @PageableDefault(size = 30) Pageable pageable) {
        assertProjectAccess(projectId, "radius.view", "network.view");
        return ResponseEntity.ok(radiusService.listCoaLogs(projectId, pageable));
    }

    @PostMapping("/coa/disconnect")
    @PreAuthorize("hasAuthority('radius.coa.execute') or hasAuthority('radius.manage')")
    public ResponseEntity<RadiusCoaLogDto> executeCoaDisconnect(@RequestBody Map<String, Object> body) {
        UUID nasId = body.get("nasId") != null ? UUID.fromString(String.valueOf(body.get("nasId"))) : null;
        String username = body.get("username") != null ? String.valueOf(body.get("username")) : null;
        String sessionId = body.get("acctSessionId") != null ? String.valueOf(body.get("acctSessionId")) : null;
        String framedIp = body.get("framedIp") != null ? String.valueOf(body.get("framedIp")) : null;
        String actionType = body.get("actionType") != null ? String.valueOf(body.get("actionType")) : "DISCONNECT";
        return ResponseEntity.ok(radiusService.executeManualCoaDisconnect(nasId, username, sessionId, framedIp, actionType));
    }

    @PostMapping("/sync-all")
    @PreAuthorize("hasAuthority('radius.manage') or hasAuthority('network.manage')")
    public ResponseEntity<Map<String, Object>> syncAllAccounts() {
        return ResponseEntity.ok(radiusService.syncAllOrgSubscriptionsToRadius());
    }
}
