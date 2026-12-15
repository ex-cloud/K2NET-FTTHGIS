package com.company.ftthgis.domain.ipam.dto;

import lombok.*;

import java.time.LocalDateTime;
import java.util.UUID;

@Data
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class IpamPoolDto {
    private UUID id;
    private UUID projectId;
    private String projectName;
    private UUID popId;
    private String popName;
    private String name;
    private String cidr;
    private String gatewayIp;
    private String poolType;
    private Integer vlanId;
    private String dnsPrimary;
    private String dnsSecondary;
    private Long totalUsableIps;
    private Long allocatedCount;
    private Double utilizationPercent;
    private Boolean isActive;
    private String notes;
    private LocalDateTime createdAt;
}
