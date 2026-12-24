package com.company.ftthgis.api.network;

import com.company.ftthgis.domain.outage.dto.CorporateSlaSummaryDto;
import com.company.ftthgis.domain.outage.dto.NetworkOutageDto;
import com.company.ftthgis.domain.outage.dto.OutageImpactSimulationDto;
import com.company.ftthgis.domain.outage.dto.PlannedMaintenanceDto;
import com.company.ftthgis.domain.outage.service.OutageSlaService;
import lombok.RequiredArgsConstructor;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.web.PageableDefault;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.*;

import java.util.List;
import java.util.Map;
import java.util.UUID;

@RestController
@RequestMapping("/api/v1/network/outages")
@RequiredArgsConstructor
public class OutageSlaController {

    private final OutageSlaService outageSlaService;

    @org.springframework.beans.factory.annotation.Autowired(required = false)
    private com.company.ftthgis.config.security.SpatialSecurityEvaluator spatialSecurityEvaluator;

    private void assertProjectAccess(UUID projectId, String... permissions) {
        if (projectId == null || spatialSecurityEvaluator == null) return;
        for (String perm : permissions) {
            if (spatialSecurityEvaluator.hasProjectPermission(projectId, perm)) return;
        }
        throw new org.springframework.security.access.AccessDeniedException("Not authorized to access target project");
    }

    public record SimulateImpactRequest(UUID projectId, String rootAssetType, UUID rootAssetId) {}

    public record CreateOutageRequest(
            UUID projectId,
            String rootAssetType,
            UUID rootAssetId,
            String title,
            String description,
            String severity,
            boolean autoCreateTicket
    ) {}

    public record UpdateStatusRequest(String status, String rootCauseSummary) {}

    @GetMapping("/assets")
    @PreAuthorize("@tenantSecurity.hasEffectivePermission('outage.view') or @tenantSecurity.hasEffectivePermission('network.view')")
    public ResponseEntity<List<Map<String, Object>>> listAssetCandidates(
            @RequestParam UUID projectId,
            @RequestParam String assetType) {
        assertProjectAccess(projectId, "outage.view", "network.view");
        return ResponseEntity.ok(outageSlaService.listAssetCandidates(projectId, assetType));
    }

    @PostMapping("/simulate-impact")
    @PreAuthorize("@tenantSecurity.hasEffectivePermission('outage.view') or @tenantSecurity.hasEffectivePermission('network.view')")
    public ResponseEntity<OutageImpactSimulationDto> simulateImpact(@RequestBody SimulateImpactRequest req) {
        assertProjectAccess(req != null ? req.projectId() : null, "outage.view", "network.view");
        return ResponseEntity.ok(outageSlaService.simulateImpact(req.projectId(), req.rootAssetType(), req.rootAssetId()));
    }

    @GetMapping
    @PreAuthorize("@tenantSecurity.hasEffectivePermission('outage.view') or @tenantSecurity.hasEffectivePermission('network.view')")
    public ResponseEntity<Page<NetworkOutageDto>> listOutages(
            @RequestParam(required = false) UUID projectId,
            @RequestParam(required = false) String status,
            @PageableDefault(size = 20) Pageable pageable) {
        assertProjectAccess(projectId, "outage.view", "network.view");
        return ResponseEntity.ok(outageSlaService.listOutages(projectId, status, pageable));
    }

    @PostMapping
    @PreAuthorize("@tenantSecurity.hasEffectivePermission('outage.manage') or @tenantSecurity.hasEffectivePermission('network.manage')")
    public ResponseEntity<NetworkOutageDto> createOutage(@RequestBody CreateOutageRequest req) {
        assertProjectAccess(req != null ? req.projectId() : null, "outage.manage", "network.manage");
        return ResponseEntity.status(HttpStatus.CREATED).body(outageSlaService.createOutage(
                req.projectId(), req.rootAssetType(), req.rootAssetId(),
                req.title(), req.description(), req.severity(), req.autoCreateTicket()));
    }

