package com.company.ftthgis.domain.bss.service;

import com.company.ftthgis.config.logging.AuditRequired;
import com.company.ftthgis.config.tenant.OrganizationContext;
import com.company.ftthgis.domain.bss.dto.PublicInvoicePayDto;
import com.company.ftthgis.domain.bss.dto.SubscriberInvoiceDto;
import com.company.ftthgis.domain.bss.dto.SubscriberPaymentDto;
import com.company.ftthgis.domain.bss.entity.*;
import com.company.ftthgis.domain.bss.event.InvoiceOverdueIsolateEvent;
import com.company.ftthgis.domain.bss.event.InvoicePaidEvent;
import com.company.ftthgis.domain.bss.repository.*;
import com.company.ftthgis.domain.network.entity.Customer;
import com.company.ftthgis.domain.network.repository.CustomerRepository;
import com.company.ftthgis.domain.tenant.entity.Organization;
import com.company.ftthgis.domain.tenant.repository.OrganizationRepository;
import com.company.ftthgis.service.TenantPackageSubscriptionService;
import com.company.ftthgis.service.WhatsAppGatewayClient;
import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.persistence.EntityNotFoundException;
import jakarta.persistence.criteria.JoinType;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.domain.Specification;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.util.StringUtils;
import org.springframework.web.server.ResponseStatusException;

import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import java.math.BigDecimal;
import java.math.RoundingMode;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.time.Duration;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.YearMonth;
import java.time.format.DateTimeFormatter;
import java.util.*;

@Service
@RequiredArgsConstructor
@Transactional
@Slf4j
public class SubscriberBillingService {

    private static final SecureRandom SECURE_RANDOM = new SecureRandom();
    private static final Set<String> ALLOWED_MANUAL_METHODS = Set.of("CASH", "BANK_TRANSFER");

    private final SubscriberInvoiceRepository invoiceRepository;
    private final SubscriberPaymentRepository paymentRepository;
    private final SubscriberSubscriptionRepository subscriptionRepository;
    private final CustomerRepository customerRepository;
    private final OrganizationRepository organizationRepository;
    private final TenantPaymentConfigService configService;
    private final TenantPackageSubscriptionService packageSubscriptionService;
    private final CustomerBillingGatewayClient gatewayClient;
    private final WhatsAppGatewayClient whatsAppGatewayClient;
    private final ApplicationEventPublisher eventPublisher;
    private final ObjectMapper objectMapper;

    @Autowired(required = false)
    private StringRedisTemplate redisTemplate;

    // =========================================================================
    // 1. INVOICE LISTING, KPI SUMMARY & LIFECYCLE
    // =========================================================================

    @Transactional(readOnly = true)
    public Page<SubscriberInvoiceDto> listInvoices(
            UUID projectId,
            String status,
            String billingPeriod,
            String search,
            Pageable pageable) {
        UUID orgId = requireOrgId();
        Specification<SubscriberInvoice> spec = (root, query, cb) -> {
            var pred = cb.equal(root.get("organization").get("id"), orgId);
            if (projectId != null) {
                pred = cb.and(pred, cb.equal(root.get("project").get("id"), projectId));
            }
            if (StringUtils.hasText(status)) {
                pred = cb.and(pred, cb.equal(cb.upper(root.get("status")), status.trim().toUpperCase(Locale.ROOT)));
            }
            if (StringUtils.hasText(billingPeriod)) {
                pred = cb.and(pred, cb.equal(root.get("billingPeriod"), billingPeriod.trim()));
            }
            if (StringUtils.hasText(search)) {
                String pattern = "%" + search.trim().toLowerCase(Locale.ROOT) + "%";
                var custJoin = root.join("customer", JoinType.LEFT);
                var subJoin = root.join("subscription", JoinType.LEFT);
                pred = cb.and(pred, cb.or(
                        cb.like(cb.lower(root.get("invoiceNumber")), pattern),
                        cb.like(cb.lower(root.get("billingPeriod")), pattern),
                        cb.like(cb.lower(root.get("planNameSnapshot")), pattern),
                        cb.like(cb.lower(cb.coalesce(custJoin.get("code"), "")), pattern),
                        cb.like(cb.lower(cb.coalesce(custJoin.get("name"), "")), pattern),
                        cb.like(cb.lower(cb.coalesce(subJoin.get("contractNumber"), "")), pattern)
                ));
            }
            return pred;
        };
        return invoiceRepository.findAll(spec, pageable).map(this::toInvoiceDto);
    }

    @Transactional(readOnly = true)
    public Map<String, Object> getInvoiceSummary(UUID projectId) {
        UUID orgId = requireOrgId();
        List<SubscriberInvoice> all = invoiceRepository.findAllByOrgAndOptionalProject(orgId, projectId);

        BigDecimal totalInvoiced = BigDecimal.ZERO;
        BigDecimal totalCollected = BigDecimal.ZERO;
        BigDecimal effectiveCollectedForRate = BigDecimal.ZERO;
        BigDecimal totalOutstanding = BigDecimal.ZERO;
        long paidCount = 0;
        long unpaidCount = 0;
        long overdueCount = 0;
        long partialCount = 0;
        long voidCount = 0;

        for (SubscriberInvoice inv : all) {
            String st = inv.getStatus() != null ? inv.getStatus().toUpperCase(Locale.ROOT) : "UNPAID";
            if ("VOID".equals(st)) {
                voidCount++;
                continue;
            }
            BigDecimal total = inv.getTotalAmount() != null ? inv.getTotalAmount() : BigDecimal.ZERO;
            BigDecimal paid = inv.getPaidAmount() != null ? inv.getPaidAmount() : BigDecimal.ZERO;
            totalInvoiced = totalInvoiced.add(total);
            totalCollected = totalCollected.add(paid);
            effectiveCollectedForRate = effectiveCollectedForRate.add(paid.min(total));
            BigDecimal rem = total.subtract(paid).max(BigDecimal.ZERO);
            switch (st) {
                case "PAID" -> paidCount++;
                case "OVERDUE" -> {
                    overdueCount++;
                    totalOutstanding = totalOutstanding.add(rem);
                }
                case "PARTIAL" -> {
                    partialCount++;
                    totalOutstanding = totalOutstanding.add(rem);
                }
                default -> {
                    unpaidCount++;
                    totalOutstanding = totalOutstanding.add(rem);
                }
            }
        }

        double collectionRate = totalInvoiced.compareTo(BigDecimal.ZERO) > 0
                ? effectiveCollectedForRate.multiply(BigDecimal.valueOf(100))
                .divide(totalInvoiced, 1, RoundingMode.HALF_UP).doubleValue()
                : 0.0;

        boolean hasBssFeature = packageSubscriptionService != null
                && packageSubscriptionService.hasActiveFeature(orgId, IspServicePlanService.BSS_BILLING_FEATURE_KEY);

        Map<String, Object> out = new LinkedHashMap<>();
        out.put("totalInvoices", all.size() - voidCount);
        out.put("paidCount", paidCount);
        out.put("unpaidCount", unpaidCount);
        out.put("overdueCount", overdueCount);
        out.put("partialCount", partialCount);
        out.put("voidCount", voidCount);
        out.put("totalInvoiced", totalInvoiced);
        out.put("totalCollected", totalCollected);
        out.put("totalOutstanding", totalOutstanding);
        out.put("collectionRatePercent", collectionRate);
        out.put("hasBssSuiteFeature", hasBssFeature);
        return out;
    }

