package com.company.ftthgis.domain.network.dto;

import lombok.*;

import java.time.LocalDateTime;
import java.util.UUID;

@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class HomepassDto {
    private UUID id;
    private UUID organizationId;
    private UUID projectId;
    private String code;
    private String name;
    private String address;
    private String buildingType;
    private String status;
    private UUID nearestOdpId;
    private String nearestOdpCode;
    private UUID convertedCustomerId;
    private Double estimatedDropMeters;
    private Double estimatedRxDbm;
    private String leadName;
    private String leadPhone;
    private Double lat;
    private Double lng;
    private String notes;
    private LocalDateTime createdAt;
}
