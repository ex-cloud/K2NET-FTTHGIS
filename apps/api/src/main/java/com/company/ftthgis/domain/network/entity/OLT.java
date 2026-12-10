package com.company.ftthgis.domain.network.entity;

import jakarta.persistence.*;
import lombok.*;
import lombok.experimental.SuperBuilder;
import org.hibernate.envers.Audited;

@Entity
@Table(name = "olt")
@PrimaryKeyJoinColumn(name = "id")
@DiscriminatorValue("OLT")
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@SuperBuilder
@Audited
public class OLT extends NetworkNode {
    private String name;

    @Column(name = "ip_address")
    private String ipAddress;

    @Column(name = "snmp_community")
    private String snmpCommunity;

    @Column(name = "vendor", length = 50)
    @Builder.Default
    private String vendor = "HUAWEI";

    @Column(name = "snmp_port")
    @Builder.Default
    private Integer snmpPort = 161;

    @Column(name = "snmp_write_community_enc", columnDefinition = "TEXT")
    private String snmpWriteCommunityEnc;

    @Column(name = "ssh_username", length = 100)
    private String sshUsername;

    @Column(name = "ssh_password_enc", columnDefinition = "TEXT")
    private String sshPasswordEnc;

    @ManyToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "pop_id")
    private NetworkPop pop;
}
