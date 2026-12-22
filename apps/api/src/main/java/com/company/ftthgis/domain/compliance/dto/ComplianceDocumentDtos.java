package com.company.ftthgis.domain.compliance.dto;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

import java.time.Instant;
import java.time.LocalDate;
import java.util.List;
import java.util.UUID;

public final class ComplianceDocumentDtos {

    private ComplianceDocumentDtos() {
    }

    public record ComplianceDocumentVersionDto(
            UUID id,
            int versionNumber,
            String objectKey,
            String fileName,
            String contentType,
            long sizeBytes,
            String sha256Checksum,
            String uploadedBy,
            String uploadedByParty,
            Instant uploadedAt,
            String decision,
            String decisionNotes,
            String decidedBy,
            Instant decidedAt
    ) {
    }

    public record ComplianceDocumentDto(
            UUID id,
            long lockVersion,
            String docCode,
            String title,
            String category,
            boolean mandatory,
            String sourceParty,
            String status,
            boolean expiringSoon,
            int currentVersion,
            String objectKey,
            String fileName,
            String contentType,
            long sizeBytes,
            String sha256Checksum,
            String requestInstructions,
            String reviewerNotes,
            LocalDate dueDate,
            LocalDate expiryDate,
            String uploadedBy,
            Instant uploadedAt,
            String verifiedBy,
            Instant verifiedAt,
            boolean previewable,
            String vaultFolder,
            List<ComplianceDocumentVersionDto> versions
    ) {
    }

    public record OrganizationComplianceSummaryDto(
            UUID organizationId,
            String organizationSlug,
            String organizationName,
            String kycStatus,
            Instant kycVerifiedAt,
            int totalMandatory,
            int verifiedMandatory,
            int pendingReviewCount,
            int revisionRequiredCount,
            int expiredCount,
            int expiringSoonCount,
            int completionPercentage,
            List<ComplianceDocumentDto> documents
    ) {
    }

    public record PendingKycReviewItemDto(
            UUID documentId,
            UUID organizationId,
            String organizationSlug,
            String organizationName,
            String docCode,
            String title,
            String category,
            int currentVersion,
            String fileName,
            String uploadedBy,
            Instant uploadedAt
    ) {
    }

    public record RequestDocumentPayload(
            @NotBlank @Size(max = 64) String docCode,
            @NotBlank @Size(max = 255) String title,
            @NotBlank String category,
            boolean mandatory,
            String sourceParty,
            @Size(max = 2000) String requestInstructions,
            LocalDate dueDate,
            LocalDate expiryDate
    ) {
    }

    public record VerifyDocumentPayload(
            LocalDate expiryDate,
            @Size(max = 2000) String notes
    ) {
    }

    public record RequestRevisionPayload(
            @NotBlank @Size(max = 2000) String reason,
            LocalDate dueDate
    ) {
    }
}