    @AuditRequired(
            action = "SUBSCRIBER_INVOICE_CREATED",
            resourceType = "SUBSCRIBER_INVOICE",
            logGroup = "BSS",
            scope = "PROJECT",
            category = "BILLING"
    )
    public SubscriberInvoiceDto createManualInvoice(
            UUID subscriptionId,
            String billingPeriod,
            BigDecimal discountAmount,
            BigDecimal lateFeeAmount,
            LocalDate customDueDate,
            String notes) {
        UUID orgId = requireOrgId();
        assertBssFeatureUnlocked(orgId);
        if (subscriptionId == null) {
            throw new IllegalArgumentException("Subscription ID is required.");
        }

        SubscriberSubscription sub = subscriptionRepository.findByIdAndOrganizationId(subscriptionId, orgId)
                .orElseThrow(() -> new EntityNotFoundException("Subscription not found: " + subscriptionId));
        if ("TERMINATED".equalsIgnoreCase(sub.getStatus())) {
            throw new IllegalArgumentException("Cannot issue an invoice for a TERMINATED subscription.");
        }

        String period = normalizeBillingPeriod(billingPeriod);
        if (invoiceRepository.existsNonVoidByOrgSubAndPeriod(orgId, sub.getId(), period)) {
            throw new ResponseStatusException(
                    HttpStatus.CONFLICT,
                    "An active invoice already exists for contract " + sub.getContractNumber() + " in period " + period + "."
            );
        }

        Organization org = sub.getOrganization();
        TenantPaymentConfig cfg = configService.resolveEffectiveConfig(org);
        SubscriberInvoice inv = buildInvoiceForSubscription(org, sub, cfg, period, discountAmount, lateFeeAmount, customDueDate, notes);
        return toInvoiceDto(invoiceRepository.save(inv));
    }

    @AuditRequired(
            action = "SUBSCRIBER_BILLING_CYCLE_GENERATED",
            resourceType = "SUBSCRIBER_INVOICE",
            logGroup = "BSS",
            scope = "ORGANIZATION",
            category = "BILLING"
    )
    public Map<String, Object> generateMonthlyCycleForCurrentOrg(String billingPeriod) {
        UUID orgId = requireOrgId();
        assertBssFeatureUnlocked(orgId);
        Organization org = organizationRepository.findById(orgId)
                .orElseThrow(() -> new EntityNotFoundException("Organization not found: " + orgId));
        return generateMonthlyCycleForOrganization(org, billingPeriod);
    }

    public Map<String, Object> generateMonthlyCycleForOrganization(Organization org, String billingPeriod) {
        String period = normalizeBillingPeriod(billingPeriod);
        TenantPaymentConfig cfg = configService.resolveEffectiveConfig(org);
        List<SubscriberSubscription> subs = subscriptionRepository.findAllWithPlanByScope(org.getId(), null);

        int generated = 0;
        int skipped = 0;
        BigDecimal generatedTotal = BigDecimal.ZERO;

        for (SubscriberSubscription sub : subs) {
            String st = sub.getStatus() != null ? sub.getStatus().toUpperCase(Locale.ROOT) : "";
            if (!Set.of("ACTIVE", "ISOLATED").contains(st)) {
                continue;
            }
            if (invoiceRepository.existsNonVoidByOrgSubAndPeriod(org.getId(), sub.getId(), period)) {
                skipped++;
                continue;
            }
            SubscriberInvoice inv = buildInvoiceForSubscription(org, sub, cfg, period, BigDecimal.ZERO, BigDecimal.ZERO, null, null);
            invoiceRepository.save(inv);
            generated++;
            generatedTotal = generatedTotal.add(inv.getTotalAmount());
        }

        Map<String, Object> res = new LinkedHashMap<>();
        res.put("billingPeriod", period);
        res.put("generatedCount", generated);
        res.put("skippedExistingCount", skipped);
        res.put("generatedTotalAmount", generatedTotal);
        return res;
    }

    @AuditRequired(
            action = "SUBSCRIBER_OVERDUE_ENFORCEMENT_RUN",
            resourceType = "SUBSCRIBER_INVOICE",
            logGroup = "BSS",
            scope = "ORGANIZATION",
            category = "BILLING"
    )
    public Map<String, Object> runOverdueEnforcementForCurrentOrg() {
        UUID orgId = requireOrgId();
        assertBssFeatureUnlocked(orgId);
        Organization org = organizationRepository.findById(orgId)
                .orElseThrow(() -> new EntityNotFoundException("Organization not found: " + orgId));
        return runOverdueEnforcementForOrganization(org);
    }

    public Map<String, Object> runOverdueEnforcementForOrganization(Organization org) {
        LocalDate today = LocalDate.now();
        TenantPaymentConfig cfg = configService.resolveEffectiveConfig(org);
        List<SubscriberInvoice> candidates = invoiceRepository.findOverdueCandidatesByOrg(org.getId(), today.minusDays(1));

        int markedOverdue = 0;
        int autoIsolated = 0;

        for (SubscriberInvoice inv : candidates) {
            if (!"OVERDUE".equalsIgnoreCase(inv.getStatus())) {
                inv.setStatus("OVERDUE");
                // Apply configured flat late fee once when transitioning to OVERDUE
                if (cfg.getLateFeeAmount() != null
                        && cfg.getLateFeeAmount().compareTo(BigDecimal.ZERO) > 0
                        && (inv.getLateFeeAmount() == null || inv.getLateFeeAmount().compareTo(BigDecimal.ZERO) == 0)) {
                    inv.setLateFeeAmount(cfg.getLateFeeAmount());
                    inv.setTotalAmount(inv.getTotalAmount().add(cfg.getLateFeeAmount()));
                }
                invoiceRepository.save(inv);
                markedOverdue++;
            }

            SubscriberSubscription sub = inv.getSubscription();
            if (Boolean.TRUE.equals(cfg.getAutoIsolateOnOverdue())
                    && sub != null
                    && "ACTIVE".equalsIgnoreCase(sub.getStatus())) {
                int graceDays = sub.getPlan() != null && sub.getPlan().getGraceDays() != null
                        ? Math.max(0, sub.getPlan().getGraceDays())
                        : 7;
                LocalDate isolateThreshold = inv.getDueDate().plusDays(graceDays);
                if (today.isAfter(isolateThreshold)) {
                    sub.setStatus("ISOLATED");
                    sub.setIsolatedAt(LocalDateTime.now());
                    subscriptionRepository.save(sub);

                    Customer cust = inv.getCustomer();
                    if (cust != null) {
                        cust.setStatus("ISOLATED");
                        customerRepository.save(cust);
                    }

                    String isolirProfile = sub.getPlan() != null && StringUtils.hasText(sub.getPlan().getIsolationProfileName())
                            ? sub.getPlan().getIsolationProfileName()
                            : "ISOLIR_DEFAULT";

                    eventPublisher.publishEvent(new InvoiceOverdueIsolateEvent(
                            org.getId(),
                            inv.getProject() != null ? inv.getProject().getId() : null,
                            inv.getId(),
                            sub.getId(),
                            cust != null ? cust.getId() : null,
                            inv.getInvoiceNumber(),
                            isolirProfile
                    ));
                    autoIsolated++;
                }
            }
        }

        Map<String, Object> res = new LinkedHashMap<>();
        res.put("checkedCount", candidates.size());
        res.put("markedOverdueCount", markedOverdue);
        res.put("autoIsolatedCount", autoIsolated);
        return res;
    }

