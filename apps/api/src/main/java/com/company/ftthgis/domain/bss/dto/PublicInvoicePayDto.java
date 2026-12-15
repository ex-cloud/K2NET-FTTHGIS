package com.company.ftthgis.domain.bss.dto;

import lombok.*;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.LocalDateTime;

/**
 * Strictly sanitized public-facing invoice view for the unauthenticated Magic-Link Portal (/pay/{token}).
 * Never exposes internal UUIDs, full PII, credentials, or sensitive tenant configuration.
 */
@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class PublicInvoicePayDto {

    private String organizationName;
    private String organizationSlug;
    private String organizationLogoUrl;

    private String invoiceNumber;
    private String billingPeriod;
    private String planName;
    private String maskedCustomerName;
    private String maskedCustomerCode;
    private String maskedPhone;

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

    private boolean onlinePaymentEnabled;
    private String gatewayProvider;
    private String gatewayCheckoutUrl;
    private String bankTransferInstructions;
}
