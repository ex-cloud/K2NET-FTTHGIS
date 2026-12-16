package com.company.ftthgis.api.iot;

import com.company.ftthgis.domain.iot.dto.IotTelemetryReadingDto;
import com.company.ftthgis.domain.iot.service.IotTelemetryService;
import lombok.RequiredArgsConstructor;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

/**
 * Hardware IoT Sensor Telemetry Ingest Endpoint (/api/v1/public/iot/ingest).
 * Authenticated strictly by per-device 192-bit cryptographic X-Device-Token (SHA-256 hash lookup)
 * which binds every push exclusively to the owning (organization_id, project_id) device row.
 */
@RestController
@RequestMapping("/api/v1/public/iot")
@RequiredArgsConstructor
public class PublicIotIngestController {

    private final IotTelemetryService iotService;

    @PostMapping("/ingest")
    public ResponseEntity<IotTelemetryReadingDto> ingestReading(
            @RequestHeader(value = "X-Device-Token", required = false) String deviceToken,
            @RequestBody IotTelemetryReadingDto payload) {
        return ResponseEntity.ok(iotService.ingestWebhookReading(deviceToken, payload));
    }
}
