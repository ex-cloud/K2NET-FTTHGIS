package com.company.ftthgis.api.network;

import com.company.ftthgis.config.security.RequireSudoMode;
import com.company.ftthgis.domain.cad.dto.CadCommitRequestDto;
import com.company.ftthgis.domain.cad.dto.CadDesignWorkspaceDto;
import com.company.ftthgis.domain.cad.dto.CadSpatialAutomationDto;
import com.company.ftthgis.domain.cad.dto.CadValidationDto;
import com.company.ftthgis.domain.cad.dto.CadZoneDto;
import com.company.ftthgis.domain.cad.service.CadSpatialAutomationService;
import com.company.ftthgis.domain.cad.service.CadWorkspaceService;
import com.company.ftthgis.domain.cad.service.CadWorkspaceValidatorService;
import com.company.ftthgis.domain.cad.service.CadZoneService;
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
@RequestMapping("/api/v1/network/cad")
@RequiredArgsConstructor
public class CadWorkspaceController {

    private final CadWorkspaceService cadWorkspaceService;
    private final CadSpatialAutomationService cadSpatialAutomationService;
    private final CadWorkspaceValidatorService cadWorkspaceValidatorService;
    private final CadZoneService cadZoneService;

    @org.springframework.beans.factory.annotation.Autowired(required = false)
    private com.company.ftthgis.config.security.SpatialSecurityEvaluator spatialSecurityEvaluator;

    private void assertProjectAccess(UUID projectId, String permission) {
        if (projectId == null || spatialSecurityEvaluator == null) return;
        if (!spatialSecurityEvaluator.hasProjectPermission(projectId, permission)) {
            throw new org.springframework.security.access.AccessDeniedException("Not authorized to access CAD resources for target project");
        }
    }

    @GetMapping("/sudo-policy")
    @PreAuthorize("@tenantSecurity.hasEffectivePermission('network.manage')")
    public ResponseEntity<Map<String, Boolean>> getCadSudoPolicy() {
        return ResponseEntity.ok(cadWorkspaceService.getCadSudoPolicy());
    }

    @GetMapping("/workspaces/summary")
    @PreAuthorize("@tenantSecurity.hasEffectivePermission('network.view')")
    public ResponseEntity<Map<String, Object>> getSummary(@RequestParam UUID projectId) {
        assertProjectAccess(projectId, "network.view");
        return ResponseEntity.ok(cadWorkspaceService.getProjectSummary(projectId));
    }

    @GetMapping("/workspaces")
    @PreAuthorize("@tenantSecurity.hasEffectivePermission('network.view')")
    public ResponseEntity<Page<CadDesignWorkspaceDto>> listWorkspaces(
            @RequestParam UUID projectId,
            @RequestParam(required = false) String status,
            @RequestParam(required = false) String designStage,
            @RequestParam(required = false) String search,
            @PageableDefault(size = 50) Pageable pageable) {
        assertProjectAccess(projectId, "network.view");
        return ResponseEntity.ok(cadWorkspaceService.listWorkspaces(projectId, status, designStage, search, pageable));
    }

    @GetMapping("/workspaces/{id}")
    @PreAuthorize("@tenantSecurity.hasEffectivePermission('network.view')")
    public ResponseEntity<CadDesignWorkspaceDto> getWorkspace(@PathVariable UUID id) {
        CadDesignWorkspaceDto ws = cadWorkspaceService.getWorkspace(id);
        assertProjectAccess(ws.getProjectId(), "network.view");
        return ResponseEntity.ok(ws);
    }

    @PostMapping("/workspaces")
    @PreAuthorize("@tenantSecurity.hasEffectivePermission('network.manage')")
    public ResponseEntity<CadDesignWorkspaceDto> createWorkspace(@RequestBody CadDesignWorkspaceDto dto) {
        assertProjectAccess(dto != null ? dto.getProjectId() : null, "network.manage");
        return ResponseEntity.status(HttpStatus.CREATED).body(cadWorkspaceService.createWorkspace(dto));
    }

