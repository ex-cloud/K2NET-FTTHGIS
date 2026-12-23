package com.company.ftthgis.domain.edge.service;

import com.company.ftthgis.config.logging.AuditRequired;
import com.company.ftthgis.config.tenant.OrganizationContext;
import com.company.ftthgis.domain.edge.dto.EdgeAgentDtos.*;
import com.company.ftthgis.domain.edge.entity.EdgeAgentJob;
import com.company.ftthgis.domain.edge.entity.HybridEdgeAgent;
import com.company.ftthgis.domain.edge.repository.EdgeAgentJobRepository;
import com.company.ftthgis.domain.edge.repository.HybridEdgeAgentRepository;
import com.company.ftthgis.domain.network.entity.NetworkPop;
import com.company.ftthgis.domain.network.repository.NetworkPopRepository;
import com.company.ftthgis.domain.radius.service.RadiusGatewayClient;
import com.company.ftthgis.domain.tenant.entity.Organization;
import com.company.ftthgis.domain.tenant.entity.Project;
import com.company.ftthgis.domain.tenant.repository.OrganizationRepository;
import com.company.ftthgis.domain.tenant.repository.ProjectRepository;
import com.company.ftthgis.service.TenantPackageSubscriptionService;
import com.company.ftthgis.util.SecretEncryptionUtil;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.util.StringUtils;
import org.springframework.web.server.ResponseStatusException;

import java.net.Inet4Address;
import java.net.InetAddress;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.time.Duration;
import java.time.LocalDateTime;
import java.util.*;

@Service
@RequiredArgsConstructor
@Transactional
@Slf4j
public class EdgeAgentService {

    public static final String EDGE_AGENT_FEATURE_KEY = "feature.network.edge_agent";
    public static final String WIREGUARD_SUBNET_CIDR = "10.201.0.0/16";
    private static final String DEFAULT_ALLOWED_CIDRS = "10.0.0.0/8,172.16.0.0/12,192.168.0.0/16";
    private static final Set<String> ALLOWED_MODES = Set.of("HYBRID", "HTTPS_POLL", "WIREGUARD_TUNNEL");
    private static final Set<String> ALLOWED_JOB_TYPES = Set.of(
            "SNMP_OLT_POLL",
            "TCP_REACHABILITY_CHECK",
            "RADIUS_COA_BRIDGE",
            "HOST_DIAGNOSTIC"
    );
    private static final long HEARTBEAT_OFFLINE_THRESHOLD_SEC = 120L;
    private static final SecureRandom SECURE_RANDOM = new SecureRandom();

    private final HybridEdgeAgentRepository agentRepository;
    private final EdgeAgentJobRepository jobRepository;
    private final OrganizationRepository organizationRepository;
    private final ProjectRepository projectRepository;
    private final NetworkPopRepository popRepository;
    private final TenantPackageSubscriptionService packageSubscriptionService;
    private final RadiusGatewayClient radiusGatewayClient;
    private final SecretEncryptionUtil secretEncryptionUtil;

    @Value("${EDGE_WIREGUARD_SERVER_ENDPOINT:${app.edge.wireguard-server-endpoint:edge.kdua.net:51821}}")
    private String defaultEdgeWireguardEndpoint;

    @Value("${EDGE_WIREGUARD_SERVER_PUBKEY:${app.edge.wireguard-server-pubkey:}}")
    private String defaultEdgeWireguardServerPubkey;

    @Value("${EDGE_PUBLIC_API_DOMAIN:${app.edge.public-api-domain:kdua.net}}")
    private String publicApiDomain;

    // =========================================================================
    // 1. TENANT MANAGEMENT API (/api/v1/network/edge-agents)
    // =========================================================================

