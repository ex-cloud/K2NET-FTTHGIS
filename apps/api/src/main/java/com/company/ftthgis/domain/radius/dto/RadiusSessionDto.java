package com.company.ftthgis.domain.radius.dto;

import lombok.*;

import java.time.LocalDateTime;
import java.util.UUID;

@Data
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class RadiusSessionDto {
    private Long radacctId;
    private UUID projectId;
    private String projectName;
    private UUID nasDeviceId;
    private String nasName;
    private String acctSessionId;
    private String username;
    private String nasIpAddress;
    private String framedIpAddress;
    private String callingStationId;
    private String calledStationId;
    private LocalDateTime startTime;
    private LocalDateTime updateTime;
    private LocalDateTime stopTime;
    private Long sessionTimeSeconds;
    private Long inputOctets;
    private Long outputOctets;
    private String terminateCause;
    private boolean active;
}