    @PutMapping("/workspaces/{id}")
    @PreAuthorize("@tenantSecurity.hasEffectivePermission('network.manage')")
    public ResponseEntity<CadDesignWorkspaceDto> updateWorkspace(
            @PathVariable UUID id,
            @RequestBody CadDesignWorkspaceDto dto) {
        return ResponseEntity.ok(cadWorkspaceService.updateWorkspace(id, dto));
    }

    @PutMapping("/workspaces/{id}/locked-metadata")
    @PreAuthorize("@tenantSecurity.hasEffectivePermission('network.manage')")
    @RequireSudoMode(action = "cad.workspace.edit_locked")
    public ResponseEntity<CadDesignWorkspaceDto> updateLockedWorkspace(
            @PathVariable UUID id,
            @RequestBody CadDesignWorkspaceDto dto) {
        return ResponseEntity.ok(cadWorkspaceService.updateLockedWorkspace(id, dto));
    }

    @PostMapping("/workspaces/{id}/unlock")
    @PreAuthorize("@tenantSecurity.hasEffectivePermission('network.manage')")
    @RequireSudoMode(action = "cad.workspace.unlock")
    public ResponseEntity<CadDesignWorkspaceDto> unlockWorkspace(
            @PathVariable UUID id,
            @RequestBody Map<String, String> body) {
        return ResponseEntity.ok(cadWorkspaceService.unlockWorkspace(id, body != null ? body.get("reason") : null));
    }

    @PutMapping("/workspaces/{id}/draft")
    @PreAuthorize("@tenantSecurity.hasEffectivePermission('network.manage')")
    public ResponseEntity<CadDesignWorkspaceDto> saveDraft(
            @PathVariable UUID id,
            @RequestBody CadCommitRequestDto.CadDraftSaveRequest req) {
        return ResponseEntity.ok(cadWorkspaceService.saveDraft(id, req));
    }

    @PutMapping("/workspaces/{id}/status")
    @PreAuthorize("@tenantSecurity.hasEffectivePermission('network.manage')")
    public ResponseEntity<CadDesignWorkspaceDto> transitionStatus(
            @PathVariable UUID id,
            @RequestBody Map<String, String> body) {
        return ResponseEntity.ok(cadWorkspaceService.transitionStatus(id, body.get("status")));
    }

    @PostMapping("/workspaces/{id}/clone")
    @PreAuthorize("@tenantSecurity.hasEffectivePermission('network.manage')")
    public ResponseEntity<CadDesignWorkspaceDto> cloneWorkspace(
            @PathVariable UUID id,
            @RequestBody(required = false) CadDesignWorkspaceDto overrides) {
        return ResponseEntity.status(HttpStatus.CREATED).body(cadWorkspaceService.cloneWorkspace(id, overrides));
    }

    @PostMapping("/workspaces/{id}/commit")
    @PreAuthorize("@tenantSecurity.hasEffectivePermission('network.manage')")
    public ResponseEntity<CadCommitRequestDto.CadCommitResultDto> commitWorkspace(
            @PathVariable UUID id,
            @RequestBody CadCommitRequestDto req) {
        return ResponseEntity.ok(cadWorkspaceService.commitWorkspace(id, req));
    }

    @DeleteMapping("/workspaces/{id}")
    @PreAuthorize("@tenantSecurity.hasEffectivePermission('network.manage')")
    public ResponseEntity<Void> deleteWorkspace(@PathVariable UUID id) {
        cadWorkspaceService.deleteWorkspace(id);
        return ResponseEntity.noContent().build();
    }

    @DeleteMapping("/workspaces/{id}/force")
    @PreAuthorize("@tenantSecurity.hasEffectivePermission('network.manage')")
    @RequireSudoMode(action = "cad.workspace.delete_locked")
    public ResponseEntity<Void> forceDeleteWorkspace(@PathVariable UUID id) {
        cadWorkspaceService.forceDeleteWorkspace(id);
        return ResponseEntity.noContent().build();
    }

