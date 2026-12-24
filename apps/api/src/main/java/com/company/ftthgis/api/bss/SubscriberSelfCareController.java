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
            @RequestParam(defaultValue = "20") int size,
            @RequestParam(required = false) UUID projectId,
            @RequestParam(required = false) String status,
            @RequestParam(required = false) String authMethod,
            @RequestParam(required = false) String dateRange,
            @RequestParam(required = false) String search) {
        int safeSize = Math.max(1, Math.min(100, size));
        return ResponseEntity.ok(selfCareService.listSessionsFiltered(
                projectId, status, authMethod, dateRange, search, PageRequest.of(Math.max(0, page), safeSize)));
    }

    @PostMapping("/sessions/purge-inactive")
    @PreAuthorize("@tenantSecurity.hasEffectivePermission('selfcare.manage')")
    public ResponseEntity<java.util.Map<String, Object>> purgeInactiveSessions() {
        int purged = selfCareService.purgeInactiveSessions();
        return ResponseEntity.ok(java.util.Map.of("purgedCount", purged));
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
            @RequestParam(defaultValue = "25") int size,
            @RequestParam(required = false) UUID projectId,
            @RequestParam(required = false) String status,
            @RequestParam(required = false) String command,
            @RequestParam(required = false) String channel,
            @RequestParam(required = false) String dateRange,
            @RequestParam(required = false) String search) {
        int safeSize = Math.max(1, Math.min(100, size));
        return ResponseEntity.ok(selfCareService.listBotLogsFiltered(
                projectId, status, command, channel, dateRange, search, PageRequest.of(Math.max(0, page), safeSize)));
    }

    @GetMapping(value = "/bot-logs/export", produces = "text/csv; charset=UTF-8")
    @PreAuthorize("@tenantSecurity.hasEffectivePermission('selfcare.view')")
    public ResponseEntity<byte[]> exportBotLogsCsv(
            @RequestParam(required = false) UUID projectId,
            @RequestParam(required = false) String status,
            @RequestParam(required = false) String command,
            @RequestParam(required = false) String channel,
            @RequestParam(required = false) String dateRange,
            @RequestParam(required = false) String search) {
        byte[] csvBytes = selfCareService.exportBotLogsCsv(projectId, status, command, channel, dateRange, search);
        return ResponseEntity.ok()
                .header(org.springframework.http.HttpHeaders.CONTENT_DISPOSITION, "attachment; filename=\"wa-bot-logs.csv\"")
                .header(org.springframework.http.HttpHeaders.CACHE_CONTROL, "no-store")
                .body(csvBytes);
    }

    @PostMapping("/bot-simulator")
    @PreAuthorize("@tenantSecurity.hasEffectivePermission('selfcare.manage')")
    public ResponseEntity<WaBotLogDto> simulateWaBot(@RequestBody SimulateWaBotRequest request) {
        return ResponseEntity.ok(selfCareService.simulateWaBot(request));
    }
}
