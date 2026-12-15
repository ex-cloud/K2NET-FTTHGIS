package com.company.ftthgis.domain.outage.entity;

import com.company.ftthgis.domain.tenant.entity.Project;
import com.company.ftthgis.domain.tenant.entity.OrganizationAwareEntity;
import jakarta.persistence.*;
import lombok.*;
import lombok.experimental.SuperBuilder;
import org.hibernate.envers.Audited;

import java.time.LocalDateTime;
import java.util.UUID;

@Entity
@Table(name = "planned_maintenances")
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@SuperBuilder
@Audited
public class PlannedMaintenance extends OrganizationAwareEntity {

    @Id
    @GeneratedValue(strategy = GenerationType.UUID)
    private UUID id;

    @ManyToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "project_id", nullable = false)
    private Project project;

    @Column(name = "target_asset_type", nullable = false, length = 24)
    private String targetAssetType; // POP | OLT | PON_PORT | ODC | ODP

    @Column(name = "target_asset_id")
    private UUID targetAssetId;

    @Column(name = "target_asset_code", nullable = false, length = 120)
    private String targetAssetCode;

    @Column(nullable = false, length = 220)
    private String title;

    @Column(columnDefinition = "TEXT")
    private String description;

    @Column(name = "scheduled_start", nullable = false)
    private LocalDateTime scheduledStart;

    @Column(name = "scheduled_end", nullable = false)
    private LocalDateTime scheduledEnd;

    @Column(nullable = false, length = 24)
    @Builder.Default
    private String status = "SCHEDULED"; // SCHEDULED | IN_PROGRESS | COMPLETED | CANCELLED

    @Column(name = "notify_subscribers", nullable = false)
    @Builder.Default
    private Boolean notifySubscribers = Boolean.TRUE;

    @Column(name = "estimated_affected_count", nullable = false)
    @Builder.Default
    private Integer estimatedAffectedCount = 0;

    @Column(name = "wa_notified_at")
    private LocalDateTime waNotifiedAt;
}
