package com.company.ftthgis.domain.wholesale.entity;

import jakarta.persistence.*;
import lombok.*;
import org.hibernate.envers.Audited;

import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.UUID;

@Entity
@Table(name = "wholesale_fiber_lease_cores")
@Audited
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class WholesaleFiberLeaseCore {

    @Id
    @GeneratedValue(strategy = GenerationType.UUID)
    private UUID id;

    @Column(name = "organization_id", nullable = false)
    private UUID organizationId;

    @Column(name = "lease_id", nullable = false)
    private UUID leaseId;

    @Column(name = "cable_id", nullable = false)
    private UUID cableId;

    @Column(name = "fiber_core_id", nullable = false)
    private UUID fiberCoreId;

    @Column(name = "core_number", nullable = false)
    private Integer coreNumber;

    @Column(name = "allocated_at", nullable = false)
    private OffsetDateTime allocatedAt;

    @Column(name = "allocated_by", length = 255)
    private String allocatedBy;

    @Column(name = "released_at")
    private OffsetDateTime releasedAt;

    @Column(name = "release_reason", length = 255)
    private String releaseReason;

    @PrePersist
    protected void onCreate() {
        if (allocatedAt == null) {
            allocatedAt = OffsetDateTime.now(ZoneOffset.UTC);
        }
    }
}
