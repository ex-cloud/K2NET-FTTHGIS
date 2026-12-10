package com.company.ftthgis.domain.network.entity;

import com.company.ftthgis.domain.common.BaseEntity;
import jakarta.persistence.*;
import lombok.*;
import lombok.experimental.SuperBuilder;
import org.hibernate.envers.Audited;

import java.util.UUID;

@Entity
@Table(name = "olt_cards")
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@SuperBuilder
@Audited
public class OltCard extends BaseEntity {

    @Id
    @GeneratedValue(strategy = GenerationType.UUID)
    private UUID id;

    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "olt_id", nullable = false)
    private OLT olt;

    @Column(name = "slot_number", nullable = false)
    private Integer slotNumber;

    @Column(name = "card_model", length = 100)
    private String cardModel;

    @Column(name = "pon_technology", nullable = false, length = 32)
    @Builder.Default
    private String ponTechnology = "GPON";

    @Column(name = "port_count", nullable = false)
    @Builder.Default
    private Integer portCount = 16;

    @Column(nullable = false, length = 32)
    @Builder.Default
    private String status = "ACTIVE";
}
