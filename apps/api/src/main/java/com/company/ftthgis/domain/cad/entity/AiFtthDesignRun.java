package com.company.ftthgis.domain.cad.entity;

import com.company.ftthgis.domain.tenant.entity.Organization;
import com.company.ftthgis.domain.tenant.entity.Project;
import jakarta.persistence.*;
import lombok.*;
import org.hibernate.annotations.SQLDelete;
import org.hibernate.annotations.SQLRestriction;
import org.hibernate.envers.Audited;
import org.hibernate.envers.RelationTargetAuditMode;
import org.springframework.data.annotation.CreatedBy;
import org.springframework.data.annotation.CreatedDate;
import org.springframework.data.annotation.LastModifiedBy;
import org.springframework.data.annotation.LastModifiedDate;
import org.springframework.data.jpa.domain.support.AuditingEntityListener;

import java.math.BigDecimal;
import java.time.OffsetDateTime;
import java.util.UUID;

@Entity
@Table(name = "ai_ftth_design_runs")
@SQLDelete(sql = "UPDATE ai_ftth_design_runs SET deleted_at = NOW() WHERE id = ?")
@SQLRestriction("deleted_at IS NULL")
@EntityListeners(AuditingEntityListener.class)
@Audited
@Getter
@Setter
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class AiFtthDesignRun {

    @Id
    @GeneratedValue(strategy = GenerationType.UUID)
    private UUID id;

    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "organization_id", nullable = false)
    @Audited(targetAuditMode = RelationTargetAuditMode.NOT_AUDITED)
    private Organization organization;

    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "project_id", nullable = false)
    @Audited(targetAuditMode = RelationTargetAuditMode.NOT_AUDITED)
    private Project project;

    @Column(name = "zone_id")
    private UUID zoneId;

    @Column(name = "workspace_id")
    private UUID workspaceId;

    @Column(name = "run_code", nullable = false, length = 64)
    private String runCode;

    @Column(nullable = false, length = 180)
    private String name;

    @Column(name = "input_mode", nullable = false, length = 40)
    @Builder.Default
    private String inputMode = "EXISTING_HOMEPASSES";

    @Column(name = "splitter_ratio", nullable = false)
    @Builder.Default
    private Integer splitterRatio = 8;

    @Column(name = "spare_ports", nullable = false)
    @Builder.Default
    private Integer sparePorts = 2;

    @Column(name = "max_drop_meters", nullable = false)
    @Builder.Default
    private Double maxDropMeters = 150.0;

    @Column(name = "pole_spacing_meters", nullable = false)
    @Builder.Default
    private Double poleSpacingMeters = 45.0;

    @Column(name = "optical_budget_class", nullable = false, length = 24)
    @Builder.Default
    private String opticalBudgetClass = "CLASS_B_PLUS";

    @Column(name = "homepass_count", nullable = false)
    @Builder.Default
    private Integer homepassCount = 0;

    @Column(name = "odc_count", nullable = false)
    @Builder.Default
    private Integer odcCount = 0;

    @Column(name = "odp_count", nullable = false)
    @Builder.Default
    private Integer odpCount = 0;

    @Column(name = "pole_count", nullable = false)
    @Builder.Default
    private Integer poleCount = 0;

    @Column(name = "distribution_cable_meters", nullable = false)
    @Builder.Default
    private Double distributionCableMeters = 0.0;

    @Column(name = "drop_cable_meters", nullable = false)
    @Builder.Default
    private Double dropCableMeters = 0.0;

    @Column(name = "worst_attenuation_db", nullable = false)
    @Builder.Default
    private Double worstAttenuationDb = 0.0;

    @Column(name = "worst_ont_rx_dbm", nullable = false)
    @Builder.Default
    private Double worstOntRxDbm = 0.0;

    @Column(name = "link_budget_status", nullable = false, length = 20)
    @Builder.Default
    private String linkBudgetStatus = "PASS";

    @Column(name = "estimated_capex_idr", nullable = false, precision = 16, scale = 2)
    @Builder.Default
    private BigDecimal estimatedCapexIdr = BigDecimal.ZERO;

    @Column(name = "capex_per_homepass_idr", nullable = false, precision = 16, scale = 2)
    @Builder.Default
    private BigDecimal capexPerHomepassIdr = BigDecimal.ZERO;

    @Column(name = "recommended_ratio", nullable = false, length = 16)
    @Builder.Default
    private String recommendedRatio = "1:8";

    @Column(name = "recommendation_reason", columnDefinition = "TEXT")
    private String recommendationReason;

    @Column(name = "params_json", nullable = false, columnDefinition = "TEXT")
    @Builder.Default
    private String paramsJson = "{}";

    @Column(name = "scenarios_json", nullable = false, columnDefinition = "TEXT")
    @Builder.Default
    private String scenariosJson = "{}";

    @Column(name = "draft_items_json", nullable = false, columnDefinition = "TEXT")
    @Builder.Default
    private String draftItemsJson = "[]";

    @Column(nullable = false, length = 24)
    @Builder.Default
    private String status = "COMPLETED";

    @CreatedDate
    @Column(name = "created_at", nullable = false, updatable = false)
    private OffsetDateTime createdAt;

    @CreatedBy
    @Column(name = "created_by", length = 255, updatable = false)
    private String createdBy;

    @LastModifiedDate
    @Column(name = "updated_at", nullable = false)
    private OffsetDateTime updatedAt;

    @LastModifiedBy
    @Column(name = "updated_by", length = 255)
    private String updatedBy;

    @Column(name = "deleted_at")
    private OffsetDateTime deletedAt;
}
