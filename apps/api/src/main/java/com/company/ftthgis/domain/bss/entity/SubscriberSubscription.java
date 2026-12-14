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
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.UUID;

@Entity
@Table(name = "subscriber_subscriptions")
@SQLDelete(sql = "UPDATE subscriber_subscriptions SET deleted_at = NOW() WHERE id = ?")
@SQLRestriction("deleted_at IS NULL")
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@SuperBuilder
@Audited
public class SubscriberSubscription extends BaseEntity {

    @Id
    @GeneratedValue(strategy = GenerationType.UUID)
    private UUID id;

    @ManyToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "customer_id", nullable = false)
    private Customer customer;

    @ManyToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "plan_id", nullable = false)
    private IspServicePlan plan;

    @Column(name = "contract_number", nullable = false, length = 64)
    private String contractNumber;

    @Column(name = "pppoe_username", length = 128)
    private String pppoeUsername;

    @Column(name = "pppoe_password_enc", columnDefinition = "TEXT")
    private String pppoePasswordEnc;

    @Column(name = "ont_serial_number", length = 64)
    private String ontSerialNumber;

    @Column(name = "vlan_id")
    private Integer vlanId;

    @Column(name = "static_ip", length = 64)
    private String staticIp;

    @Column(name = "monthly_price_override", precision = 15, scale = 2)
    private BigDecimal monthlyPriceOverride;

    @Column(name = "billing_day", nullable = false)
    @Builder.Default
    private Integer billingDay = 1;

    @Column(name = "activated_at")
    private LocalDateTime activatedAt;

    @Column(name = "next_billing_date")
    private LocalDate nextBillingDate;

    @Column(name = "isolated_at")
    private LocalDateTime isolatedAt;

    @Column(name = "terminated_at")
    private LocalDateTime terminatedAt;

    @Column(nullable = false, length = 32)
    @Builder.Default
    private String status = "PENDING_INSTALL";

    @Column(columnDefinition = "TEXT")
    private String notes;

    @NotAudited
    @Column(name = "deleted_at")
    private LocalDateTime deletedAt;

    @NotAudited
    @Column(name = "deleted_by")
    private String deletedBy;
}
