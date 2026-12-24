package com.company.ftthgis.api.network;

import com.company.ftthgis.domain.network.dto.OntProvisioningJobDto;
import com.company.ftthgis.domain.network.service.OntProvisioningService;
import lombok.RequiredArgsConstructor;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.web.PageableDefault;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.*;

import java.util.Map;
import java.util.UUID;

@RestController
@RequestMapping("/api/v1/network/ont")
@RequiredArgsConstructor
public class OntProvisioningController {

    private final OntProvisioningService ontProvisioningService;

    @org.springframework.beans.factory.annotation.Autowired(required = false)
    private com.company.ftthgis.config.security.SpatialSecurityEvaluator spatialSecurityEvaluator;

    private void assertProjectAccess(UUID projectId, String... permissions) {
        if (projectId == null || spatialSecurityEvaluator == null) return;
        for (String perm : permissions) {
            if (spatialSecurityEvaluator.hasProjectPermission(projectId, perm)) return;
        }
        throw new org.springframework.security.access.AccessDeniedException("Not authorized to access ONT provisioning for target project");
    }

    private void assertNodeAccess(UUID nodeId, String... permissions) {
        if (nodeId == null || spatialSecurityEvaluator == null) return;
        for (String perm : permissions) {
            if (spatialSecurityEvaluator.canAccessNode(nodeId, perm)) return;
        }
        throw new org.springframework.security.access.AccessDeniedException("Not authorized to access target OLT device");
    }

    @GetMapping("/jobs")
    @PreAuthorize("hasAuthority('network.view') or hasAuthority('olt.provision')")
    public ResponseEntity<Page<OntProvisioningJobDto>> listJobs(
            @RequestParam(required = false) UUID projectId,
            @PageableDefault(size = 30) Pageable pageable) {
        assertProjectAccess(projectId, "network.view", "olt.provision");
        return ResponseEntity.ok(ontProvisioningService.listJobs(projectId, pageable));
    }

    @PostMapping("/provision")
    @PreAuthorize("hasAuthority('olt.provision') or hasAuthority('network.manage')")
    public ResponseEntity<OntProvisioningJobDto> provisionOnt(@RequestBody Map<String, Object> body) {
        UUID oltId = body.get("oltId") != null ? UUID.fromString(String.valueOf(body.get("oltId"))) : null;
        assertNodeAccess(oltId, "olt.provision", "network.manage");
        UUID ponPortId = body.get("ponPortId") != null && !String.valueOf(body.get("ponPortId")).isBlank()
                ? UUID.fromString(String.valueOf(body.get("ponPortId"))) : null;
        UUID subscriptionId = body.get("subscriptionId") != null && !String.valueOf(body.get("subscriptionId")).isBlank()
                ? UUID.fromString(String.valueOf(body.get("subscriptionId"))) : null;
        String ontSerial = body.get("ontSerial") != null ? String.valueOf(body.get("ontSerial")) : null;
        String ponPortLabel = body.get("ponPortLabel") != null ? String.valueOf(body.get("ponPortLabel")) : null;
        Integer ontIndex = body.get("ontIndex") instanceof Number n ? n.intValue() : null;
        Integer vlanId = body.get("vlanId") instanceof Number n ? n.intValue() : null;
        String lineProfile = body.get("lineProfile") != null ? String.valueOf(body.get("lineProfile")) : null;
        String serviceProfile = body.get("serviceProfile") != null ? String.valueOf(body.get("serviceProfile")) : null;
        boolean dryRun = Boolean.TRUE.equals(body.get("dryRun"));

        return ResponseEntity.status(HttpStatus.CREATED).body(ontProvisioningService.provisionOnt(
                oltId, ponPortId, subscriptionId, ontSerial, ponPortLabel, ontIndex, vlanId, lineProfile, serviceProfile, dryRun));
    }

    @PostMapping("/reboot")
    @PreAuthorize("hasAuthority('olt.reboot') or hasAuthority('network.manage')")
    public ResponseEntity<OntProvisioningJobDto> rebootOnt(@RequestBody Map<String, Object> body) {
        UUID oltId = body.get("oltId") != null ? UUID.fromString(String.valueOf(body.get("oltId"))) : null;
        assertNodeAccess(oltId, "olt.reboot", "network.manage");
        String ontSerial = body.get("ontSerial") != null ? String.valueOf(body.get("ontSerial")) : null;
        UUID subscriptionId = body.get("subscriptionId") != null && !String.valueOf(body.get("subscriptionId")).isBlank()
                ? UUID.fromString(String.valueOf(body.get("subscriptionId"))) : null;
        return ResponseEntity.ok(ontProvisioningService.rebootOnt(oltId, ontSerial, subscriptionId));
    }

    @PostMapping("/signal")
    @PreAuthorize("hasAuthority('network.view') or hasAuthority('olt.provision')")
    public ResponseEntity<OntProvisioningJobDto> checkSignal(@RequestBody Map<String, Object> body) {
        UUID oltId = body.get("oltId") != null ? UUID.fromString(String.valueOf(body.get("oltId"))) : null;
        assertNodeAccess(oltId, "network.view", "olt.provision");
        String ontSerial = body.get("ontSerial") != null ? String.valueOf(body.get("ontSerial")) : null;
        UUID subscriptionId = body.get("subscriptionId") != null && !String.valueOf(body.get("subscriptionId")).isBlank()
                ? UUID.fromString(String.valueOf(body.get("subscriptionId"))) : null;
        return ResponseEntity.ok(ontProvisioningService.checkOntOpticalSignal(oltId, ontSerial, subscriptionId));
    }
}
