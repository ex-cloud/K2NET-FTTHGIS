package com.company.ftthgis.domain.warehouse.dto;

import lombok.*;

import java.time.LocalDateTime;
import java.util.UUID;

@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class CpeStockMovementDto {
    private UUID id;
    private UUID projectId;
    private String projectName;
    private UUID itemId;
    private String itemSku;
    private String itemName;
    private UUID ontAssetId;
    private String ontSerialNumber;
    private String movementType;
    private Integer quantityDelta;
    private String fromStatus;
    private String toStatus;
    private String referenceCode;
    private String actorName;
    private String notes;
    private LocalDateTime createdAt;
}
