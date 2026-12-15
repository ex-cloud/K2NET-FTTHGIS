package com.company.ftthgis.domain.bss.dto;

import lombok.*;

import java.math.BigDecimal;
import java.time.LocalDateTime;
import java.util.UUID;

@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class IspServicePlanDto {
    private UUID id;
    private String code;
    private String name;
    private String description;
    private String planType;
    private Integer downloadMbps;
    private Integer uploadMbps;
    private Integer burstDownloadMbps;
    private Integer burstUploadMbps;
    private Integer fupQuotaGb;
    private BigDecimal monthlyPrice;
    private String currency;
    private String billingCycle;
    private Integer graceDays;
    private BigDecimal slaTargetPercent;
    private String radiusProfileName;
    private String isolationProfileName;
    private Boolean isActive;
    private Long activeSubscriberCount;
    private LocalDateTime createdAt;
    private LocalDateTime updatedAt;
}
