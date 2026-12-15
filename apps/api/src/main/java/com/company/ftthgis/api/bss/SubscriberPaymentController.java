package com.company.ftthgis.api.bss;

import com.company.ftthgis.domain.bss.dto.SubscriberPaymentDto;
import com.company.ftthgis.domain.bss.service.SubscriberBillingService;
import lombok.RequiredArgsConstructor;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.domain.Sort;
import org.springframework.data.web.PageableDefault;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.*;

import java.util.Map;
import java.util.UUID;

@RestController
@RequestMapping("/api/v1/bss/payments")
@RequiredArgsConstructor
public class SubscriberPaymentController {

    private final SubscriberBillingService billingService;

    @GetMapping
    @PreAuthorize("@tenantSecurity.hasEffectivePermission('subscribers.billing.view') or @tenantSecurity.hasEffectivePermission('billing.view')")
    public ResponseEntity<Page<SubscriberPaymentDto>> listPayments(
            @RequestParam(required = false) UUID projectId,
            @RequestParam(required = false) String paymentMethod,
            @RequestParam(required = false) String search,
            @PageableDefault(size = 50, sort = "paidAt", direction = Sort.Direction.DESC) Pageable pageable) {
        return ResponseEntity.ok(billingService.listPayments(projectId, paymentMethod, search, pageable));
    }

    @GetMapping("/summary")
    @PreAuthorize("@tenantSecurity.hasEffectivePermission('subscribers.billing.view') or @tenantSecurity.hasEffectivePermission('billing.view')")
    public ResponseEntity<Map<String, Object>> getSummary(@RequestParam(required = false) UUID projectId) {
        return ResponseEntity.ok(billingService.getPaymentSummary(projectId));
    }
}
