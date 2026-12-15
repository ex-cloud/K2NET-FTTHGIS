package com.company.ftthgis.domain.ipam.entity;

import com.company.ftthgis.domain.common.BaseEntity;
import com.company.ftthgis.domain.network.entity.NetworkPop;
import jakarta.persistence.*;
import lombok.*;
import lombok.experimental.SuperBuilder;
import org.hibernate.annotations.SQLDelete;
import org.hibernate.annotations.SQLRestriction;
import org.hibernate.envers.Audited;
import org.hibernate.envers.NotAudited;

import java.time.LocalDateTime;
import java.util.UUID;

@Entity
@Table(name = "ipam_ip_pools")
@SQLDelete(sql = "UPDATE ipam_ip_pools SET deleted_at = NOW() WHERE id = ?")
@SQLRestriction("deleted_at IS NULL")
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@SuperBuilder
@Audited
public class IpamIpPool extends BaseEntity {

    @Id
    @GeneratedValue(strategy = GenerationType.UUID)
    private UUID id;

    @ManyToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "pop_id")
    private NetworkPop pop;

    @Column(nullable = false, length = 128)
    private String name;

    @Column(nullable = false, length = 64)
    private String cidr;

    @Column(name = "gateway_ip", length = 64)
    private String gatewayIp;

    @Column(name = "pool_type", nullable = false, length = 32)
    @Builder.Default
    private String poolType = "PPPOE_DYNAMIC";

    @Column(name = "vlan_id")
    private Integer vlanId;

    @Column(name = "dns_primary", length = 64)
    private String dnsPrimary;

    @Column(name = "dns_secondary", length = 64)
    private String dnsSecondary;

    @Column(name = "total_usable_ips", nullable = false)
    @Builder.Default
    private Long totalUsableIps = 0L;

    @Column(name = "is_active", nullable = false)
    @Builder.Default
    private Boolean isActive = true;

    @Column(columnDefinition = "TEXT")
    private String notes;

    @NotAudited
    @Column(name = "deleted_at")
    private LocalDateTime deletedAt;

    @NotAudited
    @Column(name = "deleted_by")
    private String deletedBy;
}
