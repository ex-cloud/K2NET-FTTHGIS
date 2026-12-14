package com.company.ftthgis.domain.network.entity;

import com.company.ftthgis.domain.common.BaseEntity;
import jakarta.persistence.*;
import lombok.*;
import lombok.experimental.SuperBuilder;
import org.hibernate.envers.Audited;
import org.locationtech.jts.geom.Point;

import java.util.UUID;

@Entity
@Table(name = "otdr_fault_traces")
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@SuperBuilder
@Audited
public class OtdrFaultTrace extends BaseEntity {

    @Id
    @GeneratedValue(strategy = GenerationType.UUID)
    private UUID id;

    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "cable_id", nullable = false)
    private FiberCable cable;

    @Column(name = "source_node_id")
    private UUID sourceNodeId;

    @Column(name = "trace_filename", length = 255)
    private String traceFilename;

    @Column(name = "sor_format_version", length = 32)
    private String sorFormatVersion;

    @Column(name = "wavelength_nm")
    private Integer wavelengthNm;

    @Column(name = "fault_distance_meters", nullable = false)
    private Double faultDistanceMeters;

    @Column(name = "cable_length_meters")
    private Double cableLengthMeters;

    @Column(name = "total_loss_db")
    private Double totalLossDb;

    @Column(name = "reflectance_db")
    private Double reflectanceDb;

    @Column(name = "fault_lat")
    private Double faultLat;

    @Column(name = "fault_lng")
    private Double faultLng;

    @Column(name = "fault_geom", columnDefinition = "geometry(Point, 4326)")
    private Point faultGeom;

    @Column(name = "nearest_pole_code", length = 64)
    private String nearestPoleCode;

    @Column(name = "nearest_closure_code", length = 64)
    private String nearestClosureCode;

    @Column(nullable = false, length = 32)
    @Builder.Default
    private String status = "DETECTED";

    @Column(name = "linked_task_id")
    private UUID linkedTaskId;

    @Column(columnDefinition = "TEXT")
    private String notes;
}
