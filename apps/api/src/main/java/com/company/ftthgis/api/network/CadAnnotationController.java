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

    @GetMapping
    @PreAuthorize("@tenantSecurity.hasEffectivePermission('network.view')")
    public ResponseEntity<List<CadAnnotationDto>> list(@RequestParam UUID projectId) {
        return ResponseEntity.ok(annotationService.listByProject(projectId));
    }

    @PostMapping
    @PreAuthorize("@tenantSecurity.hasEffectivePermission('network.manage')")
    public ResponseEntity<CadAnnotationDto> create(@RequestBody CadAnnotationDto dto) {
        return ResponseEntity.status(HttpStatus.CREATED).body(annotationService.create(dto));
    }

    @PutMapping("/{id}")
    @PreAuthorize("@tenantSecurity.hasEffectivePermission('network.manage')")
    public ResponseEntity<CadAnnotationDto> update(@PathVariable UUID id, @RequestBody CadAnnotationDto dto) {
        return ResponseEntity.ok(annotationService.update(id, dto));
    }

    @DeleteMapping("/{id}")
    @PreAuthorize("@tenantSecurity.hasEffectivePermission('network.manage')")
    public ResponseEntity<Void> delete(@PathVariable UUID id) {
        annotationService.delete(id);
        return ResponseEntity.noContent().build();
    }

    @PostMapping("/photo")
    @PreAuthorize("@tenantSecurity.hasEffectivePermission('network.manage')")
    public ResponseEntity<Map<String, Object>> uploadPhoto(
            @RequestParam UUID projectId,
            @RequestParam("file") MultipartFile file) {
        return ResponseEntity.status(HttpStatus.CREATED).body(annotationService.uploadPhoto(projectId, file));
    }

    @GetMapping("/photo")
    @PreAuthorize("@tenantSecurity.hasEffectivePermission('network.view')")
    public ResponseEntity<byte[]> viewPhoto(@RequestParam String key) {
        return annotationService.fetchTenantPhoto(key);
    }
}
