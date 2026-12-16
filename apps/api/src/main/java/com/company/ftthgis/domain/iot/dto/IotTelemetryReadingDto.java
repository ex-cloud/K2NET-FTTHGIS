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
public class IotTelemetryReadingDto {
    private UUID id;
    private UUID deviceId;
    private String deviceCode;
    private String assetType;
    private String assetCode;
    private String source;
    private String severity;
    private Boolean acPowerPresent;
    private BigDecimal dcVoltageV;
    private BigDecimal batterySocPct;
    private Boolean gensetRunning;
    private BigDecimal temperatureC;
    private BigDecimal humidityPct;
    private Boolean doorOpen;
    private Boolean waterFloodDetected;
    private String alertMessage;
    private LocalDateTime recordedAt;
}
