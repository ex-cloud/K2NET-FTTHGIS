package com.company.ftthgis.domain.bss.dto;

import lombok.*;

import java.math.BigDecimal;
import java.time.LocalDateTime;
import java.util.UUID;

@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class SubscriberPaymentDto {

    private UUID id;
    private UUID projectId;
    private String projectName;
    private UUID invoiceId;
    private String invoiceNumber;
    private String billingPeriod;
    private UUID customerId;
    private String customerCode;
    private String customerName;

    private BigDecimal amount;
    private String currency;
    private String paymentMethod;
    private String channelCode;
    private String externalTxId;
    private String status;
    private LocalDateTime paidAt;
    private String recordedBy;
    private String referenceNote;
    private LocalDateTime createdAt;
}
