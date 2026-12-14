package com.company.ftthgis.domain.network.dto;

import lombok.*;

import java.util.UUID;

@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class FeasibilityCheckRequest {
    private UUID projectId;
    private Double lat;
    private Double lng;
    private Double maxDropMeters;
    private Boolean saveAsHomepass;
    private String code;
    private String address;
    private String buildingType;
    private String leadName;
    private String leadPhone;
}
