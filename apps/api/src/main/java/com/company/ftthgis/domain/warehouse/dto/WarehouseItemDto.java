package com.company.ftthgis.domain.warehouse.dto;

import lombok.*;

import java.math.BigDecimal;
import java.time.LocalDateTime;
import java.util.UUID;

@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class WarehouseItemDto {
    private UUID id;
    private UUID projectId;
    private String projectName;
    private String sku;
    private String name;
    private String category;
    private String unit;
    private Integer quantityOnHand;
    private Integer minStockThreshold;
    private boolean lowStock;
    private BigDecimal unitCostIdr;
    private BigDecimal totalValuationIdr;
    private String warehouseLocation;
    private String notes;
    private LocalDateTime updatedAt;
}
