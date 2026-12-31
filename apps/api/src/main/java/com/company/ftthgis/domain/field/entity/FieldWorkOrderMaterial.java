package com.company.ftthgis.domain.field.entity;

import com.company.ftthgis.domain.tenant.entity.OrganizationAwareEntity;
import jakarta.persistence.*;
import lombok.*;
import lombok.experimental.SuperBuilder;
import org.hibernate.envers.Audited;

import java.math.BigDecimal;
import java.time.OffsetDateTime;
import java.util.UUID;

@Entity
@Table(
        name = "field_work_order_materials",
        uniqueConstraints = {
                @UniqueConstraint(
                        name = "uq_field_wo_materials_org_mut_item",
                        columnNames = {"organization_id", "client_mutation_id", "warehouse_item_id"}
                )
        }
)
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@SuperBuilder
@Audited
public class FieldWorkOrderMaterial extends OrganizationAwareEntity {

    @Id
    @GeneratedValue(strategy = GenerationType.UUID)
    private UUID id;

    @Column(name = "project_id", nullable = false)
    private UUID projectId;

    @Column(name = "task_id", nullable = false)
    private UUID taskId;

    @Column(name = "warehouse_item_id", nullable = false)
    private UUID warehouseItemId;

    @Column(name = "item_sku", nullable = false, length = 64)
    private String itemSku;

    @Column(name = "item_name", nullable = false, length = 180)
    private String itemName;

    @Column(name = "unit", nullable = false, length = 24)
    private String unit;

    @Column(name = "quantity_used", nullable = false)
    private Integer quantityUsed;

    @Builder.Default
    @Column(name = "unit_cost_idr", nullable = false, precision = 15, scale = 2)
    private BigDecimal unitCostIdr = BigDecimal.ZERO;

    @Builder.Default
    @Column(name = "total_cost_idr", nullable = false, precision = 15, scale = 2)
    private BigDecimal totalCostIdr = BigDecimal.ZERO;

    @Column(name = "stock_movement_id")
    private UUID stockMovementId;

    @Column(name = "notes", columnDefinition = "TEXT")
    private String notes;

    @Column(name = "recorded_by_user_id", nullable = false)
    private UUID recordedByUserId;

    @Column(name = "recorded_at", nullable = false)
    private OffsetDateTime recordedAt;

    @Column(name = "client_mutation_id", nullable = false)
    private UUID clientMutationId;

    @Version
    @Builder.Default
    @Column(name = "version", nullable = false)
    private Long version = 0L;
}
