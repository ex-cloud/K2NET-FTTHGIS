package com.company.ftthgis.api.network;

import com.company.ftthgis.domain.edge.dto.EdgeAgentDtos.*;
import com.company.ftthgis.domain.edge.service.EdgeAgentService;
import lombok.RequiredArgsConstructor;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

import java.util.UUID;

/**
 * Machine-to-Machine On-Premise Edge Agent Endpoints (/api/v1/public/edge/**).
 * Authenticated strictly by per-agent 256-bit cryptographic X-Edge-Token (SHA-256 hash lookup)
 * which binds every call exclusively to the owning tenant's HybridEdgeAgent row.
 */
@RestController
@RequestMapping("/api/v1/public/edge")
@RequiredArgsConstructor
public class PublicEdgeAgentController {

    private final EdgeAgentService edgeAgentService;

    @PostMapping("/heartbeat")
    public ResponseEntity<AgentHeartbeatResponse> heartbeat(
            @RequestHeader(value = "X-Edge-Token", required = false) String edgeToken,
            @RequestBody(required = false) AgentHeartbeatRequest payload) {
        return ResponseEntity.ok(edgeAgentService.handleHeartbeat(edgeToken, payload));
    }

    @PostMapping("/jobs/claim")
    public ResponseEntity<AgentJobClaimResponse> claimNextJob(
            @RequestHeader(value = "X-Edge-Token", required = false) String edgeToken) {
        return ResponseEntity.ok(edgeAgentService.claimNextJob(edgeToken));
    }

    @PostMapping("/jobs/{jobId}/result")
    public ResponseEntity<EdgeJobDto> submitJobResult(
            @RequestHeader(value = "X-Edge-Token", required = false) String edgeToken,
            @PathVariable UUID jobId,
            @RequestBody AgentJobResultRequest payload) {
        return ResponseEntity.ok(edgeAgentService.submitJobResult(edgeToken, jobId, payload));
    }
}
