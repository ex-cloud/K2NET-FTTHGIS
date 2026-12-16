package com.company.ftthgis.domain.acs.dto;

import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.time.LocalDateTime;
import java.util.UUID;

@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class CpeAcsCommandLogDto {
    private UUID id;
    private String ontSerialNumber;
    private UUID customerId;
    private UUID subscriptionId;
    private String commandType;
    private String status;
    private String requestSummary;
    private String responseSummary;
    private String actorName;
    private LocalDateTime createdAt;
}
