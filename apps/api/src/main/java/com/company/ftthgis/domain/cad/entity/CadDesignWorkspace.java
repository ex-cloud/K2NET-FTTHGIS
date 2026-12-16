package com.company.ftthgis.domain.cad.entity;

import com.company.ftthgis.domain.tenant.entity.Organization;
import com.company.ftthgis.domain.tenant.entity.Project;
import jakarta.persistence.*;
import lombok.*;
import org.hibernate.envers.Audited;
import org.hibernate.envers.RelationTargetAuditMode;
import org.springframework.data.annotation.CreatedBy;
import org.springframework.data.annotation.CreatedDate;
import org.springframework.data.annotation.LastModifiedBy;
import org.springframework.data.annotation.LastModifiedDate;
import org.springframework.data.jpa.domain.support.AuditingEntityListener;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.UUID;

@Entity
@Table(name = "cad_design_workspaces")
@EntityListeners(AuditingEntityListener.class)
@Audited
@Getter
@Setter
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class CadDesignWorkspace {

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

    @Column(nullable = false, length = 80)
    private String code;

    @Column(nullable = false, length = 160)
    private String name;

    @Column(name = "design_stage", nullable = false, length = 24)
    @Builder.Default
    private String designStage = "HLD";

    @Column(nullable = false, length = 24)
    @Builder.Default
    private String status = "DRAFT";

    @Column(name = "surveyor_name", length = 160)
    private String surveyorName;

    @Column(name = "survey_date")
    private LocalDate surveyDate;

    @Column(name = "survey_notes", columnDefinition = "TEXT")
    private String surveyNotes;

    @Column(name = "target_pop_id")
    private UUID targetPopId;

    @Column(name = "target_olt_id")
    private UUID targetOltId;

    @Column(name = "default_basemap", nullable = false, length = 32)
    @Builder.Default
    private String defaultBasemap = "SATELLITE_HYBRID";

    @Column(name = "odp_coverage_radius_m", nullable = false)
    @Builder.Default
    private Integer odpCoverageRadiusM = 150;

    @Column(name = "optical_budget_class", nullable = false, length = 24)
    @Builder.Default
    private String opticalBudgetClass = "CLASS_B_PLUS";

    @Column(name = "default_pole_spacing_m", nullable = false)
    @Builder.Default
    private Integer defaultPoleSpacingM = 40;

    @Column(name = "draft_json", nullable = false, columnDefinition = "TEXT")
    @Builder.Default
    private String draftJson = "[]";

    @Column(name = "planned_nodes_count", nullable = false)
    @Builder.Default
    private Integer plannedNodesCount = 0;

    @Column(name = "planned_cables_count", nullable = false)
    @Builder.Default
    private Integer plannedCablesCount = 0;

    @Column(name = "planned_length_meters", nullable = false, precision = 12, scale = 2)
    @Builder.Default
    private BigDecimal plannedLengthMeters = BigDecimal.ZERO;

    @Column(name = "estimated_boq_idr", nullable = false, precision = 16, scale = 2)
    @Builder.Default
    private BigDecimal estimatedBoqIdr = BigDecimal.ZERO;

    @Column(name = "committed_assets_count", nullable = false)
    @Builder.Default
    private Integer committedAssetsCount = 0;

    @Column(name = "committed_at")
    private LocalDateTime committedAt;

    @Column(name = "committed_by", length = 255)
    private String committedBy;

    @CreatedDate
    @Column(name = "created_at", nullable = false, updatable = false)
    private LocalDateTime createdAt;

    @LastModifiedDate
    @Column(name = "updated_at", nullable = false)
    private LocalDateTime updatedAt;

    @CreatedBy
    @Column(name = "created_by", length = 255)
    private String createdBy;

    @LastModifiedBy
    @Column(name = "updated_by", length = 255)
    private String updatedBy;
}
