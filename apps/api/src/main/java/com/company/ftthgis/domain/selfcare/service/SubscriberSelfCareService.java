package com.company.ftthgis.domain.selfcare.service;

import com.company.ftthgis.config.logging.AuditRequired;
import com.company.ftthgis.config.tenant.OrganizationContext;
import com.company.ftthgis.domain.bss.dto.PublicInvoicePayDto;
import com.company.ftthgis.domain.bss.entity.SubscriberInvoice;
import com.company.ftthgis.domain.bss.entity.SubscriberSubscription;
import com.company.ftthgis.domain.bss.entity.TenantPaymentConfig;
import com.company.ftthgis.domain.bss.repository.SubscriberInvoiceRepository;
import com.company.ftthgis.domain.bss.repository.SubscriberSubscriptionRepository;
import com.company.ftthgis.domain.bss.repository.TenantPaymentConfigRepository;
import com.company.ftthgis.domain.bss.service.SubscriberBillingService;
import com.company.ftthgis.domain.bss.service.TenantPaymentConfigService;
import com.company.ftthgis.domain.network.entity.Customer;
import com.company.ftthgis.domain.network.entity.ODC;
import com.company.ftthgis.domain.network.entity.ODP;
import com.company.ftthgis.domain.network.entity.OLT;
import com.company.ftthgis.domain.network.repository.CustomerRepository;
import com.company.ftthgis.domain.outage.entity.NetworkOutage;
import com.company.ftthgis.domain.outage.entity.PlannedMaintenance;
import com.company.ftthgis.domain.outage.repository.NetworkOutageRepository;
import com.company.ftthgis.domain.outage.repository.PlannedMaintenanceRepository;
import com.company.ftthgis.domain.selfcare.dto.SelfCareDtos.*;
import com.company.ftthgis.domain.selfcare.entity.SubscriberPortalSession;
import com.company.ftthgis.domain.selfcare.entity.TenantSelfCareConfig;
import com.company.ftthgis.domain.selfcare.entity.WaBotInteractionLog;
import com.company.ftthgis.domain.selfcare.repository.SubscriberPortalSessionRepository;
import com.company.ftthgis.domain.selfcare.repository.TenantSelfCareConfigRepository;
import com.company.ftthgis.domain.selfcare.repository.WaBotInteractionLogRepository;
import com.company.ftthgis.domain.task.entity.Task;
import com.company.ftthgis.domain.task.entity.TaskPriority;
import com.company.ftthgis.domain.task.entity.TaskScope;
import com.company.ftthgis.domain.task.entity.TaskStatus;
import com.company.ftthgis.domain.task.entity.TaskType;
import com.company.ftthgis.domain.task.repository.TaskRepository;
import com.company.ftthgis.domain.tenant.entity.Organization;
import com.company.ftthgis.domain.tenant.repository.OrganizationRepository;
import com.company.ftthgis.service.TenantPackageSubscriptionService;
import com.company.ftthgis.service.WhatsAppGatewayClient;
import jakarta.persistence.EntityNotFoundException;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import com.company.ftthgis.domain.field.entity.FieldCustomerSignoff;
import com.company.ftthgis.domain.field.repository.FieldCustomerSignoffRepository;
import com.company.ftthgis.domain.storage.dto.TenantFileManagerDtos.FileBinaryPayload;
import com.company.ftthgis.domain.storage.service.TenantFileManagerService;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.domain.Specification;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.http.HttpStatus;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.util.StringUtils;
import org.springframework.web.server.ResponseStatusException;

import java.math.BigDecimal;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.time.Duration;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.*;

/**
 * Wave 7 (V119 / ADR-0043): Customer Self-Care Portal & Interactive WhatsApp Bot Engine.
 * Zero-trust SHA-256 magic links, WA OTP, real Outage Radar, real NOC trouble tickets, and BYO PG checkout reuse.
 */
@Service
@RequiredArgsConstructor
@Transactional
@Slf4j
public class SubscriberSelfCareService {

    public static final String SELF_CARE_FEATURE_KEY = "feature.bss.subscriber_self_care";
    public static final String TOKEN_PREFIX = "k2_sub_";
    public static final List<String> DEFAULT_BOT_COMMANDS =
            List.of("MENU", "TAGIHAN", "BAYAR", "GANGGUAN", "TIKET", "STATUS");

    private static final SecureRandom SECURE_RANDOM = new SecureRandom();
    private static final int OTP_TTL_SECONDS = 300;
    private static final int OTP_RATE_LIMIT_MAX = 3;
    private static final int OTP_IP_RATE_LIMIT_MAX = 10;
    private static final int OTP_MAX_VERIFY_ATTEMPTS = 5;

    private final TenantSelfCareConfigRepository selfCareConfigRepository;
    private final SubscriberPortalSessionRepository sessionRepository;
    private final WaBotInteractionLogRepository botLogRepository;
    private final TenantPaymentConfigRepository paymentConfigRepository;
    private final TenantPaymentConfigService paymentConfigService;
    private final SubscriberBillingService billingService;
    private final SubscriberInvoiceRepository invoiceRepository;

    @Autowired(required = false)
    private FieldCustomerSignoffRepository fieldCustomerSignoffRepository;

    @Autowired(required = false)
    private TenantFileManagerService tenantFileManagerService;
    private final SubscriberSubscriptionRepository subscriptionRepository;
    private final CustomerRepository customerRepository;
    private final NetworkOutageRepository outageRepository;
    private final PlannedMaintenanceRepository maintenanceRepository;
    private final TaskRepository taskRepository;
    private final OrganizationRepository organizationRepository;
    private final TenantPackageSubscriptionService packageSubscriptionService;
    private final WhatsAppGatewayClient whatsAppGatewayClient;

    @Autowired(required = false)
    private StringRedisTemplate redisTemplate;

    @Autowired(required = false)
    private com.company.ftthgis.config.security.SpatialSecurityEvaluator spatialSecurityEvaluator;

    @Value("${app.tenant-base-domain:kdua.net}")
    private String tenantBaseDomain;

    // =========================================================================
    // 1. TENANT ADMIN HUB (/api/v1/bss/self-care/**)
    // =========================================================================

    @Transactional(readOnly = true)
    public SelfCareConfigDto getConfig() {
        Organization org = requireCurrentOrg();
        TenantSelfCareConfig cfg = resolveEffectiveConfig(org);
        TenantPaymentConfig payCfg = paymentConfigService.resolveEffectiveConfig(org);
        return toConfigDto(org, cfg, payCfg);
    }

    @AuditRequired(
            action = "SELF_CARE_CONFIG_UPDATED",
            resourceType = "TENANT_SELF_CARE_CONFIG",
            logGroup = "BSS",
            scope = "ORGANIZATION",
            category = "BILLING"
    )
    public SelfCareConfigDto updateConfig(UpdateSelfCareConfigRequest req) {
        Organization org = requireCurrentOrg();
        assertSelfCareUnlocked(org);
        if (req == null) {
            throw new IllegalArgumentException("Self-care configuration payload is required.");
        }

        TenantSelfCareConfig cfg = selfCareConfigRepository.findFirstByOrganizationId(org.getId())
                .orElseGet(() -> buildDefaultConfig(org));

        if (req.portalEnabled() != null) cfg.setPortalEnabled(req.portalEnabled());
        if (req.waBotEnabled() != null) cfg.setWaBotEnabled(req.waBotEnabled());
        if (req.allowSelfTicket() != null) cfg.setAllowSelfTicket(req.allowSelfTicket());
        if (req.allowOutageRadar() != null) cfg.setAllowOutageRadar(req.allowOutageRadar());
        if (req.allowOnlinePayment() != null) cfg.setAllowOnlinePayment(req.allowOnlinePayment());
        if (req.maxOpenTicketsPerCustomer() != null) {
            cfg.setMaxOpenTicketsPerCustomer(Math.max(1, Math.min(20, req.maxOpenTicketsPerCustomer())));
        }
        if (req.sessionTtlHours() != null) {
            cfg.setSessionTtlHours(Math.max(1, Math.min(168, req.sessionTtlHours())));
        }
        if (req.magicLinkTtlHours() != null) {
            cfg.setMagicLinkTtlHours(Math.max(1, Math.min(720, req.magicLinkTtlHours())));
        }
        if (req.welcomeMessage() != null) {
            cfg.setWelcomeMessage(trimToNull(req.welcomeMessage(), 1000));
        }
        if (req.supportHotline() != null) {
            cfg.setSupportHotline(trimToNull(req.supportHotline(), 64));
        }
        if (req.customPortalBanner() != null) {
            cfg.setCustomPortalBanner(trimToNull(req.customPortalBanner(), 280));
        }
        if (req.suppressTicketsDuringActiveOutage() != null) {
            cfg.setSuppressTicketsDuringActiveOutage(req.suppressTicketsDuringActiveOutage());
        }
        if (req.sessionRetentionDays() != null) {
            cfg.setSessionRetentionDays(Math.max(7, Math.min(90, req.sessionRetentionDays())));
        }
        if (req.botLogRetentionDays() != null) {
            cfg.setBotLogRetentionDays(Math.max(14, Math.min(180, req.botLogRetentionDays())));
        }
        if (req.resolvedTicketArchiveDays() != null) {
            cfg.setResolvedTicketArchiveDays(Math.max(30, Math.min(365, req.resolvedTicketArchiveDays())));
        }
        if (req.autoArchiveResolvedTickets() != null) {
            cfg.setAutoArchiveResolvedTickets(req.autoArchiveResolvedTickets());
        }

        TenantSelfCareConfig saved = selfCareConfigRepository.save(cfg);
        TenantPaymentConfig payCfg = paymentConfigService.resolveEffectiveConfig(org);
        // Ensure Redis WA phone mapping stays warm whenever self-care config is saved
        if (StringUtils.hasText(payCfg.getWaPhoneNumberId())) {
            paymentConfigService.syncWhatsAppPhoneMapping(org.getSlug(), null, payCfg.getWaPhoneNumberId());
        }
        return toConfigDto(org, saved, payCfg);
    }

