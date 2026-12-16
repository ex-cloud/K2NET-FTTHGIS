package com.company.ftthgis.domain.iot.entity;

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
import java.time.LocalDateTime;
import java.util.UUID;

@Entity
@Table(name = "iot_telemetry_devices")
@Audited
@EntityListeners(AuditingEntityListener.class)
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class IotTelemetryDevice {

    @Id
    @GeneratedValue(strategy = GenerationType.UUID)
    private UUID id;

    @ManyToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "organization_id", nullable = false)
    @Audited(targetAuditMode = RelationTargetAuditMode.NOT_AUDITED)
    private Organization organization;

    @ManyToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "project_id", nullable = false)
    @Audited(targetAuditMode = RelationTargetAuditMode.NOT_AUDITED)
    private Project project;

    @Column(name = "asset_type", nullable = false, length = 16)
    private String assetType;

    @Column(name = "asset_id", nullable = false)
    private UUID assetId;

    @Column(name = "asset_code", nullable = false, length = 120)
    private String assetCode;

    @Column(name = "device_code", nullable = false, length = 80)
    private String deviceCode;

    @Column(name = "name", nullable = false, length = 160)
    private String name;

    @Column(name = "sensor_kind", nullable = false, length = 32)
    @Builder.Default
    private String sensorKind = "POP_POWER_RECTIFIER";

    @Column(name = "ingest_token_hash", nullable = false, length = 64)
    private String ingestTokenHash;

    @Column(name = "ingest_token_prefix", nullable = false, length = 16)
    private String ingestTokenPrefix;

    @Column(name = "snmp_host", length = 120)
    private String snmpHost;

    @Column(name = "snmp_port", nullable = false)
    @Builder.Default
    private Integer snmpPort = 161;

    @Column(name = "snmp_community_enc", columnDefinition = "TEXT")
    private String snmpCommunityEnc;

    @Column(name = "status", nullable = false, length = 24)
    @Builder.Default
    private String status = "UNPOLLED";

    @Column(name = "ac_power_present")
    private Boolean acPowerPresent;

    @Column(name = "dc_voltage_v", precision = 6, scale = 2)
    private BigDecimal dcVoltageV;

    @Column(name = "battery_soc_pct", precision = 5, scale = 2)
    private BigDecimal batterySocPct;

    @Column(name = "genset_running")
    private Boolean gensetRunning;

    @Column(name = "temperature_c", precision = 5, scale = 2)
    private BigDecimal temperatureC;

    @Column(name = "humidity_pct", precision = 5, scale = 2)
    private BigDecimal humidityPct;

    @Column(name = "door_open")
    private Boolean doorOpen;

    @Column(name = "water_flood_detected")
    private Boolean waterFloodDetected;

    @Column(name = "last_alarm_message", columnDefinition = "TEXT")
    private String lastAlarmMessage;

    @Column(name = "last_seen_at")
    private LocalDateTime lastSeenAt;

    @Column(name = "notes", columnDefinition = "TEXT")
    private String notes;

    @CreatedDate
    @Column(name = "created_at", nullable = false, updatable = false)
    private LocalDateTime createdAt;

    @LastModifiedDate
    @Column(name = "updated_at", nullable = false)
    private LocalDateTime updatedAt;

    @CreatedBy
    @Column(name = "created_by")
    private String createdBy;

    @LastModifiedBy
    @Column(name = "updated_by")
    private String updatedBy;
}
