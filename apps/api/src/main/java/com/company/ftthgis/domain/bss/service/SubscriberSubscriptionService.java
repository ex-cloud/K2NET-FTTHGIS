package com.company.ftthgis.domain.bss.service;

import com.company.ftthgis.config.logging.AuditRequired;
import com.company.ftthgis.config.tenant.OrganizationContext;
import com.company.ftthgis.domain.bss.dto.SubscriberSubscriptionDto;
import com.company.ftthgis.domain.bss.entity.IspServicePlan;
import com.company.ftthgis.domain.bss.entity.SubscriberSubscription;
import com.company.ftthgis.domain.bss.repository.IspServicePlanRepository;
import com.company.ftthgis.domain.bss.repository.SubscriberSubscriptionRepository;
import com.company.ftthgis.domain.network.entity.Customer;
import com.company.ftthgis.domain.network.repository.CustomerRepository;
import com.company.ftthgis.domain.radius.service.RadiusService;
import com.company.ftthgis.domain.tenant.entity.Organization;
import com.company.ftthgis.domain.tenant.repository.OrganizationRepository;
import com.company.ftthgis.service.ProjectQuotaService;
import com.company.ftthgis.service.TenantPackageSubscriptionService;
import com.company.ftthgis.util.SecretEncryptionUtil;
import jakarta.persistence.EntityNotFoundException;
import jakarta.persistence.criteria.JoinType;
import lombok.RequiredArgsConstructor;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.domain.Specification;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.util.StringUtils;
import org.springframework.web.server.ResponseStatusException;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.*;

@Service
@RequiredArgsConstructor
@Transactional
public class SubscriberSubscriptionService {

    private final SubscriberSubscriptionRepository subscriptionRepository;
    private final IspServicePlanRepository planRepository;
    private final CustomerRepository customerRepository;
    private final OrganizationRepository organizationRepository;
    private final SecretEncryptionUtil secretEncryptionUtil;
    private final ProjectQuotaService projectQuotaService;
    private final TenantPackageSubscriptionService packageSubscriptionService;

    @org.springframework.beans.factory.annotation.Autowired(required = false)
    private RadiusService radiusService;

    @Transactional(readOnly = true)
    public Page<SubscriberSubscriptionDto> listSubscriptions(
            UUID projectId,
            UUID planId,
            String status,
            String search,
            Pageable pageable) {
        UUID orgId = requireOrgId();
        Specification<SubscriberSubscription> spec = (root, query, cb) -> {
            var pred = cb.equal(root.get("organization").get("id"), orgId);
            if (projectId != null) {
                pred = cb.and(pred, cb.equal(root.get("project").get("id"), projectId));
            }
            if (planId != null) {
                pred = cb.and(pred, cb.equal(root.get("plan").get("id"), planId));
            }
            if (StringUtils.hasText(status)) {
                pred = cb.and(pred, cb.equal(cb.upper(root.get("status")), status.trim().toUpperCase(Locale.ROOT)));
            }
            if (StringUtils.hasText(search)) {
                String pattern = "%" + search.trim().toLowerCase(Locale.ROOT) + "%";
                var custJoin = root.join("customer", JoinType.LEFT);
                var planJoin = root.join("plan", JoinType.LEFT);
                pred = cb.and(pred, cb.or(
                        cb.like(cb.lower(root.get("contractNumber")), pattern),
                        cb.like(cb.lower(cb.coalesce(root.get("pppoeUsername"), "")), pattern),
                        cb.like(cb.lower(cb.coalesce(root.get("ontSerialNumber"), "")), pattern),
                        cb.like(cb.lower(cb.coalesce(custJoin.get("code"), "")), pattern),
                        cb.like(cb.lower(cb.coalesce(custJoin.get("name"), "")), pattern),
                        cb.like(cb.lower(cb.coalesce(planJoin.get("name"), "")), pattern)
                ));
            }
            return pred;
        };

        return subscriptionRepository.findAll(spec, pageable).map(this::toDto);
    }

