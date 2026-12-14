package com.company.ftthgis.api.network;

import com.company.ftthgis.config.security.SpatialSecurityEvaluator;
import com.company.ftthgis.domain.network.dto.JointClosureDto;
import com.company.ftthgis.domain.network.service.JointClosureService;
import lombok.RequiredArgsConstructor;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

import java.util.UUID;

@RestController
@RequestMapping("/api/v1/network/closures")
@RequiredArgsConstructor
public class JointClosureController {

    private final JointClosureService closureService;
    private final SpatialSecurityEvaluator spatialSecurityEvaluator;

    @GetMapping
    @PreAuthorize("hasAuthority('network.view')")
    public ResponseEntity<Page<JointClosureDto>> getAll(
            @RequestParam(required = false) UUID projectId,
            @RequestParam(required = false) String search,
            @RequestParam(required = false) String status,
            @RequestParam(required = false) String closureType,
            Pageable pageable) {
        if (projectId != null && !spatialSecurityEvaluator.hasProjectPermission(projectId, "network.view")) {
            throw new AccessDeniedException("Not authorized to view joint closures for this project");
        }
        return ResponseEntity.ok(closureService.getClosures(projectId, search, status, closureType, pageable));
    }

    @PostMapping
    @PreAuthorize("@spatialSecurityEvaluator.hasProjectPermission(#dto.projectId, 'network.osp.manage') or @spatialSecurityEvaluator.hasProjectPermission(#dto.projectId, 'network.manage')")
    public ResponseEntity<JointClosureDto> create(@RequestBody JointClosureDto dto) {
        if (dto == null || dto.getProjectId() == null) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Project ID is required");
        }
        return ResponseEntity.status(HttpStatus.CREATED).body(closureService.createClosure(dto));
    }

    @PutMapping("/{id}")
    @PreAuthorize("@spatialSecurityEvaluator.canAccessClosure(#id, 'network.osp.manage') or @spatialSecurityEvaluator.canAccessClosure(#id, 'network.manage')")
    public ResponseEntity<JointClosureDto> update(@PathVariable UUID id, @RequestBody JointClosureDto dto) {
        return ResponseEntity.ok(closureService.updateClosure(id, dto));
    }

    @DeleteMapping("/{id}")
    @PreAuthorize("@spatialSecurityEvaluator.canAccessClosure(#id, 'network.osp.manage') or @spatialSecurityEvaluator.canAccessClosure(#id, 'network.manage')")
    public ResponseEntity<Void> delete(@PathVariable UUID id) {
        closureService.deleteClosure(id);
        return ResponseEntity.noContent().build();
    }
}
