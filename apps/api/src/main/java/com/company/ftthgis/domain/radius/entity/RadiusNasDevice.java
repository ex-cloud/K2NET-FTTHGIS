package com.company.ftthgis.domain.radius.entity;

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
@Table(name = "radius_nas_devices")
@SQLDelete(sql = "UPDATE radius_nas_devices SET deleted_at = NOW() WHERE id = ?")
@SQLRestriction("deleted_at IS NULL")
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@SuperBuilder
@Audited
public class RadiusNasDevice extends BaseEntity {

    @Id
    @GeneratedValue(strategy = GenerationType.UUID)
    private UUID id;

    @ManyToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "pop_id")
    private NetworkPop pop;

    @Column(nullable = false, length = 128)
    private String name;

    @Column(name = "nas_identifier", length = 128)
    private String nasIdentifier;

    @Column(nullable = false, length = 32)
    @Builder.Default
    private String vendor = "MIKROTIK";

    @Column(name = "nas_ip", length = 64)
    private String nasIp;

    @Column(name = "wireguard_ip", nullable = false, length = 64)
    private String wireguardIp;

    @Column(name = "wireguard_public_key", length = 128)
    private String wireguardPublicKey;

    @Column(name = "wireguard_private_key_enc", columnDefinition = "TEXT")
    private String wireguardPrivateKeyEnc;

    @Column(name = "wireguard_server_pubkey", length = 128)
    private String wireguardServerPubkey;

    @Column(name = "wireguard_endpoint", length = 160)
    private String wireguardEndpoint;

    @Column(name = "shared_secret_enc", nullable = false, columnDefinition = "TEXT")
    private String sharedSecretEnc;

    @Column(name = "coa_port", nullable = false)
    @Builder.Default
    private Integer coaPort = 3799;

    @Column(name = "auth_port", nullable = false)
    @Builder.Default
    private Integer authPort = 1812;

    @Column(name = "acct_port", nullable = false)
    @Builder.Default
    private Integer acctPort = 1813;

    @Column(name = "is_active", nullable = false)
    @Builder.Default
    private Boolean isActive = true;

    @Column(name = "last_seen_at")
    private LocalDateTime lastSeenAt;

    @Column(columnDefinition = "TEXT")
    private String description;

    @NotAudited
    @Column(name = "deleted_at")
    private LocalDateTime deletedAt;

    @NotAudited
    @Column(name = "deleted_by")
    private String deletedBy;
}
