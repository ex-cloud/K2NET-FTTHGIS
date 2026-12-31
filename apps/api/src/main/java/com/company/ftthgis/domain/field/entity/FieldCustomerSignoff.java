package com.company.ftthgis.domain.field.entity;

import com.company.ftthgis.domain.tenant.entity.OrganizationAwareEntity;
import jakarta.persistence.*;
import lombok.*;
import lombok.experimental.SuperBuilder;
import org.hibernate.envers.Audited;

import java.time.OffsetDateTime;
import java.util.UUID;

@Entity
@Table(
        name = "field_customer_signoffs",
        uniqueConstraints = {
                @UniqueConstraint(name = "uq_field_customer_signoffs_org_mutation", columnNames = {"organization_id", "client_mutation_id"})
        }
)
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@SuperBuilder
@Audited
public class FieldCustomerSignoff extends OrganizationAwareEntity {

    @Id
    @GeneratedValue(strategy = GenerationType.UUID)
    private UUID id;

    @Column(name = "project_id", nullable = false)
    private UUID projectId;

    @Column(name = "task_id")
    private UUID taskId;

    @Column(name = "subscription_id")
    private UUID subscriptionId;

    @Column(name = "signer_name", nullable = false, length = 160)
    private String signerName;

    @Builder.Default
    @Column(name = "signer_relation", nullable = false, length = 32)
    private String signerRelation = "SUBSCRIBER";

    @Column(name = "signature_object_key", nullable = false, length = 512)
    private String signatureObjectKey;

    @Column(name = "signature_sha256", nullable = false, length = 64)
    private String signatureSha256;

    @Column(name = "baa_pdf_object_key", length = 512)
    private String baaPdfObjectKey;

    @Column(name = "latitude")
    private Double latitude;

    @Column(name = "longitude")
    private Double longitude;

    @Column(name = "notes", columnDefinition = "TEXT")
    private String notes;

    @Column(name = "signed_at", nullable = false)
    private OffsetDateTime signedAt;

    @Column(name = "recorded_by_user_id", nullable = false)
    private UUID recordedByUserId;

    @Column(name = "client_mutation_id", nullable = false)
    private UUID clientMutationId;

    @Version
    @Builder.Default
    @Column(name = "version", nullable = false)
    private Long version = 0L;
}
