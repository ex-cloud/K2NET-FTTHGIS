package com.company.ftthgis.api.compliance;

import com.company.ftthgis.domain.compliance.dto.ComplianceDocumentDtos.ComplianceDocumentDto;
import com.company.ftthgis.domain.compliance.dto.ComplianceDocumentDtos.OrganizationComplianceSummaryDto;
import com.company.ftthgis.domain.compliance.service.TenantComplianceDocumentService;
import com.company.ftthgis.domain.storage.dto.TenantFileManagerDtos.FileBinaryPayload;
import lombok.RequiredArgsConstructor;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.multipart.MultipartFile;

import java.util.UUID;

/**
 * Tenant Plane (TENANT Scope) B2B Compliance & Legal Hub Controller.
 * Organization identity is resolved exclusively from JWT OrganizationContext (zero client slug/orgId parameter).
 */
@RestController
@RequestMapping("/api/v1/compliance-documents")
@RequiredArgsConstructor
public class TenantComplianceDocumentController {

    private final TenantComplianceDocumentService complianceService;

    @GetMapping
    @PreAuthorize("@tenantSecurity.hasEffectivePermission('org.compliance.view') or @tenantSecurity.hasEffectivePermission('org.compliance.upload')")
    public ResponseEntity<OrganizationComplianceSummaryDto> getComplianceChecklist() {
        return ResponseEntity.ok(complianceService.getSummaryForCurrentTenant());
    }

    @PostMapping(value = "/{documentId}/upload", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    @PreAuthorize("@tenantSecurity.hasEffectivePermission('org.compliance.upload')")
    public ResponseEntity<ComplianceDocumentDto> uploadComplianceDocument(
            @PathVariable UUID documentId,
            @RequestParam(value = "notes", required = false) String notes,
            @RequestPart("file") MultipartFile file
    ) {
        return ResponseEntity.ok(complianceService.uploadByTenant(documentId, file, notes));
    }

    @GetMapping("/{documentId}/preview")
    @PreAuthorize("@tenantSecurity.hasEffectivePermission('org.compliance.view') or @tenantSecurity.hasEffectivePermission('org.compliance.upload')")
    public ResponseEntity<byte[]> previewDocument(
            @PathVariable UUID documentId,
            @RequestParam(value = "version", required = false) Integer version
    ) {
        FileBinaryPayload payload = complianceService.fetchBinaryForTenant(documentId, version);
        return SystemComplianceDocumentController.buildSafeBinaryResponse(payload, true);
    }

    @GetMapping("/{documentId}/download")
    @PreAuthorize("@tenantSecurity.hasEffectivePermission('org.compliance.view') or @tenantSecurity.hasEffectivePermission('org.compliance.upload')")
    public ResponseEntity<byte[]> downloadDocument(
            @PathVariable UUID documentId,
            @RequestParam(value = "version", required = false) Integer version
    ) {
        FileBinaryPayload payload = complianceService.fetchBinaryForTenant(documentId, version);
        return SystemComplianceDocumentController.buildSafeBinaryResponse(payload, false);
    }
}
