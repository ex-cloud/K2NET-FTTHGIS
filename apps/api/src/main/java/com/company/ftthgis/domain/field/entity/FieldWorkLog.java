package com.company.ftthgis.domain.field.entity;

import com.company.ftthgis.domain.tenant.entity.OrganizationAwareEntity;
import jakarta.persistence.*;
import lombok.*;
import lombok.experimental.SuperBuilder;
import org.hibernate.envers.Audited;

import java.time.OffsetDateTime;
import java.util.UUID;

@Entity
@Table(
        name = "field_work_logs",
        uniqueConstraints = {
                @UniqueConstraint(name = "uq_field_work_logs_org_mutation", columnNames = {"organization_id", "client_mutation_id"})
        }
)
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@SuperBuilder
@Audited
public class FieldWorkLog extends OrganizationAwareEntity {

    @Id
    @GeneratedValue(strategy = GenerationType.UUID)
    private UUID id;

    @Column(name = "project_id", nullable = false)
    private UUID projectId;

    @Column(name = "task_id")
    private UUID taskId;

    @Column(name = "technician_user_id", nullable = false)
    private UUID technicianUserId;

    @Column(name = "action_type", nullable = false, length = 32)
    private String actionType;

    @Column(name = "latitude")
    private Double latitude;

    @Column(name = "longitude")
    private Double longitude;

    @Column(name = "gps_accuracy_meters")
    private Double gpsAccuracyMeters;

    @Column(name = "distance_to_target_meters")
    private Double distanceToTargetMeters;

    @Builder.Default
    @Column(name = "geofence_warning", nullable = false)
    private Boolean geofenceWarning = false;

    @Column(name = "optical_rx_dbm")
    private Double opticalRxDbm;

    @Builder.Default
    @Column(name = "measurement_source", nullable = false, length = 32)
    private String measurementSource = "MANUAL";

    @Column(name = "measurement_device_name", length = 128)
    private String measurementDeviceName;

    @Builder.Default
    @Column(name = "mock_location_detected", nullable = false)
    private Boolean mockLocationDetected = false;

    @Column(name = "ont_serial_number", length = 128)
    private String ontSerialNumber;

    @Column(name = "photo_object_key", length = 512)
    private String photoObjectKey;

    @Column(name = "notes", columnDefinition = "TEXT")
    private String notes;

    @Column(name = "device_recorded_at", nullable = false)
    private OffsetDateTime deviceRecordedAt;

    @Column(name = "synced_at", nullable = false)
    private OffsetDateTime syncedAt;

    @Builder.Default
    @Column(name = "sync_status", nullable = false, length = 32)
    private String syncStatus = "APPLIED";

    @Column(name = "client_mutation_id", nullable = false)
    private UUID clientMutationId;

    @Version
    @Builder.Default
    @Column(name = "version", nullable = false)
    private Long version = 0L;
}
