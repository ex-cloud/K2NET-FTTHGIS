package com.company.ftthgis.domain.upstream.entity;

import com.company.ftthgis.domain.network.entity.NetworkPop;
import com.company.ftthgis.domain.tenant.entity.Organization;
import jakarta.persistence.*;
import lombok.*;
import org.hibernate.envers.Audited;
import org.hibernate.envers.RelationTargetAuditMode;
import org.springframework.data.annotation.CreatedBy;
import org.springframework.data.annotation.CreatedDate;
import org.springframework.data.annotation.LastModifiedBy;
import org.springframework.data.annotation.LastModifiedDate;
import org.springframework.data.jpa.domain.support.AuditingEntityListener;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.UUID;

@Entity
@Table(name = "upstream_bgp_peers")
@Audited
@EntityListeners(AuditingEntityListener.class)
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class UpstreamBgpPeer {

    @Id
    @GeneratedValue(strategy = GenerationType.UUID)
    private UUID id;

    @ManyToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "organization_id", nullable = false)
    @Audited(targetAuditMode = RelationTargetAuditMode.NOT_AUDITED)
    private Organization organization;

    @ManyToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "pop_id")
    @Audited(targetAuditMode = RelationTargetAuditMode.NOT_AUDITED)
    private NetworkPop pop;

    @Column(name = "provider_name", nullable = false, length = 160)
    private String providerName;

    @Column(name = "peer_type", nullable = false, length = 24)
    @Builder.Default
    private String peerType = "IP_TRANSIT";

    @Column(name = "local_asn", nullable = false)
    private Integer localAsn;

    @Column(name = "remote_asn", nullable = false)
    private Integer remoteAsn;

    @Column(name = "peer_ip", nullable = false, length = 64)
    private String peerIp;

    @Column(name = "router_ip", length = 64)
    private String routerIp;

    @Column(name = "snmp_port", nullable = false)
    @Builder.Default
    private Integer snmpPort = 161;

    @Column(name = "snmp_community_enc", columnDefinition = "TEXT")
    private String snmpCommunityEnc;

    @Column(name = "interface_index")
    private Integer interfaceIndex;

    @Column(name = "committed_capacity_mbps", nullable = false)
    @Builder.Default
    private Integer committedCapacityMbps = 1000;

    @Column(name = "burst_capacity_mbps")
    private Integer burstCapacityMbps;

    @Column(name = "monthly_cost_idr", nullable = false, precision = 15, scale = 2)
    @Builder.Default
    private BigDecimal monthlyCostIdr = BigDecimal.ZERO;

    @Column(name = "sla_target_percent", nullable = false, precision = 5, scale = 2)
    @Builder.Default
    private BigDecimal slaTargetPercent = new BigDecimal("99.90");

    @Column(name = "bgp_state", nullable = false, length = 24)
    @Builder.Default
    private String bgpState = "UNPOLLED";

    @Column(name = "rx_mbps", nullable = false, precision = 10, scale = 2)
    @Builder.Default
    private BigDecimal rxMbps = BigDecimal.ZERO;

    @Column(name = "tx_mbps", nullable = false, precision = 10, scale = 2)
    @Builder.Default
    private BigDecimal txMbps = BigDecimal.ZERO;

    @Column(name = "latency_ms", precision = 8, scale = 2)
    private BigDecimal latencyMs;

    @Column(name = "packet_loss_pct", precision = 5, scale = 2)
    private BigDecimal packetLossPct;

    @Column(name = "prefixes_received")
    private Integer prefixesReceived;

    @Column(name = "last_error_message", columnDefinition = "TEXT")
    private String lastErrorMessage;

    @Column(name = "last_polled_at")
    private LocalDateTime lastPolledAt;

    @Column(name = "contract_end_date")
    private LocalDate contractEndDate;

    @Column(name = "notes", columnDefinition = "TEXT")
    private String notes;

    @CreatedDate
    @Column(name = "created_at", nullable = false, updatable = false)
    private LocalDateTime createdAt;

    @LastModifiedDate
    @Column(name = "updated_at", nullable = false)
    private LocalDateTime updatedAt;

    @CreatedBy
    @Column(name = "created_by")
    private String createdBy;

    @LastModifiedBy
    @Column(name = "updated_by")
    private String updatedBy;
}
