package com.company.ftthgis.domain.network.dto;

import lombok.*;

import java.time.LocalDateTime;
import java.util.UUID;

@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class OtdrFaultTraceDto {
    private UUID id;
    private UUID organizationId;
    private UUID projectId;
    private UUID cableId;
    private String cableCode;
    private UUID sourceNodeId;
    private String traceFilename;
    private String sorFormatVersion;
    private Integer wavelengthNm;
    private Double faultDistanceMeters;
    private Double cableLengthMeters;
    private Double totalLossDb;
    private Double reflectanceDb;
    private Double faultLat;
    private Double faultLng;
    private String nearestPoleCode;
    private String nearestClosureCode;
    private String status;
    private UUID linkedTaskId;
    private String notes;
    private LocalDateTime createdAt;
}
