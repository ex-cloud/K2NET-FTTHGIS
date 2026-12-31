package com.company.ftthgis.api.network;

import com.company.ftthgis.domain.cad.dto.CadAnnotationDto;
import com.company.ftthgis.domain.cad.service.CadAnnotationService;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.multipart.MultipartFile;

import java.util.List;
import java.util.Map;
import java.util.UUID;

@RestController
@RequestMapping("/api/v1/network/cad/annotations")
@RequiredArgsConstructor
public class CadAnnotationController {

    private final CadAnnotationService annotationService;

    @org.springframework.beans.factory.annotation.Autowired(required = false)
    private com.company.ftthgis.config.security.SpatialSecurityEvaluator spatialSecurityEvaluator;

    private void assertProjectAccess(UUID projectId, String... permissions) {
        if (projectId == null || spatialSecurityEvaluator == null) return;
        for (String perm : permissions) {
            if (spatialSecurityEvaluator.hasProjectPermission(projectId, perm)) return;
        }
        throw new org.springframework.security.access.AccessDeniedException("Not authorized to access CAD annotations for target project");
    }

    @GetMapping
    @PreAuthorize("@tenantSecurity.hasEffectivePermission('network.view')")
    public ResponseEntity<List<CadAnnotationDto>> list(@RequestParam UUID projectId) {
        assertProjectAccess(projectId, "network.view");
        return ResponseEntity.ok(annotationService.listByProject(projectId));
    }

    @PostMapping
    @PreAuthorize("@tenantSecurity.hasEffectivePermission('network.manage') or @tenantSecurity.hasEffectivePermission('survey.create') or @tenantSecurity.hasEffectivePermission('field.ops.use')")
    public ResponseEntity<CadAnnotationDto> create(@RequestBody CadAnnotationDto dto) {
        assertProjectAccess(dto != null ? dto.getProjectId() : null, "network.manage", "survey.create", "field.ops.use");
        return ResponseEntity.status(HttpStatus.CREATED).body(annotationService.create(dto));
    }

    @PutMapping("/{id}")
    @PreAuthorize("@tenantSecurity.hasEffectivePermission('network.manage')")
    public ResponseEntity<CadAnnotationDto> update(@PathVariable UUID id, @RequestBody CadAnnotationDto dto) {
        assertProjectAccess(dto != null ? dto.getProjectId() : null, "network.manage");
        return ResponseEntity.ok(annotationService.update(id, dto));
    }

    @DeleteMapping("/{id}")
    @PreAuthorize("@tenantSecurity.hasEffectivePermission('network.manage')")
    public ResponseEntity<Void> delete(@PathVariable UUID id) {
        annotationService.delete(id);
        return ResponseEntity.noContent().build();
    }

    @PostMapping("/photo")
    @PreAuthorize("@tenantSecurity.hasEffectivePermission('network.manage') or @tenantSecurity.hasEffectivePermission('survey.create') or @tenantSecurity.hasEffectivePermission('field.ops.use')")
    public ResponseEntity<Map<String, Object>> uploadPhoto(
            @RequestParam UUID projectId,
            @RequestParam("file") MultipartFile file) {
        assertProjectAccess(projectId, "network.manage", "survey.create", "field.ops.use");
        return ResponseEntity.status(HttpStatus.CREATED).body(annotationService.uploadPhoto(projectId, file));
    }

    @GetMapping("/photo")
    @PreAuthorize("@tenantSecurity.hasEffectivePermission('network.view') or @tenantSecurity.hasEffectivePermission('ticket.view') or @tenantSecurity.hasEffectivePermission('field.ops.use')")
    public ResponseEntity<byte[]> viewPhoto(@RequestParam String key) {
        return annotationService.fetchTenantPhoto(key);
    }
}
