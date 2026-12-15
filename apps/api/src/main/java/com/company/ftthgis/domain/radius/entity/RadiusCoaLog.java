package com.company.ftthgis.domain.radius.entity;

import com.company.ftthgis.domain.tenant.entity.Organization;
import com.company.ftthgis.domain.tenant.entity.Project;
import jakarta.persistence.*;
import lombok.*;

import java.time.LocalDateTime;
import java.util.UUID;

@Entity
@Table(name = "radius_coa_logs")
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class RadiusCoaLog {

    @Id
    @GeneratedValue(strategy = GenerationType.UUID)
    private UUID id;

    @ManyToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "organization_id", nullable = false)
    private Organization organization;

    @ManyToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "project_id")
    private Project project;

    @Column(name = "nas_device_id")
    private UUID nasDeviceId;

    @Column(name = "subscription_id")
    private UUID subscriptionId;

    @Column(nullable = false, length = 128)
    private String username;

    @Column(name = "action_type", nullable = false, length = 32)
    private String actionType;

    @Column(name = "target_ip", length = 64)
    private String targetIp;

    @Column(name = "coa_port")
    private Integer coaPort;

    @Column(nullable = false, length = 32)
    private String status;

    @Column(name = "response_message", columnDefinition = "TEXT")
    private String responseMessage;

    @Column(name = "latency_ms")
    private Integer latencyMs;

    @Column(name = "triggered_by", length = 150)
    private String triggeredBy;

    @Column(name = "created_at")
    @Builder.Default
    private LocalDateTime createdAt = LocalDateTime.now();
}