    @AuditRequired(
            action = "SUBSCRIBER_INVOICE_VOIDED",
            resourceType = "SUBSCRIBER_INVOICE",
            logGroup = "BSS",
            scope = "PROJECT",
            category = "BILLING",
            severity = "WARN",
            resourceIdExpression = "#invoiceId"
    )
    public SubscriberInvoiceDto voidInvoice(UUID invoiceId, String reason) {
        UUID orgId = requireOrgId();
        assertBssFeatureUnlocked(orgId);
        SubscriberInvoice inv = invoiceRepository.findByIdAndOrganizationId(invoiceId, orgId)
                .orElseThrow(() -> new EntityNotFoundException("Invoice not found: " + invoiceId));
        if ("PAID".equalsIgnoreCase(inv.getStatus())) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "Paid invoices cannot be voided.");
        }
        inv.setStatus("VOID");
        if (StringUtils.hasText(reason)) {
            String prev = StringUtils.hasText(inv.getNotes()) ? inv.getNotes() + "\n" : "";
            inv.setNotes(prev + "[VOID] " + reason.trim());
        }
        return toInvoiceDto(invoiceRepository.save(inv));
    }

    // =========================================================================
    // 2. PAYMENT RECORDING, BYO PG CHECKOUT & WHATSAPP REMINDERS
    // =========================================================================

    @AuditRequired(
            action = "SUBSCRIBER_PAYMENT_RECORDED",
            resourceType = "SUBSCRIBER_PAYMENT",
            logGroup = "BSS",
            scope = "PROJECT",
            category = "BILLING",
            resourceIdExpression = "#invoiceId"
    )
    public SubscriberPaymentDto recordManualPayment(
            UUID invoiceId,
            BigDecimal amount,
            String paymentMethod,
            String channelCode,
            String referenceNote) {
        UUID orgId = requireOrgId();
        assertBssFeatureUnlocked(orgId);

        SubscriberInvoice inv = invoiceRepository.findByIdAndOrganizationId(invoiceId, orgId)
                .orElseThrow(() -> new EntityNotFoundException("Invoice not found: " + invoiceId));
        if ("VOID".equalsIgnoreCase(inv.getStatus())) {
            throw new IllegalArgumentException("Cannot record payment for a VOID invoice.");
        }
        if ("PAID".equalsIgnoreCase(inv.getStatus())) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "Invoice " + inv.getInvoiceNumber() + " is already PAID.");
        }

        BigDecimal remaining = inv.getTotalAmount().subtract(inv.getPaidAmount()).max(BigDecimal.ZERO);
        BigDecimal effectiveAmount = (amount != null && amount.compareTo(BigDecimal.ZERO) > 0) ? amount : remaining;
        if (effectiveAmount.compareTo(BigDecimal.ZERO) <= 0) {
            throw new IllegalArgumentException("Payment amount must be strictly positive.");
        }
        if (effectiveAmount.compareTo(remaining) > 0) {
            throw new IllegalArgumentException(
                    "Payment amount (" + effectiveAmount.toPlainString()
                            + ") exceeds remaining invoice balance (" + remaining.toPlainString() + ").");
        }

        String method = StringUtils.hasText(paymentMethod) ? paymentMethod.trim().toUpperCase(Locale.ROOT) : "CASH";
        if (!ALLOWED_MANUAL_METHODS.contains(method)) {
            throw new IllegalArgumentException("Manual payment method must be CASH or BANK_TRANSFER.");
        }

        String actor = resolveActorName();
        String txId = "MAN-" + inv.getInvoiceNumber() + "-" + System.currentTimeMillis();
        SubscriberPayment payment = settleInvoicePaymentInternal(inv, effectiveAmount, method,
                StringUtils.hasText(channelCode) ? channelCode.trim().toUpperCase(Locale.ROOT) : method,
                txId, actor, referenceNote, null);
        return toPaymentDto(payment);
    }

    public SubscriberInvoiceDto createOnlineCheckoutLink(UUID invoiceId) {
        UUID orgId = requireOrgId();
        assertBssFeatureUnlocked(orgId);
        SubscriberInvoice inv = invoiceRepository.findByIdAndOrganizationId(invoiceId, orgId)
                .orElseThrow(() -> new EntityNotFoundException("Invoice not found: " + invoiceId));
        return generateOrReuseCheckoutLink(inv);
    }

    @AuditRequired(
            action = "SUBSCRIBER_WA_REMINDER_SENT",
            resourceType = "SUBSCRIBER_INVOICE",
            logGroup = "BSS",
            scope = "PROJECT",
            category = "BILLING",
            resourceIdExpression = "#invoiceId"
    )
    public Map<String, Object> sendWhatsAppReminder(UUID invoiceId) {
        UUID orgId = requireOrgId();
        assertBssFeatureUnlocked(orgId);
        SubscriberInvoice inv = invoiceRepository.findByIdAndOrganizationId(invoiceId, orgId)
                .orElseThrow(() -> new EntityNotFoundException("Invoice not found: " + invoiceId));
        boolean sent = dispatchWhatsAppInvoiceMessage(inv, false);
        Map<String, Object> res = new LinkedHashMap<>();
        res.put("invoiceNumber", inv.getInvoiceNumber());
        res.put("dispatched", sent);
        res.put("reminderCount", inv.getWaReminderCount());
        res.put("publicPayUrl", configService.buildPublicPayUrl(inv.getOrganization().getSlug(), inv.getPublicPayToken()));
        return res;
    }

    @Transactional(readOnly = true)
    public Page<SubscriberPaymentDto> listPayments(UUID projectId, String paymentMethod, String search, Pageable pageable) {
        UUID orgId = requireOrgId();
        Specification<SubscriberPayment> spec = (root, query, cb) -> {
            var pred = cb.equal(root.get("organization").get("id"), orgId);
            if (projectId != null) {
                pred = cb.and(pred, cb.equal(root.get("project").get("id"), projectId));
            }
            if (StringUtils.hasText(paymentMethod)) {
                pred = cb.and(pred, cb.equal(cb.upper(root.get("paymentMethod")), paymentMethod.trim().toUpperCase(Locale.ROOT)));
            }
            if (StringUtils.hasText(search)) {
                String pattern = "%" + search.trim().toLowerCase(Locale.ROOT) + "%";
                var invJoin = root.join("invoice", JoinType.LEFT);
                var custJoin = root.join("customer", JoinType.LEFT);
                pred = cb.and(pred, cb.or(
                        cb.like(cb.lower(cb.coalesce(root.get("externalTxId"), "")), pattern),
                        cb.like(cb.lower(cb.coalesce(invJoin.get("invoiceNumber"), "")), pattern),
                        cb.like(cb.lower(cb.coalesce(custJoin.get("code"), "")), pattern),
                        cb.like(cb.lower(cb.coalesce(custJoin.get("name"), "")), pattern)
                ));
            }
            return pred;
        };
        return paymentRepository.findAll(spec, pageable).map(this::toPaymentDto);
    }

    @Transactional(readOnly = true)
    public Map<String, Object> getPaymentSummary(UUID projectId) {
        UUID orgId = requireOrgId();
        List<SubscriberPayment> all = paymentRepository.findAllByOrgAndOptionalProject(orgId, projectId);
        BigDecimal totalSettled = BigDecimal.ZERO;
        BigDecimal onlinePgVolume = BigDecimal.ZERO;
        BigDecimal manualVolume = BigDecimal.ZERO;
        long settledCount = 0;

        for (SubscriberPayment p : all) {
            if (!"SETTLED".equalsIgnoreCase(p.getStatus())) continue;
            BigDecimal amt = p.getAmount() != null ? p.getAmount() : BigDecimal.ZERO;
            totalSettled = totalSettled.add(amt);
            settledCount++;
            if (ALLOWED_MANUAL_METHODS.contains(p.getPaymentMethod().toUpperCase(Locale.ROOT))) {
                manualVolume = manualVolume.add(amt);
            } else {
                onlinePgVolume = onlinePgVolume.add(amt);
            }
        }

        Map<String, Object> out = new LinkedHashMap<>();
        out.put("totalTransactions", all.size());
        out.put("settledCount", settledCount);
        out.put("totalSettledAmount", totalSettled);
        out.put("onlinePgAmount", onlinePgVolume);
        out.put("manualAmount", manualVolume);
        return out;
    }

    // =========================================================================
    // 3. PUBLIC MAGIC-LINK PORTAL (/api/v1/public/pay/{token})
    // =========================================================================

    @Transactional(readOnly = true)
    public PublicInvoicePayDto getPublicInvoiceByToken(String token) {
        SubscriberInvoice inv = resolveValidPublicInvoice(token);
        Organization org = inv.getOrganization();
        TenantPaymentConfig cfg = configService.resolveEffectiveConfig(org);
        boolean onlineEnabled = Boolean.TRUE.equals(cfg.getIsActive()) && StringUtils.hasText(cfg.getApiKeyEnc());
        return toPublicDto(inv, org, cfg, onlineEnabled);
    }

    public PublicInvoicePayDto initiatePublicCheckout(String token) {
        SubscriberInvoice inv = resolveValidPublicInvoice(token);
        if ("PAID".equalsIgnoreCase(inv.getStatus()) || "VOID".equalsIgnoreCase(inv.getStatus())) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "Invoice is already " + inv.getStatus() + ".");
        }
        SubscriberInvoiceDto updated = generateOrReuseCheckoutLink(inv);
        Organization org = inv.getOrganization();
        TenantPaymentConfig cfg = configService.resolveEffectiveConfig(org);
        PublicInvoicePayDto dto = toPublicDto(inv, org, cfg, true);
        dto.setGatewayCheckoutUrl(updated.getGatewayCheckoutUrl());
        dto.setGatewayProvider(updated.getGatewayProvider());
        return dto;
    }

    // =========================================================================
    // 4. MULTI-TENANT BYO PAYMENT GATEWAY WEBHOOK RECEIVER (STRICT AIR-GAP)
    // =========================================================================

    public Map<String, Object> handleProviderWebhook(
            String orgSlug,
            String providerParam,
            String rawBody,
            Map<String, String> headers) {

        if (!StringUtils.hasText(orgSlug) || !StringUtils.hasText(providerParam)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Organization slug and provider are required.");
        }
        String provider = providerParam.trim().toUpperCase(Locale.ROOT);
        if (!TenantPaymentConfigService.SUPPORTED_PROVIDERS.contains(provider)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Unsupported payment provider: " + provider);
        }

        Organization org = organizationRepository.findBySlug(orgSlug.trim().toLowerCase(Locale.ROOT))
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Organization not found."));

        TenantPaymentConfig cfg = configService.resolveEffectiveConfig(org);
        if (!Boolean.TRUE.equals(cfg.getIsActive()) || !provider.equalsIgnoreCase(cfg.getProvider())) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Payment gateway provider is not active for this organization.");
        }

        Map<String, Object> payload;
        try {
            payload = objectMapper.readValue(rawBody, new TypeReference<>() {});
        } catch (Exception ex) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Invalid webhook JSON payload.");
        }

        // Strict per-tenant cryptographic verification (fail-closed, constant-time)
        verifyTenantWebhookSignature(org.getId(), cfg, provider, rawBody, payload, headers);

        // Normalize provider-specific payload fields
        WebhookNormalized norm = extractNormalizedWebhook(provider, payload);
        if (!norm.isPaid()) {
            return Map.of("status", "ignored", "providerStatus", norm.rawStatus());
        }

        // Anti-replay idempotency check (Redis + DB)
        String idempKey = "bss:webhook:idemp:" + org.getId() + ":" + norm.externalTxId();
        if (paymentRepository.existsByOrganizationIdAndExternalTxId(org.getId(), norm.externalTxId())) {
            return Map.of("status", "already_processed", "externalTxId", norm.externalTxId());
        }
        if (redisTemplate != null) {
            Boolean acquired = redisTemplate.opsForValue().setIfAbsent(idempKey, "1", Duration.ofHours(24));
            if (Boolean.FALSE.equals(acquired)) {
                return Map.of("status", "already_processed", "externalTxId", norm.externalTxId());
            }
        }

        // Strictly scope invoice lookup to THIS organization ONLY (Anti Cross-Tenant Settlement)
        SubscriberInvoice inv = invoiceRepository.findByOrganizationIdAndInvoiceNumberIgnoreCase(org.getId(), norm.invoiceRef())
                .or(() -> invoiceRepository.findByOrganizationIdAndGatewayExternalId(org.getId(), norm.invoiceRef()))
                .orElseThrow(() -> new ResponseStatusException(
                        HttpStatus.NOT_FOUND,
                        "Invoice '" + norm.invoiceRef() + "' does not belong to organization '" + org.getSlug() + "'."
                ));

        if ("PAID".equalsIgnoreCase(inv.getStatus())) {
            return Map.of("status", "already_paid", "invoiceNumber", inv.getInvoiceNumber());
        }

        BigDecimal remaining = inv.getTotalAmount().subtract(inv.getPaidAmount()).max(BigDecimal.ZERO);
        BigDecimal paidAmt = (norm.amount() != null && norm.amount().compareTo(BigDecimal.ZERO) > 0)
                ? norm.amount()
                : remaining;

        String bodyHash = sha256Hex(rawBody);
        settleInvoicePaymentInternal(inv, paidAmt, provider, norm.channelCode(),
                norm.externalTxId(), "webhook:" + provider.toLowerCase(Locale.ROOT),
                "Settled via " + provider + " webhook", bodyHash);

        return Map.of(
                "status", "settled",
                "organization", org.getSlug(),
                "invoiceNumber", inv.getInvoiceNumber(),
                "externalTxId", norm.externalTxId()
        );
    }

    // =========================================================================
    // INTERNAL HELPERS
    // =========================================================================

    private SubscriberInvoiceDto generateOrReuseCheckoutLink(SubscriberInvoice inv) {
        if (StringUtils.hasText(inv.getGatewayCheckoutUrl()) && !"VOID".equalsIgnoreCase(inv.getStatus())) {
            return toInvoiceDto(inv);
        }
        Organization org = inv.getOrganization();
        TenantPaymentConfig cfg = configService.resolveEffectiveConfig(org);
        if (!Boolean.TRUE.equals(cfg.getIsActive())) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                    "Online payment gateway is not enabled in Customer Billing Settings.");
        }
        String apiKey = configService.decryptForOrg(org.getId(), cfg.getApiKeyEnc());
        String privateKey = configService.decryptForOrg(org.getId(), cfg.getPrivateKeyEnc());
        if (!StringUtils.hasText(apiKey)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                    "Payment gateway API key is not configured for " + cfg.getProvider() + ".");
        }

        BigDecimal remaining = inv.getTotalAmount().subtract(inv.getPaidAmount()).max(BigDecimal.ZERO);
        if (remaining.compareTo(BigDecimal.ZERO) <= 0) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "Invoice has no remaining balance.");
        }

        String returnUrl = configService.buildPublicPayUrl(org.getSlug(), inv.getPublicPayToken());
        String callbackUrl = configService.buildWebhookUrl(org.getSlug(), cfg.getProvider());
        String description = org.getName() + " — " + inv.getPlanNameSnapshot() + " (" + inv.getBillingPeriod() + ")";
        Customer cust = inv.getCustomer();

        try {
            CustomerBillingGatewayClient.CheckoutResult result = gatewayClient.createCustomerCheckout(
                    org.getSlug(),
                    cfg.getProvider(),
                    Boolean.TRUE.equals(cfg.getIsSandbox()),
                    cfg.getMerchantCode(),
                    apiKey,
                    privateKey,
                    inv.getInvoiceNumber(),
                    remaining,
                    description,
                    cust != null ? cust.getName() : "Subscriber",
                    cust != null ? cust.getPhone() : "",
                    returnUrl,
                    callbackUrl
            );
            inv.setGatewayProvider(cfg.getProvider());
            inv.setGatewayExternalId(result.externalId());
            inv.setGatewayCheckoutUrl(result.checkoutUrl());
            return toInvoiceDto(invoiceRepository.save(inv));
        } catch (Exception ex) {
            log.warn("⚠️ BYO PG checkout creation failed for org={}, provider={}, inv={}: {}",
                    org.getSlug(), cfg.getProvider(), inv.getInvoiceNumber(), ex.getMessage());
            throw new ResponseStatusException(HttpStatus.BAD_GATEWAY,
                    "Failed to create online checkout via " + cfg.getProvider() + ": " + ex.getMessage());
        }
    }

    private SubscriberPayment settleInvoicePaymentInternal(
            SubscriberInvoice inv,
            BigDecimal amount,
            String paymentMethod,
            String channelCode,
            String externalTxId,
            String recordedBy,
            String referenceNote,
            String rawWebhookHash) {

        SubscriberPayment payment = new SubscriberPayment();
        payment.setOrganization(inv.getOrganization());
        payment.setProject(inv.getProject());
        payment.setInvoice(inv);
        payment.setCustomer(inv.getCustomer());
        payment.setAmount(amount);
        payment.setCurrency(inv.getCurrency());
        payment.setPaymentMethod(paymentMethod);
        payment.setChannelCode(channelCode);
        payment.setExternalTxId(externalTxId);
        payment.setStatus("SETTLED");
        payment.setPaidAt(LocalDateTime.now());
        payment.setRecordedBy(recordedBy);
        payment.setReferenceNote(referenceNote);
        payment.setRawWebhookHash(rawWebhookHash);
        SubscriberPayment savedPayment = paymentRepository.save(payment);

        BigDecimal newPaid = (inv.getPaidAmount() != null ? inv.getPaidAmount() : BigDecimal.ZERO).add(amount);
        inv.setPaidAmount(newPaid);
        if (newPaid.compareTo(inv.getTotalAmount()) >= 0) {
            inv.setStatus("PAID");
            inv.setPaidAt(LocalDateTime.now());
            invoiceRepository.save(inv);

            // Auto-resume ISOLATED subscriber back to ACTIVE + publish InvoicePaidEvent for Phase 5 RADIUS CoA
            SubscriberSubscription sub = inv.getSubscription();
            if (sub != null && "ISOLATED".equalsIgnoreCase(sub.getStatus())) {
                sub.setStatus("ACTIVE");
                sub.setIsolatedAt(null);
                subscriptionRepository.save(sub);
                if (inv.getCustomer() != null) {
                    inv.getCustomer().setStatus("ACTIVE");
                    customerRepository.save(inv.getCustomer());
                }
            }

            eventPublisher.publishEvent(new InvoicePaidEvent(
                    inv.getOrganization().getId(),
                    inv.getProject() != null ? inv.getProject().getId() : null,
                    inv.getId(),
                    sub != null ? sub.getId() : null,
                    inv.getCustomer() != null ? inv.getCustomer().getId() : null,
                    inv.getInvoiceNumber(),
                    amount,
                    paymentMethod
            ));

            // Fire-and-forget WhatsApp receipt if enabled
            try {
                dispatchWhatsAppInvoiceMessage(inv, true);
            } catch (Exception ex) {
                log.warn("Non-fatal WA receipt dispatch error for {}: {}", inv.getInvoiceNumber(), ex.getMessage());
            }
        } else {
            inv.setStatus("PARTIAL");
            invoiceRepository.save(inv);
        }

        return savedPayment;
    }

    public boolean dispatchWhatsAppInvoiceMessage(SubscriberInvoice inv, boolean isReceipt) {
        Organization org = inv.getOrganization();
        TenantPaymentConfig cfg = configService.resolveEffectiveConfig(org);
        Customer cust = inv.getCustomer();
        if (cust == null || !StringUtils.hasText(cust.getPhone())) {
            return false;
        }
        if (isReceipt && !Boolean.TRUE.equals(cfg.getWaBillingEnabled())) {
            return false;
        }

        String payUrl = configService.buildPublicPayUrl(org.getSlug(), inv.getPublicPayToken());
        String text = isReceipt
                ? String.format("✅ Pembayaran Diterima (%s)\nNo. Faktur: %s\nPaket: %s (%s)\nTotal Lunas: %s %,.0f\nTerima kasih, layanan internet Anda aktif kembali.\nKuitansi: %s",
                        org.getName(), inv.getInvoiceNumber(), inv.getPlanNameSnapshot(), inv.getBillingPeriod(),
                        inv.getCurrency(), inv.getTotalAmount(), payUrl)
                : String.format("🧾 Tagihan Internet %s\nNo. Faktur: %s\nPelanggan: %s\nPaket: %s (%s)\nTotal Tagihan: %s %,.0f\nJatuh Tempo: %s\nBayar cepat di sini: %s",
                        org.getName(), inv.getInvoiceNumber(), cust.getName() != null ? cust.getName() : cust.getCode(),
                        inv.getPlanNameSnapshot(), inv.getBillingPeriod(),
                        inv.getCurrency(), inv.getTotalAmount().subtract(inv.getPaidAmount()).max(BigDecimal.ZERO),
                        inv.getDueDate(), payUrl);

        String waToken = configService.decryptForOrg(org.getId(), cfg.getWaAccessTokenEnc());
        boolean dispatched = whatsAppGatewayClient.sendSingle(
                org.getSlug(), cust.getPhone(), text, cfg.getWaPhoneNumberId(), waToken);

        if (!isReceipt) {
            inv.setWaLastRemindedAt(LocalDateTime.now());
            inv.setWaReminderCount((inv.getWaReminderCount() != null ? inv.getWaReminderCount() : 0) + 1);
            invoiceRepository.save(inv);
        }
        return dispatched;
    }

    private SubscriberInvoice buildInvoiceForSubscription(
            Organization org,
            SubscriberSubscription sub,
            TenantPaymentConfig cfg,
            String period,
            BigDecimal discountAmount,
            BigDecimal lateFeeAmount,
            LocalDate customDueDate,
            String notes) {
        IspServicePlan plan = sub.getPlan();
        BigDecimal subtotal = sub.getMonthlyPriceOverride() != null
                ? sub.getMonthlyPriceOverride()
                : (plan != null && plan.getMonthlyPrice() != null ? plan.getMonthlyPrice() : BigDecimal.ZERO);
        BigDecimal discount = discountAmount != null && discountAmount.compareTo(BigDecimal.ZERO) > 0
                ? discountAmount : BigDecimal.ZERO;
        BigDecimal lateFee = lateFeeAmount != null && lateFeeAmount.compareTo(BigDecimal.ZERO) > 0
                ? lateFeeAmount : BigDecimal.ZERO;

        BigDecimal taxableBase = subtotal.subtract(discount).max(BigDecimal.ZERO);
        BigDecimal taxRate = cfg.getTaxRatePercent() != null ? cfg.getTaxRatePercent() : BigDecimal.ZERO;
        BigDecimal taxAmt = taxableBase.multiply(taxRate)
                .divide(BigDecimal.valueOf(100), 0, RoundingMode.HALF_UP);
        BigDecimal total = taxableBase.add(taxAmt).add(lateFee);

        LocalDate issueDate = LocalDate.now();
        int dueDays = cfg.getInvoiceDueDays() != null ? cfg.getInvoiceDueDays() : 7;
        LocalDate dueDate = customDueDate != null ? customDueDate : issueDate.plusDays(dueDays);

        String invoiceNumber = generateUniqueInvoiceNumber(org.getId(), cfg.getInvoicePrefix(), period);
        String publicToken = generateSecureTokenHex(32);

        SubscriberInvoice inv = new SubscriberInvoice();
        inv.setOrganization(org);
        inv.setProject(sub.getProject());
        inv.setCustomer(sub.getCustomer());
        inv.setSubscription(sub);
        inv.setInvoiceNumber(invoiceNumber);
        inv.setBillingPeriod(period);
        inv.setPlanNameSnapshot(plan != null ? plan.getName() : "Broadband Plan");
        inv.setSubtotalAmount(subtotal);
        inv.setTaxRatePercent(taxRate);
        inv.setTaxAmount(taxAmt);
        inv.setLateFeeAmount(lateFee);
        inv.setDiscountAmount(discount);
        inv.setTotalAmount(total);
        inv.setPaidAmount(BigDecimal.ZERO);
        inv.setCurrency(plan != null && StringUtils.hasText(plan.getCurrency()) ? plan.getCurrency() : "IDR");
        inv.setIssueDate(issueDate);
        inv.setDueDate(dueDate);
        inv.setStatus("UNPAID");
        inv.setPublicPayToken(publicToken);
        inv.setPublicTokenExpiresAt(LocalDateTime.now().plusDays(90));
        inv.setWaReminderCount(0);
        inv.setNotes(notes);
        return inv;
    }

    private SubscriberInvoice resolveValidPublicInvoice(String token) {
        if (!StringUtils.hasText(token) || token.trim().length() < 32) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Invalid or expired payment link.");
        }
        SubscriberInvoice inv = invoiceRepository.findByPublicPayTokenWithRelations(token.trim())
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Payment link not found."));
        if (inv.getPublicTokenExpiresAt() != null && LocalDateTime.now().isAfter(inv.getPublicTokenExpiresAt())) {
            throw new ResponseStatusException(HttpStatus.GONE, "Payment link has expired. Please request a fresh invoice link from your ISP.");
        }
        return inv;
    }

    private void verifyTenantWebhookSignature(
            UUID orgId,
            TenantPaymentConfig cfg,
            String provider,
            String rawBody,
            Map<String, Object> payload,
            Map<String, String> headers) {
        String webhookSecret = configService.decryptForOrg(orgId, cfg.getWebhookSecretEnc());
        String apiKey = configService.decryptForOrg(orgId, cfg.getApiKeyEnc());
        String privateKey = configService.decryptForOrg(orgId, cfg.getPrivateKeyEnc());

        boolean valid = switch (provider) {
            case "XENDIT" -> {
                String token = getHeaderIgnoreCase(headers, "x-callback-token");
                yield StringUtils.hasText(webhookSecret) && StringUtils.hasText(token)
                        && constantTimeEquals(webhookSecret, token);
            }
            case "MIDTRANS" -> {
                String sig = strVal(payload.get("signature_key"));
                String orderId = strVal(payload.get("order_id"));
                String statusCode = strVal(payload.get("status_code"));
                String grossAmount = strVal(payload.get("gross_amount"));
                if (!StringUtils.hasText(apiKey) || !StringUtils.hasText(sig)) yield false;
                String expected = sha512Hex(orderId + statusCode + grossAmount + apiKey);
                yield constantTimeEquals(expected, sig.toLowerCase(Locale.ROOT));
            }
            case "TRIPAY" -> {
                String sig = getHeaderIgnoreCase(headers, "x-callback-signature");
                String key = StringUtils.hasText(privateKey) ? privateKey : webhookSecret;
                if (!StringUtils.hasText(key) || !StringUtils.hasText(sig)) yield false;
                String expected = hmacSha256Hex(rawBody, key);
                yield constantTimeEquals(expected, sig.toLowerCase(Locale.ROOT));
            }
            case "DUITKU" -> {
                String sig = strVal(payload.get("signature"));
                String merchantCode = StringUtils.hasText(cfg.getMerchantCode()) ? cfg.getMerchantCode() : strVal(payload.get("merchantCode"));
                String amount = strVal(payload.get("amount"));
                String merchantOrderId = strVal(payload.get("merchantOrderId"));
                if (!StringUtils.hasText(apiKey) || !StringUtils.hasText(sig)) yield false;
                String expected = md5Hex(merchantCode + amount + merchantOrderId + apiKey);
                yield constantTimeEquals(expected, sig.toLowerCase(Locale.ROOT));
            }
            default -> false;
        };

        if (!valid) {
            log.warn("🛡️ Rejected forged BYO payment webhook for orgId={}, provider={}", orgId, provider);
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Invalid payment webhook signature.");
        }
    }

    private record WebhookNormalized(String invoiceRef, String externalTxId, BigDecimal amount, String channelCode, String rawStatus, boolean isPaid) {
    }

    private WebhookNormalized extractNormalizedWebhook(String provider, Map<String, Object> payload) {
        return switch (provider) {
            case "XENDIT" -> {
                String ref = strVal(payload.get("external_id"));
                String txId = StringUtils.hasText(strVal(payload.get("id"))) ? strVal(payload.get("id")) : ref;
                String status = strVal(payload.get("status")).toUpperCase(Locale.ROOT);
                BigDecimal amt = decimalVal(payload.get("paid_amount"), decimalVal(payload.get("amount"), BigDecimal.ZERO));
                String channel = StringUtils.hasText(strVal(payload.get("payment_channel"))) ? strVal(payload.get("payment_channel")) : "XENDIT";
                yield new WebhookNormalized(ref, txId, amt, channel, status, Set.of("PAID", "SETTLED").contains(status));
            }
            case "MIDTRANS" -> {
                String ref = strVal(payload.get("order_id"));
                String txId = StringUtils.hasText(strVal(payload.get("transaction_id"))) ? strVal(payload.get("transaction_id")) : ref;
                String status = strVal(payload.get("transaction_status")).toLowerCase(Locale.ROOT);
                BigDecimal amt = decimalVal(payload.get("gross_amount"), BigDecimal.ZERO);
                String channel = StringUtils.hasText(strVal(payload.get("payment_type"))) ? strVal(payload.get("payment_type")).toUpperCase(Locale.ROOT) : "MIDTRANS";
                yield new WebhookNormalized(ref, txId, amt, channel, status, Set.of("settlement", "capture").contains(status));
            }
            case "TRIPAY" -> {
                String ref = strVal(payload.get("merchant_ref"));
                String txId = StringUtils.hasText(strVal(payload.get("reference"))) ? strVal(payload.get("reference")) : ref;
                String status = strVal(payload.get("status")).toUpperCase(Locale.ROOT);
                BigDecimal amt = decimalVal(payload.get("total_amount"), decimalVal(payload.get("amount_received"), BigDecimal.ZERO));
                String channel = StringUtils.hasText(strVal(payload.get("payment_method"))) ? strVal(payload.get("payment_method")) : "TRIPAY";
                yield new WebhookNormalized(ref, txId, amt, channel, status, "PAID".equals(status));
            }
            case "DUITKU" -> {
                String ref = strVal(payload.get("merchantOrderId"));
                String txId = StringUtils.hasText(strVal(payload.get("reference"))) ? strVal(payload.get("reference")) : ref;
                String code = strVal(payload.get("resultCode"));
                BigDecimal amt = decimalVal(payload.get("amount"), BigDecimal.ZERO);
                String channel = StringUtils.hasText(strVal(payload.get("paymentCode"))) ? strVal(payload.get("paymentCode")) : "DUITKU";
                yield new WebhookNormalized(ref, txId, amt, channel, code, "00".equals(code));
            }
            default -> new WebhookNormalized("", "", BigDecimal.ZERO, provider, "UNKNOWN", false);
        };
    }

    private String generateUniqueInvoiceNumber(UUID orgId, String prefix, String period) {
        String cleanPrefix = StringUtils.hasText(prefix) ? prefix.trim().toUpperCase(Locale.ROOT) : "INV";
        String ym = period.replace("-", "");
        long seq = invoiceRepository.countByOrganizationIdAndBillingPeriod(orgId, period) + 1;
        String candidate = String.format("%s-%s-%04d", cleanPrefix, ym, seq);
        int tries = 0;
        while (invoiceRepository.existsByOrganizationIdAndInvoiceNumberIgnoreCase(orgId, candidate) && tries < 20) {
            seq++;
            candidate = String.format("%s-%s-%04d", cleanPrefix, ym, seq);
            tries++;
        }
        if (invoiceRepository.existsByOrganizationIdAndInvoiceNumberIgnoreCase(orgId, candidate)) {
            candidate = cleanPrefix + "-" + ym + "-" + (10000 + SECURE_RANDOM.nextInt(90000));
        }
        return candidate;
    }

    private String normalizeBillingPeriod(String period) {
        if (!StringUtils.hasText(period)) {
            return YearMonth.now().format(DateTimeFormatter.ofPattern("yyyy-MM"));
        }
        String trimmed = period.trim();
        YearMonth.parse(trimmed, DateTimeFormatter.ofPattern("yyyy-MM"));
        return trimmed;
    }

    private String generateSecureTokenHex(int numBytes) {
        byte[] bytes = new byte[numBytes];
        SECURE_RANDOM.nextBytes(bytes);
        StringBuilder sb = new StringBuilder(numBytes * 2);
        for (byte b : bytes) {
            sb.append(String.format("%02x", b));
        }
        return sb.toString();
    }

    private SubscriberInvoiceDto toInvoiceDto(SubscriberInvoice inv) {
        Customer c = inv.getCustomer();
        SubscriberSubscription s = inv.getSubscription();
        BigDecimal total = inv.getTotalAmount() != null ? inv.getTotalAmount() : BigDecimal.ZERO;
        BigDecimal paid = inv.getPaidAmount() != null ? inv.getPaidAmount() : BigDecimal.ZERO;
        return SubscriberInvoiceDto.builder()
                .id(inv.getId())
                .projectId(inv.getProject() != null ? inv.getProject().getId() : null)
                .projectName(inv.getProject() != null ? inv.getProject().getName() : null)
                .customerId(c != null ? c.getId() : null)
                .customerCode(c != null ? c.getCode() : null)
                .customerName(c != null ? c.getName() : null)
                .customerPhone(c != null ? c.getPhone() : null)
                .subscriptionId(s != null ? s.getId() : null)
                .contractNumber(s != null ? s.getContractNumber() : null)
                .pppoeUsername(s != null ? s.getPppoeUsername() : null)
                .subscriptionStatus(s != null ? s.getStatus() : null)
                .invoiceNumber(inv.getInvoiceNumber())
                .billingPeriod(inv.getBillingPeriod())
                .planNameSnapshot(inv.getPlanNameSnapshot())
                .subtotalAmount(inv.getSubtotalAmount())
                .taxRatePercent(inv.getTaxRatePercent())
                .taxAmount(inv.getTaxAmount())
                .lateFeeAmount(inv.getLateFeeAmount())
                .discountAmount(inv.getDiscountAmount())
                .totalAmount(total)
                .paidAmount(paid)
                .remainingAmount(total.subtract(paid).max(BigDecimal.ZERO))
                .currency(inv.getCurrency())
                .issueDate(inv.getIssueDate())
                .dueDate(inv.getDueDate())
                .paidAt(inv.getPaidAt())
                .status(inv.getStatus())
                .publicPayToken(inv.getPublicPayToken())
                .publicPayPath("/pay/" + inv.getPublicPayToken())
                .publicTokenExpiresAt(inv.getPublicTokenExpiresAt())
                .gatewayProvider(inv.getGatewayProvider())
                .gatewayExternalId(inv.getGatewayExternalId())
                .gatewayCheckoutUrl(inv.getGatewayCheckoutUrl())
                .waLastRemindedAt(inv.getWaLastRemindedAt())
                .waReminderCount(inv.getWaReminderCount())
                .notes(inv.getNotes())
                .createdAt(inv.getCreatedAt())
                .updatedAt(inv.getUpdatedAt())
                .build();
    }

    private SubscriberPaymentDto toPaymentDto(SubscriberPayment p) {
        SubscriberInvoice inv = p.getInvoice();
        Customer c = p.getCustomer();
        return SubscriberPaymentDto.builder()
                .id(p.getId())
                .projectId(p.getProject() != null ? p.getProject().getId() : null)
                .projectName(p.getProject() != null ? p.getProject().getName() : null)
                .invoiceId(inv != null ? inv.getId() : null)
                .invoiceNumber(inv != null ? inv.getInvoiceNumber() : null)
                .billingPeriod(inv != null ? inv.getBillingPeriod() : null)
                .customerId(c != null ? c.getId() : null)
                .customerCode(c != null ? c.getCode() : null)
                .customerName(c != null ? c.getName() : null)
                .amount(p.getAmount())
                .currency(p.getCurrency())
                .paymentMethod(p.getPaymentMethod())
                .channelCode(p.getChannelCode())
                .externalTxId(p.getExternalTxId())
                .status(p.getStatus())
                .paidAt(p.getPaidAt())
                .recordedBy(p.getRecordedBy())
                .referenceNote(p.getReferenceNote())
                .createdAt(p.getCreatedAt())
                .build();
    }

    private PublicInvoicePayDto toPublicDto(SubscriberInvoice inv, Organization org, TenantPaymentConfig cfg, boolean onlineEnabled) {
        Customer c = inv.getCustomer();
        BigDecimal total = inv.getTotalAmount() != null ? inv.getTotalAmount() : BigDecimal.ZERO;
        BigDecimal paid = inv.getPaidAmount() != null ? inv.getPaidAmount() : BigDecimal.ZERO;
        return PublicInvoicePayDto.builder()
                .organizationName(org.getName())
                .organizationSlug(org.getSlug())
                .organizationLogoUrl(org.getLogoUrl())
                .invoiceNumber(inv.getInvoiceNumber())
                .billingPeriod(inv.getBillingPeriod())
                .planName(inv.getPlanNameSnapshot())
                .maskedCustomerName(maskName(c != null ? c.getName() : null))
                .maskedCustomerCode(maskCode(c != null ? c.getCode() : null))
                .maskedPhone(maskPhone(c != null ? c.getPhone() : null))
                .subtotalAmount(inv.getSubtotalAmount())
                .taxRatePercent(inv.getTaxRatePercent())
                .taxAmount(inv.getTaxAmount())
                .lateFeeAmount(inv.getLateFeeAmount())
                .discountAmount(inv.getDiscountAmount())
                .totalAmount(total)
                .paidAmount(paid)
                .remainingAmount(total.subtract(paid).max(BigDecimal.ZERO))
                .currency(inv.getCurrency())
                .issueDate(inv.getIssueDate())
                .dueDate(inv.getDueDate())
                .paidAt(inv.getPaidAt())
                .status(inv.getStatus())
                .onlinePaymentEnabled(onlineEnabled)
                .gatewayProvider(onlineEnabled ? cfg.getProvider() : null)
                .gatewayCheckoutUrl(inv.getGatewayCheckoutUrl())
                .bankTransferInstructions(cfg.getBankTransferInstructions())
                .build();
    }

    static String maskName(String name) {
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

    static String maskPhone(String phone) {
        if (!StringUtils.hasText(phone)) return null;
        String clean = phone.trim();
        if (clean.length() <= 4) return "****";
        return clean.substring(0, Math.min(4, clean.length() - 2)) + "****" + clean.substring(clean.length() - 2);
    }

    static String maskCode(String code) {
        if (!StringUtils.hasText(code)) return "SUB-***";
        String clean = code.trim();
        if (clean.length() <= 3) return "***";
        return clean.substring(0, Math.min(5, clean.length() - 1)) + "***" + clean.substring(clean.length() - 1);
    }

    private static boolean constantTimeEquals(String a, String b) {
        if (a == null || b == null) return false;
        return MessageDigest.isEqual(a.getBytes(StandardCharsets.UTF_8), b.getBytes(StandardCharsets.UTF_8));
    }

    private static String getHeaderIgnoreCase(Map<String, String> headers, String key) {
        if (headers == null) return null;
        for (Map.Entry<String, String> e : headers.entrySet()) {
            if (e.getKey() != null && e.getKey().equalsIgnoreCase(key)) {
                return e.getValue();
            }
        }
        return null;
    }

    private static String strVal(Object o) {
        return o != null ? String.valueOf(o).trim() : "";
    }

    private static BigDecimal decimalVal(Object o, BigDecimal fallback) {
        if (o == null) return fallback;
        try {
            return new BigDecimal(String.valueOf(o).trim());
        } catch (NumberFormatException ex) {
            return fallback;
        }
    }

    private static String sha256Hex(String input) {
        return digestHex("SHA-256", input);
    }

    private static String sha512Hex(String input) {
        return digestHex("SHA-512", input);
    }

    private static String md5Hex(String input) {
        return digestHex("MD5", input);
    }

    private static String digestHex(String algo, String input) {
        try {
            MessageDigest md = MessageDigest.getInstance(algo);
            byte[] bytes = md.digest(input.getBytes(StandardCharsets.UTF_8));
            StringBuilder sb = new StringBuilder(bytes.length * 2);
            for (byte b : bytes) sb.append(String.format("%02x", b));
            return sb.toString();
        } catch (Exception ex) {
            throw new IllegalStateException("Digest error: " + algo, ex);
        }
    }

    private static String hmacSha256Hex(String data, String secret) {
        try {
            Mac mac = Mac.getInstance("HmacSHA256");
            mac.init(new SecretKeySpec(secret.getBytes(StandardCharsets.UTF_8), "HmacSHA256"));
            byte[] bytes = mac.doFinal(data.getBytes(StandardCharsets.UTF_8));
            StringBuilder sb = new StringBuilder(bytes.length * 2);
            for (byte b : bytes) sb.append(String.format("%02x", b));
            return sb.toString();
        } catch (Exception ex) {
            throw new IllegalStateException("HMAC error", ex);
        }
    }

    private void assertBssFeatureUnlocked(UUID orgId) {
        if (packageSubscriptionService != null
                && !packageSubscriptionService.hasActiveFeature(orgId, IspServicePlanService.BSS_BILLING_FEATURE_KEY)) {
            throw new ResponseStatusException(
                    HttpStatus.FORBIDDEN,
                    "ISP Customer Billing & Service Plans Suite (PKG_ISP_BILLING_SUITE) is required."
            );
        }
    }

    private String resolveActorName() {
        Authentication auth = SecurityContextHolder.getContext().getAuthentication();
        if (auth == null) {
            return "system";
        }
        if (auth.getPrincipal() instanceof Jwt jwt) {
            String email = jwt.getClaimAsString("email");
            if (StringUtils.hasText(email)) {
                return email.trim();
            }
            String preferredUsername = jwt.getClaimAsString("preferred_username");
            if (StringUtils.hasText(preferredUsername)) {
                return preferredUsername.trim();
            }
        }
        return StringUtils.hasText(auth.getName()) ? auth.getName() : "system";
    }

    private UUID requireOrgId() {
        UUID orgId = OrganizationContext.getOrganizationId();
        if (orgId == null) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Organization context is required.");
        }
        return orgId;
    }
}
