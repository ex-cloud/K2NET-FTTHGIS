package com.company.ftthgis.domain.bss.entity;

import com.company.ftthgis.domain.common.BaseEntity;
import com.company.ftthgis.domain.network.entity.Customer;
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
@Table(name = "subscriber_payments")
@SQLDelete(sql = "UPDATE subscriber_payments SET deleted_at = NOW() WHERE id = ?")
@SQLRestriction("deleted_at IS NULL")
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@SuperBuilder
@Audited
public class SubscriberPayment extends BaseEntity {

    @Id
    @GeneratedValue(strategy = GenerationType.UUID)
    private UUID id;

    @ManyToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "invoice_id", nullable = false)
    private SubscriberInvoice invoice;

    @ManyToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "customer_id", nullable = false)
    private Customer customer;

    @Column(nullable = false, precision = 15, scale = 2)
    private BigDecimal amount;

    @Column(nullable = false, length = 8)
    @Builder.Default
    private String currency = "IDR";

    @Column(name = "payment_method", nullable = false, length = 32)
    private String paymentMethod;

    @Column(name = "channel_code", length = 64)
    private String channelCode;

    @Column(name = "external_tx_id", length = 128)
    private String externalTxId;

    @Column(nullable = false, length = 24)
    @Builder.Default
    private String status = "SETTLED";

    @Column(name = "paid_at", nullable = false)
    @Builder.Default
    private LocalDateTime paidAt = LocalDateTime.now();

    @Column(name = "recorded_by", length = 255)
    private String recordedBy;

    @Column(name = "reference_note", columnDefinition = "TEXT")
    private String referenceNote;

    @Column(name = "raw_webhook_hash", length = 128)
    private String rawWebhookHash;

    @NotAudited
    @Column(name = "deleted_at")
    private LocalDateTime deletedAt;

    @NotAudited
    @Column(name = "deleted_by", length = 255)
    private String deletedBy;
}