    @Transactional(readOnly = true)
    public SelfCareSummaryDto getSummary() {
        Organization org = requireCurrentOrg();
        TenantSelfCareConfig cfg = resolveEffectiveConfig(org);
        TenantPaymentConfig payCfg = paymentConfigService.resolveEffectiveConfig(org);
        LocalDateTime now = LocalDateTime.now();

        long activeSessions = sessionRepository.countActiveByOrganizationId(org.getId(), now);
        long bot24h = botLogRepository.countSince(org.getId(), now.minusHours(24));
        long bot7d = botLogRepository.countSince(org.getId(), now.minusDays(7));
        long openTickets = taskRepository.countOpenSubscriberTicketsByOrg(org.getId());
        long customersWithPhone = customerRepository.findByOrganizationIdOrderByNameAsc(org.getId()).stream()
                .filter(c -> StringUtils.hasText(c.getPhone()))
                .count();

        boolean waConfigured = StringUtils.hasText(payCfg.getWaPhoneNumberId())
                && StringUtils.hasText(payCfg.getWaAccessTokenEnc());
        boolean pgConfigured = Boolean.TRUE.equals(payCfg.getIsActive())
                && StringUtils.hasText(payCfg.getApiKeyEnc());

        return new SelfCareSummaryDto(
                activeSessions,
                bot24h,
                bot7d,
                openTickets,
                customersWithPhone,
                Boolean.TRUE.equals(cfg.getPortalEnabled()),
                Boolean.TRUE.equals(cfg.getWaBotEnabled()),
                waConfigured,
                pgConfigured,
                hasSelfCareEntitlement(org),
                buildPortalBaseUrl(org.getSlug()),
                org.getSlug()
        );
    }

    @Transactional(readOnly = true)
    public List<CustomerOptionDto> listCustomerOptions() {
        Organization org = requireCurrentOrg();
        return customerRepository.findByOrganizationIdOrderByNameAsc(org.getId()).stream()
                .map(c -> {
                    var proj = resolveCustomerProject(c);
                    return new CustomerOptionDto(
                            c.getId(),
                            c.getCode(),
                            c.getName() != null ? c.getName() : c.getCode(),
                            c.getPhone(),
                            c.getStatus() != null ? c.getStatus() : "ACTIVE",
                            proj != null ? proj.getId() : null,
                            proj != null ? proj.getName() : null
                    );
                })
                .toList();
    }

    @Transactional(readOnly = true)
    public Page<PortalSessionDto> listSessions(Pageable pageable) {
        return listSessionsFiltered(null, null, null, null, null, pageable);
    }

    @Transactional(readOnly = true)
    public Page<PortalSessionDto> listSessionsFiltered(
            UUID projectId,
            String status,
            String authMethod,
            String dateRange,
            String search,
            Pageable pageable) {
        Organization org = requireCurrentOrg();
        if (projectId != null && spatialSecurityEvaluator != null
                && !spatialSecurityEvaluator.hasProjectPermission(projectId, "network.view")
                && !spatialSecurityEvaluator.hasProjectPermission(projectId, "selfcare.view")) {
            throw new AccessDeniedException("Not authorized to view sessions for target project.");
        }
        LocalDateTime now = LocalDateTime.now();
        LocalDateTime since = resolveDateRangeSince(dateRange);
        Specification<SubscriberPortalSession> spec = (root, query, cb) -> {
            List<jakarta.persistence.criteria.Predicate> preds = new ArrayList<>();
            preds.add(cb.equal(root.get("organization").get("id"), org.getId()));
            var custJoin = root.join("customer", jakarta.persistence.criteria.JoinType.LEFT);
            if (projectId != null) {
                var zoneJoin = custJoin.join("zone", jakarta.persistence.criteria.JoinType.LEFT);
                preds.add(cb.or(
                        cb.equal(custJoin.get("project").get("id"), projectId),
                        cb.equal(zoneJoin.get("project").get("id"), projectId)
                ));
            }
            if (StringUtils.hasText(status) && !"ALL".equalsIgnoreCase(status)) {
                String st = status.trim().toUpperCase(Locale.ROOT);
                if ("ACTIVE".equals(st)) {
                    preds.add(cb.isNull(root.get("revokedAt")));
                    preds.add(cb.greaterThan(root.get("expiresAt"), now));
                } else if ("REVOKED".equals(st)) {
                    preds.add(cb.isNotNull(root.get("revokedAt")));
                } else if ("EXPIRED".equals(st)) {
                    preds.add(cb.isNull(root.get("revokedAt")));
                    preds.add(cb.lessThanOrEqualTo(root.get("expiresAt"), now));
                }
            }
            if (StringUtils.hasText(authMethod) && !"ALL".equalsIgnoreCase(authMethod)) {
                preds.add(cb.equal(cb.upper(root.get("authMethod")), authMethod.trim().toUpperCase(Locale.ROOT)));
            }
            if (since != null) {
                preds.add(cb.greaterThanOrEqualTo(root.get("createdAt"), since));
            }
            if (StringUtils.hasText(search)) {
                String like = "%" + search.trim().toLowerCase(Locale.ROOT) + "%";
                preds.add(cb.or(
                        cb.like(cb.lower(cb.coalesce(custJoin.get("name"), "")), like),
                        cb.like(cb.lower(cb.coalesce(custJoin.get("code"), "")), like),
                        cb.like(cb.lower(cb.coalesce(custJoin.get("phone"), "")), like),
                        cb.like(cb.lower(cb.coalesce(root.get("tokenPrefix"), "")), like),
                        cb.like(cb.lower(cb.coalesce(root.get("issuedBy"), "")), like)
                ));
            }
            if (query != null && query.getResultType() != Long.class && query.getResultType() != long.class) {
                query.orderBy(cb.desc(root.get("createdAt")));
            }
            return cb.and(preds.toArray(new jakarta.persistence.criteria.Predicate[0]));
        };
        return sessionRepository.findAll(spec, pageable).map(this::toSessionDto);
    }

    @AuditRequired(
            action = "SELF_CARE_INACTIVE_SESSIONS_PURGED",
            resourceType = "SUBSCRIBER_PORTAL_SESSION",
            logGroup = "BSS",
            scope = "ORGANIZATION",
            category = "SECURITY"
    )
    public int purgeInactiveSessions() {
        Organization org = requireCurrentOrg();
        assertSelfCareUnlocked(org);
        int purged = sessionRepository.purgeAllInactiveSessions(org.getId(), LocalDateTime.now());
        log.info("[SelfCare] Purged {} inactive (REVOKED/EXPIRED) sessions for org={}", purged, org.getSlug());
        return purged;
    }

    @AuditRequired(
            action = "SELF_CARE_MAGIC_LINK_ISSUED",
            resourceType = "SUBSCRIBER_PORTAL_SESSION",
            logGroup = "BSS",
            scope = "ORGANIZATION",
            category = "BILLING"
    )
    public IssuedMagicLinkResponse issueMagicLink(IssueMagicLinkRequest req) {
        Organization org = requireCurrentOrg();
        assertSelfCareUnlocked(org);
        if (req == null || req.customerId() == null) {
            throw new IllegalArgumentException("customerId is required.");
        }

        Customer customer = customerRepository.findByIdAndOrganizationId(req.customerId(), org.getId())
                .orElseThrow(() -> new EntityNotFoundException("Subscriber not found: " + req.customerId()));

        TenantSelfCareConfig cfg = resolveEffectiveConfig(org);
        int ttlHours = req.ttlHours() != null
                ? Math.max(1, Math.min(720, req.ttlHours()))
                : (cfg.getMagicLinkTtlHours() != null ? cfg.getMagicLinkTtlHours() : 168);

        IssuedSessionInternal issued = createPortalSession(
                org, customer, "MAGIC_LINK", currentActor(), null, null, ttlHours);
        String portalUrl = buildPortalMagicUrl(org.getSlug(), issued.rawToken());

        boolean waSent = false;
        if (Boolean.TRUE.equals(req.sendViaWhatsApp()) && StringUtils.hasText(customer.getPhone())) {
            TenantPaymentConfig payCfg = paymentConfigService.resolveEffectiveConfig(org);
            String waToken = paymentConfigService.decryptForOrg(org.getId(), payCfg.getWaAccessTokenEnc());
            String msg = String.format(
                    "🌐 *Portal Pelanggan %s*\n\nHalo %s,\nAkses portal mandiri Anda untuk cek & bayar tagihan, pantau status jaringan, dan buat tiket gangguan:\n%s\n\nTautan berlaku selama %d jam.",
                    org.getName(),
                    customer.getName() != null ? customer.getName() : customer.getCode(),
                    portalUrl,
                    ttlHours
            );
            waSent = whatsAppGatewayClient.sendSingle(
                    org.getSlug(), customer.getPhone(), msg, payCfg.getWaPhoneNumberId(), waToken);
        }

        return new IssuedMagicLinkResponse(
                toSessionDto(issued.session()),
                issued.rawToken(),
                portalUrl,
                waSent
        );
    }

    @AuditRequired(
            action = "SELF_CARE_SESSION_REVOKED",
            resourceType = "SUBSCRIBER_PORTAL_SESSION",
            logGroup = "BSS",
            scope = "ORGANIZATION",
            category = "SECURITY"
    )
    public PortalSessionDto revokeSession(UUID sessionId) {
        Organization org = requireCurrentOrg();
        assertSelfCareUnlocked(org);
        SubscriberPortalSession session = sessionRepository.findByIdAndOrganizationId(sessionId, org.getId())
                .orElseThrow(() -> new EntityNotFoundException("Portal session not found: " + sessionId));
        if (session.getRevokedAt() == null) {
            session.setRevokedAt(LocalDateTime.now());
            session.setRevokedBy(currentActor());
            session = sessionRepository.save(session);
        }
        return toSessionDto(session);
    }

    @Transactional(readOnly = true)
    public Page<WaBotLogDto> listBotLogs(Pageable pageable) {
        return listBotLogsFiltered(null, null, null, null, null, null, pageable);
    }

    @Transactional(readOnly = true)
    public Page<WaBotLogDto> listBotLogsFiltered(
            UUID projectId,
            String status,
            String command,
            String channel,
            String dateRange,
            String search,
            Pageable pageable) {
        Organization org = requireCurrentOrg();
        if (projectId != null && spatialSecurityEvaluator != null
                && !spatialSecurityEvaluator.hasProjectPermission(projectId, "network.view")
                && !spatialSecurityEvaluator.hasProjectPermission(projectId, "selfcare.view")) {
            throw new AccessDeniedException("Not authorized to view WA bot logs for target project.");
        }
        LocalDateTime since = resolveDateRangeSince(dateRange);
        Specification<WaBotInteractionLog> spec = buildBotLogsSpec(
                org.getId(), projectId, status, command, channel, since, search);
        return botLogRepository.findAll(spec, pageable).map(this::toBotLogDto);
    }

