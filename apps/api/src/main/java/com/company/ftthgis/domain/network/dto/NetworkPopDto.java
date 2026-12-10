package com.company.ftthgis.domain.network.dto;

import com.fasterxml.jackson.annotation.JsonAlias;
import com.fasterxml.jackson.annotation.JsonProperty;
import lombok.*;

import java.time.LocalDateTime;
import java.util.UUID;

@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class NetworkPopDto {
    private UUID id;
    private String code;
    private String name;
    private String siteType;
    private String address;
    private Integer rackCount;
    private Integer odfPortCapacity;
    private String powerSource;
    private String status;
    private Double lat;
    private Double lng;
    private String notes;
    private Long oltCount;
    private LocalDateTime createdAt;

    @JsonProperty("projectId")
    @JsonAlias({"project_id", "projectId"})
    private UUID projectId;
}
