package com.company.ftthgis.domain.outage.dto;

import lombok.*;

import java.time.LocalDateTime;
import java.util.UUID;

@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class PlannedMaintenanceDto {
    private UUID id;
    private UUID projectId;
    private String projectName;
    private String targetAssetType;
    private UUID targetAssetId;
    private String targetAssetCode;
    private String title;
    private String description;
    private LocalDateTime scheduledStart;
    private LocalDateTime scheduledEnd;
    private String status;
    private Boolean notifySubscribers;
    private Integer estimatedAffectedCount;
    private LocalDateTime waNotifiedAt;
    private LocalDateTime createdAt;
    private String createdBy;
}
