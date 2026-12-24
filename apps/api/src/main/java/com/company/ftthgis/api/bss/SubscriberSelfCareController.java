package com.company.ftthgis.api.bss;

import com.company.ftthgis.domain.selfcare.dto.SelfCareDtos.*;
import com.company.ftthgis.domain.selfcare.service.SubscriberSelfCareService;
import lombok.RequiredArgsConstructor;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageRequest;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.*;

import java.util.List;
import java.util.UUID;

/**
 * Tenant Admin Management API for Customer Self-Care Portal & Interactive WhatsApp Bot (Wave 7 / V119).
 */
@RestController
@RequestMapping("/api/v1/bss/self-care")
@RequiredArgsConstructor
public class SubscriberSelfCareController {

    private final SubscriberSelfCareService selfCareService;

    @GetMapping("/config")
    @PreAuthorize("@tenantSecurity.hasEffectivePermission('selfcare.view')")
    public ResponseEntity<SelfCareConfigDto> getConfig() {
        return ResponseEntity.ok(selfCareService.getConfig());
    }

    @PutMapping("/config")
    @PreAuthorize("@tenantSecurity.hasEffectivePermission('selfcare.manage')")
    public ResponseEntity<SelfCareConfigDto> updateConfig(@RequestBody UpdateSelfCareConfigRequest request) {
        return ResponseEntity.ok(selfCareService.updateConfig(request));
    }

    @GetMapping("/summary")
    @PreAuthorize("@tenantSecurity.hasEffectivePermission('selfcare.view')")
    public ResponseEntity<SelfCareSummaryDto> getSummary() {
        return ResponseEntity.ok(selfCareService.getSummary());
    }

    @GetMapping("/customers")
    @PreAuthorize("@tenantSecurity.hasEffectivePermission('selfcare.view')")
    public ResponseEntity<List<CustomerOptionDto>> listCustomerOptions() {
        return ResponseEntity.ok(selfCareService.listCustomerOptions());
    }

    @GetMapping("/sessions")
    @PreAuthorize("@tenantSecurity.hasEffectivePermission('selfcare.view')")
    public ResponseEntity<Page<PortalSessionDto>> listSessions(
            @RequestParam(defaultValue = "0") int page,
            @RequestParam(defaultValue = "20") int size) {
        int safeSize = Math.max(1, Math.min(100, size));
        return ResponseEntity.ok(selfCareService.listSessions(PageRequest.of(Math.max(0, page), safeSize)));
    }

    @PostMapping("/sessions/magic-link")
    @PreAuthorize("@tenantSecurity.hasEffectivePermission('selfcare.manage')")
    public ResponseEntity<IssuedMagicLinkResponse> issueMagicLink(@RequestBody IssueMagicLinkRequest request) {
        return ResponseEntity.ok(selfCareService.issueMagicLink(request));
    }

    @DeleteMapping("/sessions/{sessionId}")
    @PreAuthorize("@tenantSecurity.hasEffectivePermission('selfcare.manage')")
    public ResponseEntity<PortalSessionDto> revokeSession(@PathVariable UUID sessionId) {
        return ResponseEntity.ok(selfCareService.revokeSession(sessionId));
    }

    @GetMapping("/bot-logs")
    @PreAuthorize("@tenantSecurity.hasEffectivePermission('selfcare.view')")
    public ResponseEntity<Page<WaBotLogDto>> listBotLogs(
            @RequestParam(defaultValue = "0") int page,
            @RequestParam(defaultValue = "25") int size) {
        int safeSize = Math.max(1, Math.min(100, size));
        return ResponseEntity.ok(selfCareService.listBotLogs(PageRequest.of(Math.max(0, page), safeSize)));
    }

    @PostMapping("/bot-simulator")
    @PreAuthorize("@tenantSecurity.hasEffectivePermission('selfcare.manage')")
    public ResponseEntity<WaBotLogDto> simulateWaBot(@RequestBody SimulateWaBotRequest request) {
        return ResponseEntity.ok(selfCareService.simulateWaBot(request));
    }
}
