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
@Table(name = "network_pops")
@SQLDelete(sql = "UPDATE network_pops SET deleted_at = NOW() WHERE id = ?")
@SQLRestriction("deleted_at IS NULL")
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@SuperBuilder
@Audited
public class NetworkPop extends BaseEntity {

    @Id
    @GeneratedValue(strategy = GenerationType.UUID)
    private UUID id;

    @Column(nullable = false, length = 64)
    private String code;

    @Column(nullable = false, length = 150)
    private String name;

    @Column(name = "site_type", nullable = false, length = 32)
    @Builder.Default
    private String siteType = "POP";

    @Column(columnDefinition = "TEXT")
    private String address;

    @Column(name = "rack_count", nullable = false)
    @Builder.Default
    private Integer rackCount = 1;

    @Column(name = "odf_port_capacity", nullable = false)
    @Builder.Default
    private Integer odfPortCapacity = 144;

    @Column(name = "power_source", nullable = false, length = 64)
    @Builder.Default
    private String powerSource = "PLN + Battery";

    @Column(nullable = false, length = 32)
    @Builder.Default
    private String status = "ACTIVE";

    @Column(columnDefinition = "geometry(Point, 4326)")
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
