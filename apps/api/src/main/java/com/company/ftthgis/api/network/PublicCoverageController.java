package com.company.ftthgis.api.network;

import com.company.ftthgis.domain.network.dto.FeasibilityCheckRequest;
import com.company.ftthgis.domain.network.dto.FeasibilityCheckResponse;
import com.company.ftthgis.domain.network.service.HomepassFeasibilityService;
import com.company.ftthgis.domain.tenant.entity.Organization;
import com.company.ftthgis.domain.tenant.repository.OrganizationRepository;
import com.company.ftthgis.service.TenantPackageSubscriptionService;
import jakarta.persistence.EntityNotFoundException;
import lombok.RequiredArgsConstructor;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

import java.util.LinkedHashMap;
import java.util.Map;

@RestController
@RequestMapping("/api/v1/public/coverage-check")
@RequiredArgsConstructor
public class PublicCoverageController {

    private final HomepassFeasibilityService homepassService;
    private final OrganizationRepository organizationRepository;
    private final TenantPackageSubscriptionService subscriptionService;

    @GetMapping("/{orgSlug}")
    public ResponseEntity<Map<String, Object>> getPublicCoverageWidgetInfo(@PathVariable String orgSlug) {
        Organization org = organizationRepository.findBySlug(orgSlug)
                .orElseThrow(() -> new EntityNotFoundException("Organization not found: " + orgSlug));
        boolean enabled = subscriptionService.hasActiveFeature(
                org.getId(), HomepassFeasibilityService.COVERAGE_WIDGET_FEATURE_KEY);
        Map<String, Object> info = new LinkedHashMap<>();
        info.put("orgSlug", org.getSlug());
        info.put("orgName", org.getName());
        info.put("enabled", enabled);
        return ResponseEntity.ok(info);
    }

    @PostMapping("/{orgSlug}")
    public ResponseEntity<FeasibilityCheckResponse> checkPublicCoverage(
            @PathVariable String orgSlug,
            @RequestBody FeasibilityCheckRequest request) {
        return ResponseEntity.ok(homepassService.checkPublicCoverageByOrgSlug(orgSlug, request));
    }
}
