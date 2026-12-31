package com.company.ftthgis.domain.selfcare.dto;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.UUID;

public final class SelfCareDtos {

    private SelfCareDtos() {}

    public record SelfCareConfigDto(
            UUID id,
            String organizationSlug,
            String portalBaseUrl,
            String waWebhookUrl,
            boolean portalEnabled,
            boolean waBotEnabled,
            boolean allowSelfTicket,
            boolean allowOutageRadar,
            boolean allowOnlinePayment,
            int maxOpenTicketsPerCustomer,
            int sessionTtlHours,
            int magicLinkTtlHours,
            String welcomeMessage,
            String supportHotline,
            String customPortalBanner,
            List<String> waBotCommands,
            boolean waCloudConfigured,
            String waPhoneNumberId,
            boolean onlinePaymentConfigured,
            String paymentProvider,
            boolean hasSelfCareFeature,
            boolean suppressTicketsDuringActiveOutage,
            int sessionRetentionDays,
            int botLogRetentionDays,
            int resolvedTicketArchiveDays,
            boolean autoArchiveResolvedTickets,
            LocalDateTime updatedAt
    ) {}

    public record UpdateSelfCareConfigRequest(
            Boolean portalEnabled,
            Boolean waBotEnabled,
            Boolean allowSelfTicket,
            Boolean allowOutageRadar,
            Boolean allowOnlinePayment,
            Integer maxOpenTicketsPerCustomer,
            Integer sessionTtlHours,
            Integer magicLinkTtlHours,
            String welcomeMessage,
            String supportHotline,
            String customPortalBanner,
            Boolean suppressTicketsDuringActiveOutage,
            Integer sessionRetentionDays,
            Integer botLogRetentionDays,
            Integer resolvedTicketArchiveDays,
            Boolean autoArchiveResolvedTickets
    ) {}

    public record SelfCareSummaryDto(
            long activeSessionsCount,
            long botInteractions24h,
            long botInteractions7d,
            long openSubscriberTickets,
            long totalCustomersWithPhone,
            boolean portalEnabled,
            boolean waBotEnabled,
            boolean waCloudConfigured,
            boolean onlinePaymentConfigured,
            boolean hasSelfCareFeature,
            String portalBaseUrl,
            String organizationSlug
    ) {}

    public record CustomerOptionDto(
            UUID id,
            String code,
            String name,
            String phone,
            String status,
            UUID projectId,
            String projectName
    ) {}

    public record PortalSessionDto(
            UUID id,
            UUID customerId,
            String customerCode,
            String customerName,
            String maskedPhone,
            UUID projectId,
            String projectName,
            String odpCode,
            String tokenPrefix,
            String authMethod,
            String issuedBy,
            String clientIp,
            String status,
            LocalDateTime expiresAt,
            LocalDateTime revokedAt,
            LocalDateTime lastSeenAt,
            LocalDateTime createdAt
    ) {}

    public record IssueMagicLinkRequest(
            UUID customerId,
            Integer ttlHours,
            Boolean sendViaWhatsApp
    ) {}

    public record IssuedMagicLinkResponse(
            PortalSessionDto session,
            String rawToken,
            String portalMagicUrl,
            boolean whatsAppSent
    ) {}

    public record WaBotLogDto(
            UUID id,
            UUID customerId,
            String customerCode,
            String customerName,
            UUID projectId,
            String projectName,
            String odpCode,
            String waMessageId,
            String channel,
            String senderPhoneMasked,
            String commandKey,
            String inboundPreview,
            String replyPreview,
            UUID linkedTaskId,
            UUID linkedTaskProjectId,
            int processingMs,
            String status,
            String errorMessage,
            LocalDateTime createdAt
    ) {}

    public record SimulateWaBotRequest(
            String phone,
            String message
    ) {}

    public record WaBotInboundRequest(
            String phoneNumberId,
            String tenantSlug,
            String waMessageId,
            String senderPhone,
            String contactName,
            String message
    ) {}

    public record WaBotInboundResponse(
            boolean handled,
            boolean duplicate,
            String tenantSlug,
            String commandKey,
            String replyText,
            String phoneNumberId,
            String accessToken,
            UUID linkedTaskId,
            String status
    ) {}

