package com.company.ftthgis.domain.warehouse.dto;

import lombok.*;

import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.UUID;

@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class CpeOntAssetDto {
    private UUID id;
    private UUID itemId;
    private String itemSku;
    private UUID projectId;
    private String projectName;
    private UUID customerId;
    private String customerCode;
    private String customerName;
    private UUID subscriptionId;
    private String contractNumber;
    private String serialNumber;
    private String macAddress;
    private String vendor;
    private String model;
    private String status;
    private String assignedTechnician;
    private String warehouseLocation;
    private LocalDate purchaseDate;
    private LocalDate warrantyUntil;
    private String notes;
    private LocalDateTime updatedAt;
}