    @Transactional(readOnly = true)
    public EdgeAgentSummaryDto getSummary(UUID projectId) {
        UUID orgId = requireOrgId();
        boolean unlocked = hasEdgeFeature(orgId);
        List<HybridEdgeAgent> agents = agentRepository.findAllByOrgAndOptionalProject(orgId, projectId);

        long online = 0;
        long pending = 0;
        long offline = 0;
        long revoked = 0;
        List<Integer> latencies = new ArrayList<>();

        for (HybridEdgeAgent a : agents) {
            String eff = computeEffectiveStatus(a);
            switch (eff) {
                case "ONLINE" -> {
                    online++;
                    if (a.getTunnelLatencyMs() != null) latencies.add(a.getTunnelLatencyMs());
                }
                case "PENDING_ENROLLMENT" -> pending++;
                case "REVOKED" -> revoked++;
                default -> offline++;
            }
        }

        Integer avgLatency = latencies.isEmpty()
                ? null
                : (int) Math.round(latencies.stream().mapToInt(Integer::intValue).average().orElse(0));

        long completed24h = jobRepository.countByOrganizationIdAndStatusAndCreatedAtAfter(
                orgId, "COMPLETED", LocalDateTime.now().minusHours(24));

        return new EdgeAgentSummaryDto(
                agents.size(),
                online,
                pending,
                offline,
                revoked,
                completed24h,
                avgLatency,
                unlocked,
                WIREGUARD_SUBNET_CIDR,
                defaultEdgeWireguardEndpoint
        );
    }

    @Transactional(readOnly = true)
    public List<EdgeAgentDto> listAgents(UUID projectId) {
        UUID orgId = requireOrgId();
        return agentRepository.findAllByOrgAndOptionalProject(orgId, projectId)
                .stream()
                .map(this::toAgentDto)
                .toList();
    }

