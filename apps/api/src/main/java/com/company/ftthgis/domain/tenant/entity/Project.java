package com.company.ftthgis.domain.tenant.entity;

import com.fasterxml.jackson.annotation.JsonIgnore;
import jakarta.persistence.*;
import lombok.*;
import lombok.experimental.SuperBuilder;
import org.hibernate.envers.Audited;
import org.hibernate.envers.NotAudited;
import org.hibernate.annotations.Cache;
import org.hibernate.annotations.CacheConcurrencyStrategy;
import org.hibernate.annotations.SQLDelete;
import org.hibernate.annotations.SQLRestriction;

import java.time.LocalDateTime;
import java.util.UUID;

@Entity
@Table(name = "projects")
@SQLDelete(sql = "UPDATE projects SET deleted_at = NOW(), status = 'DELETED' WHERE id = ?")
@SQLRestriction("deleted_at IS NULL")
@Cacheable
@Cache(usage = CacheConcurrencyStrategy.READ_WRITE)
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@SuperBuilder
@EqualsAndHashCode(callSuper = true)
@Audited
public class Project extends OrganizationAwareEntity {
    @Id
    @GeneratedValue(strategy = GenerationType.UUID)
    @Column(name = "id", nullable = false, unique = true)
    private UUID id;

    @NotAudited
    @Column(name = "deleted_at")
    private LocalDateTime deletedAt;

    @NotAudited
    @Column(name = "deleted_by")
    private String deletedBy;

    @Column(nullable = false)
    private String name;

    @Column(nullable = false)
    private String code;

    public enum ProjectStatus {
        ACTIVE,
        ARCHIVED,
        DELETED
    }

    @Column(columnDefinition = "TEXT")
    private String description;

    @Enumerated(EnumType.STRING)
    @Column(nullable = false, length = 50)
    @Builder.Default
    private ProjectStatus status = ProjectStatus.ACTIVE;

    @Column(name = "archived_at")
    private LocalDateTime archivedAt;

    @Column(name = "archived_by")
    private String archivedBy;

    @Column
    private String region;

    @Column(name = "boundary_geom", columnDefinition = "geometry(Polygon, 4326)")
    private org.locationtech.jts.geom.Polygon boundaryGeom;

    @JsonIgnore
    @OneToMany(mappedBy = "project", cascade = CascadeType.ALL, orphanRemoval = true)
    @NotAudited
    private java.util.Set<ProjectMember> members;

    // ── Live Aggregated Spatial Metrics (Populated by ProjectService.enrichProjectMetrics) ──
    @Transient
    private Long totalSubscribers;

    @Transient
    private Long onlineSubscribers;

    @Transient
    private Double cableLengthKm;

    @Transient
    private Long odcCount;

    @Transient
    private Long odpCount;

    @Transient
    private Long oltCount;

    @Transient
    private Long popCount;

    @Transient
    private Long poleCount;

    @Transient
    private Long homepassCount;

    @Transient
    private Long zoneCount;
}
