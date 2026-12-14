package com.company.ftthgis.domain.network.entity;

import com.company.ftthgis.domain.common.BaseEntity;
import jakarta.persistence.*;
import lombok.*;
import lombok.experimental.SuperBuilder;
import org.hibernate.annotations.SQLDelete;
import org.hibernate.annotations.SQLRestriction;
import org.hibernate.envers.Audited;
import org.hibernate.envers.NotAudited;
import org.locationtech.jts.geom.Point;

import java.math.BigDecimal;
import java.time.LocalDateTime;
import java.util.UUID;

@Entity
@Table(name = "network_poles")
@SQLDelete(sql = "UPDATE network_poles SET deleted_at = NOW() WHERE id = ?")
@SQLRestriction("deleted_at IS NULL")
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@SuperBuilder
@Audited
public class NetworkPole extends BaseEntity {

    @Id
    @GeneratedValue(strategy = GenerationType.UUID)
    private UUID id;

    @Column(nullable = false, length = 64)
    private String code;

    @Column(nullable = false, length = 150)
    private String name;

    @Column(name = "ownership_type", nullable = false, length = 32)
    @Builder.Default
    private String ownershipType = "OWN";

    @Column(name = "structure_type", nullable = false, length = 32)
    @Builder.Default
    private String structureType = "STEEL_POLE";

    @Column(name = "height_meters", nullable = false)
    @Builder.Default
    private Double heightMeters = 7.0;

    @Column(name = "monthly_row_fee", nullable = false, precision = 15, scale = 2)
    @Builder.Default
    private BigDecimal monthlyRowFee = BigDecimal.ZERO;

    @Column(columnDefinition = "TEXT")
    private String address;

    @Column(nullable = false, length = 32)
    @Builder.Default
    private String status = "ACTIVE";

    @Column(nullable = false, columnDefinition = "geometry(Point, 4326)")
    private Point geom;

    @Column(columnDefinition = "TEXT")
    private String notes;

    @NotAudited
    @Column(name = "deleted_at")
    private LocalDateTime deletedAt;

    @NotAudited
    @Column(name = "deleted_by")
    private String deletedBy;
}
