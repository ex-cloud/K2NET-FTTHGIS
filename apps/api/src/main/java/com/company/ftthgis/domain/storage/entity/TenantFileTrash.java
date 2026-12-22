package com.company.ftthgis.domain.storage.entity;

import com.company.ftthgis.domain.tenant.entity.Organization;
import com.company.ftthgis.domain.tenant.entity.Project;
import jakarta.persistence.*;
import lombok.*;
import org.hibernate.envers.Audited;
import org.hibernate.envers.RelationTargetAuditMode;
import org.springframework.data.annotation.CreatedDate;
import org.springframework.data.annotation.LastModifiedDate;
import org.springframework.data.jpa.domain.support.AuditingEntityListener;

import java.time.Instant;
import java.util.UUID;

@Entity
@Table(name = "tenant_file_trash")
@EntityListeners(AuditingEntityListener.class)
@Audited
@Getter
@Setter
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class TenantFileTrash {

    @Id
    @GeneratedValue(strategy = GenerationType.UUID)
    private UUID id;

    @Version
    @Column(nullable = false)
    @Builder.Default
    private Long version = 0L;

    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "organization_id", nullable = false)
    @Audited(targetAuditMode = RelationTargetAuditMode.NOT_AUDITED)
    private Organization organization;

    @Column(name = "trash_batch_id")
    private UUID trashBatchId;

    @Column(name = "batch_root_folder", length = 255)
    private String batchRootFolder;

    @Column(name = "item_type", nullable = false, length = 24)
    @Builder.Default
    private String itemType = "FILE";

    @Column(name = "original_object_key", nullable = false, length = 1024)
    private String originalObjectKey;

    @Column(name = "trash_object_key", nullable = false, length = 1024)
    private String trashObjectKey;

    @Column(name = "original_folder", nullable = false, length = 255)
    private String originalFolder;

    @Column(name = "display_name", nullable = false, length = 255)
    private String displayName;

    @Column(name = "file_name", nullable = false, length = 255)
    private String fileName;

    @Column(nullable = false, length = 32)
    @Builder.Default
    private String category = "OTHER";

    @Column(name = "content_type", nullable = false, length = 128)
    @Builder.Default
    private String contentType = "application/octet-stream";

    @Column(name = "size_bytes", nullable = false)
    @Builder.Default
    private Long sizeBytes = 0L;

    @Column(name = "sha256_checksum", length = 64)
    private String sha256Checksum;

    @Column(name = "tags_json", columnDefinition = "TEXT")
    private String tagsJson;

    @Column(columnDefinition = "TEXT")
    private String description;

    @ManyToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "project_id")
    @Audited(targetAuditMode = RelationTargetAuditMode.NOT_AUDITED)
    private Project project;

    @Column(name = "deleted_by", nullable = false, length = 255)
    private String deletedBy;

    @Column(name = "deleted_at", nullable = false)
    @Builder.Default
    private Instant deletedAt = Instant.now();

    @Column(name = "delete_reason", length = 255)
    private String deleteReason;

    @Column(name = "retention_days", nullable = false)
    @Builder.Default
    private Integer retentionDays = 30;

    @Column(name = "purge_after_at", nullable = false)
    private Instant purgeAfterAt;

    @Column(nullable = false, length = 24)
    @Builder.Default
    private String status = "IN_TRASH";

    @Column(name = "restored_by", length = 255)
    private String restoredBy;

    @Column(name = "restored_at")
    private Instant restoredAt;

    @Column(name = "restored_object_key", length = 1024)
    private String restoredObjectKey;

    @Column(name = "purged_by", length = 255)
    private String purgedBy;

    @Column(name = "purged_at")
    private Instant purgedAt;

    @CreatedDate
    @Column(name = "created_at", nullable = false, updatable = false)
    private Instant createdAt;

    @LastModifiedDate
    @Column(name = "updated_at", nullable = false)
    private Instant updatedAt;
}
