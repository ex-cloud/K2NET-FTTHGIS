package com.company.ftthgis.domain.network.entity;

import com.company.ftthgis.domain.common.BaseEntity;
import jakarta.persistence.*;
import lombok.*;
import lombok.experimental.SuperBuilder;
import org.hibernate.envers.Audited;

import java.util.UUID;

@Entity
@Table(name = "olt_pon_ports")
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@SuperBuilder
@Audited
public class OltPonPort extends BaseEntity {

    @Id
    @GeneratedValue(strategy = GenerationType.UUID)
    private UUID id;

    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "olt_id", nullable = false)
    private OLT olt;

    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "card_id", nullable = false)
    private OltCard card;

    @Column(name = "port_index", nullable = false, length = 32)
    private String portIndex;

    @Column(name = "port_number", nullable = false)
    private Integer portNumber;

    @Column(name = "max_ont_capacity", nullable = false)
    @Builder.Default
    private Integer maxOntCapacity = 64;

    @Column(name = "active_ont_count", nullable = false)
    @Builder.Default
    private Integer activeOntCount = 0;

    @Column(name = "tx_power_dbm")
    private Double txPowerDbm;

    @Column(name = "vlan_tag")
    private Integer vlanTag;

    @Column(length = 255)
    private String description;

    @Column(nullable = false, length = 32)
    @Builder.Default
    private String status = "ACTIVE";
}
