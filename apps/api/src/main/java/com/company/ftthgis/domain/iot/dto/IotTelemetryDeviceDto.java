package com.company.ftthgis.domain.iot.dto;

import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.math.BigDecimal;
import java.time.LocalDateTime;
import java.util.UUID;

@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class IotTelemetryDeviceDto {
    private UUID id;
    private UUID projectId;
    private String assetType;
    private UUID assetId;
    private String assetCode;
    private String deviceCode;
    private String name;
    private String sensorKind;
    private String ingestTokenPrefix;
    /** Populated strictly once upon creation or token rotation. Never returned on subsequent reads. */
    private String oneTimeIngestToken;
    private String snmpHost;
    private Integer snmpPort;
    /** Write-only on create/update; never returned in responses. */
    private String snmpCommunity;
    private boolean hasSnmpCommunity;
    private String status;
    private Boolean acPowerPresent;
    private BigDecimal dcVoltageV;
    private BigDecimal batterySocPct;
    private Boolean gensetRunning;
    private BigDecimal temperatureC;
    private BigDecimal humidityPct;
    private Boolean doorOpen;
    private Boolean waterFloodDetected;
    private String lastAlarmMessage;
    private LocalDateTime lastSeenAt;
    private String notes;
    private LocalDateTime updatedAt;
}
