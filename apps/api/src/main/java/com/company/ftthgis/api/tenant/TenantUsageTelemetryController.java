package com.company.ftthgis.api.tenant;

import com.company.ftthgis.api.tenant.dto.TenantUsageTelemetryDtos.TenantUsageTelemetryResponse;
import com.company.ftthgis.service.TenantUsageTelemetryService;
import lombok.RequiredArgsConstructor;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.*;

import java.util.UUID;

@RestController
@RequestMapping("/api/v1/organizations/{slug}/usage")
@RequiredArgsConstructor
public class TenantUsageTelemetryController {

    private final TenantUsageTelemetryService telemetryService;

    @GetMapping("/telemetry")
    @PreAuthorize("@tenantSecurity.hasEffectivePermission('billing.view') or @tenantSecurity.hasEffectivePermission('billing.manage') or @tenantSecurity.hasEffectivePermission('organizations.view')")
    public ResponseEntity<TenantUsageTelemetryResponse> getTelemetry(
            @PathVariable String slug,
            @RequestParam(defaultValue = "current_cycle") String period,
            @RequestParam(required = false) UUID projectId
    ) {
        return ResponseEntity.ok(telemetryService.getUsageTelemetry(slug, period, projectId));
    }
}
