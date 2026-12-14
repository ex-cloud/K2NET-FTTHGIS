package com.company.ftthgis.api.network;

import com.company.ftthgis.config.security.SpatialSecurityEvaluator;
import com.company.ftthgis.domain.network.dto.NetworkPoleDto;
import com.company.ftthgis.domain.network.dto.UtilityPolePermitDto;
import com.company.ftthgis.domain.network.service.NetworkPoleService;
import lombok.RequiredArgsConstructor;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

import java.util.List;
import java.util.Map;
import java.util.UUID;

@RestController
@RequestMapping("/api/v1/network/poles")
@RequiredArgsConstructor
public class NetworkPoleController {

    private final NetworkPoleService poleService;
    private final SpatialSecurityEvaluator spatialSecurityEvaluator;

    @GetMapping
    @PreAuthorize("hasAuthority('network.view')")
    public ResponseEntity<Page<NetworkPoleDto>> getAll(
            @RequestParam(required = false) UUID projectId,
            @RequestParam(required = false) String search,
            @RequestParam(required = false) String status,
            @RequestParam(required = false) String ownershipType,
            Pageable pageable) {
        if (projectId != null && !spatialSecurityEvaluator.hasProjectPermission(projectId, "network.view")) {
            throw new AccessDeniedException("Not authorized to view poles for this project");
        }
        return ResponseEntity.ok(poleService.getPoles(projectId, search, status, ownershipType, pageable));
    }

    @GetMapping("/summary")
    @PreAuthorize("@spatialSecurityEvaluator.hasProjectPermission(#projectId, 'network.view')")
    public ResponseEntity<Map<String, Object>> getSummary(@RequestParam UUID projectId) {
        return ResponseEntity.ok(poleService.getPoleSummary(projectId));
    }

    @PostMapping
    @PreAuthorize("@spatialSecurityEvaluator.hasProjectPermission(#dto.projectId, 'network.osp.manage') or @spatialSecurityEvaluator.hasProjectPermission(#dto.projectId, 'network.manage')")
    public ResponseEntity<NetworkPoleDto> create(@RequestBody NetworkPoleDto dto) {
        if (dto == null || dto.getProjectId() == null) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Project ID is required");
        }
        return ResponseEntity.status(HttpStatus.CREATED).body(poleService.createPole(dto));
    }

    @PutMapping("/{id}")
    @PreAuthorize("@spatialSecurityEvaluator.canAccessPole(#id, 'network.osp.manage') or @spatialSecurityEvaluator.canAccessPole(#id, 'network.manage')")
    public ResponseEntity<NetworkPoleDto> update(@PathVariable UUID id, @RequestBody NetworkPoleDto dto) {
        return ResponseEntity.ok(poleService.updatePole(id, dto));
    }

    @DeleteMapping("/{id}")
    @PreAuthorize("@spatialSecurityEvaluator.canAccessPole(#id, 'network.osp.manage') or @spatialSecurityEvaluator.canAccessPole(#id, 'network.manage')")
    public ResponseEntity<Void> delete(@PathVariable UUID id) {
        poleService.deletePole(id);
        return ResponseEntity.noContent().build();
    }

    @GetMapping("/permits")
    @PreAuthorize("@spatialSecurityEvaluator.hasProjectPermission(#projectId, 'network.view') and (@tenantSecurity.hasEffectiveFeature('feature.compliance.pole_permits') or @spatialSecurityEvaluator.isCurrentUserPlatformAdmin())")
    public ResponseEntity<List<UtilityPolePermitDto>> listPermits(
            @RequestParam UUID projectId,
            @RequestParam(required = false) UUID poleId) {
        return ResponseEntity.ok(poleService.getPermits(projectId, poleId));
    }

    @PostMapping("/permits")
    @PreAuthorize("(@spatialSecurityEvaluator.hasProjectPermission(#dto.projectId, 'network.osp.manage') or @spatialSecurityEvaluator.hasProjectPermission(#dto.projectId, 'network.manage')) and (@tenantSecurity.hasEffectiveFeature('feature.compliance.pole_permits') or @spatialSecurityEvaluator.isCurrentUserPlatformAdmin())")
    public ResponseEntity<UtilityPolePermitDto> createPermit(@RequestBody UtilityPolePermitDto dto) {
        if (dto == null || dto.getProjectId() == null) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Project ID is required");
        }
        return ResponseEntity.status(HttpStatus.CREATED).body(poleService.createPermit(dto));
    }

    @PutMapping("/permits/{permitId}")
    @PreAuthorize("(@spatialSecurityEvaluator.canAccessPermit(#permitId, 'network.osp.manage') or @spatialSecurityEvaluator.canAccessPermit(#permitId, 'network.manage')) and (@tenantSecurity.hasEffectiveFeature('feature.compliance.pole_permits') or @spatialSecurityEvaluator.isCurrentUserPlatformAdmin())")
    public ResponseEntity<UtilityPolePermitDto> updatePermit(
            @PathVariable UUID permitId, @RequestBody UtilityPolePermitDto dto) {
        return ResponseEntity.ok(poleService.updatePermit(permitId, dto));
    }

    @DeleteMapping("/permits/{permitId}")
    @PreAuthorize("(@spatialSecurityEvaluator.canAccessPermit(#permitId, 'network.osp.manage') or @spatialSecurityEvaluator.canAccessPermit(#permitId, 'network.manage')) and (@tenantSecurity.hasEffectiveFeature('feature.compliance.pole_permits') or @spatialSecurityEvaluator.isCurrentUserPlatformAdmin())")
    public ResponseEntity<Void> deletePermit(@PathVariable UUID permitId) {
        poleService.deletePermit(permitId);
        return ResponseEntity.noContent().build();
    }
}
