package com.company.ftthgis.domain.network.entity;

import com.company.ftthgis.domain.common.BaseEntity;
import jakarta.persistence.*;
import lombok.*;
import lombok.experimental.SuperBuilder;
import org.hibernate.envers.Audited;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.UUID;

@Entity
@Table(name = "utility_pole_permits")
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@SuperBuilder
@Audited
public class UtilityPolePermit extends BaseEntity {

    @Id
    @GeneratedValue(strategy = GenerationType.UUID)
    private UUID id;

    @ManyToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "pole_id")
    private NetworkPole pole;

    @Column(name = "permit_number", nullable = false, length = 100)
    private String permitNumber;

    @Column(name = "utility_provider", nullable = false, length = 64)
    @Builder.Default
    private String utilityProvider = "PLN";

    @Column(name = "pole_count", nullable = false)
    @Builder.Default
    private Integer poleCount = 1;

    @Column(name = "monthly_fee", nullable = false, precision = 15, scale = 2)
    @Builder.Default
    private BigDecimal monthlyFee = BigDecimal.ZERO;

    @Column(name = "issued_date")
    private LocalDate issuedDate;

    @Column(name = "expiry_date", nullable = false)
    private LocalDate expiryDate;

    @Column(nullable = false, length = 32)
    @Builder.Default
    private String status = "ACTIVE";

    @Column(name = "document_url", columnDefinition = "TEXT")
    private String documentUrl;

    @Column(columnDefinition = "TEXT")
    private String notes;
}
