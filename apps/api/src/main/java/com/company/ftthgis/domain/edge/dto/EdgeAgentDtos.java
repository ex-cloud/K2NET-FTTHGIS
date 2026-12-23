package com.company.ftthgis.domain.edge.dto;

import java.time.LocalDateTime;
import java.util.List;
import java.util.UUID;

public final class EdgeAgentDtos {

    private EdgeAgentDtos() {
    }

    public record EdgeAgentSummaryDto(
            long totalAgents,
            long onlineAgents,
            long pendingAgents,
            long offlineAgents,
            long revokedAgents,
            long completedJobs24h,
            Integer avgTunnelLatencyMs,
            boolean hasEdgeAgentFeature,
            String wireguardSubnet,
            String wireguardServerEndpoint
    ) {
    }

    public record EdgeAgentDto(
            UUID id,
            UUID projectId,
            String projectName,
            UUID popId,
            String popName,
            String name,
            String agentCode,
            String deploymentMode,
            String status,
            String effectiveStatus,
            String tokenPrefix,
            String wireguardIp,
            String wireguardPublicKey,
            String wireguardServerPubkey,
            String wireguardEndpoint,
            String allowedLocalCidrs,
            String agentVersion,
            String hostOs,
            String hostArch,
            String localIp,
            Double cpuPercent,
            Integer memoryMb,
            Integer reachableOltsCount,
            Integer tunnelLatencyMs,
            LocalDateTime lastHeartbeatAt,
            String notes,
            LocalDateTime createdAt,
            LocalDateTime updatedAt
    ) {
    }

    public record EnrollAgentRequest(
            UUID projectId,
            UUID popId,
            String name,
            String agentCode,
            String deploymentMode,
            String allowedLocalCidrs,
            String wireguardEndpoint,
            String notes
    ) {
    }

    public record EnrollAgentResponse(
            EdgeAgentDto agent,
            String oneTimeToken,
            DeployBundleResponse deployBundle
    ) {
    }

    public record DeployBundleResponse(
            UUID agentId,
            String agentCode,
            String wireguardIp,
            String apiBaseUrl,
            String dockerComposeYaml,
            String systemdInstallerScript,
            String wireguardConf,
            String curlHeartbeatCommand
    ) {
    }

    public record EdgeJobDto(
            UUID id,
            UUID agentId,
            UUID projectId,
            String jobType,
            String targetHost,
            Integer targetPort,
            String payloadJson,
            String status,
            String resultJson,
            String errorMessage,
            Integer latencyMs,
            String requestedBy,
            LocalDateTime claimedAt,
            LocalDateTime completedAt,
            LocalDateTime expiresAt,
            LocalDateTime createdAt
    ) {
    }

    public record CreateEdgeJobRequest(
            String jobType,
            String targetHost,
            Integer targetPort,
            String payloadJson
    ) {
    }

    public record AgentHeartbeatRequest(
            String agentVersion,
            String hostOs,
            String hostArch,
            String localIp,
            Double cpuPercent,
            Integer memoryMb,
            Integer reachableOltsCount,
            Integer tunnelLatencyMs
    ) {
    }

    public record AgentHeartbeatResponse(
            boolean ok,
            UUID agentId,
            String agentCode,
            String status,
            String allowedLocalCidrs,
            int heartbeatIntervalSec,
            LocalDateTime serverTime
    ) {
    }

    public record AgentJobClaimResponse(
            boolean hasJob,
            UUID jobId,
            String jobType,
            String targetHost,
            Integer targetPort,
            String payloadJson,
            String allowedLocalCidrs,
            LocalDateTime expiresAt
    ) {
    }

    public record AgentJobResultRequest(
            boolean success,
            String resultJson,
            String errorMessage,
            Integer latencyMs
    ) {
    }

    public record RotateTokenResponse(
            EdgeAgentDto agent,
            String oneTimeToken,
            DeployBundleResponse deployBundle
    ) {
    }

    public record EdgeAgentListResponse(
            EdgeAgentSummaryDto summary,
            List<EdgeAgentDto> agents
    ) {
    }
}