    @AuditRequired(
            action = "EDGE_AGENT_ENROLLED",
            resourceType = "HYBRID_EDGE_AGENT",
            logGroup = "NETWORK",
            scope = "TENANT",
            category = "INFRASTRUCTURE"
    )
    public EnrollAgentResponse enrollAgent(EnrollAgentRequest req) {
        UUID orgId = requireOrgId();
        assertEdgeFeatureUnlocked(orgId);

        Organization org = organizationRepository.findById(orgId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Organization not found."));

        String name = req.name() != null ? req.name().trim() : "";
        if (!StringUtils.hasText(name)) {
            throw new IllegalArgumentException("Edge agent name is required.");
        }

        String code = normalizeAgentCode(req.agentCode(), name);
        if (agentRepository.existsByOrganizationIdAndAgentCodeIgnoreCase(orgId, code)) {
            throw new ResponseStatusException(HttpStatus.CONFLICT,
                    "Edge agent code '" + code + "' already exists in this organization.");
        }

        String mode = StringUtils.hasText(req.deploymentMode())
                ? req.deploymentMode().trim().toUpperCase(Locale.ROOT)
                : "HYBRID";
        if (!ALLOWED_MODES.contains(mode)) {
            throw new IllegalArgumentException("Unsupported deployment mode: " + mode);
        }

        String cidrs = validateAndNormalizeCidrs(req.allowedLocalCidrs());

        Project project = null;
        if (req.projectId() != null) {
            project = projectRepository.findById(req.projectId())
                    .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Project not found."));
            if (!orgId.equals(project.getOrganization().getId())) {
                throw new AccessDeniedException("Cross-tenant project access denied.");
            }
        }

        NetworkPop pop = null;
        if (req.popId() != null) {
            pop = popRepository.findById(req.popId())
                    .filter(p -> p.getOrganization() != null && orgId.equals(p.getOrganization().getId()))
                    .orElse(null);
        }

        String rawToken = generateRawEdgeToken();
        String tokenHash = sha256Hex(rawToken);
        String tokenPrefix = rawToken.substring(0, Math.min(16, rawToken.length())) + "...";

        String wgIp = allocateUniqueEdgeWireGuardIp();
        RadiusGatewayClient.WireGuardKeys wgKeys = radiusGatewayClient.generateWireGuardKeys(org.getSlug());
        String actor = resolveActor();

        HybridEdgeAgent entity = HybridEdgeAgent.builder()
                .organization(org)
                .project(project)
                .pop(pop)
                .name(name)
                .agentCode(code)
                .deploymentMode(mode)
                .status("PENDING_ENROLLMENT")
                .tokenHash(tokenHash)
                .tokenPrefix(tokenPrefix)
                .wireguardIp(wgIp)
                .wireguardPublicKey(wgKeys.publicKey())
                .wireguardPrivateKeyEnc(secretEncryptionUtil.encryptWithAad(wgKeys.privateKey(), orgId.toString()))
                .wireguardServerPubkey(defaultEdgeWireguardServerPubkey)
                .wireguardEndpoint(StringUtils.hasText(req.wireguardEndpoint())
                        ? req.wireguardEndpoint().trim()
                        : defaultEdgeWireguardEndpoint)
                .allowedLocalCidrs(cidrs)
                .notes(StringUtils.hasText(req.notes()) ? req.notes().trim() : null)
                .createdBy(actor)
                .updatedBy(actor)
                .build();

        HybridEdgeAgent saved = agentRepository.save(entity);
        log.info("🛰️ HYBRID EDGE AGENT ENROLLED: org='{}', code='{}', wgIp='{}', mode='{}'",
                org.getSlug(), saved.getAgentCode(), saved.getWireguardIp(), saved.getDeploymentMode());

        DeployBundleResponse bundle = buildDeployBundle(saved, rawToken, wgKeys.privateKey());
        return new EnrollAgentResponse(toAgentDto(saved), rawToken, bundle);
    }

    @AuditRequired(
            action = "EDGE_AGENT_TOKEN_ROTATED",
            resourceType = "HYBRID_EDGE_AGENT",
            logGroup = "SECURITY",
            scope = "TENANT",
            category = "SECURITY"
    )
    public RotateTokenResponse rotateToken(UUID agentId) {
        UUID orgId = requireOrgId();
        assertEdgeFeatureUnlocked(orgId);

        HybridEdgeAgent agent = agentRepository.findByIdAndOrganizationId(agentId, orgId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Edge agent not found."));

        String rawToken = generateRawEdgeToken();
        agent.setTokenHash(sha256Hex(rawToken));
        agent.setTokenPrefix(rawToken.substring(0, Math.min(16, rawToken.length())) + "...");
        if ("REVOKED".equalsIgnoreCase(agent.getStatus())) {
            agent.setStatus("PENDING_ENROLLMENT");
        }
        agent.setUpdatedBy(resolveActor());

        HybridEdgeAgent saved = agentRepository.save(agent);
        String wgPriv = decryptWireGuardPrivateKey(saved, orgId);
        DeployBundleResponse bundle = buildDeployBundle(saved, rawToken, wgPriv);
        return new RotateTokenResponse(toAgentDto(saved), rawToken, bundle);
    }

    @AuditRequired(
            action = "EDGE_AGENT_REVOKED",
            resourceType = "HYBRID_EDGE_AGENT",
            logGroup = "SECURITY",
            scope = "TENANT",
            category = "SECURITY"
    )
    public EdgeAgentDto revokeAgent(UUID agentId) {
        UUID orgId = requireOrgId();
        assertEdgeFeatureUnlocked(orgId);

        HybridEdgeAgent agent = agentRepository.findByIdAndOrganizationId(agentId, orgId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Edge agent not found."));

        agent.setStatus("REVOKED");
        agent.setUpdatedBy(resolveActor());
        HybridEdgeAgent saved = agentRepository.save(agent);
        log.warn("🚫 HYBRID EDGE AGENT REVOKED: org='{}', code='{}'", orgId, saved.getAgentCode());
        return toAgentDto(saved);
    }

    @AuditRequired(
            action = "EDGE_AGENT_DELETED",
            resourceType = "HYBRID_EDGE_AGENT",
            logGroup = "NETWORK",
            scope = "TENANT",
            category = "INFRASTRUCTURE"
    )
    public void deleteAgent(UUID agentId) {
        UUID orgId = requireOrgId();
        assertEdgeFeatureUnlocked(orgId);

        HybridEdgeAgent agent = agentRepository.findByIdAndOrganizationId(agentId, orgId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Edge agent not found."));
        agentRepository.delete(agent);
    }

    @Transactional(readOnly = true)
    public DeployBundleResponse getDeployBundle(UUID agentId) {
        UUID orgId = requireOrgId();
        assertEdgeFeatureUnlocked(orgId);

        HybridEdgeAgent agent = agentRepository.findByIdAndOrganizationId(agentId, orgId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Edge agent not found."));
        String wgPriv = decryptWireGuardPrivateKey(agent, orgId);
        return buildDeployBundle(agent, "<YOUR_ONE_TIME_EDGE_TOKEN>", wgPriv);
    }

    @Transactional(readOnly = true)
    public List<EdgeJobDto> listAgentJobs(UUID agentId) {
        UUID orgId = requireOrgId();
        agentRepository.findByIdAndOrganizationId(agentId, orgId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Edge agent not found."));

        return jobRepository.findTop50ByAgentIdAndOrganizationIdOrderByCreatedAtDesc(agentId, orgId)
                .stream()
                .map(this::toJobDto)
                .toList();
    }

    @AuditRequired(
            action = "EDGE_AGENT_JOB_DISPATCHED",
            resourceType = "EDGE_AGENT_JOB",
            logGroup = "NETWORK",
            scope = "TENANT",
            category = "OPERATIONS"
    )
    public EdgeJobDto dispatchJob(UUID agentId, CreateEdgeJobRequest req) {
        UUID orgId = requireOrgId();
        assertEdgeFeatureUnlocked(orgId);

        HybridEdgeAgent agent = agentRepository.findByIdAndOrganizationId(agentId, orgId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Edge agent not found."));
        if ("REVOKED".equalsIgnoreCase(agent.getStatus())) {
            throw new ResponseStatusException(HttpStatus.CONFLICT,
                    "Cannot dispatch job to a revoked edge agent. Rotate token to re-activate.");
        }

        String jobType = req.jobType() != null ? req.jobType().trim().toUpperCase(Locale.ROOT) : "";
        if (!ALLOWED_JOB_TYPES.contains(jobType)) {
            throw new IllegalArgumentException("Unsupported edge job type: " + jobType);
        }

        String targetHost = req.targetHost() != null ? req.targetHost().trim() : null;
        if (!"HOST_DIAGNOSTIC".equals(jobType)) {
            if (!StringUtils.hasText(targetHost)) {
                throw new IllegalArgumentException("Target local IP/host is required for " + jobType);
            }
            assertHostInAllowedCidrs(targetHost, agent.getAllowedLocalCidrs());
        }

        Integer targetPort = req.targetPort();
        if (targetPort == null) {
            targetPort = switch (jobType) {
                case "SNMP_OLT_POLL" -> 161;
                case "RADIUS_COA_BRIDGE" -> 3799;
                case "TCP_REACHABILITY_CHECK" -> 22;
                default -> null;
            };
        } else if (targetPort < 1 || targetPort > 65535) {
            throw new IllegalArgumentException("Target port must be between 1 and 65535.");
        }

        EdgeAgentJob job = EdgeAgentJob.builder()
                .organization(agent.getOrganization())
                .agent(agent)
                .project(agent.getProject())
                .jobType(jobType)
                .targetHost(targetHost)
                .targetPort(targetPort)
                .payloadJson(StringUtils.hasText(req.payloadJson()) ? req.payloadJson().trim() : "{}")
                .status("QUEUED")
                .requestedBy(resolveActor())
                .expiresAt(LocalDateTime.now().plusMinutes(15))
                .build();

        EdgeAgentJob saved = jobRepository.save(job);
        return toJobDto(saved);
    }

    // =========================================================================
    // 2. MACHINE-TO-MACHINE AGENT API (/api/v1/public/edge/**)
    //    Zero-Trust SHA-256 X-Edge-Token authentication (NEVER trusts headers!)
    // =========================================================================

    public AgentHeartbeatResponse handleHeartbeat(String rawEdgeToken, AgentHeartbeatRequest req) {
        HybridEdgeAgent agent = authenticateAgentToken(rawEdgeToken);
        LocalDateTime now = LocalDateTime.now();

        agent.setStatus("ONLINE");
        agent.setLastHeartbeatAt(now);
        if (req != null) {
            if (StringUtils.hasText(req.agentVersion())) agent.setAgentVersion(truncate(req.agentVersion().trim(), 48));
            if (StringUtils.hasText(req.hostOs())) agent.setHostOs(truncate(req.hostOs().trim(), 48));
            if (StringUtils.hasText(req.hostArch())) agent.setHostArch(truncate(req.hostArch().trim(), 32));
            if (StringUtils.hasText(req.localIp())) agent.setLocalIp(truncate(req.localIp().trim(), 64));
            if (req.cpuPercent() != null) agent.setCpuPercent(Math.max(0.0, Math.min(100.0, req.cpuPercent())));
            if (req.memoryMb() != null) agent.setMemoryMb(Math.max(0, req.memoryMb()));
            if (req.reachableOltsCount() != null) agent.setReachableOltsCount(Math.max(0, req.reachableOltsCount()));
            if (req.tunnelLatencyMs() != null) agent.setTunnelLatencyMs(Math.max(0, req.tunnelLatencyMs()));
        }

        agentRepository.save(agent);
        jobRepository.expireStaleJobs(agent.getId(), now);

        return new AgentHeartbeatResponse(
                true,
                agent.getId(),
                agent.getAgentCode(),
                "ONLINE",
                agent.getAllowedLocalCidrs(),
                30,
                now
        );
    }

    public AgentJobClaimResponse claimNextJob(String rawEdgeToken) {
        HybridEdgeAgent agent = authenticateAgentToken(rawEdgeToken);
        LocalDateTime now = LocalDateTime.now();
        jobRepository.expireStaleJobs(agent.getId(), now);

        Optional<EdgeAgentJob> nextOpt = jobRepository.lockNextQueuedJobForAgent(agent.getId());
        if (nextOpt.isEmpty()) {
            return new AgentJobClaimResponse(false, null, null, null, null, null, agent.getAllowedLocalCidrs(), null);
        }

        EdgeAgentJob job = nextOpt.get();
        job.setStatus("CLAIMED");
        job.setClaimedAt(now);
        EdgeAgentJob saved = jobRepository.save(job);

        return new AgentJobClaimResponse(
                true,
                saved.getId(),
                saved.getJobType(),
                saved.getTargetHost(),
                saved.getTargetPort(),
                saved.getPayloadJson(),
                agent.getAllowedLocalCidrs(),
                saved.getExpiresAt()
        );
    }

    public EdgeJobDto submitJobResult(String rawEdgeToken, UUID jobId, AgentJobResultRequest req) {
        HybridEdgeAgent agent = authenticateAgentToken(rawEdgeToken);
        UUID orgId = agent.getOrganization().getId();

        EdgeAgentJob job = jobRepository.findByIdAndAgentIdAndOrganizationId(jobId, agent.getId(), orgId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Edge job not found for this agent."));

        if ("COMPLETED".equalsIgnoreCase(job.getStatus()) || "FAILED".equalsIgnoreCase(job.getStatus())) {
            return toJobDto(job);
        }

        boolean ok = req != null && req.success();
        job.setStatus(ok ? "COMPLETED" : "FAILED");
        job.setResultJson(req != null && StringUtils.hasText(req.resultJson()) ? req.resultJson() : null);
        job.setErrorMessage(req != null && StringUtils.hasText(req.errorMessage()) ? truncate(req.errorMessage(), 1000) : null);
        job.setLatencyMs(req != null && req.latencyMs() != null ? Math.max(0, req.latencyMs()) : null);
        job.setCompletedAt(LocalDateTime.now());

        return toJobDto(jobRepository.save(job));
    }

    // =========================================================================
    // 3. HELPERS & SECURITY VALIDATORS
    // =========================================================================

    private HybridEdgeAgent authenticateAgentToken(String rawEdgeToken) {
        if (!StringUtils.hasText(rawEdgeToken)) {
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Missing X-Edge-Token header.");
        }
        String hash = sha256Hex(rawEdgeToken.trim());
        HybridEdgeAgent agent = agentRepository.findByTokenHashWithOrg(hash)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Invalid or rotated X-Edge-Token."));

        if ("REVOKED".equalsIgnoreCase(agent.getStatus())) {
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Edge agent token has been revoked.");
        }

        UUID orgId = agent.getOrganization().getId();
        if (!hasEdgeFeature(orgId)) {
            throw new ResponseStatusException(HttpStatus.PAYMENT_REQUIRED,
                    "Organization entitlement for PKG_HYBRID_EDGE_AGENT is no longer active.");
        }
        return agent;
    }

    private boolean hasEdgeFeature(UUID orgId) {
        return packageSubscriptionService == null
                || packageSubscriptionService.hasActiveFeature(orgId, EDGE_AGENT_FEATURE_KEY);
    }

    private void assertEdgeFeatureUnlocked(UUID orgId) {
        if (!hasEdgeFeature(orgId)) {
            throw new ResponseStatusException(
                    HttpStatus.PAYMENT_REQUIRED,
                    "Add-on package PKG_HYBRID_EDGE_AGENT (feature.network.edge_agent) is required. Activate via Marketplace or upgrade to ENTERPRISE."
            );
        }
    }

    private String computeEffectiveStatus(HybridEdgeAgent a) {
        if ("REVOKED".equalsIgnoreCase(a.getStatus())) return "REVOKED";
        if (a.getLastHeartbeatAt() == null) return "PENDING_ENROLLMENT";
        long ageSec = Duration.between(a.getLastHeartbeatAt(), LocalDateTime.now()).getSeconds();
        return ageSec <= HEARTBEAT_OFFLINE_THRESHOLD_SEC ? "ONLINE" : "OFFLINE";
    }

    private String allocateUniqueEdgeWireGuardIp() {
        for (int attempt = 0; attempt < 100; attempt++) {
            int octet3 = 1 + SECURE_RANDOM.nextInt(254);
            int octet4 = 2 + SECURE_RANDOM.nextInt(253);
            String candidate = "10.201." + octet3 + "." + octet4;
            if (!agentRepository.existsByWireguardIpIgnoreCase(candidate)) {
                return candidate;
            }
        }
        throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE,
                "Unable to allocate free WireGuard tunnel IP in 10.201.0.0/16.");
    }

    private String decryptWireGuardPrivateKey(HybridEdgeAgent agent, UUID orgId) {
        if (!StringUtils.hasText(agent.getWireguardPrivateKeyEnc())) return "<WIREGUARD_PRIVATE_KEY>";
        try {
            return secretEncryptionUtil.decryptWithAad(agent.getWireguardPrivateKeyEnc(), orgId.toString());
        } catch (Exception ex) {
            return "<WIREGUARD_PRIVATE_KEY>";
        }
    }

    private DeployBundleResponse buildDeployBundle(HybridEdgeAgent agent, String displayToken, String wgPrivateKey) {
        String slug = agent.getOrganization() != null ? agent.getOrganization().getSlug() : "ops";
        String apiBaseUrl = "https://" + slug + "." + publicApiDomain;
        String endpoint = StringUtils.hasText(agent.getWireguardEndpoint())
                ? agent.getWireguardEndpoint()
                : defaultEdgeWireguardEndpoint;
        String serverPub = StringUtils.hasText(agent.getWireguardServerPubkey())
                ? agent.getWireguardServerPubkey()
                : (StringUtils.hasText(defaultEdgeWireguardServerPubkey)
                        ? defaultEdgeWireguardServerPubkey
                        : "<CONFIGURE_EDGE_WIREGUARD_SERVER_PUBKEY>");

        String dockerCompose = """
                services:
                  k2net-edge-agent:
                    image: ghcr.io/ex-cloud/k2net-ftthgis/edge-agent:latest
                    container_name: k2net-edge-%s
                    restart: unless-stopped
                    network_mode: host
                    environment:
                      - K2NET_API_URL=%s
                      - K2NET_EDGE_TOKEN=%s
                      - K2NET_AGENT_CODE=%s
                      - K2NET_ALLOWED_CIDRS=%s
                      - K2NET_HEARTBEAT_SEC=30
                      - K2NET_POLL_SEC=5
                """.formatted(
                agent.getAgentCode().toLowerCase(Locale.ROOT),
                apiBaseUrl,
                displayToken,
                agent.getAgentCode(),
                agent.getAllowedLocalCidrs()
        );

        String wireguardConf = """
                # K2NET Hybrid Edge WireGuard Tunnel (%s)
                # Dedicated Edge Subnet: 10.201.0.0/16 (Disjoint from RADIUS 10.200.0.0/16)
                [Interface]
                PrivateKey = %s
                Address = %s/32
                MTU = 1420

                [Peer]
                PublicKey = %s
                Endpoint = %s
                AllowedIPs = 10.201.0.1/32
                PersistentKeepalive = 25
                """.formatted(
                agent.getAgentCode(),
                wgPrivateKey,
                agent.getWireguardIp(),
                serverPub,
                endpoint
        );

        String systemdScript = """
                #!/usr/bin/env bash
                set -euo pipefail
                sudo mkdir -p /etc/k2net-edge
                cat <<'ENVEOF' | sudo tee /etc/k2net-edge/agent.env >/dev/null
                K2NET_API_URL=%s
                K2NET_EDGE_TOKEN=%s
                K2NET_AGENT_CODE=%s
                K2NET_ALLOWED_CIDRS=%s
                K2NET_HEARTBEAT_SEC=30
                K2NET_POLL_SEC=5
                ENVEOF
                sudo chmod 600 /etc/k2net-edge/agent.env
                echo "K2NET Edge Agent config written to /etc/k2net-edge/agent.env"
                """.formatted(
                apiBaseUrl,
                displayToken,
                agent.getAgentCode(),
                agent.getAllowedLocalCidrs()
        );

        String curlHeartbeat = """
                curl -sS -X POST "%s/api/v1/public/edge/heartbeat" \\
                  -H "Content-Type: application/json" \\
                  -H "X-Edge-Token: %s" \\
                  -d "{\\"agentVersion\\":\\"1.0.0\\",\\"hostOs\\":\\"$(uname -s | tr '[:upper:]' '[:lower:]')\\",\\"hostArch\\":\\"$(uname -m)\\",\\"localIp\\":\\"$(hostname -I 2>/dev/null | awk '{print $1}')\\"}"
                """.formatted(apiBaseUrl, displayToken);

        return new DeployBundleResponse(
                agent.getId(),
                agent.getAgentCode(),
                agent.getWireguardIp(),
                apiBaseUrl,
                dockerCompose,
                systemdScript,
                wireguardConf,
                curlHeartbeat
        );
    }

    static String validateAndNormalizeCidrs(String rawCidrs) {
        String source = StringUtils.hasText(rawCidrs) ? rawCidrs : DEFAULT_ALLOWED_CIDRS;
        String[] tokens = source.split(",");
        List<String> valid = new ArrayList<>();
        for (String tok : tokens) {
            String trimmed = tok.trim();
            if (trimmed.isEmpty()) continue;
            if (!isValidIpv4Cidr(trimmed)) {
                throw new IllegalArgumentException("Invalid IPv4 CIDR in allowedLocalCidrs: " + trimmed);
            }
            valid.add(trimmed);
        }
        if (valid.isEmpty()) {
            return DEFAULT_ALLOWED_CIDRS;
        }
        return String.join(",", valid);
    }

    static void assertHostInAllowedCidrs(String targetHost, String allowedCidrs) {
        try {
            InetAddress addr = InetAddress.getByName(targetHost);
            if (!(addr instanceof Inet4Address ipv4)) {
                throw new IllegalArgumentException("Only IPv4 local targets are allowed for edge jobs.");
            }
            byte[] ipBytes = ipv4.getAddress();
            int ipInt = toIpv4Int(ipBytes);
            for (String cidr : allowedCidrs.split(",")) {
                String trimmed = cidr.trim();
                if (trimmed.isEmpty()) continue;
                if (matchesIpv4Cidr(ipInt, trimmed)) {
                    return;
                }
            }
            throw new IllegalArgumentException(
                    "Target IP '" + targetHost + "' is outside agent allowedLocalCidrs (" + allowedCidrs + ").");
        } catch (IllegalArgumentException iae) {
            throw iae;
        } catch (Exception ex) {
            throw new IllegalArgumentException("Invalid target IPv4 address: " + targetHost);
        }
    }

    private static boolean isValidIpv4Cidr(String cidr) {
        String[] parts = cidr.split("/");
        if (parts.length != 2) return false;
        try {
            int prefix = Integer.parseInt(parts[1]);
            if (prefix < 8 || prefix > 32) return false;
            InetAddress addr = InetAddress.getByName(parts[0]);
            return addr instanceof Inet4Address;
        } catch (Exception ex) {
            return false;
        }
    }

    private static boolean matchesIpv4Cidr(int ipInt, String cidr) {
        String[] parts = cidr.split("/");
        if (parts.length != 2) return false;
        try {
            int prefix = Integer.parseInt(parts[1]);
            if (prefix < 0 || prefix > 32) return false;
            InetAddress net = InetAddress.getByName(parts[0]);
            if (!(net instanceof Inet4Address)) return false;
            int netInt = toIpv4Int(net.getAddress());
            int mask = prefix == 0 ? 0 : (int) (0xFFFFFFFFL << (32 - prefix));
            return (ipInt & mask) == (netInt & mask);
        } catch (Exception ex) {
            return false;
        }
    }

    private static int toIpv4Int(byte[] b) {
        return ((b[0] & 0xFF) << 24) | ((b[1] & 0xFF) << 16) | ((b[2] & 0xFF) << 8) | (b[3] & 0xFF);
    }

    private static String normalizeAgentCode(String rawCode, String name) {
        String base = StringUtils.hasText(rawCode) ? rawCode.trim() : name;
        String clean = base.toUpperCase(Locale.ROOT)
                .replaceAll("[^A-Z0-9_-]+", "-")
                .replaceAll("^-+|-+$", "");
        if (clean.isEmpty()) {
            clean = "EDGE-" + (1000 + SECURE_RANDOM.nextInt(9000));
        }
        return clean.length() > 64 ? clean.substring(0, 64) : clean;
    }

    private static String generateRawEdgeToken() {
        byte[] bytes = new byte[32];
        SECURE_RANDOM.nextBytes(bytes);
        return "k2_edge_" + Base64.getUrlEncoder().withoutPadding().encodeToString(bytes);
    }

    public static String sha256Hex(String input) {
        try {
            MessageDigest md = MessageDigest.getInstance("SHA-256");
            byte[] digest = md.digest(input.getBytes(StandardCharsets.UTF_8));
            StringBuilder sb = new StringBuilder(digest.length * 2);
            for (byte b : digest) {
                sb.append(String.format("%02x", b));
            }
            return sb.toString();
        } catch (Exception ex) {
            throw new IllegalStateException("SHA-256 unavailable", ex);
        }
    }

    private static String truncate(String s, int max) {
        if (s == null || s.length() <= max) return s;
        return s.substring(0, max);
    }

    private UUID requireOrgId() {
        UUID orgId = OrganizationContext.getOrganizationId();
        if (orgId == null) {
            throw new AccessDeniedException("Organization context missing.");
        }
        return orgId;
    }

    private String resolveActor() {
        Authentication auth = SecurityContextHolder.getContext().getAuthentication();
        return (auth != null && StringUtils.hasText(auth.getName())) ? auth.getName() : "SYSTEM";
    }

    private EdgeAgentDto toAgentDto(HybridEdgeAgent a) {
        return new EdgeAgentDto(
                a.getId(),
                a.getProject() != null ? a.getProject().getId() : null,
                a.getProject() != null ? a.getProject().getName() : null,
                a.getPop() != null ? a.getPop().getId() : null,
                a.getPop() != null ? a.getPop().getName() : null,
                a.getName(),
                a.getAgentCode(),
                a.getDeploymentMode(),
                a.getStatus(),
                computeEffectiveStatus(a),
                a.getTokenPrefix(),
                a.getWireguardIp(),
                a.getWireguardPublicKey(),
                a.getWireguardServerPubkey(),
                a.getWireguardEndpoint(),
                a.getAllowedLocalCidrs(),
                a.getAgentVersion(),
                a.getHostOs(),
                a.getHostArch(),
                a.getLocalIp(),
                a.getCpuPercent(),
                a.getMemoryMb(),
                a.getReachableOltsCount(),
                a.getTunnelLatencyMs(),
                a.getLastHeartbeatAt(),
                a.getNotes(),
                a.getCreatedAt(),
                a.getUpdatedAt()
        );
    }

    private EdgeJobDto toJobDto(EdgeAgentJob j) {
        return new EdgeJobDto(
                j.getId(),
                j.getAgent() != null ? j.getAgent().getId() : null,
                j.getProject() != null ? j.getProject().getId() : null,
                j.getJobType(),
                j.getTargetHost(),
                j.getTargetPort(),
                j.getPayloadJson(),
                j.getStatus(),
                j.getResultJson(),
                j.getErrorMessage(),
                j.getLatencyMs(),
                j.getRequestedBy(),
                j.getClaimedAt(),
                j.getCompletedAt(),
                j.getExpiresAt(),
                j.getCreatedAt()
        );
    }
}
