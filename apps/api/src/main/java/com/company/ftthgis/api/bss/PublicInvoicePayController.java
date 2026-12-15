package com.company.ftthgis.api.bss;

import com.company.ftthgis.domain.bss.dto.PublicInvoicePayDto;
import com.company.ftthgis.domain.bss.service.SubscriberBillingService;
import lombok.RequiredArgsConstructor;
import org.springframework.http.CacheControl;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

/**
 * Unauthenticated Public Magic-Link Customer Payment Portal (/api/v1/public/pay/{token}).
 * Secured by 256-bit cryptographic random token, strict PII masking, and Kong IP rate-limiting.
 */
@RestController
@RequestMapping("/api/v1/public/pay")
@RequiredArgsConstructor
public class PublicInvoicePayController {

    private final SubscriberBillingService billingService;

    @GetMapping("/{token}")
    public ResponseEntity<PublicInvoicePayDto> getPublicInvoice(@PathVariable String token) {
        return ResponseEntity.ok()
                .cacheControl(CacheControl.noStore())
                .body(billingService.getPublicInvoiceByToken(token));
    }

    @PostMapping("/{token}/checkout")
    public ResponseEntity<PublicInvoicePayDto> initiatePublicCheckout(@PathVariable String token) {
        return ResponseEntity.ok()
                .cacheControl(CacheControl.noStore())
                .body(billingService.initiatePublicCheckout(token));
    }
}
