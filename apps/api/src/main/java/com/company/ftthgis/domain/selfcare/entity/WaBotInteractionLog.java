package com.company.ftthgis.domain.selfcare.entity;

import com.company.ftthgis.domain.network.entity.Customer;
import com.company.ftthgis.domain.tenant.entity.OrganizationAwareEntity;
import jakarta.persistence.*;
import lombok.*;
import lombok.experimental.SuperBuilder;
import org.hibernate.envers.Audited;

import java.util.UUID;

@Entity
@Table(name = "wa_bot_interaction_logs")
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@SuperBuilder
@Audited
public class WaBotInteractionLog extends OrganizationAwareEntity {

    @Id
    @GeneratedValue(strategy = GenerationType.UUID)
    private UUID id;

    @ManyToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "customer_id")
    private Customer customer;

    @Column(name = "wa_message_id", length = 160)
    private String waMessageId;

    @Column(name = "direction", nullable = false, length = 16)
    @Builder.Default
    private String direction = "INBOUND";

    @Column(name = "channel", nullable = false, length = 24)
    @Builder.Default
    private String channel = "WHATSAPP"; // WHATSAPP | SIMULATOR

    @Column(name = "sender_phone_masked", nullable = false, length = 64)
    private String senderPhoneMasked;

    @Column(name = "command_key", nullable = false, length = 32)
    private String commandKey;

    @Column(name = "inbound_preview", length = 500)
    private String inboundPreview;

    @Column(name = "reply_preview", columnDefinition = "TEXT")
    private String replyPreview;

    @Column(name = "linked_task_id")
    private UUID linkedTaskId;

    @Column(name = "processing_ms", nullable = false)
    @Builder.Default
    private Integer processingMs = 0;

    @Column(name = "status", nullable = false, length = 32)
    @Builder.Default
    private String status = "REPLIED"; // REPLIED | UNMATCHED_CUSTOMER | BLOCKED | FAILED

    @Column(name = "error_message", columnDefinition = "TEXT")
    private String errorMessage;
}
