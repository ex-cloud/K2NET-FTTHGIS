package com.company.ftthgis.domain.selfcare.entity;

import com.company.ftthgis.domain.tenant.entity.OrganizationAwareEntity;
import jakarta.persistence.*;
import lombok.*;
import lombok.experimental.SuperBuilder;
import org.hibernate.annotations.JdbcTypeCode;
import org.hibernate.envers.Audited;
import org.hibernate.type.SqlTypes;

import java.util.UUID;

@Entity
@Table(name = "tenant_self_care_configs")
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@SuperBuilder
@Audited
public class TenantSelfCareConfig extends OrganizationAwareEntity {

    @Id
    @GeneratedValue(strategy = GenerationType.UUID)
    private UUID id;

    @Column(name = "portal_enabled", nullable = false)
    @Builder.Default
    private Boolean portalEnabled = Boolean.TRUE;

    @Column(name = "wa_bot_enabled", nullable = false)
    @Builder.Default
    private Boolean waBotEnabled = Boolean.TRUE;

    @Column(name = "allow_self_ticket", nullable = false)
    @Builder.Default
    private Boolean allowSelfTicket = Boolean.TRUE;

    @Column(name = "allow_outage_radar", nullable = false)
    @Builder.Default
    private Boolean allowOutageRadar = Boolean.TRUE;

    @Column(name = "allow_online_payment", nullable = false)
    @Builder.Default
    private Boolean allowOnlinePayment = Boolean.TRUE;

    @Column(name = "max_open_tickets_per_customer", nullable = false)
    @Builder.Default
    private Integer maxOpenTicketsPerCustomer = 3;

    @Column(name = "session_ttl_hours", nullable = false)
    @Builder.Default
    private Integer sessionTtlHours = 24;

    @Column(name = "magic_link_ttl_hours", nullable = false)
    @Builder.Default
    private Integer magicLinkTtlHours = 168;

    @Column(name = "welcome_message", columnDefinition = "TEXT")
    private String welcomeMessage;

    @Column(name = "support_hotline", length = 64)
    private String supportHotline;

    @Column(name = "custom_portal_banner", length = 280)
    private String customPortalBanner;

    @JdbcTypeCode(SqlTypes.JSON)
    @Column(name = "wa_bot_commands_json", columnDefinition = "jsonb", nullable = false)
    @Builder.Default
    private String waBotCommandsJson = "[\"MENU\",\"TAGIHAN\",\"BAYAR\",\"GANGGUAN\",\"TIKET\",\"STATUS\"]";

    @Column(name = "suppress_tickets_during_active_outage", nullable = false)
    @Builder.Default
    private Boolean suppressTicketsDuringActiveOutage = Boolean.TRUE;

    @Column(name = "session_retention_days", nullable = false)
    @Builder.Default
    private Integer sessionRetentionDays = 30;

    @Column(name = "bot_log_retention_days", nullable = false)
    @Builder.Default
    private Integer botLogRetentionDays = 30;

    @Column(name = "resolved_ticket_archive_days", nullable = false)
    @Builder.Default
    private Integer resolvedTicketArchiveDays = 90;

    @Column(name = "auto_archive_resolved_tickets", nullable = false)
    @Builder.Default
    private Boolean autoArchiveResolvedTickets = Boolean.FALSE;

    @Version
    @Column(name = "version", nullable = false)
    @Builder.Default
    private Long version = 0L;
}
