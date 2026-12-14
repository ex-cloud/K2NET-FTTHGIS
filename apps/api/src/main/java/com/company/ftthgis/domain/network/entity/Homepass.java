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

import java.time.LocalDateTime;
import java.util.UUID;

@Entity
@Table(name = "homepasses")
@SQLDelete(sql = "UPDATE homepasses SET deleted_at = NOW() WHERE id = ?")
@SQLRestriction("deleted_at IS NULL")
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@SuperBuilder
@Audited
public class Homepass extends BaseEntity {

    @Id
    @GeneratedValue(strategy = GenerationType.UUID)
    private UUID id;

    @Column(nullable = false, length = 64)
    private String code;

    @Column(length = 150)
    private String name;

    @Column(nullable = false, columnDefinition = "TEXT")
    private String address;

    @Column(name = "building_type", nullable = false, length = 32)
    @Builder.Default
    private String buildingType = "RESIDENTIAL";

    @Column(nullable = false, length = 32)
    @Builder.Default
    private String status = "COVERED";

    @Column(name = "nearest_odp_id")
    private UUID nearestOdpId;

    @Column(name = "converted_customer_id")
    private UUID convertedCustomerId;

    @Column(name = "estimated_drop_meters")
    private Double estimatedDropMeters;

    @Column(name = "estimated_rx_dbm")
    private Double estimatedRxDbm;

    @Column(name = "lead_name", length = 150)
    private String leadName;

    @Column(name = "lead_phone", length = 32)
    private String leadPhone;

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
