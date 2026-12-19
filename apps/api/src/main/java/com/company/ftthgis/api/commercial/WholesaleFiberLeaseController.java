package com.company.ftthgis.api.commercial;

import com.company.ftthgis.domain.wholesale.dto.WholesaleLeaseDtos.*;
import com.company.ftthgis.domain.wholesale.service.WholesaleFiberLeaseService;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.*;

import java.time.LocalDate;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Map;
import java.util.UUID;

/**
 * REST API for B2B Dark Fiber & Duct Space Leasing Pack (PKG_WHOLESALE_LEASED — V112).
 * Protected by TENANT-scope PBAC (wholesale.view / wholesale.manage) & runtime feature entitlement.
 */
@RestController
@RequestMapping("/api/v1/commercial/wholesale-leases")
@RequiredArgsConstructor
public class WholesaleFiberLeaseController {

    private final WholesaleFiberLeaseService wholesaleService;

    @GetMapping("/summary")
    @PreAuthorize("@tenantSecurity.hasEffectivePermission('wholesale.view') or @tenantSecurity.hasEffectivePermission('network.view')")
    public ResponseEntity<WholesaleSummaryDto> getSummary() {
        return ResponseEntity.ok(wholesaleService.getSummary());
    }

    @GetMapping
    @PreAuthorize("@tenantSecurity.hasEffectivePermission('wholesale.view') or @tenantSecurity.hasEffectivePermission('network.view')")
    public ResponseEntity<List<WholesaleLeaseDto>> listLeases(
            @RequestParam(required = false) String status,
            @RequestParam(required = false) String search) {
        return ResponseEntity.ok(wholesaleService.listLeases(status, search));
    }

    @PostMapping
    @PreAuthorize("@tenantSecurity.hasEffectivePermission('wholesale.manage') or @tenantSecurity.hasEffectivePermission('network.manage')")
    public ResponseEntity<WholesaleLeaseDto> createLease(
            @RequestBody UpsertWholesaleLeaseRequest request,
            @AuthenticationPrincipal Jwt jwt) {
        return ResponseEntity.status(HttpStatus.CREATED)
                .body(wholesaleService.createLease(request, resolveActor(jwt)));
    }

    @PutMapping("/{leaseId}")
    @PreAuthorize("@tenantSecurity.hasEffectivePermission('wholesale.manage') or @tenantSecurity.hasEffectivePermission('network.manage')")
    public ResponseEntity<WholesaleLeaseDto> updateLease(
            @PathVariable UUID leaseId,
            @RequestBody UpsertWholesaleLeaseRequest request,
            @AuthenticationPrincipal Jwt jwt) {
        return ResponseEntity.ok(wholesaleService.updateLease(leaseId, request, resolveActor(jwt)));
    }

    @DeleteMapping("/{leaseId}")
    @PreAuthorize("@tenantSecurity.hasEffectivePermission('wholesale.manage') or @tenantSecurity.hasEffectivePermission('network.manage')")
    public ResponseEntity<Map<String, Object>> deleteLease(
            @PathVariable UUID leaseId,
            @AuthenticationPrincipal Jwt jwt) {
        wholesaleService.deleteLease(leaseId, resolveActor(jwt));
        return ResponseEntity.ok(Map.of("success", true, "id", leaseId));
    }

    @GetMapping("/cables")
    @PreAuthorize("@tenantSecurity.hasEffectivePermission('wholesale.view') or @tenantSecurity.hasEffectivePermission('network.view')")
    public ResponseEntity<List<WholesaleCableSummaryDto>> listCables() {
        return ResponseEntity.ok(wholesaleService.listCables());
    }

    @GetMapping("/cables/{cableId}/cores")
    @PreAuthorize("@tenantSecurity.hasEffectivePermission('wholesale.view') or @tenantSecurity.hasEffectivePermission('network.view')")
    public ResponseEntity<List<Tia598CoreCellDto>> getCableCoreMatrix(@PathVariable UUID cableId) {
        return ResponseEntity.ok(wholesaleService.getCableCoreMatrix(cableId));
    }

    @PostMapping("/{leaseId}/allocate-cores")
    @PreAuthorize("@tenantSecurity.hasEffectivePermission('wholesale.manage') or @tenantSecurity.hasEffectivePermission('network.manage')")
    public ResponseEntity<WholesaleLeaseDto> allocateCores(
            @PathVariable UUID leaseId,
            @RequestBody AllocateCoresRequest request,
            @AuthenticationPrincipal Jwt jwt) {
        return ResponseEntity.ok(wholesaleService.allocateCores(leaseId, request, resolveActor(jwt)));
    }

    @PostMapping("/{leaseId}/release-cores")
    @PreAuthorize("@tenantSecurity.hasEffectivePermission('wholesale.manage') or @tenantSecurity.hasEffectivePermission('network.manage')")
    public ResponseEntity<WholesaleLeaseDto> releaseCores(
            @PathVariable UUID leaseId,
            @RequestBody(required = false) ReleaseCoresRequest request,
            @AuthenticationPrincipal Jwt jwt) {
        return ResponseEntity.ok(wholesaleService.releaseCores(leaseId, request, resolveActor(jwt)));
    }

    @GetMapping("/outage-impact/{cableId}")
    @PreAuthorize("@tenantSecurity.hasEffectivePermission('wholesale.view') or @tenantSecurity.hasEffectivePermission('network.view')")
    public ResponseEntity<BackboneOutageImpactDto> analyzeOutageImpact(@PathVariable UUID cableId) {
        return ResponseEntity.ok(wholesaleService.analyzeBackboneOutageImpact(cableId));
    }

    @GetMapping("/{leaseId}/route-geojson")
    @PreAuthorize("@tenantSecurity.hasEffectivePermission('wholesale.view') or @tenantSecurity.hasEffectivePermission('network.view')")
    public ResponseEntity<Map<String, Object>> getLeaseRouteGeoJson(@PathVariable UUID leaseId) {
        return ResponseEntity.ok(wholesaleService.getLeaseRouteGeoJson(leaseId));
    }

    @GetMapping("/export-mrr")
    @PreAuthorize("@tenantSecurity.hasEffectivePermission('wholesale.view') or @tenantSecurity.hasEffectivePermission('network.view')")
    public ResponseEntity<byte[]> exportBillingMrrCsv() {
        byte[] csv = wholesaleService.exportBillingMrrCsv();
        String filename = "k2net-wholesale-mrr-" + LocalDate.now(ZoneOffset.UTC) + ".csv";
        return ResponseEntity.ok()
                .header(HttpHeaders.CONTENT_DISPOSITION, "attachment; filename=\"" + filename + "\"")
                .contentType(MediaType.parseMediaType("text/csv; charset=utf-8"))
                .body(csv);
    }

    private String resolveActor(Jwt jwt) {
        if (jwt == null) return "admin";
        String email = jwt.getClaimAsString("email");
        return (email != null && !email.isBlank()) ? email : jwt.getSubject();
    }
}
