package com.company.ftthgis.domain.network.dto;

import lombok.*;

import java.math.BigDecimal;
import java.time.LocalDateTime;
import java.util.UUID;

@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class NetworkPoleDto {
    private UUID id;
    private UUID organizationId;
    private UUID projectId;
    private String code;
    private String name;
    private String ownershipType;
    private String structureType;
    private Double heightMeters;
    private BigDecimal monthlyRowFee;
    private String address;
    private String status;
    private Double lat;
    private Double lng;
    private String notes;
    private Long permitCount;
    private Long closureCount;
    private LocalDateTime createdAt;
    private LocalDateTime updatedAt;
}
