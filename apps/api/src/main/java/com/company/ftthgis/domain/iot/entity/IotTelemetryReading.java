package com.company.ftthgis.domain.iot.entity;

import com.company.ftthgis.domain.tenant.entity.Organization;
import com.company.ftthgis.domain.tenant.entity.Project;
import jakarta.persistence.*;
import lombok.*;

import java.math.BigDecimal;
import java.time.LocalDateTime;
import java.util.UUID;

@Entity
@Table(name = "iot_telemetry_readings")
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class IotTelemetryReading {

    @Id
    @GeneratedValue(strategy = GenerationType.UUID)
    private UUID id;

    @ManyToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "organization_id", nullable = false)
    private Organization organization;

    @ManyToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "project_id", nullable = false)
    private Project project;

    @ManyToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "device_id", nullable = false)
    private IotTelemetryDevice device;

    @Column(name = "source", nullable = false, length = 24)
    @Builder.Default
    private String source = "WEBHOOK";

    @Column(name = "severity", nullable = false, length = 16)
    @Builder.Default
    private String severity = "NORMAL";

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

    @Column(name = "alert_message", columnDefinition = "TEXT")
    private String alertMessage;

    @Column(name = "recorded_at", nullable = false)
    @Builder.Default
    private LocalDateTime recordedAt = LocalDateTime.now();
}
