package com.company.ftthgis.domain.field.entity;

import jakarta.persistence.*;
import lombok.*;

import java.time.OffsetDateTime;
import java.util.UUID;

@Entity
@Table(
        name = "field_sync_receipts",
        uniqueConstraints = {
                @UniqueConstraint(name = "uq_field_sync_receipts_org_mutation", columnNames = {"organization_id", "client_mutation_id"})
        }
)
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class FieldSyncReceipt {

    @Id
    @GeneratedValue(strategy = GenerationType.UUID)
    private UUID id;

    @Column(name = "organization_id", nullable = false)
    private UUID organizationId;

    @Column(name = "actor_user_id", nullable = false)
    private UUID actorUserId;

    @Column(name = "client_mutation_id", nullable = false)
    private UUID clientMutationId;

    @Column(name = "mutation_type", nullable = false, length = 32)
    private String mutationType;

    @Column(name = "target_resource_id")
    private UUID targetResourceId;

    @Column(name = "result_status", nullable = false, length = 32)
    private String resultStatus;

    @Column(name = "result_message", columnDefinition = "TEXT")
    private String resultMessage;

    @Column(name = "processed_at", nullable = false)
    private OffsetDateTime processedAt;
}
