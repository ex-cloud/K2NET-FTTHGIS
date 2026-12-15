package com.company.ftthgis.api.bss;

import com.company.ftthgis.domain.bss.dto.SubscriberInvoiceDto;
import com.company.ftthgis.domain.bss.dto.SubscriberPaymentDto;
import com.company.ftthgis.domain.bss.service.SubscriberBillingService;
import lombok.RequiredArgsConstructor;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.domain.Sort;
import org.springframework.data.web.PageableDefault;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.*;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.Map;
import java.util.UUID;

@RestController
@RequestMapping("/api/v1/bss/invoices")
@RequiredArgsConstructor
public class SubscriberInvoiceController {

    private final SubscriberBillingService billingService;

    public record CreateManualInvoiceRequest(
            UUID subscriptionId,
            String billingPeriod,
            BigDecimal discountAmount,
            BigDecimal lateFeeAmount,
            LocalDate dueDate,
            String notes
    ) {
    }

    public record GenerateCycleRequest(String billingPeriod) {
    }

    public record RecordManualPaymentRequest(
            BigDecimal amount,
            String paymentMethod,
            String channelCode,
            String referenceNote
    ) {
    }

    public record VoidInvoiceRequest(String reason) {
    }

    @GetMapping
    @PreAuthorize("@tenantSecurity.hasEffectivePermission('subscribers.billing.view') or @tenantSecurity.hasEffectivePermission('billing.view')")
    public ResponseEntity<Page<SubscriberInvoiceDto>> listInvoices(
            @RequestParam(required = false) UUID projectId,
            @RequestParam(required = false) String status,
            @RequestParam(required = false) String billingPeriod,
            @RequestParam(required = false) String search,
            @PageableDefault(size = 50, sort = "createdAt", direction = Sort.Direction.DESC) Pageable pageable) {
        return ResponseEntity.ok(billingService.listInvoices(projectId, status, billingPeriod, search, pageable));
    }

    @GetMapping("/summary")
    @PreAuthorize("@tenantSecurity.hasEffectivePermission('subscribers.billing.view') or @tenantSecurity.hasEffectivePermission('billing.view')")
    public ResponseEntity<Map<String, Object>> getSummary(@RequestParam(required = false) UUID projectId) {
        return ResponseEntity.ok(billingService.getInvoiceSummary(projectId));
    }

    @PostMapping
    @PreAuthorize("@tenantSecurity.hasEffectivePermission('subscribers.billing.manage') or @tenantSecurity.hasEffectivePermission('billing.manage')")
    public ResponseEntity<SubscriberInvoiceDto> createManualInvoice(@RequestBody CreateManualInvoiceRequest req) {
        SubscriberInvoiceDto created = billingService.createManualInvoice(
                req.subscriptionId(),
                req.billingPeriod(),
                req.discountAmount(),
                req.lateFeeAmount(),
                req.dueDate(),
                req.notes()
        );
        return ResponseEntity.status(HttpStatus.CREATED).body(created);
    }

    @PostMapping("/generate-cycle")
    @PreAuthorize("@tenantSecurity.hasEffectivePermission('subscribers.billing.manage') or @tenantSecurity.hasEffectivePermission('billing.manage')")
    public ResponseEntity<Map<String, Object>> generateMonthlyCycle(
            @RequestBody(required = false) GenerateCycleRequest req) {
        String period = req != null ? req.billingPeriod() : null;
        return ResponseEntity.ok(billingService.generateMonthlyCycleForCurrentOrg(period));
    }

    @PostMapping("/enforce-overdue")
    @PreAuthorize("@tenantSecurity.hasEffectivePermission('subscribers.billing.manage') or @tenantSecurity.hasEffectivePermission('billing.manage')")
    public ResponseEntity<Map<String, Object>> enforceOverdue() {
        return ResponseEntity.ok(billingService.runOverdueEnforcementForCurrentOrg());
    }

    @PostMapping("/{id}/pay")
    @PreAuthorize("@tenantSecurity.hasEffectivePermission('subscribers.billing.manage') or @tenantSecurity.hasEffectivePermission('billing.manage')")
    public ResponseEntity<SubscriberPaymentDto> recordManualPayment(
            @PathVariable UUID id,
            @RequestBody(required = false) RecordManualPaymentRequest req) {
        SubscriberPaymentDto saved = billingService.recordManualPayment(
                id,
                req != null ? req.amount() : null,
                req != null ? req.paymentMethod() : "CASH",
                req != null ? req.channelCode() : null,
                req != null ? req.referenceNote() : null
        );
        return ResponseEntity.status(HttpStatus.CREATED).body(saved);
    }

    @PostMapping("/{id}/checkout-link")
    @PreAuthorize("@tenantSecurity.hasEffectivePermission('subscribers.billing.manage') or @tenantSecurity.hasEffectivePermission('billing.manage')")
    public ResponseEntity<SubscriberInvoiceDto> createCheckoutLink(@PathVariable UUID id) {
        return ResponseEntity.ok(billingService.createOnlineCheckoutLink(id));
    }

    @PostMapping("/{id}/send-whatsapp")
    @PreAuthorize("@tenantSecurity.hasEffectivePermission('subscribers.billing.manage') or @tenantSecurity.hasEffectivePermission('billing.manage')")
    public ResponseEntity<Map<String, Object>> sendWhatsAppReminder(@PathVariable UUID id) {
        return ResponseEntity.ok(billingService.sendWhatsAppReminder(id));
    }

    @PostMapping("/{id}/void")
    @PreAuthorize("@tenantSecurity.hasEffectivePermission('subscribers.billing.manage') or @tenantSecurity.hasEffectivePermission('billing.manage')")
    public ResponseEntity<SubscriberInvoiceDto> voidInvoice(
            @PathVariable UUID id,
            @RequestBody(required = false) VoidInvoiceRequest req) {
        return ResponseEntity.ok(billingService.voidInvoice(id, req != null ? req.reason() : null));
    }
}
