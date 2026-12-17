package com.company.ftthgis.domain.cad.dto;

import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.time.LocalDateTime;
import java.util.List;
import java.util.UUID;

@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class CadZoneDto {
    private UUID id;
    private UUID projectId;
    private String code;
    private String name;
    /** CLUSTER_BOUNDARY | FDH_AREA | FAT_AREA | RESTRICTED_ROW | SURVEY_AREA */
    private String zoneType;
    private String fillColor;
    private Double areaSqm;
    private Double perimeterM;
    /** Exterior ring coordinates [[lng, lat], ...] (closed automatically if open). */
    private List<double[]> coordinates;
    private String notes;
    private Long homepassCount;
    private LocalDateTime createdAt;
    private LocalDateTime updatedAt;
}
