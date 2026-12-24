package com.company.ftthgis.domain.outage.entity;

import com.company.ftthgis.domain.tenant.entity.Project;
import com.company.ftthgis.domain.tenant.entity.OrganizationAwareEntity;
import jakarta.persistence.*;
import lombok.*;
import lombok.experimental.SuperBuilder;
import org.hibernate.annotations.JdbcTypeCode;
import org.hibernate.envers.Audited;
import org.hibernate.type.SqlTypes;

import java.time.LocalDateTime;
import java.util.UUID;

@Entity
@Table(name = "network_outages")
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@SuperBuilder
@Audited
public class NetworkOutage extends OrganizationAwareEntity {

    @Id
    @GeneratedValue(strategy = GenerationType.UUID)
    private UUID id;

    @ManyToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "project_id", nullable = false)
    private Project project;

    @Column(name = "root_asset_type", nullable = false, length = 24)
    private String rootAssetType; // POP | OLT | PON_PORT | ODC | ODP

    @Column(name = "root_asset_id", nullable = false)
    private UUID rootAssetId;

    @Column(name = "root_asset_code", nullable = false, length = 120)
    private String rootAssetCode;

    @Column(name = "root_asset_name", length = 200)
    private String rootAssetName;

    @Column(nullable = false, length = 220)
    private String title;

    @Column(columnDefinition = "TEXT")
    private String description;

    @Column(nullable = false, length = 24)
    @Builder.Default
    private String severity = "MAJOR"; // CRITICAL | MAJOR | MINOR

    @Column(nullable = false, length = 24)
    @Builder.Default
    private String status = "INVESTIGATING"; // INVESTIGATING | IDENTIFIED | MONITORING | RESOLVED

    @Column(name = "affected_customers_count", nullable = false)
    @Builder.Default
    private Integer affectedCustomersCount = 0;

    @Column(name = "affected_corporate_count", nullable = false)
    @Builder.Default
    private Integer affectedCorporateCount = 0;

    @Column(name = "reported_customer_count", nullable = false)
    @Builder.Default
    private Integer reportedCustomerCount = 0;

    @JdbcTypeCode(SqlTypes.JSON)
    @Column(name = "affected_customer_ids_json", columnDefinition = "jsonb", nullable = false)
    @Builder.Default
    private String affectedCustomerIdsJson = "[]";

    @Column(name = "wa_broadcast_status", nullable = false, length = 32)
    @Builder.Default
    private String waBroadcastStatus = "NOT_SENT";

    @Column(name = "wa_broadcast_count", nullable = false)
    @Builder.Default
    private Integer waBroadcastCount = 0;

    @Column(name = "wa_broadcast_at")
    private LocalDateTime waBroadcastAt;

    @Column(name = "linked_task_id")
    private UUID linkedTaskId;

    @Column(name = "started_at", nullable = false)
    @Builder.Default
    private LocalDateTime startedAt = LocalDateTime.now();

    @Column(name = "resolved_at")
    private LocalDateTime resolvedAt;

    @Column(name = "duration_minutes", nullable = false)
    @Builder.Default
    private Integer durationMinutes = 0;

    @Column(name = "root_cause_summary", columnDefinition = "TEXT")
    private String rootCauseSummary;
}
