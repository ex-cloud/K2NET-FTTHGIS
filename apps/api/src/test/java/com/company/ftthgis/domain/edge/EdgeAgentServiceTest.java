package com.company.ftthgis.domain.edge;

import com.company.ftthgis.config.tenant.OrganizationContext;
import com.company.ftthgis.domain.edge.dto.EdgeAgentDtos.*;
import com.company.ftthgis.domain.edge.entity.EdgeAgentJob;
import com.company.ftthgis.domain.edge.entity.HybridEdgeAgent;
import com.company.ftthgis.domain.edge.repository.EdgeAgentJobRepository;
import com.company.ftthgis.domain.edge.repository.HybridEdgeAgentRepository;
import com.company.ftthgis.domain.edge.service.EdgeAgentService;
import com.company.ftthgis.domain.network.repository.NetworkPopRepository;
import com.company.ftthgis.domain.radius.service.RadiusGatewayClient;
import com.company.ftthgis.domain.tenant.entity.Organization;
import com.company.ftthgis.domain.tenant.repository.OrganizationRepository;
import com.company.ftthgis.domain.tenant.repository.ProjectRepository;
import com.company.ftthgis.service.TenantPackageSubscriptionService;
import com.company.ftthgis.util.SecretEncryptionUtil;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.http.HttpStatus;
import org.springframework.test.util.ReflectionTestUtils;
import org.springframework.web.server.ResponseStatusException;

import java.time.LocalDateTime;
import java.util.Optional;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.*;

@ExtendWith(MockitoExtension.class)
class EdgeAgentServiceTest {

    @Mock private HybridEdgeAgentRepository agentRepository;
    @Mock private EdgeAgentJobRepository jobRepository;
    @Mock private OrganizationRepository organizationRepository;
    @Mock private ProjectRepository projectRepository;
    @Mock private NetworkPopRepository popRepository;
    @Mock private TenantPackageSubscriptionService packageSubscriptionService;
    @Mock private RadiusGatewayClient radiusGatewayClient;

    private SecretEncryptionUtil secretEncryptionUtil;
    private EdgeAgentService edgeAgentService;
    private UUID orgId;
    private Organization org;

    @BeforeEach
    void setUp() {
        secretEncryptionUtil = new SecretEncryptionUtil("wave6-edge-agent-encryption-key-32-plus-chars-01", "test");
        edgeAgentService = new EdgeAgentService(
                agentRepository, jobRepository, organizationRepository, projectRepository,
                popRepository, packageSubscriptionService, radiusGatewayClient, secretEncryptionUtil
        );
        ReflectionTestUtils.setField(edgeAgentService, "defaultEdgeWireguardEndpoint", "edge.kdua.net:51821");
        ReflectionTestUtils.setField(edgeAgentService, "defaultEdgeWireguardServerPubkey", "SERVER_EDGE_PUBKEY");
        ReflectionTestUtils.setField(edgeAgentService, "publicApiDomain", "kdua.net");

        orgId = UUID.randomUUID();
        org = Organization.builder()
                .id(orgId)
                .name("PT Fiber Nusantara")
                .slug("fibernusa")
                .build();
        OrganizationContext.setOrganizationId(orgId);
    }

    @AfterEach
    void tearDown() {
        OrganizationContext.clear();
    }

    @Test
    void enrollAgentAllocatesDisjoint10201SubnetStoresSha256HashAndBuildsBundle() {
        when(packageSubscriptionService.hasActiveFeature(orgId, EdgeAgentService.EDGE_AGENT_FEATURE_KEY)).thenReturn(true);
        when(organizationRepository.findById(orgId)).thenReturn(Optional.of(org));
        when(agentRepository.existsByOrganizationIdAndAgentCodeIgnoreCase(orgId, "POP-DAGO-01")).thenReturn(false);
        when(agentRepository.existsByWireguardIpIgnoreCase(anyString())).thenReturn(false);
        when(radiusGatewayClient.generateWireGuardKeys("fibernusa"))
                .thenReturn(new RadiusGatewayClient.WireGuardKeys("WG_PRIV_32B", "WG_PUB_32B"));
        when(agentRepository.save(any(HybridEdgeAgent.class))).thenAnswer(inv -> {
            HybridEdgeAgent a = inv.getArgument(0);
            a.setId(UUID.randomUUID());
            return a;
        });

        EnrollAgentResponse resp = edgeAgentService.enrollAgent(new EnrollAgentRequest(
                null, null, "POP Dago Agent", "POP-DAGO-01", "HYBRID",
                "192.168.88.0/24,10.10.0.0/16", null, "Behind Starlink CGNAT"
        ));

        assertNotNull(resp.oneTimeToken());
        assertTrue(resp.oneTimeToken().startsWith("k2_edge_"));
        assertTrue(resp.agent().wireguardIp().startsWith("10.201."),
                "Edge agent WireGuard IP must use 10.201.0.0/16 disjoint from RADIUS 10.200.0.0/16");
        assertTrue(resp.deployBundle().dockerComposeYaml().contains(resp.oneTimeToken()));
        assertTrue(resp.deployBundle().wireguardConf().contains("10.201.0.1/32"));
        assertTrue(resp.deployBundle().curlHeartbeatCommand().contains("https://fibernusa.kdua.net/api/v1/public/edge/heartbeat"));
    }

