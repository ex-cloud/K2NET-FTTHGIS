package com.company.ftthgis.domain.field.entity;

import com.company.ftthgis.domain.tenant.entity.Organization;
import jakarta.persistence.*;
import lombok.*;

import java.time.OffsetDateTime;
import java.util.UUID;

@Entity
@Table(name = "field_live_locations")
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class FieldLiveLocation {

    @Id
    @GeneratedValue(strategy = GenerationType.UUID)
    private UUID id;

    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "organization_id", nullable = false)
    private Organization organization;

    @Column(name = "project_id", nullable = false)
    private UUID projectId;

    @Column(name = "technician_user_id", nullable = false)
    private UUID technicianUserId;

    @Column(name = "technician_label", length = 160)
    private String technicianLabel;

    @Column(name = "device_id")
    private UUID deviceId;

    @Column(name = "latitude", nullable = false)
    private Double latitude;

    @Column(name = "longitude", nullable = false)
    private Double longitude;

    @Column(name = "accuracy_meters")
    private Double accuracyMeters;

    @Column(name = "heading")
    private Double heading;

    @Column(name = "speed_mps")
    private Double speedMps;

    @Column(name = "battery_pct")
    private Integer batteryPct;

    @Builder.Default
    @Column(name = "duty_status", nullable = false, length = 24)
    private String dutyStatus = "ON_DUTY";

    @Builder.Default
    @Column(name = "mock_location_detected", nullable = false)
    private Boolean mockLocationDetected = false;

    @Column(name = "recorded_at", nullable = false)
    private OffsetDateTime recordedAt;

    @Column(name = "expires_at", nullable = false)
    private OffsetDateTime expiresAt;
}
