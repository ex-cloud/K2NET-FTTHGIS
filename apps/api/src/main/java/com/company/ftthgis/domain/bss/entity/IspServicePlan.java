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
@Table(name = "isp_service_plans")
@SQLDelete(sql = "UPDATE isp_service_plans SET deleted_at = NOW() WHERE id = ?")
@SQLRestriction("deleted_at IS NULL")
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@SuperBuilder
@Audited
public class IspServicePlan extends OrganizationAwareEntity {

    @Id
    @GeneratedValue(strategy = GenerationType.UUID)
    private UUID id;

    @Column(nullable = false, length = 64)
    private String code;

    @Column(nullable = false, length = 150)
    private String name;

    @Column(columnDefinition = "TEXT")
    private String description;

    @Column(name = "plan_type", nullable = false, length = 32)
    @Builder.Default
    private String planType = "RESIDENTIAL";

    @Column(name = "download_mbps", nullable = false)
    @Builder.Default
    private Integer downloadMbps = 20;

    @Column(name = "upload_mbps", nullable = false)
    @Builder.Default
    private Integer uploadMbps = 10;

    @Column(name = "burst_download_mbps")
    private Integer burstDownloadMbps;

    @Column(name = "burst_upload_mbps")
    private Integer burstUploadMbps;

    @Column(name = "fup_quota_gb")
    private Integer fupQuotaGb;

    @Column(name = "monthly_price", nullable = false, precision = 15, scale = 2)
    @Builder.Default
    private BigDecimal monthlyPrice = BigDecimal.ZERO;

    @Column(nullable = false, length = 8)
    @Builder.Default
    private String currency = "IDR";

    @Column(name = "billing_cycle", nullable = false, length = 24)
    @Builder.Default
    private String billingCycle = "MONTHLY";

    @Column(name = "grace_days", nullable = false)
    @Builder.Default
    private Integer graceDays = 7;

    @Column(name = "sla_target_percent", nullable = false, precision = 5, scale = 2)
    @Builder.Default
    private BigDecimal slaTargetPercent = new BigDecimal("99.00");

    @Column(name = "radius_profile_name", length = 128)
    private String radiusProfileName;

    @Column(name = "isolation_profile_name", length = 128)
    private String isolationProfileName;

    @Column(name = "is_active", nullable = false)
    @Builder.Default
    private Boolean isActive = Boolean.TRUE;

    @NotAudited
    @Column(name = "deleted_at")
    private LocalDateTime deletedAt;

    @NotAudited
    @Column(name = "deleted_by")
    private String deletedBy;
}