    @PutMapping("/{id}/status")
    @PreAuthorize("@tenantSecurity.hasEffectivePermission('outage.manage') or @tenantSecurity.hasEffectivePermission('network.manage')")
    public ResponseEntity<NetworkOutageDto> updateStatus(
            @PathVariable UUID id,
            @RequestBody UpdateStatusRequest req) {
        return ResponseEntity.ok(outageSlaService.updateOutageStatus(id, req.status(), req.rootCauseSummary()));
    }

    @PostMapping("/{id}/create-ticket")
    @PreAuthorize("@tenantSecurity.hasEffectivePermission('outage.manage') or @tenantSecurity.hasEffectivePermission('ticket.create')")
    public ResponseEntity<NetworkOutageDto> createMassTicket(@PathVariable UUID id) {
        return ResponseEntity.status(HttpStatus.CREATED).body(outageSlaService.createMassTicketForOutage(id));
    }

    @PostMapping("/{id}/broadcast-whatsapp")
    @PreAuthorize("@tenantSecurity.hasEffectivePermission('outage.broadcast') or @tenantSecurity.hasEffectivePermission('outage.manage')")
    public ResponseEntity<Map<String, Object>> broadcastWhatsApp(@PathVariable UUID id) {
        return ResponseEntity.ok(outageSlaService.broadcastOutageWhatsApp(id));
    }

    @GetMapping("/sla-summary")
    @PreAuthorize("@tenantSecurity.hasEffectivePermission('outage.view') or @tenantSecurity.hasEffectivePermission('network.view')")
    public ResponseEntity<CorporateSlaSummaryDto> getSlaSummary(
            @RequestParam UUID projectId,
            @RequestParam(required = false) String period) {
        assertProjectAccess(projectId, "outage.view", "network.view");
        return ResponseEntity.ok(outageSlaService.getCorporateSlaSummary(projectId, period));
    }

    @GetMapping("/maintenances")
    @PreAuthorize("@tenantSecurity.hasEffectivePermission('outage.view') or @tenantSecurity.hasEffectivePermission('network.view')")
    public ResponseEntity<Page<PlannedMaintenanceDto>> listMaintenances(
            @RequestParam(required = false) UUID projectId,
            @PageableDefault(size = 20) Pageable pageable) {
        assertProjectAccess(projectId, "outage.view", "network.view");
        return ResponseEntity.ok(outageSlaService.listMaintenances(projectId, pageable));
    }

    @PostMapping("/maintenances")
    @PreAuthorize("@tenantSecurity.hasEffectivePermission('outage.manage') or @tenantSecurity.hasEffectivePermission('network.manage')")
    public ResponseEntity<PlannedMaintenanceDto> createMaintenance(@RequestBody PlannedMaintenanceDto dto) {
        assertProjectAccess(dto != null ? dto.getProjectId() : null, "outage.manage", "network.manage");
        return ResponseEntity.status(HttpStatus.CREATED).body(outageSlaService.createMaintenance(dto));
    }

    @PutMapping("/maintenances/{id}/status")
    @PreAuthorize("@tenantSecurity.hasEffectivePermission('outage.manage') or @tenantSecurity.hasEffectivePermission('network.manage')")
    public ResponseEntity<PlannedMaintenanceDto> updateMaintenanceStatus(
            @PathVariable UUID id,
            @RequestBody UpdateStatusRequest req) {
        return ResponseEntity.ok(outageSlaService.updateMaintenanceStatus(id, req.status()));
    }

    @DeleteMapping("/maintenances/{id}")
    @PreAuthorize("@tenantSecurity.hasEffectivePermission('outage.manage') or @tenantSecurity.hasEffectivePermission('network.manage')")
    public ResponseEntity<Void> deleteMaintenance(@PathVariable UUID id) {
        outageSlaService.deleteMaintenance(id);
        return ResponseEntity.noContent().build();
    }
}
