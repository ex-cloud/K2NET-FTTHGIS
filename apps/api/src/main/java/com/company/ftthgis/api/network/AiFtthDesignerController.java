package com.company.ftthgis.api.network;

import com.company.ftthgis.domain.cad.dto.AiFtthDesignerDtos.*;
import com.company.ftthgis.domain.cad.service.AiFtthDesignerService;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.*;

import java.util.List;
import java.util.UUID;

@RestController
@RequestMapping("/api/v1/network/ai-designer")
@RequiredArgsConstructor
public class AiFtthDesignerController {

    private final AiFtthDesignerService designerService;

    @GetMapping("/projects/{projectId}/context")
    @PreAuthorize("@tenantSecurity.hasEffectivePermission('network.view')")
    public ResponseEntity<DesignerContextResponse> getContext(@PathVariable UUID projectId) {
        return ResponseEntity.ok(designerService.getContext(projectId));
    }

    @GetMapping("/projects/{projectId}/runs")
    @PreAuthorize("@tenantSecurity.hasEffectivePermission('network.view')")
    public ResponseEntity<List<AiDesignRunSummary>> listRuns(@PathVariable UUID projectId) {
        return ResponseEntity.ok(designerService.listRuns(projectId));
    }

    @PostMapping("/projects/{projectId}/runs")
    @PreAuthorize("@tenantSecurity.hasEffectivePermission('network.manage')")
    public ResponseEntity<AiDesignRunDetail> runSimulation(
            @PathVariable UUID projectId,
            @RequestBody RunAiPlanRequest request
    ) {
        return ResponseEntity.status(HttpStatus.CREATED)
                .body(designerService.runSimulation(projectId, request));
    }

    @GetMapping("/runs/{runId}")
    @PreAuthorize("@tenantSecurity.hasEffectivePermission('network.view')")
    public ResponseEntity<AiDesignRunDetail> getRun(@PathVariable UUID runId) {
        return ResponseEntity.ok(designerService.getRun(runId));
    }

    @PostMapping("/runs/{runId}/open-cad-draft")
    @PreAuthorize("@tenantSecurity.hasEffectivePermission('network.manage')")
    public ResponseEntity<OpenInCadDraftResponse> openInCadDraft(
            @PathVariable UUID runId,
            @RequestBody(required = false) OpenInCadDraftRequest request
    ) {
        return ResponseEntity.status(HttpStatus.CREATED)
                .body(designerService.openInCadDraft(runId, request));
    }

    @DeleteMapping("/runs/{runId}")
    @PreAuthorize("@tenantSecurity.hasEffectivePermission('network.manage')")
    public ResponseEntity<Void> deleteRun(@PathVariable UUID runId) {
        designerService.deleteRun(runId);
        return ResponseEntity.noContent().build();
    }
}