    @Transactional(readOnly = true)
    public byte[] exportBotLogsCsv(
            UUID projectId,
            String status,
            String command,
            String channel,
            String dateRange,
            String search) {
        Organization org = requireCurrentOrg();
        if (projectId != null && spatialSecurityEvaluator != null
                && !spatialSecurityEvaluator.hasProjectPermission(projectId, "network.view")
                && !spatialSecurityEvaluator.hasProjectPermission(projectId, "selfcare.view")) {
            throw new AccessDeniedException("Not authorized to export WA bot logs for target project.");
        }
        LocalDateTime since = resolveDateRangeSince(dateRange);
        var spec = buildBotLogsSpec(org.getId(), projectId, status, command, channel, since, search);
        List<WaBotLogDto> rows = botLogRepository.findAll(
                spec, PageRequest.of(0, 5000)).map(this::toBotLogDto).getContent();
        StringBuilder sb = new StringBuilder();
        sb.append("Timestamp,Channel,SubscriberCode,SubscriberName,Project,ODP,PhoneMasked,Command,Status,ProcessingMs,LinkedTaskId,InboundPreview,ReplyPreview\n");
        for (WaBotLogDto r : rows) {
            sb.append(csvCell(r.createdAt() != null ? r.createdAt().toString() : "")).append(',')
              .append(csvCell(r.channel())).append(',')
              .append(csvCell(r.customerCode())).append(',')
              .append(csvCell(r.customerName())).append(',')
              .append(csvCell(r.projectName())).append(',')
              .append(csvCell(r.odpCode())).append(',')
              .append(csvCell(r.senderPhoneMasked())).append(',')
              .append(csvCell(r.commandKey())).append(',')
              .append(csvCell(r.status())).append(',')
              .append(r.processingMs()).append(',')
              .append(csvCell(r.linkedTaskId() != null ? r.linkedTaskId().toString() : "")).append(',')
              .append(csvCell(r.inboundPreview())).append(',')
              .append(csvCell(r.replyPreview())).append('\n');
        }
        return sb.toString().getBytes(StandardCharsets.UTF_8);
    }

    private Specification<WaBotInteractionLog> buildBotLogsSpec(
            UUID orgId, UUID projectId, String status, String command, String channel, LocalDateTime since, String search) {
        return (root, query, cb) -> {
            List<jakarta.persistence.criteria.Predicate> preds = new ArrayList<>();
            preds.add(cb.equal(root.get("organization").get("id"), orgId));
            var custJoin = root.join("customer", jakarta.persistence.criteria.JoinType.LEFT);
            if (projectId != null) {
                var zoneJoin = custJoin.join("zone", jakarta.persistence.criteria.JoinType.LEFT);
                preds.add(cb.or(
                        cb.equal(custJoin.get("project").get("id"), projectId),
                        cb.equal(zoneJoin.get("project").get("id"), projectId)
                ));
            }
            if (StringUtils.hasText(status) && !"ALL".equalsIgnoreCase(status)) {
                preds.add(cb.equal(cb.upper(root.get("status")), status.trim().toUpperCase(Locale.ROOT)));
            }
            if (StringUtils.hasText(command) && !"ALL".equalsIgnoreCase(command)) {
                preds.add(cb.equal(cb.upper(root.get("commandKey")), command.trim().toUpperCase(Locale.ROOT)));
            }
            if (StringUtils.hasText(channel) && !"ALL".equalsIgnoreCase(channel)) {
                preds.add(cb.equal(cb.upper(root.get("channel")), channel.trim().toUpperCase(Locale.ROOT)));
            }
            if (since != null) {
                preds.add(cb.greaterThanOrEqualTo(root.get("createdAt"), since));
            }
            if (StringUtils.hasText(search)) {
                String like = "%" + search.trim().toLowerCase(Locale.ROOT) + "%";
                preds.add(cb.or(
                        cb.like(cb.lower(cb.coalesce(custJoin.get("name"), "")), like),
                        cb.like(cb.lower(cb.coalesce(custJoin.get("code"), "")), like),
                        cb.like(cb.lower(cb.coalesce(root.get("senderPhoneMasked"), "")), like),
                        cb.like(cb.lower(cb.coalesce(root.get("commandKey"), "")), like),
                        cb.like(cb.lower(cb.coalesce(root.get("inboundPreview"), "")), like)
                ));
            }
            if (query != null && query.getResultType() != Long.class && query.getResultType() != long.class) {
                query.orderBy(cb.desc(root.get("createdAt")));
            }
            return cb.and(preds.toArray(new jakarta.persistence.criteria.Predicate[0]));
        };
    }

    @AuditRequired(
            action = "SELF_CARE_WA_BOT_SIMULATED",
            resourceType = "WA_BOT_INTERACTION",
            logGroup = "BSS",
            scope = "ORGANIZATION",
            category = "BILLING"
    )
    public WaBotLogDto simulateWaBot(SimulateWaBotRequest req) {
        Organization org = requireCurrentOrg();
        assertSelfCareUnlocked(org);
        if (req == null || !StringUtils.hasText(req.phone()) || !StringUtils.hasText(req.message())) {
            throw new IllegalArgumentException("phone and message are required.");
        }
        BotExecutionResult result = executeBotCommandForOrg(
                org,
                "SIMULATOR",
                null,
                req.phone().trim(),
                req.message().trim()
        );
        return toBotLogDto(result.logEntity());
    }

    // =========================================================================
    // 2. INTERNAL MESH WHATSAPP BOT ENGINE (/api/v1/internal/self-care/wa-bot/inbound)
    // =========================================================================

    public WaBotInboundResponse handleInboundWaBot(WaBotInboundRequest req) {
        if (req == null || !StringUtils.hasText(req.senderPhone()) || !StringUtils.hasText(req.message())) {
            return new WaBotInboundResponse(false, false, null, "INVALID", null, null, null, null, "BAD_REQUEST");
        }

        // Authoritative fail-close tenant resolution by wa_phone_number_id (NO fallback to "ops"!)
        TenantPaymentConfig payCfg = null;
        if (StringUtils.hasText(req.phoneNumberId())) {
            payCfg = paymentConfigRepository.findFirstByWaPhoneNumberId(req.phoneNumberId().trim()).orElse(null);
        }
        if (payCfg == null || payCfg.getOrganization() == null) {
            log.warn("🚫 [WA-BOT] Rejecting inbound webhook: unregistered phoneNumberId={}", req.phoneNumberId());
            return new WaBotInboundResponse(false, false, null, "UNREGISTERED", null, null, null, null, "UNKNOWN_TENANT");
        }

        Organization org = payCfg.getOrganization();
        // Keep Redis mapping synchronized for gateway-whatsapp
        paymentConfigService.syncWhatsAppPhoneMapping(org.getSlug(), null, payCfg.getWaPhoneNumberId());

        if (!hasSelfCareEntitlement(org)) {
            return new WaBotInboundResponse(false, false, org.getSlug(), "ENTITLEMENT_REQUIRED",
                    null, null, null, null, "NO_ENTITLEMENT");
        }

        TenantSelfCareConfig cfg = resolveEffectiveConfig(org);
        if (!Boolean.TRUE.equals(cfg.getWaBotEnabled())) {
            return new WaBotInboundResponse(false, false, org.getSlug(), "BOT_DISABLED",
                    null, null, null, null, "DISABLED");
        }

        // Idempotency guard for Meta webhook retries
        if (StringUtils.hasText(req.waMessageId())
                && botLogRepository.existsByOrganizationIdAndWaMessageId(org.getId(), req.waMessageId().trim())) {
            return new WaBotInboundResponse(true, true, org.getSlug(), "DUPLICATE",
                    null, null, null, null, "DUPLICATE");
        }

        BotExecutionResult result = executeBotCommandForOrg(
                org,
                "WHATSAPP",
                trimToNull(req.waMessageId(), 160),
                req.senderPhone().trim(),
                req.message().trim()
        );

        String decryptedWaToken = paymentConfigService.decryptForOrg(org.getId(), payCfg.getWaAccessTokenEnc());
        return new WaBotInboundResponse(
                true,
                false,
                org.getSlug(),
                result.commandKey(),
                result.replyText(),
                payCfg.getWaPhoneNumberId(),
                decryptedWaToken,
                result.linkedTaskId(),
                result.status()
        );
    }

    // =========================================================================
    // 3. PUBLIC CUSTOMER SELF-CARE PORTAL (/api/v1/public/self-care/**)
    // =========================================================================

    @Transactional(readOnly = true)
    public PublicPortalInfoDto getPublicPortalInfo(String orgSlug) {
        Organization org = resolveOrgBySlug(orgSlug);
        boolean entitled = hasSelfCareEntitlement(org);
        TenantSelfCareConfig cfg = resolveEffectiveConfig(org);
        TenantPaymentConfig payCfg = paymentConfigService.resolveEffectiveConfig(org);
        boolean waOtpAvailable = StringUtils.hasText(payCfg.getWaPhoneNumberId())
                && StringUtils.hasText(payCfg.getWaAccessTokenEnc());

        return new PublicPortalInfoDto(
                org.getSlug(),
                org.getName(),
                org.getLogoUrl(),
                entitled && Boolean.TRUE.equals(cfg.getPortalEnabled()),
                Boolean.TRUE.equals(cfg.getPortalEnabled()),
                Boolean.TRUE.equals(cfg.getAllowSelfTicket()),
                Boolean.TRUE.equals(cfg.getAllowOutageRadar()),
                Boolean.TRUE.equals(cfg.getAllowOnlinePayment()),
                waOtpAvailable,
                cfg.getWelcomeMessage(),
                cfg.getSupportHotline(),
                cfg.getCustomPortalBanner()
        );
    }

    public PublicOtpResponse requestPublicOtp(String orgSlug, PublicOtpRequest req, String clientIp) {
        Organization org = resolveOrgBySlug(orgSlug);
        TenantSelfCareConfig cfg = assertPublicPortalActive(org);
        if (req == null || !StringUtils.hasText(req.phone())) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Phone number is required.");
        }