    @Transactional(readOnly = true)
    public Map<String, Object> getSummary(UUID projectId) {
        UUID orgId = requireOrgId();
        List<SubscriberSubscription> all = subscriptionRepository.findAllWithPlanByScope(orgId, projectId);

        long active = 0;
        long pending = 0;
        long isolated = 0;
        long suspended = 0;
        long terminated = 0;
        BigDecimal activeMrr = BigDecimal.ZERO;

        for (SubscriberSubscription sub : all) {
            String st = sub.getStatus() != null ? sub.getStatus().toUpperCase(Locale.ROOT) : "PENDING_INSTALL";
            switch (st) {
                case "ACTIVE" -> {
                    active++;
                    activeMrr = activeMrr.add(resolveEffectivePrice(sub));
                }
                case "PENDING_INSTALL" -> pending++;
                case "ISOLATED" -> isolated++;
                case "SUSPENDED" -> suspended++;
                case "TERMINATED" -> terminated++;
                default -> { }
            }
        }

        BigDecimal arpu = active > 0
                ? activeMrr.divide(BigDecimal.valueOf(active), 0, RoundingMode.HALF_UP)
                : BigDecimal.ZERO;

        int effectiveMaxCustomers = 0;
        long usedCustomers = 0;
        Organization org = organizationRepository.findById(orgId).orElse(null);
        if (org != null && projectQuotaService != null) {
            effectiveMaxCustomers = projectQuotaService.getEffectiveMaxCustomers(org);
            usedCustomers = projectQuotaService.getUsedCustomers(orgId);
        }

        boolean hasBssFeature = packageSubscriptionService != null
                && packageSubscriptionService.hasActiveFeature(orgId, IspServicePlanService.BSS_BILLING_FEATURE_KEY);

        Map<String, Object> out = new LinkedHashMap<>();
        out.put("totalSubscriptions", all.size());
        out.put("activeCount", active);
        out.put("pendingInstallCount", pending);
        out.put("isolatedCount", isolated);
        out.put("suspendedCount", suspended);
        out.put("terminatedCount", terminated);
        out.put("activeMrr", activeMrr);
        out.put("arpu", arpu);
        out.put("usedCustomersOrg", usedCustomers);
        out.put("effectiveMaxCustomers", effectiveMaxCustomers);
        out.put("hasBssSuiteFeature", hasBssFeature);
        return out;
    }

    @AuditRequired(
            action = "SUBSCRIBER_SUBSCRIPTION_CREATED",
            resourceType = "SUBSCRIBER_SUBSCRIPTION",
            logGroup = "BSS",
            scope = "PROJECT",
            category = "BILLING",
            resourceIdExpression = "#dto.customerId"
    )
    public SubscriberSubscriptionDto createSubscription(SubscriberSubscriptionDto dto) {
        UUID orgId = requireOrgId();
        assertBssFeatureUnlocked(orgId);
        if (dto == null || dto.getCustomerId() == null || dto.getPlanId() == null) {
            throw new IllegalArgumentException("Customer ID and Service Plan ID are required.");
        }

        Customer customer = customerRepository.findById(dto.getCustomerId())
                .orElseThrow(() -> new EntityNotFoundException("Subscriber customer not found: " + dto.getCustomerId()));
        if (customer.getOrganization() == null || !orgId.equals(customer.getOrganization().getId())) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Cross-tenant subscriber access forbidden.");
        }
        if (customer.getProject() == null) {
            throw new IllegalArgumentException("Subscriber must belong to a valid project before assigning a service plan.");
        }
        if (dto.getProjectId() != null && !customer.getProject().getId().equals(dto.getProjectId())) {
            throw new IllegalArgumentException("Cross-project subscription linking forbidden: customer belongs to another project.");
        }

        IspServicePlan plan = planRepository.findByIdAndOrganizationId(dto.getPlanId(), orgId)
                .orElseThrow(() -> new EntityNotFoundException("Service plan not found in this organization: " + dto.getPlanId()));
        if (!Boolean.TRUE.equals(plan.getIsActive())) {
            throw new IllegalArgumentException("Cannot assign an inactive service plan: " + plan.getCode());
        }

        if (subscriptionRepository.findNonTerminatedByOrgAndCustomerId(orgId, customer.getId()).isPresent()) {
            throw new ResponseStatusException(
                    HttpStatus.CONFLICT,
                    "Subscriber " + customer.getCode() + " already has an active or pending subscription. Update or upgrade the existing subscription instead."
            );
        }

        String cleanPppoe = StringUtils.hasText(dto.getPppoeUsername()) ? dto.getPppoeUsername().trim() : null;
        if (cleanPppoe != null && subscriptionRepository.existsByOrganizationIdAndPppoeUsernameIgnoreCaseAndStatusNot(orgId, cleanPppoe, "TERMINATED")) {
            throw new ResponseStatusException(
                    HttpStatus.CONFLICT,
                    "PPPoE username '" + cleanPppoe + "' is already used by an active or pending subscriber in this organization."
            );
        }

