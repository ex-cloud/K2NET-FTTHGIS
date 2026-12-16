package com.company.ftthgis.api.analytics;

import com.company.ftthgis.domain.analytics.dto.ExecutiveIspAnalyticsDto;
import com.company.ftthgis.domain.analytics.service.ExecutiveIspAnalyticsService;
import lombok.RequiredArgsConstructor;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1/analytics/executive")
@RequiredArgsConstructor
public class ExecutiveIspAnalyticsController {

    private final ExecutiveIspAnalyticsService analyticsService;

    @GetMapping("/summary")
    @PreAuthorize("@tenantSecurity.hasEffectivePermission('analytics.view') or @tenantSecurity.hasEffectivePermission('report.view')")
    public ResponseEntity<ExecutiveIspAnalyticsDto> getSummary(@RequestParam(required = false) String period) {
        return ResponseEntity.ok(analyticsService.getExecutiveSummary(period));
    }
}
