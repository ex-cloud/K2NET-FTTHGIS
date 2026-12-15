package com.company.ftthgis.domain.radius.dto;

import lombok.*;

import java.time.LocalDateTime;
import java.util.UUID;

@Data
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class RadiusNasDeviceDto {
    private UUID id;
    private UUID projectId;
    private String projectName;
    private UUID popId;
    private String popName;
    private String name;
    private String nasIdentifier;
    private String vendor;
    private String nasIp;
    private String wireguardIp;
    private String wireguardPublicKey;
    private String wireguardServerPubkey;
    private String wireguardEndpoint;
    // Write-only on POST/PUT — NEVER returned in responses
    private String sharedSecret;
    private boolean hasSharedSecret;
    private boolean hasWireguardKey;
    private Integer coaPort;
    private Integer authPort;
    private Integer acctPort;
    private Boolean isActive;
    private LocalDateTime lastSeenAt;
    private String description;
    private LocalDateTime createdAt;
}
