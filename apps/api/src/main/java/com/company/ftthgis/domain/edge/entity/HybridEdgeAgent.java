package com.company.ftthgis.domain.edge.entity;

import com.company.ftthgis.domain.network.entity.NetworkPop;
import com.company.ftthgis.domain.tenant.entity.Organization;
import com.company.ftthgis.domain.tenant.entity.Project;
import jakarta.persistence.*;
import lombok.*;
import org.hibernate.annotations.CreationTimestamp;
import org.hibernate.annotations.UpdateTimestamp;
import org.hibernate.envers.Audited;

import java.time.LocalDateTime;
import java.util.UUID;

@Entity
@Table(
        name = "hybrid_edge_agents",
        uniqueConstraints = {
                @UniqueConstraint(name = "uq_hybrid_edge_agents_org_code", columnNames = {"organization_id", "agent_code"})
        }
)
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
@Audited
public class HybridEdgeAgent {

    @Id
    @GeneratedValue(strategy = GenerationType.UUID)
    private UUID id;

    @ManyToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "organization_id", nullable = false)
    private Organization organization;

    @ManyToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "project_id")
    private Project project;

    @ManyToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "pop_id")
    private NetworkPop pop;

    @Column(name = "name", nullable = false, length = 140)
    private String name;

    @Column(name = "agent_code", nullable = false, length = 64)
    private String agentCode;

    @Column(name = "deployment_mode", nullable = false, length = 32)
    @Builder.Default
    private String deploymentMode = "HYBRID";

    @Column(name = "status", nullable = false, length = 32)
    @Builder.Default
    private String status = "PENDING_ENROLLMENT";

    @Column(name = "token_hash", nullable = false, unique = true, length = 128)
    private String tokenHash;

    @Column(name = "token_prefix", nullable = false, length = 24)
    private String tokenPrefix;

    @Column(name = "wireguard_ip", nullable = false, unique = true, length = 64)
    private String wireguardIp;

    @Column(name = "wireguard_public_key", length = 128)
    private String wireguardPublicKey;

    @Column(name = "wireguard_private_key_enc", columnDefinition = "TEXT")
    private String wireguardPrivateKeyEnc;

    @Column(name = "wireguard_server_pubkey", length = 128)
    private String wireguardServerPubkey;

    @Column(name = "wireguard_endpoint", length = 160)
    private String wireguardEndpoint;

    @Column(name = "allowed_local_cidrs", nullable = false, length = 512)
    @Builder.Default
    private String allowedLocalCidrs = "10.0.0.0/8,172.16.0.0/12,192.168.0.0/16";

    @Column(name = "agent_version", length = 48)
    private String agentVersion;

    @Column(name = "host_os", length = 48)
    private String hostOs;

    @Column(name = "host_arch", length = 32)
    private String hostArch;

    @Column(name = "local_ip", length = 64)
    private String localIp;

    @Column(name = "cpu_percent")
    private Double cpuPercent;

    @Column(name = "memory_mb")
    private Integer memoryMb;

    @Column(name = "reachable_olts_count", nullable = false)
    @Builder.Default
    private Integer reachableOltsCount = 0;

    @Column(name = "tunnel_latency_ms")
    private Integer tunnelLatencyMs;

    @Column(name = "last_heartbeat_at")
    private LocalDateTime lastHeartbeatAt;

    @Column(name = "notes", columnDefinition = "TEXT")
    private String notes;

    @Version
    @Column(name = "version", nullable = false)
    @Builder.Default
    private Long version = 0L;

    @Column(name = "created_by", length = 120)
    private String createdBy;

    @Column(name = "updated_by", length = 120)
    private String updatedBy;

    @CreationTimestamp
    @Column(name = "created_at", nullable = false, updatable = false)
    private LocalDateTime createdAt;

    @UpdateTimestamp
    @Column(name = "updated_at", nullable = false)
    private LocalDateTime updatedAt;
}
