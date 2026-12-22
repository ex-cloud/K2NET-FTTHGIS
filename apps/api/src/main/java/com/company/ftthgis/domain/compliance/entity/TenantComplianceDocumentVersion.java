package com.company.ftthgis.domain.compliance.entity;

import com.company.ftthgis.domain.tenant.entity.Organization;
import jakarta.persistence.*;
import lombok.*;
import org.hibernate.envers.Audited;
import org.hibernate.envers.RelationTargetAuditMode;

import java.time.Instant;
import java.util.UUID;

@Entity
@Table(name = "tenant_compliance_document_versions")
@Audited
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class TenantComplianceDocumentVersion {

    @Id
    @GeneratedValue(strategy = GenerationType.UUID)
    private UUID id;

    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "document_id", nullable = false)
    @Audited(targetAuditMode = RelationTargetAuditMode.NOT_AUDITED)
    private TenantComplianceDocument document;

    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "organization_id", nullable = false)
    @Audited(targetAuditMode = RelationTargetAuditMode.NOT_AUDITED)
    private Organization organization;

    @Column(name = "version_number", nullable = false)
    private Integer versionNumber;

    @Column(name = "object_key", nullable = false, length = 1024)
    private String objectKey;

    @Column(name = "file_name", nullable = false, length = 255)
    private String fileName;

    @Column(name = "content_type", nullable = false, length = 128)
    @Builder.Default
    private String contentType = "application/octet-stream";

    @Column(name = "size_bytes", nullable = false)
    @Builder.Default
    private Long sizeBytes = 0L;

    @Column(name = "sha256_checksum", nullable = false, length = 64)
    private String sha256Checksum;

    @Column(name = "uploaded_by", length = 255)
    private String uploadedBy;

    @Column(name = "uploaded_by_party", nullable = false, length = 16)
    @Builder.Default
    private String uploadedByParty = "TENANT";

    @Column(name = "uploaded_at", nullable = false)
    private Instant uploadedAt;

    @Column(name = "decision", nullable = false, length = 32)
    @Builder.Default
    private String decision = "PENDING_REVIEW";

    @Column(name = "decision_notes", columnDefinition = "TEXT")
    private String decisionNotes;

    @Column(name = "decided_by", length = 255)
    private String decidedBy;

    @Column(name = "decided_at")
    private Instant decidedAt;

    @PrePersist
    protected void onCreate() {
        if (uploadedAt == null) uploadedAt = Instant.now();
        if (sizeBytes == null) sizeBytes = 0L;
    }
}
