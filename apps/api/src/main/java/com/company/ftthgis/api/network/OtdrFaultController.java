package com.company.ftthgis.api.network;

import com.company.ftthgis.domain.network.dto.OtdrFaultTraceDto;
import com.company.ftthgis.domain.network.service.OtdrFaultService;
import lombok.RequiredArgsConstructor;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.multipart.MultipartFile;
import org.springframework.web.server.ResponseStatusException;

import java.io.IOException;
import java.util.UUID;

@RestController
@RequestMapping("/api/v1/network/otdr")
@RequiredArgsConstructor
public class OtdrFaultController {

    private final OtdrFaultService otdrFaultService;

    @GetMapping
    @PreAuthorize("@spatialSecurityEvaluator.hasProjectPermission(#projectId, 'network.view')")
    public ResponseEntity<Page<OtdrFaultTraceDto>> listTraces(
            @RequestParam UUID projectId,
            Pageable pageable) {
        return ResponseEntity.ok(otdrFaultService.listTraces(projectId, pageable));
    }

    @PostMapping(value = "/analyze", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    @PreAuthorize("(@spatialSecurityEvaluator.canAccessCable(#cableId, 'network.otdr.analyze') or @spatialSecurityEvaluator.canAccessCable(#cableId, 'network.manage')) and (@tenantSecurity.hasEffectiveFeature('feature.gis.ai_otdr_localizer') or @spatialSecurityEvaluator.isCurrentUserPlatformAdmin())")
    public ResponseEntity<OtdrFaultTraceDto> analyzeTrace(
            @RequestParam UUID cableId,
            @RequestParam(required = false) Double faultDistanceMeters,
            @RequestParam(required = false) Integer wavelengthNm,
            @RequestParam(required = false) String notes,
            @RequestPart(value = "file", required = false) MultipartFile sorFile) throws IOException {
        byte[] bytes = sorFile != null && !sorFile.isEmpty() ? sorFile.getBytes() : null;
        String filename = sorFile != null ? sorFile.getOriginalFilename() : null;
        OtdrFaultTraceDto result = otdrFaultService.analyzeAndLocalizeFault(
                cableId, faultDistanceMeters, wavelengthNm, filename, bytes, notes);
        return ResponseEntity.status(HttpStatus.CREATED).body(result);
    }

    @PostMapping("/{traceId}/dispatch-ticket")
    @PreAuthorize("(@spatialSecurityEvaluator.canAccessOtdrTrace(#traceId, 'ticket.create') or @spatialSecurityEvaluator.canAccessOtdrTrace(#traceId, 'network.otdr.analyze')) and (@tenantSecurity.hasEffectiveFeature('feature.gis.ai_otdr_localizer') or @spatialSecurityEvaluator.isCurrentUserPlatformAdmin())")
    public ResponseEntity<OtdrFaultTraceDto> dispatchTicket(@PathVariable UUID traceId) {
        Authentication auth = SecurityContextHolder.getContext().getAuthentication();
        String caller = auth != null ? auth.getName() : "noc-system";
        if (caller == null) {
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Authentication required");
        }
        return ResponseEntity.ok(otdrFaultService.dispatchRepairTicket(traceId, caller));
    }
}
