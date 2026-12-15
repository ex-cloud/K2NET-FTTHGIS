package com.company.ftthgis.domain.bss.dto;

import lombok.*;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.UUID;

@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class SubscriberInvoiceDto {

    private UUID id;
    private UUID projectId;
    private String projectName;
    private UUID customerId;
    private String customerCode;
    private String customerName;
    private String customerPhone;
    private UUID subscriptionId;
    private String contractNumber;
    private String pppoeUsername;
    private String subscriptionStatus;

    private String invoiceNumber;
    private String billingPeriod;
    private String planNameSnapshot;
    private BigDecimal subtotalAmount;
    private BigDecimal taxRatePercent;
    private BigDecimal taxAmount;
    private BigDecimal lateFeeAmount;
    private BigDecimal discountAmount;
    private BigDecimal totalAmount;
    private BigDecimal paidAmount;
    private BigDecimal remainingAmount;
    private String currency;

    private LocalDate issueDate;
    private LocalDate dueDate;
    private LocalDateTime paidAt;
    private String status;

    private String publicPayToken;
    private String publicPayPath;
    private LocalDateTime publicTokenExpiresAt;
    private String gatewayProvider;
    private String gatewayExternalId;
    private String gatewayCheckoutUrl;

    private LocalDateTime waLastRemindedAt;
    private Integer waReminderCount;
    private String notes;
    private LocalDateTime createdAt;
    private LocalDateTime updatedAt;
}