    // ── Public Customer Self-Care Portal DTOs ─────────────────────────────────

    public record PublicPortalInfoDto(
            String organizationSlug,
            String organizationName,
            String organizationLogoUrl,
            boolean enabled,
            boolean portalEnabled,
            boolean allowSelfTicket,
            boolean allowOutageRadar,
            boolean allowOnlinePayment,
            boolean waOtpAvailable,
            String welcomeMessage,
            String supportHotline,
            String customPortalBanner
    ) {}

    public record PublicOtpRequest(String phone) {}

    public record PublicOtpVerifyRequest(String phone, String otpCode) {}

    public record PublicOtpResponse(
            boolean accepted,
            String message,
            int expiresInSeconds
    ) {}

    public record PublicOtpAuthResponse(
            String sessionToken,
            LocalDateTime expiresAt,
            String maskedCustomerName,
            String maskedCustomerCode
    ) {}

    public record PublicActivationReportDto(
            UUID id,
            UUID taskId,
            UUID subscriptionId,
            String contractNumber,
            String signerName,
            String signerRelation,
            String signatureSha256,
            boolean pdfAvailable,
            OffsetDateTime signedAt
    ) {}

    public record PublicOutageItemDto(
            UUID id,
            String title,
            String severity,
            String status,
            String rootAssetCode,
            String rootAssetType,
            String description,
            LocalDateTime startedAt,
            int reportedCustomerCount
    ) {
        public PublicOutageItemDto(
                UUID id, String title, String severity, String status,
                String rootAssetCode, String rootAssetType, String description, LocalDateTime startedAt
        ) {
            this(id, title, severity, status, rootAssetCode, rootAssetType, description, startedAt, 0);
        }
    }

    public record PublicMaintenanceItemDto(
            UUID id,
            String title,
            String status,
            String targetAssetCode,
            String description,
            LocalDateTime scheduledStart,
            LocalDateTime scheduledEnd
    ) {}

    public record PublicSubscriberOverviewDto(
            String organizationSlug,
            String organizationName,
            String organizationLogoUrl,
            String supportHotline,
            String customPortalBanner,
            boolean allowSelfTicket,
            boolean allowOutageRadar,
            boolean allowOnlinePayment,
            String maskedCustomerName,
            String maskedCustomerCode,
            String maskedPhone,
            String odpCode,
            String subscriptionStatus,
            String planName,
            Integer downloadMbps,
            Integer uploadMbps,
            BigDecimal monthlyPrice,
            String currency,
            int unpaidInvoicesCount,
            BigDecimal totalOutstandingAmount,
            LocalDate nextDueDate,
            int openTicketsCount,
            int maxOpenTickets,
            boolean clusterOutageActive,
            List<PublicOutageItemDto> activeOutages,
            List<PublicMaintenanceItemDto> upcomingMaintenances
    ) {}

    public record PublicSubscriberInvoiceDto(
            UUID id,
            String invoiceNumber,
            String billingPeriod,
            String planName,
            BigDecimal totalAmount,
            BigDecimal paidAmount,
            BigDecimal remainingAmount,
            String currency,
            LocalDate issueDate,
            LocalDate dueDate,
            LocalDateTime paidAt,
            String status,
            String publicPayToken,
            String publicPayUrl,
            boolean onlinePaymentEnabled,
            String gatewayProvider,
            String gatewayCheckoutUrl
    ) {}

    public record PublicSubscriberTicketDto(
            UUID id,
            String ticketRef,
            String title,
            String description,
            String status,
            String priority,
            LocalDateTime createdAt,
            LocalDateTime resolvedAt,
            boolean suppressedByOutage,
            UUID linkedOutageId,
            String linkedOutageTitle,
            int reportedCustomerCount
    ) {
        public PublicSubscriberTicketDto(
                UUID id, String ticketRef, String title, String description,
                String status, String priority, LocalDateTime createdAt, LocalDateTime resolvedAt
        ) {
            this(id, ticketRef, title, description, status, priority, createdAt, resolvedAt, false, null, null, 0);
        }
    }

    public record CreatePublicTicketRequest(
            String title,
            String description,
            String priority
    ) {}
}
