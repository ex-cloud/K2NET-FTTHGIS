package com.company.ftthgis.domain.storage.entity;

import com.company.ftthgis.domain.tenant.entity.Organization;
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
@Table(name = "tenant_vault_retention_policies")
@EntityListeners(AuditingEntityListener.class)
@Audited
@Getter
@Setter
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class TenantVaultRetentionPolicy {

    public static final int DEFAULT_LEGAL_COMPLIANCE_DAYS = 90;
    public static final int DEFAULT_TECHNICAL_BILLING_DAYS = 30;
    public static final int DEFAULT_MEDIA_EXPORTS_DAYS = 14;

    @Id
    @GeneratedValue(strategy = GenerationType.UUID)
    private UUID id;

    @Version
    @Column(nullable = false)
    @Builder.Default
    private Long version = 0L;

    @OneToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "organization_id", nullable = false, unique = true)
    @Audited(targetAuditMode = RelationTargetAuditMode.NOT_AUDITED)
    private Organization organization;

    @Column(name = "legal_compliance_days", nullable = false)
    @Builder.Default
    private Integer legalComplianceDays = DEFAULT_LEGAL_COMPLIANCE_DAYS;

    @Column(name = "technical_billing_days", nullable = false)
    @Builder.Default
    private Integer technicalBillingDays = DEFAULT_TECHNICAL_BILLING_DAYS;

    @Column(name = "media_exports_days", nullable = false)
    @Builder.Default
    private Integer mediaExportsDays = DEFAULT_MEDIA_EXPORTS_DAYS;

    @Column(name = "updated_by", length = 255)
    private String updatedBy;

    @CreatedDate
    @Column(name = "created_at", nullable = false, updatable = false)
    private Instant createdAt;

    @LastModifiedDate
    @Column(name = "updated_at", nullable = false)
    private Instant updatedAt;
}
