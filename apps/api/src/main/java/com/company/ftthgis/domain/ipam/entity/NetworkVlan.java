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
@Table(name = "network_vlans")
@SQLDelete(sql = "UPDATE network_vlans SET deleted_at = NOW() WHERE id = ?")
@SQLRestriction("deleted_at IS NULL")
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@SuperBuilder
@Audited
public class NetworkVlan extends BaseEntity {

    @Id
    @GeneratedValue(strategy = GenerationType.UUID)
    private UUID id;

    @ManyToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "pop_id")
    private NetworkPop pop;

    @Column(name = "vlan_id", nullable = false)
    private Integer vlanId;

    @Column(nullable = false, length = 128)
    private String name;

    @Column(nullable = false, length = 32)
    @Builder.Default
    private String purpose = "PPPOE";

    @Column(name = "subnet_cidr", length = 64)
    private String subnetCidr;

    @Column(name = "is_active", nullable = false)
    @Builder.Default
    private Boolean isActive = true;

    @Column(columnDefinition = "TEXT")
    private String description;

    @NotAudited
    @Column(name = "deleted_at")
    private LocalDateTime deletedAt;

    @NotAudited
    @Column(name = "deleted_by")
    private String deletedBy;
}
