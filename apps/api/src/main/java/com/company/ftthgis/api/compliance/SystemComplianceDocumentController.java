package com.company.ftthgis.api.compliance;

import com.company.ftthgis.domain.compliance.dto.ComplianceDocumentDtos.*;
import com.company.ftthgis.domain.compliance.service.TenantComplianceDocumentService;
import com.company.ftthgis.domain.storage.dto.TenantFileManagerDtos.FileBinaryPayload;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.format.annotation.DateTimeFormat;
import org.springframework.http.ContentDisposition;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.multipart.MultipartFile;

import java.nio.charset.StandardCharsets;
import java.time.LocalDate;
import java.util.List;
import java.util.UUID;

/**
 * Control Plane (SYSTEM Scope) B2B Compliance & KYC Verification Controller.
 * Strictly isolated from Tenant Plane via system.organizations.compliance.* permissions (ADR-0040).
 */
@RestController
@RequestMapping("/api/v1/system")
@RequiredArgsConstructor
public class SystemComplianceDocumentController {

    private final TenantComplianceDocumentService complianceService;

    @GetMapping("/compliance-documents/pending-reviews")
    @PreAuthorize("hasAuthority('system.organizations.compliance.view') or hasAuthority('system.organizations.compliance.verify') or hasAuthority('system.organizations.view')")
    public ResponseEntity<List<PendingKycReviewItemDto>> listPendingReviews() {
        return ResponseEntity.ok(complianceService.listAllPendingReviews());
    }

    @GetMapping("/organizations/{slug}/compliance-documents")
    @PreAuthorize("hasAuthority('system.organizations.compliance.view') or hasAuthority('system.organizations.compliance.manage') or hasAuthority('system.organizations.view')")
    public ResponseEntity<OrganizationComplianceSummaryDto> getOrganizationCompliance(@PathVariable String slug) {
        return ResponseEntity.ok(complianceService.getSummaryForSystemBySlug(slug));
    }

    @PostMapping("/organizations/{slug}/compliance-documents/request")
    @PreAuthorize("hasAuthority('system.organizations.compliance.manage') or hasAuthority('system.organizations.manage')")
    public ResponseEntity<ComplianceDocumentDto> requestDocument(
            @PathVariable String slug,
            @Valid @RequestBody RequestDocumentPayload payload
    ) {
        return ResponseEntity.ok(complianceService.requestDocument(slug, payload));
    }

    @PostMapping(
            value = "/organizations/{slug}/compliance-documents/upload",
            consumes = MediaType.MULTIPART_FORM_DATA_VALUE
    )
    @PreAuthorize("hasAuthority('system.organizations.compliance.manage') or hasAuthority('system.organizations.manage')")
    public ResponseEntity<ComplianceDocumentDto> uploadOfficialDocument(
            @PathVariable String slug,
            @RequestParam(value = "documentId", required = false) UUID documentId,
            @RequestParam(value = "docCode", required = false) String docCode,
            @RequestParam(value = "title", required = false) String title,
            @RequestParam(value = "category", required = false, defaultValue = "LEGAL") String category,
            @RequestParam(value = "mandatory", required = false, defaultValue = "true") Boolean mandatory,
            @RequestParam(value = "expiryDate", required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate expiryDate,
            @RequestParam(value = "notes", required = false) String notes,
            @RequestPart("file") MultipartFile file
    ) {
        return ResponseEntity.ok(
                complianceService.uploadOfficialByPlatform(
                        slug, documentId, docCode, title, category, mandatory, expiryDate, notes, file
                )
        );
    }

    @PostMapping("/organizations/{slug}/compliance-documents/{documentId}/verify")
    @PreAuthorize("hasAuthority('system.organizations.compliance.verify') or hasAuthority('system.organizations.manage')")
    public ResponseEntity<ComplianceDocumentDto> verifyDocument(
            @PathVariable String slug,
            @PathVariable UUID documentId,
            @Valid @RequestBody(required = false) VerifyDocumentPayload payload
    ) {
        return ResponseEntity.ok(complianceService.verifyDocument(slug, documentId, payload));
    }

    @PostMapping("/organizations/{slug}/compliance-documents/{documentId}/request-revision")
    @PreAuthorize("hasAuthority('system.organizations.compliance.verify') or hasAuthority('system.organizations.manage')")
    public ResponseEntity<ComplianceDocumentDto> requestRevision(
            @PathVariable String slug,
            @PathVariable UUID documentId,
            @Valid @RequestBody RequestRevisionPayload payload
    ) {
        return ResponseEntity.ok(complianceService.requestRevision(slug, documentId, payload));
    }

    @DeleteMapping("/organizations/{slug}/compliance-documents/{documentId}")
    @PreAuthorize("hasAuthority('system.organizations.compliance.manage') or hasAuthority('system.organizations.manage')")
    public ResponseEntity<Void> deleteSlot(
            @PathVariable String slug,
            @PathVariable UUID documentId
    ) {
        complianceService.deleteSlot(slug, documentId);
        return ResponseEntity.noContent().build();
    }

    @GetMapping("/organizations/{slug}/compliance-documents/{documentId}/preview")
    @PreAuthorize("hasAuthority('system.organizations.compliance.view') or hasAuthority('system.organizations.compliance.verify') or hasAuthority('system.organizations.view')")
    public ResponseEntity<byte[]> previewDocument(
            @PathVariable String slug,
            @PathVariable UUID documentId,
            @RequestParam(value = "version", required = false) Integer version
    ) {
        FileBinaryPayload payload = complianceService.fetchBinaryForSystem(slug, documentId, version);
        return buildSafeBinaryResponse(payload, true);
    }

    @GetMapping("/organizations/{slug}/compliance-documents/{documentId}/download")
    @PreAuthorize("hasAuthority('system.organizations.compliance.view') or hasAuthority('system.organizations.compliance.verify') or hasAuthority('system.organizations.view')")
    public ResponseEntity<byte[]> downloadDocument(
            @PathVariable String slug,
            @PathVariable UUID documentId,
            @RequestParam(value = "version", required = false) Integer version
    ) {
        FileBinaryPayload payload = complianceService.fetchBinaryForSystem(slug, documentId, version);
        return buildSafeBinaryResponse(payload, false);
    }

    static ResponseEntity<byte[]> buildSafeBinaryResponse(FileBinaryPayload payload, boolean inline) {
        HttpHeaders headers = new HttpHeaders();
        headers.setContentType(MediaType.parseMediaType(
                payload.contentType() != null && !payload.contentType().isBlank()
                        ? payload.contentType()
                        : MediaType.APPLICATION_OCTET_STREAM_VALUE
        ));
        ContentDisposition disposition = (inline ? ContentDisposition.inline() : ContentDisposition.attachment())
                .filename(payload.fileName() != null ? payload.fileName() : "document", StandardCharsets.UTF_8)
                .build();
        headers.setContentDisposition(disposition);
        headers.set("X-Content-Type-Options", "nosniff");
        headers.set("Cache-Control", "private, no-store, max-age=0");
        return ResponseEntity.ok().headers(headers).body(payload.bytes());
    }
}
