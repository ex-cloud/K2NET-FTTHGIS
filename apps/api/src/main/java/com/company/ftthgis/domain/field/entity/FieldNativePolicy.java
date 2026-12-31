package com.company.ftthgis.domain.field.entity;

import com.company.ftthgis.domain.tenant.entity.OrganizationAwareEntity;
import jakarta.persistence.*;
import lombok.*;
import lombok.experimental.SuperBuilder;
import org.hibernate.envers.Audited;

import java.util.UUID;

@Entity
@Table(name = "field_native_policies")
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@SuperBuilder
@Audited
public class FieldNativePolicy extends OrganizationAwareEntity {

    @Id
    @GeneratedValue(strategy = GenerationType.UUID)
    private UUID id;

    @Builder.Default
    @Column(name = "min_android_version", nullable = false, length = 24)
    private String minAndroidVersion = "1.0.0";

    @Builder.Default
    @Column(name = "min_ios_version", nullable = false, length = 24)
    private String minIosVersion = "1.0.0";

    @Builder.Default
    @Column(name = "min_android_sdk", nullable = false)
    private Integer minAndroidSdk = 28;

    @Builder.Default
    @Column(name = "min_ios_major", nullable = false)
    private Integer minIosMajor = 15;

    @Builder.Default
    @Column(name = "root_jailbreak_policy", nullable = false, length = 24)
    private String rootJailbreakPolicy = "WARN_AND_AUDIT";

    @Builder.Default
    @Column(name = "mock_gps_policy", nullable = false, length = 24)
    private String mockGpsPolicy = "BLOCK";

    @Builder.Default
    @Column(name = "require_screen_lock", nullable = false)
    private Boolean requireScreenLock = true;

    @Builder.Default
    @Column(name = "require_biometric_unlock", nullable = false)
    private Boolean requireBiometricUnlock = true;

    @Builder.Default
    @Column(name = "min_free_storage_mb", nullable = false)
    private Integer minFreeStorageMb = 250;

    @Builder.Default
    @Column(name = "gps_ping_interval_seconds", nullable = false)
    private Integer gpsPingIntervalSeconds = 60;

    @Builder.Default
    @Column(name = "gps_low_battery_interval_seconds", nullable = false)
    private Integer gpsLowBatteryIntervalSeconds = 180;

    @Builder.Default
    @Column(name = "live_location_ttl_hours", nullable = false)
    private Integer liveLocationTtlHours = 24;

    @Version
    @Builder.Default
    @Column(name = "version", nullable = false)
    private Long version = 0L;
}