    @PostMapping("/snap-route")
    @PreAuthorize("@tenantSecurity.hasEffectivePermission('network.view')")
    public ResponseEntity<CadSpatialAutomationDto.SnapRouteResponse> snapRoute(
            @RequestBody CadSpatialAutomationDto.SnapRouteRequest req) {
        return ResponseEntity.ok(cadSpatialAutomationService.snapRoute(req));
    }

    @PutMapping("/geometry")
    @PreAuthorize("@tenantSecurity.hasEffectivePermission('network.manage')")
    public ResponseEntity<CadSpatialAutomationDto.RedlineGeometryResponse> updateGeometry(
            @RequestBody CadSpatialAutomationDto.RedlineGeometryRequest req) {
        return ResponseEntity.ok(cadSpatialAutomationService.updateAssetGeometry(req));
    }

    @PostMapping("/split-cable")
    @PreAuthorize("@tenantSecurity.hasEffectivePermission('network.manage')")
    public ResponseEntity<CadSpatialAutomationDto.SplitCableResponse> splitCable(
            @RequestBody CadSpatialAutomationDto.SplitCableRequest req) {
        return ResponseEntity.ok(cadSpatialAutomationService.splitCableAtClosure(req));
    }

    @GetMapping("/live-geometry")
    @PreAuthorize("@tenantSecurity.hasEffectivePermission('network.view')")
    public ResponseEntity<java.util.Map<String, Object>> getLiveAssetGeometry(
            @RequestParam UUID projectId,
            @RequestParam String assetType,
            @RequestParam UUID assetId) {
        assertProjectAccess(projectId, "network.view");
        return ResponseEntity.ok(cadSpatialAutomationService.getLiveAssetGeometry(projectId, assetType, assetId));
    }

    @PostMapping("/workspaces/{id}/validate")
    @PreAuthorize("@tenantSecurity.hasEffectivePermission('network.view')")
    public ResponseEntity<CadValidationDto> validateWorkspaceBatch(
            @PathVariable UUID id,
            @RequestBody CadCommitRequestDto req) {
        return ResponseEntity.ok(cadWorkspaceValidatorService.validateBatch(id, req));
    }

    @GetMapping("/geocode")
    @PreAuthorize("@tenantSecurity.hasEffectivePermission('network.view')")
    public ResponseEntity<CadSpatialAutomationDto.GeocodeResponse> geocodeAddress(
            @RequestParam UUID projectId,
            @RequestParam String q) {
        assertProjectAccess(projectId, "network.view");
        return ResponseEntity.ok(cadSpatialAutomationService.geocodeAddress(projectId, q));
    }

    @GetMapping("/zones")
    @PreAuthorize("@tenantSecurity.hasEffectivePermission('network.view')")
    public ResponseEntity<List<CadZoneDto>> listZones(@RequestParam UUID projectId) {
        assertProjectAccess(projectId, "network.view");
        return ResponseEntity.ok(cadZoneService.listByProject(projectId));
    }

    @PutMapping("/zones/{id}")
    @PreAuthorize("@tenantSecurity.hasEffectivePermission('network.manage')")
    public ResponseEntity<CadZoneDto> updateZone(
            @PathVariable UUID id,
            @RequestBody CadZoneDto dto) {
        return ResponseEntity.ok(cadZoneService.updateZone(id, dto));
    }

    @PostMapping("/zones/{id}/apply-boundary")
    @PreAuthorize("@tenantSecurity.hasEffectivePermission('network.manage')")
    public ResponseEntity<CadZoneDto> applyZoneAsBoundary(@PathVariable UUID id) {
        return ResponseEntity.ok(cadZoneService.applyAsProjectBoundary(id));
    }

    @DeleteMapping("/zones/{id}")
    @PreAuthorize("@tenantSecurity.hasEffectivePermission('network.manage')")
    public ResponseEntity<Void> deleteZone(@PathVariable UUID id) {
        cadZoneService.deleteZone(id);
        return ResponseEntity.noContent().build();
    }
}
