package com.company.ftthgis.api.network;

import com.company.ftthgis.domain.edge.dto.EdgeAgentDtos.*;
import com.company.ftthgis.domain.edge.service.EdgeAgentService;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.*;

import java.util.List;
import java.util.UUID;

@RestController
@RequestMapping("/api/v1/network/edge-agents")
@RequiredArgsConstructor
public class EdgeAgentController {

    private final EdgeAgentService edgeAgentService;

    @GetMapping("/summary")
    @PreAuthorize("@tenantSecurity.hasEffectivePermission('edge.agent.view')")
    public ResponseEntity<EdgeAgentSummaryDto> getSummary(
            @RequestParam(required = false) UUID projectId) {
        return ResponseEntity.ok(edgeAgentService.getSummary(projectId));
    }

    @GetMapping
    @PreAuthorize("@tenantSecurity.hasEffectivePermission('edge.agent.view')")
    public ResponseEntity<List<EdgeAgentDto>> listAgents(
            @RequestParam(required = false) UUID projectId) {
        return ResponseEntity.ok(edgeAgentService.listAgents(projectId));
    }

    @PostMapping
    @PreAuthorize("@tenantSecurity.hasEffectivePermission('edge.agent.manage')")
    public ResponseEntity<EnrollAgentResponse> enrollAgent(@RequestBody EnrollAgentRequest request) {
        return ResponseEntity.status(HttpStatus.CREATED).body(edgeAgentService.enrollAgent(request));
    }

    @PostMapping("/{agentId}/rotate-token")
    @PreAuthorize("@tenantSecurity.hasEffectivePermission('edge.agent.manage')")
    public ResponseEntity<RotateTokenResponse> rotateToken(@PathVariable UUID agentId) {
        return ResponseEntity.ok(edgeAgentService.rotateToken(agentId));
    }

    @PostMapping("/{agentId}/revoke")
    @PreAuthorize("@tenantSecurity.hasEffectivePermission('edge.agent.manage')")
    public ResponseEntity<EdgeAgentDto> revokeAgent(@PathVariable UUID agentId) {
        return ResponseEntity.ok(edgeAgentService.revokeAgent(agentId));
    }

    @DeleteMapping("/{agentId}")
    @PreAuthorize("@tenantSecurity.hasEffectivePermission('edge.agent.manage')")
    public ResponseEntity<Void> deleteAgent(@PathVariable UUID agentId) {
        edgeAgentService.deleteAgent(agentId);
        return ResponseEntity.noContent().build();
    }

    @GetMapping("/{agentId}/deploy-bundle")
    @PreAuthorize("@tenantSecurity.hasEffectivePermission('edge.agent.manage')")
    public ResponseEntity<DeployBundleResponse> getDeployBundle(@PathVariable UUID agentId) {
        return ResponseEntity.ok(edgeAgentService.getDeployBundle(agentId));
    }

    @GetMapping("/{agentId}/jobs")
    @PreAuthorize("@tenantSecurity.hasEffectivePermission('edge.agent.view')")
    public ResponseEntity<List<EdgeJobDto>> listAgentJobs(@PathVariable UUID agentId) {
        return ResponseEntity.ok(edgeAgentService.listAgentJobs(agentId));
    }

    @PostMapping("/{agentId}/jobs")
    @PreAuthorize("@tenantSecurity.hasEffectivePermission('edge.agent.manage')")
    public ResponseEntity<EdgeJobDto> dispatchJob(
            @PathVariable UUID agentId,
            @RequestBody CreateEdgeJobRequest request) {
        return ResponseEntity.status(HttpStatus.CREATED).body(edgeAgentService.dispatchJob(agentId, request));
    }
}
