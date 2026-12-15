package com.company.ftthgis.domain.outage.dto;

import lombok.*;

import java.time.LocalDateTime;
import java.util.List;
import java.util.UUID;

@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class NetworkOutageDto {
    private UUID id;
    private UUID projectId;
    private String projectName;
    private String rootAssetType;
    private UUID rootAssetId;
    private String rootAssetCode;
    private String rootAssetName;
    private String title;
    private String description;
    private String severity;
    private String status;
    private Integer affectedCustomersCount;
    private Integer affectedCorporateCount;
    private List<UUID> affectedCustomerIds;
    private String waBroadcastStatus;
    private Integer waBroadcastCount;
    private LocalDateTime waBroadcastAt;
    private UUID linkedTaskId;
    private LocalDateTime startedAt;
    private LocalDateTime resolvedAt;
    private Integer durationMinutes;
    private String rootCauseSummary;
    private LocalDateTime createdAt;
    private String createdBy;
}