    @Test
    void heartbeatAuthenticatesBySha256AndRejectsRevokedOrUnlicensedAgent() {
        String rawToken = "k2_edge_sample_token_001";
        String hash = EdgeAgentService.sha256Hex(rawToken);
        HybridEdgeAgent agent = HybridEdgeAgent.builder()
                .id(UUID.randomUUID())
                .organization(org)
                .name("POP Cianjur")
                .agentCode("POP-CJR-01")
                .status("PENDING_ENROLLMENT")
                .tokenHash(hash)
                .tokenPrefix("k2_edge_sample_t...")
                .wireguardIp("10.201.5.10")
                .allowedLocalCidrs("192.168.88.0/24")
                .build();

        when(agentRepository.findByTokenHashWithOrg(hash)).thenReturn(Optional.of(agent));
        when(packageSubscriptionService.hasActiveFeature(orgId, EdgeAgentService.EDGE_AGENT_FEATURE_KEY)).thenReturn(true);
        when(agentRepository.save(any(HybridEdgeAgent.class))).thenAnswer(inv -> inv.getArgument(0));

        AgentHeartbeatResponse hb = edgeAgentService.handleHeartbeat(rawToken, new AgentHeartbeatRequest(
                "1.0.0", "linux", "arm64", "192.168.88.10", 14.5, 22, 3, 19
        ));
        assertTrue(hb.ok());
        assertEquals("ONLINE", hb.status());
        assertEquals("ONLINE", agent.getStatus());
        assertEquals(3, agent.getReachableOltsCount());

        // Revoked agent -> 401 UNAUTHORIZED
        agent.setStatus("REVOKED");
        ResponseStatusException revokedEx = assertThrows(ResponseStatusException.class,
                () -> edgeAgentService.handleHeartbeat(rawToken, null));
        assertEquals(HttpStatus.UNAUTHORIZED, revokedEx.getStatusCode());

        // Unlicensed org -> 402 PAYMENT_REQUIRED
        agent.setStatus("ONLINE");
        when(packageSubscriptionService.hasActiveFeature(orgId, EdgeAgentService.EDGE_AGENT_FEATURE_KEY)).thenReturn(false);
        ResponseStatusException licenseEx = assertThrows(ResponseStatusException.class,
                () -> edgeAgentService.handleHeartbeat(rawToken, null));
        assertEquals(HttpStatus.PAYMENT_REQUIRED, licenseEx.getStatusCode());
    }

    @Test
    void dispatchJobEnforcesAllowedLocalCidrsAndAtomicClaimToResultLifecycle() {
        UUID agentId = UUID.randomUUID();
        String rawToken = "k2_edge_worker_token_002";
        String hash = EdgeAgentService.sha256Hex(rawToken);
        HybridEdgeAgent agent = HybridEdgeAgent.builder()
                .id(agentId)
                .organization(org)
                .name("POP Bekasi")
                .agentCode("POP-BKS-01")
                .status("ONLINE")
                .tokenHash(hash)
                .tokenPrefix("k2_edge_worker_t...")
                .wireguardIp("10.201.8.20")
                .allowedLocalCidrs("192.168.88.0/24")
                .build();

        when(packageSubscriptionService.hasActiveFeature(orgId, EdgeAgentService.EDGE_AGENT_FEATURE_KEY)).thenReturn(true);
        when(agentRepository.findByIdAndOrganizationId(agentId, orgId)).thenReturn(Optional.of(agent));

        // SSRF Guard: public IP 8.8.8.8 outside 192.168.88.0/24 must be rejected
        assertThrows(IllegalArgumentException.class, () ->
                edgeAgentService.dispatchJob(agentId, new CreateEdgeJobRequest("SNMP_OLT_POLL", "8.8.8.8", 161, "{}")));

        // Local OLT IP 192.168.88.2 inside allowed CIDR succeeds
        when(jobRepository.save(any(EdgeAgentJob.class))).thenAnswer(inv -> {
            EdgeAgentJob j = inv.getArgument(0);
            if (j.getId() == null) j.setId(UUID.randomUUID());
            return j;
        });
        EdgeJobDto queued = edgeAgentService.dispatchJob(agentId,
                new CreateEdgeJobRequest("SNMP_OLT_POLL", "192.168.88.2", 161, "{\"community\":\"public\"}"));
        assertEquals("QUEUED", queued.status());

        // Machine claim & submit result
        EdgeAgentJob jobEntity = EdgeAgentJob.builder()
                .id(queued.id())
                .organization(org)
                .agent(agent)
                .jobType("SNMP_OLT_POLL")
                .targetHost("192.168.88.2")
                .targetPort(161)
                .payloadJson("{\"community\":\"public\"}")
                .status("QUEUED")
                .expiresAt(LocalDateTime.now().plusMinutes(10))
                .build();
        when(agentRepository.findByTokenHashWithOrg(hash)).thenReturn(Optional.of(agent));
        when(jobRepository.lockNextQueuedJobForAgent(agentId)).thenReturn(Optional.of(jobEntity));

        AgentJobClaimResponse claimed = edgeAgentService.claimNextJob(rawToken);
        assertTrue(claimed.hasJob());
        assertEquals("CLAIMED", jobEntity.getStatus());

        when(jobRepository.findByIdAndAgentIdAndOrganizationId(queued.id(), agentId, orgId))
                .thenReturn(Optional.of(jobEntity));
        EdgeJobDto completed = edgeAgentService.submitJobResult(rawToken, queued.id(),
                new AgentJobResultRequest(true, "{\"sysDescr\":\"Huawei MA5800\"}", null, 14));
        assertEquals("COMPLETED", completed.status());
        assertEquals(14, completed.latencyMs());
    }
}
