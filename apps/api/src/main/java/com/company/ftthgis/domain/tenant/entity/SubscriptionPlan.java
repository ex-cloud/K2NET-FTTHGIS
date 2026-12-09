package com.company.ftthgis.domain.tenant.entity;

import jakarta.persistence.*;
import lombok.*;
import org.hibernate.envers.Audited;
import org.hibernate.annotations.Cache;
import org.hibernate.annotations.CacheConcurrencyStrategy;

import java.math.BigDecimal;
import java.util.UUID;

@Entity
@Table(name = "subscription_plans")
@Cacheable
@Cache(usage = CacheConcurrencyStrategy.READ_WRITE)
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
@Audited
public class SubscriptionPlan {

    @Id
    @GeneratedValue(strategy = GenerationType.UUID)
    private UUID id;

    @Column(nullable = false, unique = true)
    private String name; // e.g., "FREE", "BASIC", "ENTERPRISE"

    @Column(columnDefinition = "TEXT")
    private String description;

    @Column(nullable = false)
    private BigDecimal price;

    @Column(name = "max_projects")
    private Integer maxProjects;

    @Builder.Default
    @Column(name = "max_archived_projects")
    private Integer maxArchivedProjects = 1;

    @Column(name = "max_odcs")
    private Integer maxOdcs;

    @Column(name = "max_odps")
    private Integer maxOdps;

    @Column(name = "max_customers")
    private Integer maxCustomers;

    @Column(name = "max_olts")
    private Integer maxOlts;

    @Column(name = "max_members")
    private Integer maxMembers;

    @Column(name = "max_pops")
    private Integer maxPops;

    @Column(name = "max_radius_nas")
    private Integer maxRadiusNas;

    @Column(name = "max_storage_gb")
    private Integer maxStorageGb;

    @Column(name = "api_rate_limit_rpm")
    private Integer apiRateLimitRpm;

    @Builder.Default
    @Column(name = "has_sso")
    private boolean hasSso = false;

    @Builder.Default
    @Column(name = "has_api_access")
    private boolean hasApiAccess = false;
}
