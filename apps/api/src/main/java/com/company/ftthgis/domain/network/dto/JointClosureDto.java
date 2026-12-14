package com.company.ftthgis.domain.network.dto;

import lombok.*;

import java.time.LocalDateTime;
import java.util.UUID;

@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class JointClosureDto {
    private UUID id;
    private UUID organizationId;
    private UUID projectId;
    private UUID poleId;
    private String poleCode;
    private String code;
    private String name;
    private String closureType;
    private Integer trayCapacity;
    private Integer coreCapacity;
    private String status;
    private Double lat;
    private Double lng;
    private String notes;
    private Long spliceCount;
    private LocalDateTime createdAt;
    private LocalDateTime updatedAt;
}
