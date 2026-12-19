package com.company.ftthgis.domain.wholesale.entity;

import jakarta.persistence.*;
import lombok.*;
import org.hibernate.annotations.SQLDelete;
import org.hibernate.annotations.SQLRestriction;
import org.hibernate.envers.Audited;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.UUID;

@Entity
@Table(name = "wholesale_fiber_leases")
@SQLDelete(sql = "UPDATE wholesale_fiber_leases SET deleted_at = NOW() WHERE id = ?")
@SQLRestriction("deleted_at IS NULL")
@Audited
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class WholesaleFiberLease {

    @Id
    @GeneratedValue(strategy = GenerationType.UUID)
    private UUID id;

    @Column(name = "organization_id", nullable = false)
    private UUID organizationId;

    @Column(name = "project_id")
    private UUID projectId;

    @Column(name = "contract_number", nullable = false, length = 64)
    private String contractNumber;

    @Column(name = "lessee_company_name", nullable = false, length = 180)
    private String lesseeCompanyName;

    @Column(name = "lessee_contact_name", length = 120)
    private String lesseeContactName;

    @Column(name = "lessee_contact_email", length = 180)
    private String lesseeContactEmail;

    @Column(name = "lessee_contact_phone", length = 40)
    private String lesseeContactPhone;

    @Column(name = "lease_type", nullable = false, length = 24)
    @Builder.Default
    private String leaseType = "DARK_FIBER"; // DARK_FIBER, SUB_DUCT, BACKHAUL_LAMBDA

    @Column(name = "duct_space_meters")
    private Double ductSpaceMeters;

    @Column(name = "a_end_label", length = 180)
    private String aEndLabel;

    @Column(name = "z_end_label", length = 180)
    private String zEndLabel;

    @Column(name = "sla_availability_pct", nullable = false, precision = 5, scale = 2)
    @Builder.Default
    private BigDecimal slaAvailabilityPct = new BigDecimal("99.90");

    @Column(name = "monthly_recurring_idr", nullable = false, precision = 15, scale = 2)
    @Builder.Default
    private BigDecimal monthlyRecurringIdr = BigDecimal.ZERO;

    @Column(name = "otc_idr", nullable = false, precision = 15, scale = 2)
    @Builder.Default
    private BigDecimal otcIdr = BigDecimal.ZERO;

    @Column(name = "start_date", nullable = false)
    private LocalDate startDate;

    @Column(name = "end_date")
    private LocalDate endDate;

    @Column(name = "status", nullable = false, length = 24)
    @Builder.Default
    private String status = "ACTIVE"; // DRAFT, ACTIVE, SUSPENDED, TERMINATED, EXPIRED

    @Column(name = "notes", columnDefinition = "TEXT")
    private String notes;

    @Column(name = "created_at", nullable = false)
    private OffsetDateTime createdAt;

    @Column(name = "created_by", length = 255)
    private String createdBy;

    @Column(name = "updated_at", nullable = false)
    private OffsetDateTime updatedAt;

    @Column(name = "updated_by", length = 255)
    private String updatedBy;

    @Column(name = "deleted_at")
    private OffsetDateTime deletedAt;

    @PrePersist
    protected void onCreate() {
        OffsetDateTime now = OffsetDateTime.now(ZoneOffset.UTC);
        if (createdAt == null) createdAt = now;
        if (updatedAt == null) updatedAt = now;
        if (leaseType == null || leaseType.isBlank()) leaseType = "DARK_FIBER";
        if (status == null || status.isBlank()) status = "ACTIVE";
        if (slaAvailabilityPct == null) slaAvailabilityPct = new BigDecimal("99.90");
        if (monthlyRecurringIdr == null) monthlyRecurringIdr = BigDecimal.ZERO;
        if (otcIdr == null) otcIdr = BigDecimal.ZERO;
    }

    @PreUpdate
    protected void onUpdate() {
        updatedAt = OffsetDateTime.now(ZoneOffset.UTC);
    }
}
