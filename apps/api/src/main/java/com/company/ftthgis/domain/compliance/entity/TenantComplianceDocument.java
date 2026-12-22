package com.company.ftthgis.domain.compliance.entity;

import com.company.ftthgis.domain.tenant.entity.Organization;
import jakarta.persistence.*;
import lombok.*;
import org.hibernate.envers.Audited;
import org.hibernate.envers.RelationTargetAuditMode;

import java.time.Instant;
import java.time.LocalDate;
import java.util.UUID;

@Entity
@Table(name = "tenant_compliance_documents")
@Audited
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class TenantComplianceDocument {

    @Id
    @GeneratedValue(strategy = GenerationType.UUID)
    private UUID id;

    @Version
    @Column(name = "version", nullable = false)
    @Builder.Default
    private Long version = 0L;

    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "organization_id", nullable = false)
    @Audited(targetAuditMode = RelationTargetAuditMode.NOT_AUDITED)
    private Organization organization;

    @Column(name = "doc_code", nullable = false, length = 64)
    private String docCode;

    @Column(name = "title", nullable = false, length = 255)
    private String title;

    @Column(name = "category", nullable = false, length = 32)
    @Builder.Default
    private String category = "COMPLIANCE";

    @Column(name = "is_mandatory", nullable = false)
    @Builder.Default
    private Boolean isMandatory = Boolean.TRUE;

    @Column(name = "source_party", nullable = false, length = 16)
    @Builder.Default
    private String sourceParty = "TENANT";

    @Column(name = "status", nullable = false, length = 32)
    @Builder.Default
    private String status = "REQUIRED";

    @Column(name = "current_version", nullable = false)
    @Builder.Default
    private Integer currentVersion = 0;

    @Column(name = "object_key", length = 1024)
    private String objectKey;

    @Column(name = "file_name", length = 255)
    private String fileName;

    @Column(name = "content_type", length = 128)
    private String contentType;

    @Column(name = "size_bytes", nullable = false)
    @Builder.Default
    private Long sizeBytes = 0L;

    @Column(name = "sha256_checksum", length = 64)
    private String sha256Checksum;

    @Column(name = "request_instructions", columnDefinition = "TEXT")
    private String requestInstructions;

    @Column(name = "reviewer_notes", columnDefinition = "TEXT")
    private String reviewerNotes;

    @Column(name = "due_date")
    private LocalDate dueDate;

    @Column(name = "expiry_date")
    private LocalDate expiryDate;

    @Column(name = "uploaded_by", length = 255)
    private String uploadedBy;

    @Column(name = "uploaded_at")
    private Instant uploadedAt;

    @Column(name = "verified_by", length = 255)
    private String verifiedBy;

    @Column(name = "verified_at")
    private Instant verifiedAt;

    @Column(name = "created_at", nullable = false, updatable = false)
    private Instant createdAt;

    @Column(name = "created_by", length = 255)
    private String createdBy;

    @Column(name = "updated_at", nullable = false)
    private Instant updatedAt;

    @Column(name = "updated_by", length = 255)
    private String updatedBy;

    @Column(name = "deleted_at")
    private Instant deletedAt;

    @PrePersist
    protected void onCreate() {
        Instant now = Instant.now();
        if (createdAt == null) createdAt = now;
        if (updatedAt == null) updatedAt = now;
        if (sizeBytes == null) sizeBytes = 0L;
        if (currentVersion == null) currentVersion = 0;
        if (isMandatory == null) isMandatory = Boolean.TRUE;
    }

    @PreUpdate
    protected void onUpdate() {
        updatedAt = Instant.now();
    }
}
