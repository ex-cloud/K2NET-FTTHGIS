package com.company.ftthgis.domain.bss.entity;

import com.company.ftthgis.domain.tenant.entity.OrganizationAwareEntity;
import jakarta.persistence.*;
import lombok.*;
import lombok.experimental.SuperBuilder;
import org.hibernate.annotations.SQLDelete;
import org.hibernate.annotations.SQLRestriction;
import org.hibernate.envers.Audited;
import org.hibernate.envers.NotAudited;

import java.math.BigDecimal;
import java.time.LocalDateTime;
import java.util.UUID;

@Entity
@Table(name = "tenant_payment_configs")
@SQLDelete(sql = "UPDATE tenant_payment_configs SET deleted_at = NOW() WHERE id = ?")
@SQLRestriction("deleted_at IS NULL")
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@SuperBuilder
@Audited
public class TenantPaymentConfig extends OrganizationAwareEntity {

    @Id
    @GeneratedValue(strategy = GenerationType.UUID)
    private UUID id;

    @Column(nullable = false, length = 32)
    @Builder.Default
    private String provider = "XENDIT";

    @Column(name = "is_active", nullable = false)
    @Builder.Default
    private Boolean isActive = false;

    @Column(name = "is_sandbox", nullable = false)
    @Builder.Default
    private Boolean isSandbox = true;

    @Column(name = "merchant_code", length = 128)
    private String merchantCode;

    @Column(name = "api_key_enc", columnDefinition = "TEXT")
    private String apiKeyEnc;

    @Column(name = "private_key_enc", columnDefinition = "TEXT")
    private String privateKeyEnc;

    @Column(name = "webhook_secret_enc", columnDefinition = "TEXT")
    private String webhookSecretEnc;

    @Column(name = "tax_rate_percent", nullable = false, precision = 5, scale = 2)
    @Builder.Default
    private BigDecimal taxRatePercent = new BigDecimal("11.00");

    @Column(name = "late_fee_amount", nullable = false, precision = 15, scale = 2)
    @Builder.Default
    private BigDecimal lateFeeAmount = BigDecimal.ZERO;

    @Column(name = "invoice_due_days", nullable = false)
    @Builder.Default
    private Integer invoiceDueDays = 7;

    @Column(name = "invoice_prefix", nullable = false, length = 16)
    @Builder.Default
    private String invoicePrefix = "INV";

    @Column(name = "auto_generate_enabled", nullable = false)
    @Builder.Default
    private Boolean autoGenerateEnabled = true;

    @Column(name = "auto_isolate_on_overdue", nullable = false)
    @Builder.Default
    private Boolean autoIsolateOnOverdue = true;

    @Column(name = "wa_billing_enabled", nullable = false)
    @Builder.Default
    private Boolean waBillingEnabled = false;

    @Column(name = "wa_phone_number_id", length = 128)
    private String waPhoneNumberId;

    @Column(name = "wa_waba_id", length = 128)
    private String waWabaId;

    @Column(name = "wa_access_token_enc", columnDefinition = "TEXT")
    private String waAccessTokenEnc;

    @Column(name = "wa_reminder_days_before", nullable = false)
    @Builder.Default
    private Integer waReminderDaysBefore = 3;

    @Column(name = "bank_transfer_instructions", columnDefinition = "TEXT")
    private String bankTransferInstructions;

    @NotAudited
    @Column(name = "deleted_at")
    private LocalDateTime deletedAt;

    @NotAudited
    @Column(name = "deleted_by", length = 255)
    private String deletedBy;
}
