package com.company.ftthgis.domain.bss.dto;

import com.fasterxml.jackson.annotation.JsonProperty;
import lombok.*;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.UUID;

@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class SubscriberSubscriptionDto {
    private UUID id;
    private UUID projectId;
    private String projectName;
    private String projectCode;
    private UUID customerId;
    private String customerCode;
    private String customerName;
    private String customerPhone;
    private String customerAddress;
    private String odpCode;
    private Integer splitterPortNumber;

    private UUID planId;
    private String planCode;
    private String planName;
    private Integer downloadMbps;
    private Integer uploadMbps;
    private BigDecimal planMonthlyPrice;
    private BigDecimal effectiveMonthlyPrice;
    private BigDecimal monthlyPriceOverride;
    private String currency;
    private String billingCycle;

    private String contractNumber;
    private String pppoeUsername;

    /**
     * Write-only plaintext input for PPPoE password; encrypted with AES-256-GCM (AAD=organizationId)
     * and NEVER returned in API responses (Hukum #7 Anti-Hardcode / Zero Plaintext Secrets).
     */
    @JsonProperty(access = JsonProperty.Access.WRITE_ONLY)
    private String pppoePassword;

    private boolean hasPppoePassword;
    private String ontSerialNumber;
    private Integer vlanId;
    private String staticIp;
    private Integer billingDay;
    private LocalDateTime activatedAt;
    private LocalDate nextBillingDate;
    private LocalDateTime isolatedAt;
    private LocalDateTime terminatedAt;
    private String status;
    private String notes;
    private LocalDateTime createdAt;
    private LocalDateTime updatedAt;
}
