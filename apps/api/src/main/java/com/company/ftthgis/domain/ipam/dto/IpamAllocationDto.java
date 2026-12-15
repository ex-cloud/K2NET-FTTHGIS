package com.company.ftthgis.domain.ipam.dto;

import lombok.*;

import java.time.LocalDateTime;
import java.util.UUID;

@Data
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class IpamAllocationDto {
    private UUID id;
    private UUID projectId;
    private UUID poolId;
    private String poolName;
    private String poolCidr;
    private String ipAddress;
    private String status;
    private String assignedToType;
    private UUID assignedToId;
    private String assignedLabel;
    private String notes;
    private LocalDateTime createdAt;
}
