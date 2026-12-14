package com.company.ftthgis.api.bss;

import com.company.ftthgis.config.security.SpatialSecurityEvaluator;
import com.company.ftthgis.domain.bss.dto.SubscriberSubscriptionDto;
import com.company.ftthgis.domain.bss.service.SubscriberSubscriptionService;
import lombok.RequiredArgsConstructor;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.*;

import java.util.Map;
import java.util.UUID;

@RestController
@RequestMapping("/api/v1/bss/subscriptions")
@RequiredArgsConstructor
public class SubscriberSubscriptionController {

    private final SubscriberSubscriptionService subscriptionService;
    private final SpatialSecurityEvaluator spatialSecurityEvaluator;

    @GetMapping
    @PreAuthorize("hasAuthority('subscribers.billing.view') or hasAuthority('billing.view') or hasAuthority('network.view')")
    public ResponseEntity<Page<SubscriberSubscriptionDto>> listSubscriptions(
            @RequestParam(required = false) UUID projectId,
            @RequestParam(required = false) UUID planId,
            @RequestParam(required = false) String status,
            @RequestParam(required = false) String search,
            Pageable pageable) {
        if (projectId != null && !spatialSecurityEvaluator.hasProjectPermission(projectId, "network.view")) {
            throw new AccessDeniedException("Not authorized to view subscriptions for this project");
        }
        return ResponseEntity.ok(subscriptionService.listSubscriptions(projectId, planId, status, search, pageable));
    }

    @GetMapping("/summary")
    @PreAuthorize("hasAuthority('subscribers.billing.view') or hasAuthority('billing.view') or hasAuthority('network.view')")
    public ResponseEntity<Map<String, Object>> getSummary(@RequestParam(required = false) UUID projectId) {
        if (projectId != null && !spatialSecurityEvaluator.hasProjectPermission(projectId, "network.view")) {
            throw new AccessDeniedException("Not authorized to view subscription summary for this project");
        }
        return ResponseEntity.ok(subscriptionService.getSummary(projectId));
    }

    @PostMapping
    @PreAuthorize("hasAuthority('subscribers.billing.manage') or hasAuthority('billing.manage') or hasAuthority('network.manage')")
    public ResponseEntity<SubscriberSubscriptionDto> createSubscription(@RequestBody SubscriberSubscriptionDto dto) {
        if (dto != null && dto.getProjectId() != null
                && !spatialSecurityEvaluator.hasProjectPermission(dto.getProjectId(), "network.manage")
                && !spatialSecurityEvaluator.hasProjectPermission(dto.getProjectId(), "subscribers.billing.manage")) {
            throw new AccessDeniedException("Not authorized to assign subscriptions in this project");
        }
        return ResponseEntity.status(HttpStatus.CREATED).body(subscriptionService.createSubscription(dto));
    }

    @PutMapping("/{id}")
    @PreAuthorize("hasAuthority('subscribers.billing.manage') or hasAuthority('billing.manage') or hasAuthority('network.manage')")
    public ResponseEntity<SubscriberSubscriptionDto> updateSubscription(
            @PathVariable UUID id,
            @RequestBody SubscriberSubscriptionDto dto) {
        return ResponseEntity.ok(subscriptionService.updateSubscription(id, dto));
    }

    @PostMapping("/{id}/{action}")
    @PreAuthorize("hasAuthority('subscribers.billing.manage') or hasAuthority('billing.manage') or hasAuthority('network.manage')")
    public ResponseEntity<SubscriberSubscriptionDto> transitionLifecycle(
            @PathVariable UUID id,
            @PathVariable String action,
            @RequestBody(required = false) Map<String, String> body) {
        String reason = body != null ? body.get("reason") : null;
        return ResponseEntity.ok(subscriptionService.transitionLifecycle(id, action, reason));
    }
}
