package com.company.ftthgis.api.network;

import com.company.ftthgis.config.security.SpatialSecurityEvaluator;
import com.company.ftthgis.domain.network.dto.FeasibilityCheckRequest;
import com.company.ftthgis.domain.network.dto.FeasibilityCheckResponse;
import com.company.ftthgis.domain.network.dto.HomepassDto;
import com.company.ftthgis.domain.network.service.HomepassFeasibilityService;
import lombok.RequiredArgsConstructor;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

import java.util.Map;
import java.util.UUID;

@RestController
@RequestMapping("/api/v1/network/homepasses")
@RequiredArgsConstructor
public class HomepassController {

    private final HomepassFeasibilityService homepassService;
    private final SpatialSecurityEvaluator spatialSecurityEvaluator;

    @GetMapping
    @PreAuthorize("hasAuthority('network.view')")
    public ResponseEntity<Page<HomepassDto>> getAll(
            @RequestParam(required = false) UUID projectId,
            @RequestParam(required = false) String search,
            @RequestParam(required = false) String status,
            @RequestParam(required = false) String buildingType,
            Pageable pageable) {
        if (projectId != null && !spatialSecurityEvaluator.hasProjectPermission(projectId, "network.view")) {
            throw new AccessDeniedException("Not authorized to view homepasses for this project");
        }
        return ResponseEntity.ok(homepassService.getHomepasses(projectId, search, status, buildingType, pageable));
    }

    @GetMapping("/summary")
    @PreAuthorize("@spatialSecurityEvaluator.hasProjectPermission(#projectId, 'network.view')")
    public ResponseEntity<Map<String, Object>> getSummary(@RequestParam UUID projectId) {
        return ResponseEntity.ok(homepassService.getHomepassSummary(projectId));
    }

    @PostMapping
    @PreAuthorize("@spatialSecurityEvaluator.hasProjectPermission(#dto.projectId, 'network.osp.manage') or @spatialSecurityEvaluator.hasProjectPermission(#dto.projectId, 'network.manage')")
    public ResponseEntity<HomepassDto> create(@RequestBody HomepassDto dto) {
        if (dto == null || dto.getProjectId() == null) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Project ID is required");
        }
        return ResponseEntity.status(HttpStatus.CREATED).body(homepassService.createHomepass(dto));
    }

    @PutMapping("/{id}")
    @PreAuthorize("@spatialSecurityEvaluator.canAccessHomepass(#id, 'network.osp.manage') or @spatialSecurityEvaluator.canAccessHomepass(#id, 'network.manage')")
    public ResponseEntity<HomepassDto> update(@PathVariable UUID id, @RequestBody HomepassDto dto) {
        return ResponseEntity.ok(homepassService.updateHomepass(id, dto));
    }

    @DeleteMapping("/{id}")
    @PreAuthorize("@spatialSecurityEvaluator.canAccessHomepass(#id, 'network.osp.manage') or @spatialSecurityEvaluator.canAccessHomepass(#id, 'network.manage')")
    public ResponseEntity<Void> delete(@PathVariable UUID id) {
        homepassService.deleteHomepass(id);
        return ResponseEntity.noContent().build();
    }

    @PostMapping("/feasibility")
    @PreAuthorize("@spatialSecurityEvaluator.hasProjectPermission(#req.projectId, 'sales.feasibility.check') or @spatialSecurityEvaluator.hasProjectPermission(#req.projectId, 'network.view')")
    public ResponseEntity<FeasibilityCheckResponse> checkFeasibility(@RequestBody FeasibilityCheckRequest req) {
        if (req == null || req.getProjectId() == null) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Project ID is required");
        }
        return ResponseEntity.ok(homepassService.checkProjectFeasibility(req));
    }

    @PostMapping("/{id}/dispatch-psb")
    @PreAuthorize("@spatialSecurityEvaluator.canAccessHomepass(#id, 'sales.feasibility.check') or @spatialSecurityEvaluator.canAccessHomepass(#id, 'network.osp.manage') or @spatialSecurityEvaluator.canAccessHomepass(#id, 'ticket.create')")
    public ResponseEntity<Map<String, Object>> dispatchPsb(@PathVariable UUID id) {
        Authentication auth = SecurityContextHolder.getContext().getAuthentication();
        String caller = auth != null ? auth.getName() : "sales-psb";
        return ResponseEntity.ok(homepassService.dispatchPsbWorkOrder(id, caller));
    }
}
