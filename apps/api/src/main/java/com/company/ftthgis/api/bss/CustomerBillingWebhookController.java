package com.company.ftthgis.api.bss;

import com.company.ftthgis.domain.bss.service.SubscriberBillingService;
import lombok.RequiredArgsConstructor;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

import java.util.Map;

/**
 * Public multi-tenant BYO Payment Gateway webhook receiver (/api/v1/webhooks/customer-billing/{orgSlug}/{provider}).
 * Strictly fail-closed: validates provider-specific cryptographic signature/token against the target organization's
 * decrypted secret, enforces Redis + DB idempotency, and restricts invoice lookup strictly to that organization.
 */
@RestController
@RequestMapping("/api/v1/webhooks/customer-billing")
@RequiredArgsConstructor
public class CustomerBillingWebhookController {

    private final SubscriberBillingService billingService;

    @PostMapping("/{orgSlug}/{provider}")
    public ResponseEntity<Map<String, Object>> receiveWebhook(
            @PathVariable String orgSlug,
            @PathVariable String provider,
            @RequestBody String rawBody,
            @RequestHeader Map<String, String> headers) {
        return ResponseEntity.ok(billingService.handleProviderWebhook(orgSlug, provider, rawBody, headers));
    }
}