        String contractNo = StringUtils.hasText(dto.getContractNumber())
                ? dto.getContractNumber().trim().toUpperCase(Locale.ROOT)
                : generateContractNumber(orgId, customer.getCode());
        if (subscriptionRepository.existsByOrganizationIdAndContractNumberIgnoreCase(orgId, contractNo)) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "Contract number already exists: " + contractNo);
        }

        int billingDay = normalizeBillingDay(dto.getBillingDay());
        String initialStatus = StringUtils.hasText(dto.getStatus())
                ? dto.getStatus().trim().toUpperCase(Locale.ROOT)
                : "ACTIVE";
        if (!Set.of("PENDING_INSTALL", "ACTIVE").contains(initialStatus)) {
            initialStatus = "PENDING_INSTALL";
        }

        SubscriberSubscription sub = new SubscriberSubscription();
        sub.setOrganization(customer.getOrganization());
        sub.setProject(customer.getProject());
        sub.setCustomer(customer);
        sub.setPlan(plan);
        sub.setContractNumber(contractNo);
        sub.setPppoeUsername(cleanPppoe);
        if (StringUtils.hasText(dto.getPppoePassword())) {
            sub.setPppoePasswordEnc(secretEncryptionUtil.encryptWithAad(dto.getPppoePassword(), orgId.toString()));
        }
        sub.setOntSerialNumber(StringUtils.hasText(dto.getOntSerialNumber()) ? dto.getOntSerialNumber().trim().toUpperCase(Locale.ROOT) : null);
        sub.setVlanId(validateVlan(dto.getVlanId()));
        sub.setStaticIp(StringUtils.hasText(dto.getStaticIp()) ? dto.getStaticIp().trim() : null);
        sub.setMonthlyPriceOverride(dto.getMonthlyPriceOverride());
        sub.setBillingDay(billingDay);
        sub.setStatus(initialStatus);
        sub.setNotes(dto.getNotes());

        if ("ACTIVE".equals(initialStatus)) {
            sub.setActivatedAt(LocalDateTime.now());
            sub.setNextBillingDate(computeNextBillingDate(billingDay));
            syncCustomerOperationalStatus(customer, "ACTIVE");
        }

        SubscriberSubscription saved = subscriptionRepository.save(sub);
        syncRadiusQuietly(saved);
        return toDto(saved);
    }

    @AuditRequired(
            action = "SUBSCRIBER_SUBSCRIPTION_UPDATED",
            resourceType = "SUBSCRIBER_SUBSCRIPTION",
            logGroup = "BSS",
            scope = "PROJECT",
            category = "BILLING",
            resourceIdExpression = "#id"
    )
    public SubscriberSubscriptionDto updateSubscription(UUID id, SubscriberSubscriptionDto dto) {
        UUID orgId = requireOrgId();
        assertBssFeatureUnlocked(orgId);

        SubscriberSubscription sub = subscriptionRepository.findByIdAndOrganizationId(id, orgId)
                .orElseThrow(() -> new EntityNotFoundException("Subscription not found: " + id));
        if ("TERMINATED".equalsIgnoreCase(sub.getStatus())) {
            throw new IllegalArgumentException("Terminated subscriptions cannot be modified.");
        }

        if (dto.getPlanId() != null && !dto.getPlanId().equals(sub.getPlan().getId())) {
            IspServicePlan newPlan = planRepository.findByIdAndOrganizationId(dto.getPlanId(), orgId)
                    .orElseThrow(() -> new EntityNotFoundException("Service plan not found: " + dto.getPlanId()));
            if (!Boolean.TRUE.equals(newPlan.getIsActive())) {
                throw new IllegalArgumentException("Cannot switch to inactive service plan: " + newPlan.getCode());
            }
            sub.setPlan(newPlan);
        }

        if (dto.getPppoeUsername() != null) {
            String cleanPppoe = dto.getPppoeUsername().trim();
            if (StringUtils.hasText(cleanPppoe)
                    && subscriptionRepository.existsByOrganizationIdAndPppoeUsernameIgnoreCaseAndIdNotAndStatusNot(orgId, cleanPppoe, id, "TERMINATED")) {
                throw new ResponseStatusException(HttpStatus.CONFLICT, "PPPoE username already exists in this organization: " + cleanPppoe);
            }
            sub.setPppoeUsername(StringUtils.hasText(cleanPppoe) ? cleanPppoe : null);
        }

        if (StringUtils.hasText(dto.getPppoePassword())) {
            sub.setPppoePasswordEnc(secretEncryptionUtil.encryptWithAad(dto.getPppoePassword(), orgId.toString()));
        }
        if (dto.getOntSerialNumber() != null) {
            sub.setOntSerialNumber(StringUtils.hasText(dto.getOntSerialNumber()) ? dto.getOntSerialNumber().trim().toUpperCase(Locale.ROOT) : null);
        }
        if (dto.getVlanId() != null) {
            sub.setVlanId(validateVlan(dto.getVlanId()));
        }
        if (dto.getStaticIp() != null) {
            sub.setStaticIp(StringUtils.hasText(dto.getStaticIp()) ? dto.getStaticIp().trim() : null);
        }
        sub.setMonthlyPriceOverride(dto.getMonthlyPriceOverride());
        if (dto.getBillingDay() != null) {
            sub.setBillingDay(normalizeBillingDay(dto.getBillingDay()));
        }
        if (dto.getNotes() != null) {
            sub.setNotes(dto.getNotes());
        }

        SubscriberSubscription saved = subscriptionRepository.save(sub);
        syncRadiusQuietly(saved);
        return toDto(saved);
    }

    @AuditRequired(
            action = "SUBSCRIBER_LIFECYCLE_TRANSITION",
            resourceType = "SUBSCRIBER_SUBSCRIPTION",
            logGroup = "BSS",
            scope = "PROJECT",
            category = "BILLING",
            resourceIdExpression = "#id"
    )
    public SubscriberSubscriptionDto transitionLifecycle(UUID id, String action, String reason) {
        UUID orgId = requireOrgId();
        assertBssFeatureUnlocked(orgId);

        SubscriberSubscription sub = subscriptionRepository.findByIdAndOrganizationId(id, orgId)
                .orElseThrow(() -> new EntityNotFoundException("Subscription not found: " + id));
        String current = sub.getStatus().toUpperCase(Locale.ROOT);
        String normalizedAction = action != null ? action.trim().toUpperCase(Locale.ROOT) : "";

        switch (normalizedAction) {
            case "ACTIVATE", "RESUME" -> {
                if ("TERMINATED".equals(current)) {
                    throw new IllegalArgumentException("Terminated subscription cannot be reactivated; create a new contract.");
                }
                sub.setStatus("ACTIVE");
                if (sub.getActivatedAt() == null) {
                    sub.setActivatedAt(LocalDateTime.now());
                }
                if (sub.getNextBillingDate() == null) {
                    sub.setNextBillingDate(computeNextBillingDate(sub.getBillingDay()));
                }
                sub.setIsolatedAt(null);
                syncCustomerOperationalStatus(sub.getCustomer(), "ACTIVE");
            }
            case "ISOLATE" -> {
                if (!"ACTIVE".equals(current)) {
                    throw new IllegalArgumentException("Only ACTIVE subscriptions can be isolated.");
                }
                sub.setStatus("ISOLATED");
                sub.setIsolatedAt(LocalDateTime.now());
                syncCustomerOperationalStatus(sub.getCustomer(), "ISOLATED");
            }
            case "SUSPEND" -> {
                if ("TERMINATED".equals(current)) {
                    throw new IllegalArgumentException("Terminated subscription cannot be suspended.");
                }
                sub.setStatus("SUSPENDED");
                syncCustomerOperationalStatus(sub.getCustomer(), "INACTIVE");
            }
            case "TERMINATE" -> {
                sub.setStatus("TERMINATED");
                sub.setTerminatedAt(LocalDateTime.now());
                syncCustomerOperationalStatus(sub.getCustomer(), "INACTIVE");
            }
            default -> throw new IllegalArgumentException("Unsupported lifecycle action: " + action);
        }

        if (StringUtils.hasText(reason)) {
            String prev = StringUtils.hasText(sub.getNotes()) ? sub.getNotes() + "\n" : "";
            sub.setNotes(prev + "[" + normalizedAction + "] " + reason.trim());
        }

        SubscriberSubscription saved = subscriptionRepository.save(sub);
        syncRadiusQuietly(saved);
        return toDto(saved);
    }

    private void syncRadiusQuietly(SubscriberSubscription sub) {
        if (radiusService == null || sub == null) return;
        try {
            radiusService.syncSubscriptionToRadius(sub);
        } catch (Exception ignored) {
            // Non-fatal: RADIUS accounts can also be batch-synced from /radius/nas
        }
    }

    private void syncCustomerOperationalStatus(Customer customer, String newStatus) {
        if (customer == null) return;
        customer.setStatus(newStatus);
        customerRepository.save(customer);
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

    private String generateContractNumber(UUID orgId, String customerCode) {
        String cleanCode = customerCode != null ? customerCode.replaceAll("[^A-Za-z0-9]", "").toUpperCase(Locale.ROOT) : "SUB";
        String base = "CTR-" + LocalDate.now().getYear() + "-" + cleanCode;
        if (!subscriptionRepository.existsByOrganizationIdAndContractNumberIgnoreCase(orgId, base)) {
            return base;
        }
        return base + "-" + (100 + new Random().nextInt(900));
    }

    private int normalizeBillingDay(Integer day) {
        if (day == null) return 1;
        return Math.max(1, Math.min(28, day));
    }

    private Integer validateVlan(Integer vlanId) {
        if (vlanId == null) return null;
        if (vlanId < 1 || vlanId > 4094) {
            throw new IllegalArgumentException("VLAN ID must be between 1 and 4094.");
        }
        return vlanId;
    }

    private LocalDate computeNextBillingDate(Integer billingDay) {
        int day = normalizeBillingDay(billingDay);
        LocalDate now = LocalDate.now();
        LocalDate nextMonth = now.plusMonths(1);
        return nextMonth.withDayOfMonth(Math.min(day, nextMonth.lengthOfMonth()));
    }

    private BigDecimal resolveEffectivePrice(SubscriberSubscription sub) {
        if (sub.getMonthlyPriceOverride() != null) return sub.getMonthlyPriceOverride();
        if (sub.getPlan() != null && sub.getPlan().getMonthlyPrice() != null) return sub.getPlan().getMonthlyPrice();
        return BigDecimal.ZERO;
    }

    private SubscriberSubscriptionDto toDto(SubscriberSubscription sub) {
        Customer c = sub.getCustomer();
        IspServicePlan p = sub.getPlan();
        return SubscriberSubscriptionDto.builder()
                .id(sub.getId())
                .projectId(sub.getProject() != null ? sub.getProject().getId() : null)
                .projectName(sub.getProject() != null ? sub.getProject().getName() : null)
                .projectCode(sub.getProject() != null ? sub.getProject().getCode() : null)
                .customerId(c != null ? c.getId() : null)
                .customerCode(c != null ? c.getCode() : null)
                .customerName(c != null ? c.getName() : null)
                .customerPhone(c != null ? c.getPhone() : null)
                .customerAddress(c != null ? c.getAddress() : null)
                .odpCode(c != null && c.getOdp() != null ? c.getOdp().getCode() : null)
                .splitterPortNumber(c != null ? c.getSplitterPortNumber() : null)
                .planId(p != null ? p.getId() : null)
                .planCode(p != null ? p.getCode() : null)
                .planName(p != null ? p.getName() : null)
                .downloadMbps(p != null ? p.getDownloadMbps() : null)
                .uploadMbps(p != null ? p.getUploadMbps() : null)
                .planMonthlyPrice(p != null ? p.getMonthlyPrice() : BigDecimal.ZERO)
                .effectiveMonthlyPrice(resolveEffectivePrice(sub))
                .monthlyPriceOverride(sub.getMonthlyPriceOverride())
                .currency(p != null ? p.getCurrency() : "IDR")
                .billingCycle(p != null ? p.getBillingCycle() : "MONTHLY")
                .contractNumber(sub.getContractNumber())
                .pppoeUsername(sub.getPppoeUsername())
                .hasPppoePassword(StringUtils.hasText(sub.getPppoePasswordEnc()))
                .ontSerialNumber(sub.getOntSerialNumber())
                .vlanId(sub.getVlanId())
                .staticIp(sub.getStaticIp())
                .billingDay(sub.getBillingDay())
                .activatedAt(sub.getActivatedAt())
                .nextBillingDate(sub.getNextBillingDate())
                .isolatedAt(sub.getIsolatedAt())
                .terminatedAt(sub.getTerminatedAt())
                .status(sub.getStatus())
                .notes(sub.getNotes())
                .createdAt(sub.getCreatedAt())
                .updatedAt(sub.getUpdatedAt())
                .build();
    }

    private UUID requireOrgId() {
        UUID orgId = OrganizationContext.getOrganizationId();
        if (orgId == null) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Organization context is required.");
        }
        return orgId;
    }
}
