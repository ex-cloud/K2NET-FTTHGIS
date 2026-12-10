package com.company.ftthgis.api.network;

import com.company.ftthgis.config.security.SpatialSecurityEvaluator;
import com.company.ftthgis.domain.network.dto.NetworkPopDto;
import com.company.ftthgis.domain.network.service.NetworkPopService;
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
@RequestMapping("/api/v1/network/pops")
@RequiredArgsConstructor
public class NetworkPopController {

    private final NetworkPopService networkPopService;
    private final SpatialSecurityEvaluator spatialSecurityEvaluator;

    @GetMapping
    @PreAuthorize("hasAuthority('network.view')")
    public ResponseEntity<Page<NetworkPopDto>> getAll(
            @RequestParam(required = false) UUID projectId,
            @RequestParam(required = false) String search,
            @RequestParam(required = false) String status,
            @RequestParam(required = false) String siteType,
            Pageable pageable) {
        if (projectId != null && !spatialSecurityEvaluator.hasProjectPermission(projectId, "network.view")) {
            throw new AccessDeniedException("Not authorized to view POP sites for this project");
        }
        return ResponseEntity.ok(networkPopService.getPops(projectId, search, status, siteType, pageable));
    }

    @PostMapping
    @PreAuthorize("@spatialSecurityEvaluator.hasProjectPermission(#dto.projectId, 'network.pop.manage') or @spatialSecurityEvaluator.hasProjectPermission(#dto.projectId, 'network.manage')")
    public ResponseEntity<NetworkPopDto> create(@RequestBody NetworkPopDto dto) {
        if (dto == null || dto.getProjectId() == null) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Project ID is required");
        }
        return ResponseEntity.status(HttpStatus.CREATED).body(networkPopService.createPop(dto));
    }

    @PutMapping("/{id}")
    @PreAuthorize("@spatialSecurityEvaluator.canAccessPop(#id, 'network.pop.manage') or @spatialSecurityEvaluator.canAccessPop(#id, 'network.manage')")
    public ResponseEntity<NetworkPopDto> update(@PathVariable UUID id, @RequestBody NetworkPopDto dto) {
        return ResponseEntity.ok(networkPopService.updatePop(id, dto));
    }

    @DeleteMapping("/{id}")
    @PreAuthorize("@spatialSecurityEvaluator.canAccessPop(#id, 'network.pop.manage') or @spatialSecurityEvaluator.canAccessPop(#id, 'network.manage')")
    public ResponseEntity<Void> delete(@PathVariable UUID id) {
        networkPopService.deletePop(id);
        return ResponseEntity.noContent().build();
    }
}
