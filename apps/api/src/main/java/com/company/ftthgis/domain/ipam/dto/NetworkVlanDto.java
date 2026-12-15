package com.company.ftthgis.domain.ipam.dto;

import lombok.*;

import java.time.LocalDateTime;
import java.util.UUID;

@Data
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class NetworkVlanDto {
    private UUID id;
    private UUID projectId;
    private String projectName;
    private UUID popId;
    private String popName;
    private Integer vlanId;
    private String name;
    private String purpose;
    private String subnetCidr;
    private Boolean isActive;
    private String description;
    private LocalDateTime createdAt;
}
