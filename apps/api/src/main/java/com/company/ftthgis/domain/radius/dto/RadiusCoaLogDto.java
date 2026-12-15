package com.company.ftthgis.domain.radius.dto;

import lombok.*;

import java.time.LocalDateTime;
import java.util.UUID;

@Data
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class RadiusCoaLogDto {
    private UUID id;
    private UUID projectId;
    private UUID nasDeviceId;
    private UUID subscriptionId;
    private String username;
    private String actionType;
    private String targetIp;
    private Integer coaPort;
    private String status;
    private String responseMessage;
    private Integer latencyMs;
    private String triggeredBy;
    private LocalDateTime createdAt;
}
