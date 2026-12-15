package com.company.ftthgis.domain.warehouse.entity;

import com.company.ftthgis.domain.tenant.entity.Project;
import com.company.ftthgis.domain.tenant.entity.OrganizationAwareEntity;
import jakarta.persistence.*;
import lombok.*;
import lombok.experimental.SuperBuilder;
import org.hibernate.envers.Audited;

import java.math.BigDecimal;
import java.util.UUID;

@Entity
@Table(name = "warehouse_items")
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@SuperBuilder
@Audited
public class WarehouseItem extends OrganizationAwareEntity {

    @Id
    @GeneratedValue(strategy = GenerationType.UUID)
    private UUID id;

    @ManyToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "project_id")
    private Project project;

    @Column(nullable = false, length = 64)
    private String sku;

    @Column(nullable = false, length = 180)
    private String name;

    @Column(nullable = false, length = 32)
    @Builder.Default
    private String category = "OTHER";

    @Column(nullable = false, length = 24)
    @Builder.Default
    private String unit = "PCS";

    @Column(name = "quantity_on_hand", nullable = false)
    @Builder.Default
    private Integer quantityOnHand = 0;

    @Column(name = "min_stock_threshold", nullable = false)
    @Builder.Default
    private Integer minStockThreshold = 10;

    @Column(name = "unit_cost_idr", nullable = false, precision = 15, scale = 2)
    @Builder.Default
    private BigDecimal unitCostIdr = BigDecimal.ZERO;

    @Column(name = "warehouse_location", length = 150)
    private String warehouseLocation;

    @Column(columnDefinition = "TEXT")
    private String notes;
}
