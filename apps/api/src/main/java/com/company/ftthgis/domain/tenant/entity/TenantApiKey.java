package com.company.ftthgis.domain.tenant.entity;

import jakarta.persistence.*;
import lombok.*;
import lombok.experimental.SuperBuilder;
import org.hibernate.annotations.Cache;
import org.hibernate.annotations.CacheConcurrencyStrategy;
import org.hibernate.envers.Audited;

import java.time.LocalDateTime;
import java.util.UUID;

@Entity
@Table(name = "tenant_api_keys")
@Cacheable
@Cache(usage = CacheConcurrencyStrategy.READ_WRITE)
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@SuperBuilder
@EqualsAndHashCode(callSuper = true)
@Audited
public class TenantApiKey extends OrganizationAwareEntity {

    @Id
    @GeneratedValue(strategy = GenerationType.UUID)
    private UUID id;

    @Column(nullable = false, length = 100)
    private String name;

    @Column(name = "key_prefix", nullable = false, length = 32)
    private String keyPrefix;

    @Column(name = "key_hash", nullable = false, unique = true, length = 64)
    private String keyHash;

    @Column(name = "token_type", nullable = false, length = 24)
    @Builder.Default
    private String tokenType = "SERVICE_ACCOUNT";

    @Column(name = "owner_user_id")
    private UUID ownerUserId;

    @Column(name = "token_last4", length = 8)
    private String tokenLast4;

    @Column(name = "allowed_cidrs", columnDefinition = "TEXT")
    private String allowedCidrs;

    @Column(name = "scopes", nullable = false, length = 500)
    @Builder.Default
    private String scopes = "network:read,telemetry:read";

    @Column(name = "is_active", nullable = false)
    @Builder.Default
    private boolean isActive = true;

    @Column(name = "last_used_at")
    private LocalDateTime lastUsedAt;

    @Column(name = "last_used_ip", length = 45)
    private String lastUsedIp;

    @Column(name = "expires_at")
    private LocalDateTime expiresAt;

    @Column(name = "revoked_at")
    private LocalDateTime revokedAt;

    @Column(name = "revoked_by", length = 255)
    private String revokedBy;

    @Column(name = "revoke_reason", length = 255)
    private String revokeReason;

    @Column(name = "expiry_reminder_stage", length = 16)
    private String expiryReminderStage;
}
