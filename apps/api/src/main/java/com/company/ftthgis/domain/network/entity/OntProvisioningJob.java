package com.company.ftthgis.domain.network.entity;

import com.company.ftthgis.domain.bss.entity.SubscriberSubscription;
import com.company.ftthgis.domain.common.BaseEntity;
import jakarta.persistence.*;
import lombok.*;
import lombok.experimental.SuperBuilder;
import org.hibernate.envers.Audited;

import java.math.BigDecimal;
import java.util.UUID;

@Entity
@Table(name = "ont_provisioning_jobs")
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@SuperBuilder
@Audited
public class OntProvisioningJob extends BaseEntity {

    @Id
    @GeneratedValue(strategy = GenerationType.UUID)
    private UUID id;

    @ManyToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "olt_id", nullable = false)
    private OLT olt;

    @ManyToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "pon_port_id")
    private OltPonPort ponPort;

    @ManyToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "subscription_id")
    private SubscriberSubscription subscription;

    @ManyToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "customer_id")
    private Customer customer;

    @Column(name = "ont_serial", nullable = false, length = 64)
    private String ontSerial;

    @Column(name = "pon_port_label", length = 32)
    private String ponPortLabel;

    @Column(name = "ont_index")
    private Integer ontIndex;

    @Column(name = "vlan_id")
    private Integer vlanId;

    @Column(name = "line_profile", length = 128)
    private String lineProfile;

    @Column(name = "service_profile", length = 128)
    private String serviceProfile;

    @Column(name = "action_type", nullable = false, length = 32)
    @Builder.Default
    private String actionType = "PROVISION";

    @Column(nullable = false, length = 32)
    @Builder.Default
    private String status = "DRY_RUN_GENERATED";

    @Column(name = "rx_power_dbm", precision = 6, scale = 2)
    private BigDecimal rxPowerDbm;

    @Column(name = "tx_power_dbm", precision = 6, scale = 2)
    private BigDecimal txPowerDbm;

    @Column(name = "distance_meters")
    private Integer distanceMeters;

    @Column(name = "cli_script", columnDefinition = "TEXT")
    private String cliScript;

    @Column(name = "gateway_response", columnDefinition = "TEXT")
    private String gatewayResponse;

    @Column(name = "executed_by", length = 150)
    private String executedBy;
}
