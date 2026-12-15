package com.company.ftthgis.domain.bss.dto;

import com.fasterxml.jackson.annotation.JsonProperty;
import lombok.*;

import java.math.BigDecimal;
import java.time.LocalDateTime;
import java.util.UUID;

@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class TenantPaymentConfigDto {

    private UUID id;
    private String provider;
    private Boolean isActive;
    private Boolean isSandbox;
    private String merchantCode;

    // Write-only secret fields — NEVER serialized in responses
    @JsonProperty(access = JsonProperty.Access.WRITE_ONLY)
    private String apiKey;
    private boolean hasApiKey;

    @JsonProperty(access = JsonProperty.Access.WRITE_ONLY)
    private String privateKey;
    private boolean hasPrivateKey;

    @JsonProperty(access = JsonProperty.Access.WRITE_ONLY)
    private String webhookSecret;
    private boolean hasWebhookSecret;

    private BigDecimal taxRatePercent;
    private BigDecimal lateFeeAmount;
    private Integer invoiceDueDays;
    private String invoicePrefix;
    private Boolean autoGenerateEnabled;
    private Boolean autoIsolateOnOverdue;

    private Boolean waBillingEnabled;
    private String waPhoneNumberId;
    private String waWabaId;

    @JsonProperty(access = JsonProperty.Access.WRITE_ONLY)
    private String waAccessToken;
    private boolean hasWaAccessToken;

    private Integer waReminderDaysBefore;
    private String bankTransferInstructions;

    // Computed metadata
    private String organizationSlug;
    private String webhookCallbackUrl;
    private boolean hasBssSuiteFeature;
    private LocalDateTime updatedAt;
}
