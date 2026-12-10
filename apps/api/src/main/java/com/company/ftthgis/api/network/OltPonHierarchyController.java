package com.company.ftthgis.api.network;

import com.company.ftthgis.config.tenant.OrganizationContext;
import com.company.ftthgis.domain.network.dto.OltCardDto;
import com.company.ftthgis.domain.network.dto.OltPonPortDto;
import com.company.ftthgis.domain.network.service.OltHardwareHierarchyService;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.*;

import java.util.List;
import java.util.UUID;

@RestController
@RequestMapping("/api/v1/network/olts")
@RequiredArgsConstructor
public class OltPonHierarchyController {

    private final OltHardwareHierarchyService hierarchyService;

    @GetMapping("/{oltId}/cards")
    @PreAuthorize("@spatialSecurityEvaluator.canAccessNode(#oltId, 'network.view')")
    public ResponseEntity<List<OltCardDto>> listCards(@PathVariable UUID oltId) {
        return ResponseEntity.ok(hierarchyService.getCardsForOlt(oltId));
    }

    @PostMapping("/{oltId}/cards")
    @PreAuthorize("@spatialSecurityEvaluator.canAccessNode(#oltId, 'network.pop.manage') or @spatialSecurityEvaluator.canAccessNode(#oltId, 'network.manage')")
    public ResponseEntity<OltCardDto> createCard(@PathVariable UUID oltId, @RequestBody OltCardDto dto) {
        return ResponseEntity.status(HttpStatus.CREATED).body(hierarchyService.createCardWithPorts(oltId, dto));
    }

    @DeleteMapping("/{oltId}/cards/{cardId}")
    @PreAuthorize("@spatialSecurityEvaluator.canAccessNode(#oltId, 'network.pop.manage') or @spatialSecurityEvaluator.canAccessNode(#oltId, 'network.manage')")
    public ResponseEntity<Void> deleteCard(@PathVariable UUID oltId, @PathVariable UUID cardId) {
        hierarchyService.deleteCard(oltId, cardId);
        return ResponseEntity.noContent().build();
    }

    @GetMapping("/{oltId}/pon-ports")
    @PreAuthorize("@spatialSecurityEvaluator.canAccessNode(#oltId, 'network.view')")
    public ResponseEntity<List<OltPonPortDto>> listPonPorts(@PathVariable UUID oltId) {
        return ResponseEntity.ok(hierarchyService.getPonPortsForOlt(oltId));
    }

    @PutMapping("/{oltId}/pon-ports/{portId}")
    @PreAuthorize("@spatialSecurityEvaluator.canAccessNode(#oltId, 'network.pop.manage') or @spatialSecurityEvaluator.canAccessNode(#oltId, 'network.manage')")
    public ResponseEntity<OltPonPortDto> updatePonPort(
            @PathVariable UUID oltId,
            @PathVariable UUID portId,
            @RequestBody OltPonPortDto dto) {
        return ResponseEntity.ok(hierarchyService.updatePonPort(oltId, portId, dto));
    }

    @GetMapping("/pon-ports/by-project/{projectId}")
    @PreAuthorize("@spatialSecurityEvaluator.hasProjectPermission(#projectId, 'network.view')")
    public ResponseEntity<List<OltPonPortDto>> listPonPortsByProject(@PathVariable UUID projectId) {
        UUID orgId = OrganizationContext.getOrganizationId();
        return ResponseEntity.ok(hierarchyService.getPonPortsForProject(orgId, projectId));
    }
}
