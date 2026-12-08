package com.company.ftthgis.domain.network.dto;

import com.fasterxml.jackson.annotation.JsonAlias;
import com.fasterxml.jackson.annotation.JsonProperty;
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
public class CoreDeviceDto {
    private UUID id;
    private String deviceType; // ROUTER | SERVER
    private String code;
    private String name;
    private String ip;
    private String role;
    private String service;
    private String status;
    private String health;
    private String cpuUsage;
    private String uptime;
    private String cycleTime;
    @JsonProperty("projectId")
    @JsonAlias({"project_id", "projectId"})
    private UUID projectId;
    private LocalDateTime createdAt;
}
