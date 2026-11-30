package com.company.ftthgis.api.system;

import com.company.ftthgis.api.security.dto.SystemApiTokenOverviewDto;
import com.company.ftthgis.service.tenantapi.TenantApiKeyService;
import lombok.RequiredArgsConstructor;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;

/**
 * Control Plane read-only overview of tenant Service Account API Keys & Personal Access Tokens (ADR-0033).
 */
@RestController
@RequestMapping("/api/v1/system/security/api-tokens")
@RequiredArgsConstructor
public class SystemApiTokenOverviewController {

    private final TenantApiKeyService apiKeyService;

    @GetMapping("/overview")
    @PreAuthorize("hasAuthority('system.security.manage') or hasAuthority('system.security.policy.view') or hasAuthority('system.audit.view')")
    public ResponseEntity<List<SystemApiTokenOverviewDto>> getOverview() {
        return ResponseEntity.ok(apiKeyService.getSystemApiTokenOverview());
    }
}
