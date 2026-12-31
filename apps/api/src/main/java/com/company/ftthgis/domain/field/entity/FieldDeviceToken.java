package com.company.ftthgis.domain.field.entity;

import com.company.ftthgis.domain.tenant.entity.OrganizationAwareEntity;
import jakarta.persistence.*;
import lombok.*;
import lombok.experimental.SuperBuilder;
import org.hibernate.envers.Audited;

import java.time.OffsetDateTime;
import java.util.UUID;

@Entity
@Table(
        name = "field_device_tokens",
        uniqueConstraints = {
                @UniqueConstraint(name = "uq_field_device_org_user_fp", columnNames = {"organization_id", "user_id", "device_fingerprint"})
        }
)
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@SuperBuilder
@Audited
public class FieldDeviceToken extends OrganizationAwareEntity {

    @Id
    @GeneratedValue(strategy = GenerationType.UUID)
    private UUID id;

    @Column(name = "user_id", nullable = false)
    private UUID userId;

    @Column(name = "actor_label", length = 160)
    private String actorLabel;

    @Column(name = "platform", nullable = false, length = 16)
    private String platform;

    @Column(name = "device_fingerprint", nullable = false, length = 128)
    private String deviceFingerprint;

    @Column(name = "device_name", nullable = false, length = 160)
    private String deviceName;

    @Column(name = "os_version", length = 64)
    private String osVersion;

    @Column(name = "app_version", length = 32)
    private String appVersion;

    @Column(name = "push_token", length = 512)
    private String pushToken;

    @Builder.Default
    @Column(name = "posture_status", nullable = false, length = 24)
    private String postureStatus = "TRUSTED";

    @Column(name = "posture_flags_json", columnDefinition = "TEXT")
    private String postureFlagsJson;

    @Builder.Default
    @Column(name = "attestation_provider", nullable = false, length = 32)
    private String attestationProvider = "NONE";

    @Column(name = "last_seen_at", nullable = false)
    private OffsetDateTime lastSeenAt;

    @Column(name = "revoked_at")
    private OffsetDateTime revokedAt;

    @Column(name = "revoked_by", length = 160)
    private String revokedBy;

    @Column(name = "revoke_reason", length = 255)
    private String revokeReason;

    @Version
    @Builder.Default
    @Column(name = "version", nullable = false)
    private Long version = 0L;
}