        String normalizedPhone = normalizePhoneE164Digits(req.phone());
        if (normalizedPhone.length() < 9 || normalizedPhone.length() > 16) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Invalid phone number format.");
        }

        // Dual Redis rate-limit: max 3 OTP / 15m per phone AND max 10 OTP / 15m per IP (anti-pumping)
        if (redisTemplate != null) {
            if (StringUtils.hasText(clientIp)) {
                String ipRlKey = "selfcare:otp:ip:" + org.getId() + ":" + clientIp.trim();
                Long ipCount = redisTemplate.opsForValue().increment(ipRlKey);
                if (ipCount != null && ipCount == 1L) {
                    redisTemplate.expire(ipRlKey, Duration.ofMinutes(15));
                }
                if (ipCount != null && ipCount > OTP_IP_RATE_LIMIT_MAX) {
                    throw new ResponseStatusException(HttpStatus.TOO_MANY_REQUESTS,
                            "Too many OTP requests from your network. Please wait 15 minutes before trying again.");
                }
            }
            String rlKey = "selfcare:otp:rl:" + org.getId() + ":" + normalizedPhone;
            Long count = redisTemplate.opsForValue().increment(rlKey);
            if (count != null && count == 1L) {
                redisTemplate.expire(rlKey, Duration.ofMinutes(15));
            }
            if (count != null && count > OTP_RATE_LIMIT_MAX) {
                throw new ResponseStatusException(HttpStatus.TOO_MANY_REQUESTS,
                        "Too many OTP requests. Please wait 15 minutes before trying again.");
            }
        }

        // Anti-enumeration: Always return identical generic 200 OK whether subscriber exists or not
        Optional<Customer> match = findCustomerByPhone(org.getId(), normalizedPhone);
        if (match.isPresent()) {
            String otp = String.format("%06d", SECURE_RANDOM.nextInt(1_000_000));
            String otpHash = sha256Hex(otp);
            if (redisTemplate != null) {
                String otpKey = "selfcare:otp:" + org.getId() + ":" + normalizedPhone;
                String attemptsKey = "selfcare:otp:att:" + org.getId() + ":" + normalizedPhone;
                redisTemplate.opsForValue().set(otpKey, otpHash, Duration.ofSeconds(OTP_TTL_SECONDS));
                redisTemplate.delete(attemptsKey);
            }

            TenantPaymentConfig payCfg = paymentConfigService.resolveEffectiveConfig(org);
            String waToken = paymentConfigService.decryptForOrg(org.getId(), payCfg.getWaAccessTokenEnc());
            String message = String.format(
                    "🔐 Kode OTP Portal Pelanggan *%s*: *%s*\nBerlaku selama 5 menit. Jangan bagikan kode ini kepada siapa pun.%s",
                    org.getName(),
                    otp,
                    StringUtils.hasText(cfg.getSupportHotline()) ? "\nBantuan: " + cfg.getSupportHotline() : ""
            );
            boolean delivered = whatsAppGatewayClient.sendSingle(
                    org.getSlug(), normalizedPhone, message, payCfg.getWaPhoneNumberId(), waToken);
            if (!delivered) {
                log.info("ℹ️ [SELF-CARE-OTP] OTP generated for org={} phone={} but WA gateway is unconfigured/skipped.",
                        org.getSlug(), maskPhone(normalizedPhone));
            }
        }

        return new PublicOtpResponse(
                true,
                "If your WhatsApp number is registered with " + org.getName() + ", a 6-digit verification code has been sent.",
                OTP_TTL_SECONDS
        );
    }

    public PublicOtpAuthResponse verifyPublicOtp(
            String orgSlug,
            PublicOtpVerifyRequest req,
            String clientIp,
            String userAgent) {
        Organization org = resolveOrgBySlug(orgSlug);
        TenantSelfCareConfig cfg = assertPublicPortalActive(org);
        if (req == null || !StringUtils.hasText(req.phone()) || !StringUtils.hasText(req.otpCode())) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Phone and OTP code are required.");
        }

        String normalizedPhone = normalizePhoneE164Digits(req.phone());
        String otpKey = "selfcare:otp:" + org.getId() + ":" + normalizedPhone;
        String attemptsKey = "selfcare:otp:att:" + org.getId() + ":" + normalizedPhone;

        if (redisTemplate == null) {
            throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, "OTP verification service unavailable.");
        }

        String expectedHash = redisTemplate.opsForValue().get(otpKey);
        if (!StringUtils.hasText(expectedHash)) {
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Invalid or expired OTP code.");
        }

        String suppliedHash = sha256Hex(req.otpCode().trim());
        if (!MessageDigest.isEqual(expectedHash.getBytes(StandardCharsets.UTF_8), suppliedHash.getBytes(StandardCharsets.UTF_8))) {
            Long attempts = redisTemplate.opsForValue().increment(attemptsKey);
            if (attempts != null && attempts == 1L) {
                redisTemplate.expire(attemptsKey, Duration.ofSeconds(OTP_TTL_SECONDS));
            }
            if (attempts != null && attempts >= OTP_MAX_VERIFY_ATTEMPTS) {
                redisTemplate.delete(otpKey);
                redisTemplate.delete(attemptsKey);
            }
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Invalid or expired OTP code.");
        }

        redisTemplate.delete(otpKey);
        redisTemplate.delete(attemptsKey);

        Customer customer = findCustomerByPhone(org.getId(), normalizedPhone)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Invalid or expired OTP code."));

        int ttlHours = cfg.getSessionTtlHours() != null ? cfg.getSessionTtlHours() : 24;
        IssuedSessionInternal issued = createPortalSession(
                org, customer, "WA_OTP", "subscriber:" + customer.getCode(), clientIp, userAgent, ttlHours);

        return new PublicOtpAuthResponse(
                issued.rawToken(),
                issued.session().getExpiresAt(),
                maskName(customer.getName()),
                maskCode(customer.getCode())
        );
    }

    public PublicSubscriberOverviewDto getPublicOverview(String rawToken, String clientIp) {
        SubscriberPortalSession session = resolveActiveSession(rawToken, clientIp, true);
        Organization org = session.getOrganization();
        Customer customer = session.getCustomer();
        TenantSelfCareConfig cfg = assertPublicPortalActive(org);

        SubscriberSubscription sub = subscriptionRepository
                .findNonTerminatedByOrgAndCustomerId(org.getId(), customer.getId())
                .orElse(null);

        List<SubscriberInvoice> invoices = invoiceRepository
                .findByOrganizationIdAndCustomerIdOrderByIssueDateDesc(org.getId(), customer.getId());

        int unpaidCount = 0;
        BigDecimal totalOutstanding = BigDecimal.ZERO;
        LocalDate nextDueDate = null;
        for (SubscriberInvoice inv : invoices) {
            if (!"PAID".equalsIgnoreCase(inv.getStatus()) && !"VOID".equalsIgnoreCase(inv.getStatus())) {
                unpaidCount++;
                BigDecimal rem = inv.getTotalAmount().subtract(inv.getPaidAmount()).max(BigDecimal.ZERO);
                totalOutstanding = totalOutstanding.add(rem);
                if (inv.getDueDate() != null && (nextDueDate == null || inv.getDueDate().isBefore(nextDueDate))) {
                    nextDueDate = inv.getDueDate();
                }
            }
        }

        int openTickets = (int) taskRepository.countOpenSubscriberTicketsByOrgAndCustomer(
                org.getId(), customer.getId().toString());
        List<PublicOutageItemDto> activeOutages = Boolean.TRUE.equals(cfg.getAllowOutageRadar())
                ? findCustomerActiveOutages(org.getId(), customer)
                : List.of();
        List<PublicMaintenanceItemDto> upcomingMaint = Boolean.TRUE.equals(cfg.getAllowOutageRadar())
                ? findCustomerUpcomingMaintenances(org.getId(), customer)
                : List.of();

        String effectiveCurrency = invoices.stream()
                .map(SubscriberInvoice::getCurrency)
                .filter(StringUtils::hasText)
                .findFirst()
                .orElse("IDR");

        return new PublicSubscriberOverviewDto(
                org.getSlug(),
                org.getName(),
                org.getLogoUrl(),
                cfg.getSupportHotline(),
                cfg.getCustomPortalBanner(),
                Boolean.TRUE.equals(cfg.getAllowSelfTicket()),
                Boolean.TRUE.equals(cfg.getAllowOutageRadar()),
                Boolean.TRUE.equals(cfg.getAllowOnlinePayment()),
                maskName(customer.getName()),
                maskCode(customer.getCode()),
                maskPhone(customer.getPhone()),
                customer.getOdp() != null ? customer.getOdp().getCode() : null,
                sub != null ? sub.getStatus() : (customer.getStatus() != null ? customer.getStatus() : "ACTIVE"),
                sub != null && sub.getPlan() != null ? sub.getPlan().getName() : null,
                sub != null && sub.getPlan() != null ? sub.getPlan().getDownloadMbps() : null,
                sub != null && sub.getPlan() != null ? sub.getPlan().getUploadMbps() : null,
                sub != null && sub.getMonthlyPriceOverride() != null
                        ? sub.getMonthlyPriceOverride()
                        : (sub != null && sub.getPlan() != null ? sub.getPlan().getMonthlyPrice() : BigDecimal.ZERO),
                effectiveCurrency,
                unpaidCount,
                totalOutstanding,
                nextDueDate,
                openTickets,
                cfg.getMaxOpenTicketsPerCustomer() != null ? cfg.getMaxOpenTicketsPerCustomer() : 3,
                !activeOutages.isEmpty(),
                activeOutages,
                upcomingMaint
        );
    }

    @Transactional(readOnly = true)
    public List<PublicSubscriberInvoiceDto> getPublicInvoices(String rawToken, String clientIp) {
        SubscriberPortalSession session = resolveActiveSession(rawToken, clientIp, false);
        Organization org = session.getOrganization();
        Customer customer = session.getCustomer();
        TenantSelfCareConfig cfg = assertPublicPortalActive(org);
        TenantPaymentConfig payCfg = paymentConfigService.resolveEffectiveConfig(org);

        boolean onlinePayAvailable = Boolean.TRUE.equals(cfg.getAllowOnlinePayment())
                && Boolean.TRUE.equals(payCfg.getIsActive())
                && StringUtils.hasText(payCfg.getApiKeyEnc());

        return invoiceRepository
                .findByOrganizationIdAndCustomerIdOrderByIssueDateDesc(org.getId(), customer.getId())
                .stream()
                .map(inv -> {
                    BigDecimal total = inv.getTotalAmount() != null ? inv.getTotalAmount() : BigDecimal.ZERO;
                    BigDecimal paid = inv.getPaidAmount() != null ? inv.getPaidAmount() : BigDecimal.ZERO;
                    return new PublicSubscriberInvoiceDto(
                            inv.getId(),
                            inv.getInvoiceNumber(),
                            inv.getBillingPeriod(),
                            inv.getPlanNameSnapshot(),
                            total,
                            paid,
                            total.subtract(paid).max(BigDecimal.ZERO),
                            inv.getCurrency() != null ? inv.getCurrency() : "IDR",
                            inv.getIssueDate(),
                            inv.getDueDate(),
                            inv.getPaidAt(),
                            inv.getStatus(),
                            inv.getPublicPayToken(),
                            paymentConfigService.buildPublicPayUrl(org.getSlug(), inv.getPublicPayToken()),
                            onlinePayAvailable,
                            inv.getGatewayProvider() != null ? inv.getGatewayProvider() : payCfg.getProvider(),
                            inv.getGatewayCheckoutUrl()
                    );
                })
                .toList();
    }

    public PublicInvoicePayDto initiatePortalInvoiceCheckout(String rawToken, UUID invoiceId, String clientIp) {
        SubscriberPortalSession session = resolveActiveSession(rawToken, clientIp, false);
        Organization org = session.getOrganization();
        Customer customer = session.getCustomer();
        TenantSelfCareConfig cfg = assertPublicPortalActive(org);
        if (!Boolean.TRUE.equals(cfg.getAllowOnlinePayment())) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Online checkout is disabled by your ISP.");
        }

        SubscriberInvoice inv = invoiceRepository.findByIdAndOrganizationId(invoiceId, org.getId())
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Invoice not found."));
        if (inv.getCustomer() == null || !inv.getCustomer().getId().equals(customer.getId())) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Invoice does not belong to this subscriber session.");
        }
        return billingService.initiatePublicCheckout(inv.getPublicPayToken());
    }

    @Transactional(readOnly = true)
    public List<PublicSubscriberTicketDto> getPublicTickets(String rawToken, String clientIp) {
        SubscriberPortalSession session = resolveActiveSession(rawToken, clientIp, false);
        Organization org = session.getOrganization();
        Customer customer = session.getCustomer();
        assertPublicPortalActive(org);

        return taskRepository.findSubscriberTicketsByOrgAndCustomer(org.getId(), customer.getId().toString())
                .stream()
                .map(this::toPublicTicketDto)
                .toList();
    }

    @Transactional(readOnly = true)
    public List<PublicActivationReportDto> getPublicActivationReports(String rawToken, String clientIp) {
        SubscriberPortalSession session = resolveActiveSession(rawToken, clientIp, false);
        Organization org = session.getOrganization();
        Customer customer = session.getCustomer();
        assertPublicPortalActive(org);
        if (fieldCustomerSignoffRepository == null) {
            return List.of();
        }

        List<SubscriberSubscription> subs = subscriptionRepository
                .findByOrganizationIdAndCustomerIdOrderByCreatedAtDesc(org.getId(), customer.getId());
        if (subs.isEmpty()) {
            return List.of();
        }
        Map<UUID, String> contractBySubId = new HashMap<>();
        List<UUID> subIds = new ArrayList<>();
        for (SubscriberSubscription s : subs) {
            subIds.add(s.getId());
            contractBySubId.put(s.getId(), s.getContractNumber());
        }

        return fieldCustomerSignoffRepository
                .findByOrganizationIdAndSubscriptionIdInOrderBySignedAtDesc(org.getId(), subIds)
                .stream()
                .map(s -> new PublicActivationReportDto(
                        s.getId(),
                        s.getTaskId(),
                        s.getSubscriptionId(),
                        contractBySubId.getOrDefault(s.getSubscriptionId(), "-"),
                        maskName(s.getSignerName()),
                        s.getSignerRelation(),
                        s.getSignatureSha256(),
                        StringUtils.hasText(s.getBaaPdfObjectKey()),
                        s.getSignedAt()
                ))
                .toList();
    }

    @Transactional(readOnly = true)
    public FileBinaryPayload downloadPublicActivationReportPdf(String rawToken, UUID signoffId, String clientIp) {
        SubscriberPortalSession session = resolveActiveSession(rawToken, clientIp, false);
        Organization org = session.getOrganization();
        Customer customer = session.getCustomer();
        assertPublicPortalActive(org);
        if (fieldCustomerSignoffRepository == null || tenantFileManagerService == null) {
            throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, "Activation report storage unavailable.");
        }

        FieldCustomerSignoff signoff = fieldCustomerSignoffRepository.findByIdAndOrganizationId(signoffId, org.getId())
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Activation report not found."));

        List<SubscriberSubscription> subs = subscriptionRepository
                .findByOrganizationIdAndCustomerIdOrderByCreatedAtDesc(org.getId(), customer.getId());
        boolean ownsSubscription = signoff.getSubscriptionId() != null
                && subs.stream().anyMatch(s -> s.getId().equals(signoff.getSubscriptionId()));
        if (!ownsSubscription) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Activation report does not belong to this subscriber session.");
        }
        if (!StringUtils.hasText(signoff.getBaaPdfObjectKey())) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "BAA PDF is not ready yet.");
        }
        return tenantFileManagerService.fetchObjectBinaryForOrganization(org, signoff.getBaaPdfObjectKey());
    }

    public PublicSubscriberTicketDto createPublicTicket(
            String rawToken,
            CreatePublicTicketRequest req,
            String clientIp) {
        SubscriberPortalSession session = resolveActiveSession(rawToken, clientIp, false);
        Organization org = session.getOrganization();
        Customer customer = session.getCustomer();
        TenantSelfCareConfig cfg = assertPublicPortalActive(org);

        if (!Boolean.TRUE.equals(cfg.getAllowSelfTicket())) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Self-service ticket creation is currently disabled.");
        }
        if (req == null || !StringUtils.hasText(req.title())) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Ticket title is required.");
        }

        // Smart Mass-Outage Suppression (Anti-Ticket-Storm, V121 / ADR-0044):
        // If an active cluster outage already covers this subscriber, increment its atomic counter
        // and return structured outage status instead of flooding NOC with duplicate tickets.
        if (Boolean.TRUE.equals(cfg.getSuppressTicketsDuringActiveOutage())) {
            List<PublicOutageItemDto> activeOutages = findCustomerActiveOutages(org.getId(), customer);
            if (!activeOutages.isEmpty()) {
                PublicOutageItemDto topOutage = activeOutages.get(0);
                outageRepository.incrementReportedCustomerCount(topOutage.id());
                int newReportedCount = topOutage.reportedCustomerCount() + 1;
                return new PublicSubscriberTicketDto(
                        null,
                        "OUTAGE-" + topOutage.rootAssetCode(),
                        topOutage.title(),
                        "Gangguan massal sedang ditangani tim NOC pada node " + topOutage.rootAssetCode()
                                + " (" + topOutage.status() + "). Laporan Anda telah tercatat tanpa perlu tiket terpisah.",
                        topOutage.status(),
                        topOutage.severity(),
                        topOutage.startedAt(),
                        null,
                        true,
                        topOutage.id(),
                        topOutage.title(),
                        newReportedCount
                );
            }
        }

        Task created = createSubscriberTicketInternal(
                org,
                customer,
                cfg,
                req.title().trim(),
                req.description(),
                req.priority(),
                "PORTAL"
        );
        return toPublicTicketDto(created);
    }

    // =========================================================================
    // 4. WHATSAPP BOT COMMAND PROCESSOR (SHARED BY REAL WEBHOOK & SIMULATOR)
    // =========================================================================

    private BotExecutionResult executeBotCommandForOrg(
            Organization org,
            String channel,
            String waMessageId,
            String senderPhone,
            String rawMessage) {
        long startNs = System.nanoTime();
        String normalizedPhone = normalizePhoneE164Digits(senderPhone);
        String maskedPhone = maskPhone(normalizedPhone);
        String trimmedMsg = rawMessage.trim();
        ParsedCommand parsed = parseBotCommand(trimmedMsg);
        TenantSelfCareConfig cfg = resolveEffectiveConfig(org);

        Optional<Customer> customerOpt = findCustomerByPhone(org.getId(), normalizedPhone);
        if (customerOpt.isEmpty()) {
            String reply = String.format(
                    "👋 Halo! Nomor WhatsApp Anda belum terdaftar di sistem *%s*.\nSilakan hubungi Customer Service kami%s untuk mendaftarkan nomor Anda.",
                    org.getName(),
                    StringUtils.hasText(cfg.getSupportHotline()) ? " (" + cfg.getSupportHotline() + ")" : ""
            );
            int ms = elapsedMs(startNs);
            WaBotInteractionLog saved = saveBotLog(org, null, waMessageId, channel, maskedPhone,
                    parsed.commandKey(), trimmedMsg, reply, null, ms, "UNMATCHED_CUSTOMER", null);
            return new BotExecutionResult(parsed.commandKey(), reply, null, "UNMATCHED_CUSTOMER", saved);
        }

        Customer customer = customerOpt.get();
        UUID linkedTaskId = null;
        String status = "REPLIED";
        String errorMessage = null;
        String reply;

        try {
            switch (parsed.commandKey()) {
                case "TAGIHAN" -> reply = buildBotInvoicesReply(org, customer);
                case "BAYAR" -> reply = buildBotPayReply(org, customer, cfg);
                case "GANGGUAN" -> reply = buildBotOutageReply(org, customer, cfg);
                case "STATUS" -> reply = buildBotStatusReply(org, customer);
                case "TIKET" -> {
                    if (!Boolean.TRUE.equals(cfg.getAllowSelfTicket())) {
                        reply = "⚠️ Pembuatan tiket gangguan mandiri saat ini dinonaktifkan oleh penyedia layanan.";
                        status = "BLOCKED";
                    } else if (!StringUtils.hasText(parsed.argument())) {
                        reply = "📝 Format laporan gangguan:\nKetik *TIKET <keluhan Anda>*\nContoh: *TIKET Lampu LOS merah sejak pagi*";
                    } else if (Boolean.TRUE.equals(cfg.getSuppressTicketsDuringActiveOutage())
                            && !findCustomerActiveOutages(org.getId(), customer).isEmpty()) {
                        PublicOutageItemDto topOutage = findCustomerActiveOutages(org.getId(), customer).get(0);
                        outageRepository.incrementReportedCustomerCount(topOutage.id());
                        status = "OUTAGE_SUPPRESSED";
                        reply = String.format(
                                "🔴 *Gangguan Massal Terdeteksi di Area Anda*\nInsiden: *%s* [%s · %s]\nNode: *%s*\n\nTim NOC %s sedang menangani pemulihan klaster ini. Laporan dampak Anda sudah kami catat otomatis (total *%d* pelapor) sehingga Anda tidak perlu membuka tiket baru.",
                                topOutage.title(),
                                topOutage.severity(),
                                topOutage.status(),
                                topOutage.rootAssetCode(),
                                org.getName(),
                                topOutage.reportedCustomerCount() + 1
                        );
                    } else {
                        Task task = createSubscriberTicketInternal(
                                org, customer, cfg,
                                "WA Self-Care: " + truncate(parsed.argument(), 120),
                                "Dilaporkan otomatis via WhatsApp Bot (" + maskedPhone + "):\n" + parsed.argument(),
                                "HIGH",
                                "WA_BOT"
                        );
                        linkedTaskId = task.getId();
                        reply = String.format(
                                "🎫 *Tiket Gangguan Berhasil Dibuat*\nNo. Tiket: *%s*\nPelanggan: %s (%s)\nStatus: *TODO (Antrean NOC)*\n\nTim teknisi %s akan segera memeriksa koneksi Anda.",
                                formatTicketRef(task.getId()),
                                customer.getName() != null ? customer.getName() : customer.getCode(),
                                customer.getCode(),
                                org.getName()
                        );
                    }
                }
                default -> reply = buildBotMenuReply(org, customer, cfg);
            }
        } catch (ResponseStatusException rse) {
            status = "BLOCKED";
            errorMessage = rse.getReason();
            reply = "⚠️ " + (rse.getReason() != null ? rse.getReason() : "Permintaan tidak dapat diproses saat ini.");
        } catch (Exception ex) {
            status = "FAILED";
            errorMessage = ex.getMessage();
            reply = "⚠️ Terjadi kendala teknis sementara. Silakan coba beberapa saat lagi.";
            log.warn("⚠️ [WA-BOT] Command execution error for org={} cmd={}: {}", org.getSlug(), parsed.commandKey(), ex.getMessage());
        }

        int ms = elapsedMs(startNs);
        WaBotInteractionLog saved = saveBotLog(org, customer, waMessageId, channel, maskedPhone,
                parsed.commandKey(), trimmedMsg, reply, linkedTaskId, ms, status, errorMessage);
        return new BotExecutionResult(parsed.commandKey(), reply, linkedTaskId, status, saved);
    }

    private String buildBotMenuReply(Organization org, Customer customer, TenantSelfCareConfig cfg) {
        String customWelcome = StringUtils.hasText(cfg.getWelcomeMessage())
                ? cfg.getWelcomeMessage().trim() + "\n\n"
                : "";
        return String.format(
                "🤖 *Layanan Mandiri %s*\nHalo *%s* (%s)\n%sBalas dengan salah satu kata kunci berikut:\n• *TAGIHAN* — Cek rincian tagihan & jatuh tempo\n• *BAYAR* — Dapatkan tautan pembayaran online & portal mandiri\n• *GANGGUAN* — Cek status gangguan jaringan di area Anda\n• *TIKET <keluhan>* — Buka tiket gangguan langsung ke NOC\n• *STATUS* — Cek status paket internet & tiket aktif%s",
                org.getName(),
                customer.getName() != null ? customer.getName() : customer.getCode(),
                customer.getCode(),
                customWelcome,
                StringUtils.hasText(cfg.getSupportHotline()) ? "\n\n☎️ Hotline CS: " + cfg.getSupportHotline() : ""
        );
    }

    private String buildBotInvoicesReply(Organization org, Customer customer) {
        List<SubscriberInvoice> invoices = invoiceRepository
                .findByOrganizationIdAndCustomerIdOrderByIssueDateDesc(org.getId(), customer.getId());
        List<SubscriberInvoice> unpaid = invoices.stream()
                .filter(i -> !"PAID".equalsIgnoreCase(i.getStatus()) && !"VOID".equalsIgnoreCase(i.getStatus()))
                .toList();

        if (unpaid.isEmpty()) {
            return String.format("✅ *Tidak Ada Tagihan Tertunggak*\nSeluruh tagihan %s untuk *%s* sudah lunas. Terima kasih!",
                    org.getName(), customer.getCode());
        }

        StringBuilder sb = new StringBuilder();
        sb.append("🧾 *Tagihan Aktif ").append(org.getName()).append("*\n");
        BigDecimal grandTotal = BigDecimal.ZERO;
        int shown = 0;
        for (SubscriberInvoice inv : unpaid) {
            BigDecimal rem = inv.getTotalAmount().subtract(inv.getPaidAmount()).max(BigDecimal.ZERO);
            grandTotal = grandTotal.add(rem);
            if (shown < 5) {
                sb.append(String.format("• *%s* (%s): Rp %,.0f — Jatuh Tempo %s [%s]\n",
                        inv.getInvoiceNumber(), inv.getBillingPeriod(), rem, inv.getDueDate(), inv.getStatus()));
                shown++;
            }
        }
        sb.append(String.format("\nTotal Sisa Tagihan: *Rp %,.0f*\nKetik *BAYAR* untuk mendapatkan link pembayaran instan.", grandTotal));
        return sb.toString();
    }

    private String buildBotPayReply(Organization org, Customer customer, TenantSelfCareConfig cfg) {
        List<SubscriberInvoice> unpaid = invoiceRepository
                .findByOrganizationIdAndCustomerIdOrderByIssueDateDesc(org.getId(), customer.getId())
                .stream()
                .filter(i -> !"PAID".equalsIgnoreCase(i.getStatus()) && !"VOID".equalsIgnoreCase(i.getStatus()))
                .toList();

        int ttlHours = cfg.getSessionTtlHours() != null ? cfg.getSessionTtlHours() : 24;
        IssuedSessionInternal issued = createPortalSession(
                org, customer, "WA_BOT", "wa-bot", null, null, ttlHours);
        String portalMagicUrl = buildPortalMagicUrl(org.getSlug(), issued.rawToken());

        if (unpaid.isEmpty()) {
            return String.format("✅ Tagihan Anda sudah lunas.\nBuka portal mandiri untuk riwayat & kuitansi:\n%s", portalMagicUrl);
        }

        SubscriberInvoice latest = unpaid.get(0);
        String payUrl = paymentConfigService.buildPublicPayUrl(org.getSlug(), latest.getPublicPayToken());
        BigDecimal rem = latest.getTotalAmount().subtract(latest.getPaidAmount()).max(BigDecimal.ZERO);

        return String.format(
                "💳 *Tautan Pembayaran %s*\nFaktur: *%s* (%s)\nNominal: *Rp %,.0f*\n\nBayar langsung:\n%s\n\nAtau buka Portal Pelanggan Lengkap (berlaku %d jam):\n%s",
                org.getName(), latest.getInvoiceNumber(), latest.getBillingPeriod(), rem, payUrl, ttlHours, portalMagicUrl
        );
    }

    private String buildBotOutageReply(Organization org, Customer customer, TenantSelfCareConfig cfg) {
        if (!Boolean.TRUE.equals(cfg.getAllowOutageRadar())) {
            return "ℹ️ Informasi Outage Radar mandiri sedang dinonaktifkan oleh penyedia layanan.";
        }
        List<PublicOutageItemDto> outages = findCustomerActiveOutages(org.getId(), customer);
        List<PublicMaintenanceItemDto> maints = findCustomerUpcomingMaintenances(org.getId(), customer);

        if (outages.isEmpty() && maints.isEmpty()) {
            return String.format(
                    "🟢 *Status Jaringan Area Anda: NORMAL*\nTidak ada gangguan massal atau jadwal pemeliharaan di klaster %s saat ini.\nJika koneksi Anda bermasalah, ketik *TIKET <keluhan>* untuk melapor ke NOC.",
                    customer.getOdp() != null ? customer.getOdp().getCode() : org.getName()
            );
        }

        StringBuilder sb = new StringBuilder();
        if (!outages.isEmpty()) {
            sb.append("🔴 *Gangguan Jaringan Terdeteksi di Klaster Anda*\n");
            for (PublicOutageItemDto o : outages) {
                sb.append(String.format("• *%s* [%s · %s] — Node %s\n", o.title(), o.severity(), o.status(), o.rootAssetCode()));
            }
            sb.append("Tim teknis kami sedang melakukan penanganan pemulihan.\n");
        }
        if (!maints.isEmpty()) {
            sb.append("\n🛠️ *Jadwal Pemeliharaan Terdekat*\n");
            for (PublicMaintenanceItemDto m : maints) {
                sb.append(String.format("• *%s* (%s s/d %s)\n", m.title(), m.scheduledStart(), m.scheduledEnd()));
            }
        }
        return sb.toString().trim();
    }

    private String buildBotStatusReply(Organization org, Customer customer) {
        SubscriberSubscription sub = subscriptionRepository
                .findNonTerminatedByOrgAndCustomerId(org.getId(), customer.getId())
                .orElse(null);
        List<Task> tickets = taskRepository.findSubscriberTicketsByOrgAndCustomer(org.getId(), customer.getId().toString());
        long openCount = tickets.stream()
                .filter(t -> t.getStatus() != TaskStatus.RESOLVED && t.getStatus() != TaskStatus.CLOSED)
                .count();

        String planLabel = sub != null && sub.getPlan() != null
                ? sub.getPlan().getName() + " (" + sub.getPlan().getDownloadMbps() + "/" + sub.getPlan().getUploadMbps() + " Mbps)"
                : "Standar";
        String subStatus = sub != null ? sub.getStatus() : (customer.getStatus() != null ? customer.getStatus() : "ACTIVE");

        return String.format(
                "📡 *Status Layanan %s*\nPelanggan: *%s* (%s)\nPaket: *%s*\nStatus Koneksi: *%s*\nODP: %s\nTiket Aktif: *%d*",
                org.getName(),
                customer.getName() != null ? customer.getName() : customer.getCode(),
                customer.getCode(),
                planLabel,
                subStatus,
                customer.getOdp() != null ? customer.getOdp().getCode() : "-",
                openCount
        );
    }

    // =========================================================================
    // 5. INTERNAL HELPERS (ZERO-TRUST, OUTAGE RADAR, TICKETS & NORMALIZATION)
    // =========================================================================

    private Task createSubscriberTicketInternal(
            Organization org,
            Customer customer,
            TenantSelfCareConfig cfg,
            String title,
            String description,
            String priorityRaw,
            String source) {
        // Serialize concurrent self-service ticket submissions per customer (PESSIMISTIC_WRITE)
        // to prevent race conditions bypassing maxOpenTicketsPerCustomer.
        customerRepository.findByIdAndOrganizationIdForUpdate(customer.getId(), org.getId());

        int maxOpen = cfg.getMaxOpenTicketsPerCustomer() != null ? cfg.getMaxOpenTicketsPerCustomer() : 3;
        long openCount = taskRepository.countOpenSubscriberTicketsByOrgAndCustomer(
                org.getId(), customer.getId().toString());
        if (openCount >= maxOpen) {
            throw new ResponseStatusException(
                    HttpStatus.TOO_MANY_REQUESTS,
                    "Maximum open trouble tickets reached (" + maxOpen + "). Please wait for existing tickets to be resolved."
            );
        }

        TaskPriority priority = TaskPriority.NORMAL;
        if ("HIGH".equalsIgnoreCase(priorityRaw) || "URGENT".equalsIgnoreCase(priorityRaw)) {
            priority = TaskPriority.HIGH;
        }

        String descBody = StringUtils.hasText(description) ? description.trim() : title;
        String enrichedDescription = String.format(
                "[%s SELF-CARE] Subscriber: %s (%s) | ODP: %s\n\n%s",
                source,
                customer.getName() != null ? customer.getName() : customer.getCode(),
                customer.getCode(),
                customer.getOdp() != null ? customer.getOdp().getCode() : "-",
                descBody
        );

        var customerProject = resolveCustomerProject(customer);
        String resolvedTicketSource = "WA_BOT".equalsIgnoreCase(source) ? "WA_BOT" : "SELF_CARE_PORTAL";

        Task task = Task.builder()
                .organization(org)
                .projectId(customerProject != null ? customerProject.getId() : null)
                .ticketSource(resolvedTicketSource)
                .type(TaskType.TICKET)
                .status(TaskStatus.TODO)
                .priority(priority)
                .scope(TaskScope.TENANT_INTERNAL)
                .title(truncate(title, 480))
                .description(enrichedDescription)
                .reporterId("subscriber:" + customer.getCode())
                .referenceType("CUSTOMER")
                .referenceId(customer.getId().toString())
                .locationGeom(customer.getGeom())
                .build();
        return taskRepository.save(task);
    }

    private List<PublicOutageItemDto> findCustomerActiveOutages(UUID orgId, Customer customer) {
        List<NetworkOutage> active = outageRepository.findActiveByOrganizationId(orgId);
        if (active.isEmpty()) {
            return List.of();
        }

        Set<UUID> upstreamAssetIds = collectCustomerUpstreamAssetIds(customer);
        String customerIdStr = customer.getId().toString();
        List<PublicOutageItemDto> matches = new ArrayList<>();

        for (NetworkOutage outage : active) {
            boolean directAffected = outage.getAffectedCustomerIdsJson() != null
                    && outage.getAffectedCustomerIdsJson().contains(customerIdStr);
            boolean assetAffected = outage.getRootAssetId() != null
                    && upstreamAssetIds.contains(outage.getRootAssetId());
            if (directAffected || assetAffected) {
                matches.add(new PublicOutageItemDto(
                        outage.getId(),
                        outage.getTitle(),
                        outage.getSeverity(),
                        outage.getStatus(),
                        outage.getRootAssetCode(),
                        outage.getRootAssetType(),
                        outage.getDescription(),
                        outage.getStartedAt(),
                        outage.getReportedCustomerCount() != null ? outage.getReportedCustomerCount() : 0
                ));
            }
        }
        return matches;
    }

    private Set<UUID> collectCustomerUpstreamAssetIds(Customer customer) {
        Set<UUID> ids = new HashSet<>();
        ODP odp = customer.getOdp();
        if (odp != null) {
            ids.add(odp.getId());
            ODC odc = odp.getOdc();
            if (odc != null) {
                ids.add(odc.getId());
                if (odc.getPonPort() != null) {
                    ids.add(odc.getPonPort().getId());
                }
                OLT olt = odc.getOlt();
                if (olt != null) {
                    ids.add(olt.getId());
                    if (olt.getPop() != null) {
                        ids.add(olt.getPop().getId());
                    }
                }
            }
        }
        return ids;
    }

    private List<PublicMaintenanceItemDto> findCustomerUpcomingMaintenances(UUID orgId, Customer customer) {
        UUID projectId = customer.getProject() != null ? customer.getProject().getId() : null;
        return maintenanceRepository.findUpcomingByOrgAndOptionalProject(orgId, projectId, LocalDateTime.now())
                .stream()
                .map(m -> new PublicMaintenanceItemDto(
                        m.getId(),
                        m.getTitle(),
                        m.getStatus(),
                        m.getTargetAssetCode(),
                        m.getDescription(),
                        m.getScheduledStart(),
                        m.getScheduledEnd()
                ))
                .toList();
    }

    private SubscriberPortalSession resolveActiveSession(String rawToken, String clientIp, boolean recordHeartbeat) {
        if (!StringUtils.hasText(rawToken)) {
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Subscriber portal token is required.");
        }
        String hash = sha256Hex(rawToken.trim());
        SubscriberPortalSession session = sessionRepository.findByTokenHashWithRelations(hash)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Invalid or expired portal link."));
        LocalDateTime now = LocalDateTime.now();
        if (session.getRevokedAt() != null || session.getExpiresAt().isBefore(now)) {
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Portal session has expired or been revoked.");
        }
        if (recordHeartbeat) {
            String safeIp = StringUtils.hasText(clientIp) ? truncate(clientIp.trim(), 64) : null;
            sessionRepository.touchLastSeenIfStale(session.getId(), now, now.minusSeconds(60), safeIp);
        }
        return session;
    }

    private IssuedSessionInternal createPortalSession(
            Organization org,
            Customer customer,
            String authMethod,
            String issuedBy,
            String clientIp,
            String userAgent,
            int ttlHours) {
        byte[] randomBytes = new byte[32];
        SECURE_RANDOM.nextBytes(randomBytes);
        String rawToken = TOKEN_PREFIX + Base64.getUrlEncoder().withoutPadding().encodeToString(randomBytes);
        String tokenHash = sha256Hex(rawToken);
        String tokenPrefix = rawToken.substring(0, Math.min(rawToken.length(), 14)) + "...";

        SubscriberPortalSession session = SubscriberPortalSession.builder()
                .organization(org)
                .customer(customer)
                .tokenHash(tokenHash)
                .tokenPrefix(tokenPrefix)
                .authMethod(authMethod)
                .issuedBy(truncate(issuedBy, 120))
                .clientIp(trimToNull(clientIp, 64))
                .userAgent(trimToNull(userAgent, 255))
                .expiresAt(LocalDateTime.now().plusHours(ttlHours))
                .build();
        return new IssuedSessionInternal(sessionRepository.save(session), rawToken);
    }

    private WaBotInteractionLog saveBotLog(
            Organization org,
            Customer customer,
            String waMessageId,
            String channel,
            String senderPhoneMasked,
            String commandKey,
            String inboundPreview,
            String replyPreview,
            UUID linkedTaskId,
            int processingMs,
            String status,
            String errorMessage) {
        WaBotInteractionLog entity = WaBotInteractionLog.builder()
                .organization(org)
                .customer(customer)
                .waMessageId(waMessageId)
                .direction("INBOUND")
                .channel(channel)
                .senderPhoneMasked(senderPhoneMasked)
                .commandKey(commandKey)
                .inboundPreview(truncate(inboundPreview, 480))
                .replyPreview(replyPreview)
                .linkedTaskId(linkedTaskId)
                .processingMs(Math.max(0, processingMs))
                .status(status)
                .errorMessage(errorMessage)
                .build();
        return botLogRepository.save(entity);
    }

    private Optional<Customer> findCustomerByPhone(UUID orgId, String normalizedDigits) {
        if (!StringUtils.hasText(normalizedDigits)) {
            return Optional.empty();
        }
        return customerRepository.findByOrganizationIdOrderByNameAsc(orgId).stream()
                .filter(c -> StringUtils.hasText(c.getPhone())
                        && normalizePhoneE164Digits(c.getPhone()).equals(normalizedDigits))
                .findFirst();
    }

    public static ParsedCommand parseBotCommand(String rawText) {
        if (!StringUtils.hasText(rawText)) {
            return new ParsedCommand("MENU", "");
        }
        String trimmed = rawText.trim();
        if (trimmed.startsWith("/")) {
            trimmed = trimmed.substring(1).trim();
        }
        String[] split = trimmed.split("\\s+", 2);
        String verb = split[0].toUpperCase(Locale.ROOT);
        String arg = split.length > 1 ? split[1].trim() : "";

        return switch (verb) {
            case "TAGIHAN", "BILL", "INVOICE", "CEKTAGIHAN" -> new ParsedCommand("TAGIHAN", arg);
            case "BAYAR", "PAY", "PAYMENT", "LINK" -> new ParsedCommand("BAYAR", arg);
            case "GANGGUAN", "OUTAGE", "RADAR", "MAINTENANCE" -> new ParsedCommand("GANGGUAN", arg);
            case "TIKET", "TICKET", "LAPOR", "REPORT", "COMPLAINT" -> new ParsedCommand("TIKET", arg);
            case "STATUS", "AKUN", "ACCOUNT", "PROFILE" -> new ParsedCommand("STATUS", arg);
            default -> new ParsedCommand("MENU", arg);
        };
    }

    public static String normalizePhoneE164Digits(String raw) {
        if (!StringUtils.hasText(raw)) {
            return "";
        }
        String digits = raw.replaceAll("\\D", "");
        if (digits.startsWith("00")) {
            digits = digits.substring(2);
        }
        if (digits.startsWith("0")) {
            digits = "62" + digits.substring(1);
        }
        return digits;
    }

    public boolean hasSelfCareEntitlement(Organization org) {
        if (org == null) return false;
        if (Boolean.TRUE.equals(org.getIsPlatformRoot())) return true;
        return packageSubscriptionService != null
                && packageSubscriptionService.hasActiveFeature(org.getId(), SELF_CARE_FEATURE_KEY);
    }

    private void assertSelfCareUnlocked(Organization org) {
        if (!hasSelfCareEntitlement(org)) {
            throw new ResponseStatusException(
                    HttpStatus.FORBIDDEN,
                    "Customer Self-Care Portal & WhatsApp Bot (PKG_SUBSCRIBER_SELF_CARE) is required."
            );
        }
    }

    private TenantSelfCareConfig assertPublicPortalActive(Organization org) {
        if (!hasSelfCareEntitlement(org)) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN,
                    "Customer Self-Care Portal is not enabled for this organization.");
        }
        TenantSelfCareConfig cfg = resolveEffectiveConfig(org);
        if (!Boolean.TRUE.equals(cfg.getPortalEnabled())) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN,
                    "Customer Self-Care Portal is temporarily disabled.");
        }
        return cfg;
    }

    private TenantSelfCareConfig resolveEffectiveConfig(Organization org) {
        return selfCareConfigRepository.findFirstByOrganizationId(org.getId())
                .orElseGet(() -> buildDefaultConfig(org));
    }

    private TenantSelfCareConfig buildDefaultConfig(Organization org) {
        return TenantSelfCareConfig.builder()
                .organization(org)
                .portalEnabled(Boolean.TRUE)
                .waBotEnabled(Boolean.TRUE)
                .allowSelfTicket(Boolean.TRUE)
                .allowOutageRadar(Boolean.TRUE)
                .allowOnlinePayment(Boolean.TRUE)
                .maxOpenTicketsPerCustomer(3)
                .sessionTtlHours(24)
                .magicLinkTtlHours(168)
                .build();
    }

    private Organization requireCurrentOrg() {
        UUID orgId = OrganizationContext.getOrganizationId();
        if (orgId == null) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Organization context is required.");
        }
        return organizationRepository.findById(orgId)
                .orElseThrow(() -> new EntityNotFoundException("Organization not found: " + orgId));
    }

    private Organization resolveOrgBySlug(String slug) {
        if (!StringUtils.hasText(slug)) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Organization not found.");
        }
        return organizationRepository.findBySlug(slug.trim().toLowerCase(Locale.ROOT))
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Organization not found."));
    }

    private String buildPortalBaseUrl(String slug) {
        String cleanSlug = StringUtils.hasText(slug) ? slug.trim().toLowerCase(Locale.ROOT) : "tenant";
        String domain = StringUtils.hasText(tenantBaseDomain) ? tenantBaseDomain.trim() : "kdua.net";
        return "https://" + cleanSlug + "." + domain + "/portal/" + cleanSlug;
    }

    private String buildPortalMagicUrl(String slug, String rawToken) {
        return buildPortalBaseUrl(slug) + "?token=" + rawToken;
    }

    private String buildWaWebhookUrl(String slug) {
        String cleanSlug = StringUtils.hasText(slug) ? slug.trim().toLowerCase(Locale.ROOT) : "tenant";
        String domain = StringUtils.hasText(tenantBaseDomain) ? tenantBaseDomain.trim() : "kdua.net";
        return "https://" + cleanSlug + "." + domain + "/api/v1/wa/webhook";
    }

    private SelfCareConfigDto toConfigDto(Organization org, TenantSelfCareConfig cfg, TenantPaymentConfig payCfg) {
        boolean waConfigured = StringUtils.hasText(payCfg.getWaPhoneNumberId())
                && StringUtils.hasText(payCfg.getWaAccessTokenEnc());
        boolean pgConfigured = Boolean.TRUE.equals(payCfg.getIsActive())
                && StringUtils.hasText(payCfg.getApiKeyEnc());
        return new SelfCareConfigDto(
                cfg.getId(),
                org.getSlug(),
                buildPortalBaseUrl(org.getSlug()),
                buildWaWebhookUrl(org.getSlug()),
                Boolean.TRUE.equals(cfg.getPortalEnabled()),
                Boolean.TRUE.equals(cfg.getWaBotEnabled()),
                Boolean.TRUE.equals(cfg.getAllowSelfTicket()),
                Boolean.TRUE.equals(cfg.getAllowOutageRadar()),
                Boolean.TRUE.equals(cfg.getAllowOnlinePayment()),
                cfg.getMaxOpenTicketsPerCustomer() != null ? cfg.getMaxOpenTicketsPerCustomer() : 3,
                cfg.getSessionTtlHours() != null ? cfg.getSessionTtlHours() : 24,
                cfg.getMagicLinkTtlHours() != null ? cfg.getMagicLinkTtlHours() : 168,
                cfg.getWelcomeMessage(),
                cfg.getSupportHotline(),
                cfg.getCustomPortalBanner(),
                parseBotCommandsJson(cfg.getWaBotCommandsJson()),
                waConfigured,
                payCfg.getWaPhoneNumberId(),
                pgConfigured,
                payCfg.getProvider(),
                hasSelfCareEntitlement(org),
                Boolean.TRUE.equals(cfg.getSuppressTicketsDuringActiveOutage()),
                cfg.getSessionRetentionDays() != null ? cfg.getSessionRetentionDays() : 30,
                cfg.getBotLogRetentionDays() != null ? cfg.getBotLogRetentionDays() : 30,
                cfg.getResolvedTicketArchiveDays() != null ? cfg.getResolvedTicketArchiveDays() : 90,
                Boolean.TRUE.equals(cfg.getAutoArchiveResolvedTickets()),
                cfg.getUpdatedAt()
        );
    }

    private PortalSessionDto toSessionDto(SubscriberPortalSession s) {
        Customer c = s.getCustomer();
        var proj = resolveCustomerProject(c);
        String odpCode = (c != null && c.getOdp() != null) ? c.getOdp().getCode() : null;
        String status = s.getRevokedAt() != null
                ? "REVOKED"
                : (s.getExpiresAt().isBefore(LocalDateTime.now()) ? "EXPIRED" : "ACTIVE");
        return new PortalSessionDto(
                s.getId(),
                c != null ? c.getId() : null,
                c != null ? c.getCode() : "-",
                c != null && c.getName() != null ? c.getName() : "-",
                c != null ? maskPhone(c.getPhone()) : null,
                proj != null ? proj.getId() : null,
                proj != null ? proj.getName() : null,
                odpCode,
                s.getTokenPrefix(),
                s.getAuthMethod(),
                s.getIssuedBy(),
                s.getClientIp(),
                status,
                s.getExpiresAt(),
                s.getRevokedAt(),
                s.getLastSeenAt(),
                s.getCreatedAt()
        );
    }

    private WaBotLogDto toBotLogDto(WaBotInteractionLog l) {
        Customer c = l.getCustomer();
        var proj = resolveCustomerProject(c);
        String odpCode = (c != null && c.getOdp() != null) ? c.getOdp().getCode() : null;
        return new WaBotLogDto(
                l.getId(),
                c != null ? c.getId() : null,
                c != null ? c.getCode() : null,
                c != null ? c.getName() : null,
                proj != null ? proj.getId() : null,
                proj != null ? proj.getName() : null,
                odpCode,
                l.getWaMessageId(),
                l.getChannel(),
                l.getSenderPhoneMasked(),
                l.getCommandKey(),
                l.getInboundPreview(),
                l.getReplyPreview(),
                l.getLinkedTaskId(),
                proj != null ? proj.getId() : null,
                l.getProcessingMs() != null ? l.getProcessingMs() : 0,
                l.getStatus(),
                l.getErrorMessage(),
                l.getCreatedAt()
        );
    }

    private com.company.ftthgis.domain.tenant.entity.Project resolveCustomerProject(Customer c) {
        if (c == null) return null;
        if (c.getProject() != null) return c.getProject();
        if (c.getZone() != null && c.getZone().getProject() != null) return c.getZone().getProject();
        return null;
    }

    private LocalDateTime resolveDateRangeSince(String dateRange) {
        if (!StringUtils.hasText(dateRange) || "ALL".equalsIgnoreCase(dateRange)) {
            return null;
        }
        return switch (dateRange.trim().toLowerCase(Locale.ROOT)) {
            case "24h" -> LocalDateTime.now().minusHours(24);
            case "7d" -> LocalDateTime.now().minusDays(7);
            case "30d" -> LocalDateTime.now().minusDays(30);
            case "90d" -> LocalDateTime.now().minusDays(90);
            default -> null;
        };
    }

    /** Neutralizes spreadsheet formula injection (CWE-1236) and escapes CSV quotes/newlines. */
    private static String csvCell(String raw) {
        if (raw == null) return "\"\"";
        String cleaned = raw.replace("\r", " ").replace("\n", " ");
        String trimmedStart = cleaned.stripLeading();
        if (!trimmedStart.isEmpty() && "=+-@\t\r".indexOf(trimmedStart.charAt(0)) >= 0) {
            cleaned = "'" + cleaned;
        }
        return "\"" + cleaned.replace("\"", "\"\"") + "\"";
    }

    private PublicSubscriberTicketDto toPublicTicketDto(Task t) {
        return new PublicSubscriberTicketDto(
                t.getId(),
                formatTicketRef(t.getId()),
                t.getTitle(),
                t.getDescription(),
                t.getStatus() != null ? t.getStatus().name() : "TODO",
                t.getPriority() != null ? t.getPriority().name() : "NORMAL",
                t.getCreatedAt(),
                t.getResolvedAt()
        );
    }

    private static List<String> parseBotCommandsJson(String rawJson) {
        if (!StringUtils.hasText(rawJson)) {
            return DEFAULT_BOT_COMMANDS;
        }
        String trimmed = rawJson.trim();
        if (!trimmed.startsWith("[") || !trimmed.endsWith("]")) {
            return DEFAULT_BOT_COMMANDS;
        }
        String inner = trimmed.substring(1, trimmed.length() - 1).trim();
        if (inner.isEmpty()) {
            return DEFAULT_BOT_COMMANDS;
        }
        List<String> parsed = Arrays.stream(inner.split(","))
                .map(s -> s.replace("\"", "").trim().toUpperCase(Locale.ROOT))
                .filter(StringUtils::hasText)
                .distinct()
                .toList();
        return parsed.isEmpty() ? DEFAULT_BOT_COMMANDS : parsed;
    }

    private static String formatTicketRef(UUID taskId) {
        if (taskId == null) return "TKT-000000";
        return "TKT-" + taskId.toString().substring(0, 8).toUpperCase(Locale.ROOT);
    }

    private static String currentActor() {
        Authentication auth = SecurityContextHolder.getContext().getAuthentication();
        return auth != null && StringUtils.hasText(auth.getName()) ? auth.getName() : "system";
    }

    private static int elapsedMs(long startNs) {
        return (int) Math.max(0L, (System.nanoTime() - startNs) / 1_000_000L);
    }

    private static String trimToNull(String val, int maxLen) {
        if (!StringUtils.hasText(val)) return null;
        String t = val.trim();
        return t.length() > maxLen ? t.substring(0, maxLen) : t;
    }

    private static String truncate(String val, int maxLen) {
        if (val == null) return "";
        return val.length() > maxLen ? val.substring(0, maxLen) : val;
    }

    public static String sha256Hex(String input) {
        try {
            MessageDigest md = MessageDigest.getInstance("SHA-256");
            byte[] bytes = md.digest(input.getBytes(StandardCharsets.UTF_8));
            StringBuilder sb = new StringBuilder(bytes.length * 2);
            for (byte b : bytes) sb.append(String.format("%02x", b));
            return sb.toString();
        } catch (Exception ex) {
            throw new IllegalStateException("SHA-256 failure", ex);
        }
    }

    public static String maskName(String name) {
        if (!StringUtils.hasText(name)) return "Subscriber";
        String[] parts = name.trim().split("\\s+");
        StringBuilder sb = new StringBuilder();
        for (int i = 0; i < parts.length; i++) {
            if (i > 0) sb.append(' ');
            String w = parts[i];
            if (w.length() <= 1) sb.append(w);
            else sb.append(w.charAt(0)).append("*".repeat(Math.min(w.length() - 1, 5)));
        }
        return sb.toString();
    }

    public static String maskPhone(String phone) {
        if (!StringUtils.hasText(phone)) return "****";
        String clean = phone.trim();
        if (clean.length() <= 4) return "****";
        return clean.substring(0, Math.min(4, clean.length() - 2)) + "****" + clean.substring(clean.length() - 2);
    }

    public static String maskCode(String code) {
        if (!StringUtils.hasText(code)) return "SUB-***";
        String clean = code.trim();
        if (clean.length() <= 3) return "***";
        return clean.substring(0, Math.min(5, clean.length() - 1)) + "***" + clean.substring(clean.length() - 1);
    }

    public record ParsedCommand(String commandKey, String argument) {}

    private record IssuedSessionInternal(SubscriberPortalSession session, String rawToken) {}

    private record BotExecutionResult(
            String commandKey,
            String replyText,
            UUID linkedTaskId,
            String status,
            WaBotInteractionLog logEntity
    ) {}
}
