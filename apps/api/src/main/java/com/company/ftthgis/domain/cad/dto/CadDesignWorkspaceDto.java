package com.company.ftthgis.domain.cad.dto;

import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.UUID;

@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class CadDesignWorkspaceDto {
    private UUID id;
    private UUID projectId;
    private String code;
    private String name;
    private String designStage;
    private String status;
    private String surveyorName;
    private LocalDate surveyDate;
    private String surveyNotes;
    private UUID targetPopId;
    private String targetPopCode;
    private UUID targetOltId;
    private String targetOltCode;
    private String defaultBasemap;
    private Integer odpCoverageRadiusM;
    private String opticalBudgetClass;
    private Integer defaultPoleSpacingM;
    private String draftJson;
    private Integer plannedNodesCount;
    private Integer plannedCablesCount;
    private BigDecimal plannedLengthMeters;
    private BigDecimal estimatedBoqIdr;
    private Integer committedAssetsCount;
    private LocalDateTime committedAt;
    private String committedBy;
    private LocalDateTime createdAt;
    private LocalDateTime updatedAt;
    private String createdBy;
}
