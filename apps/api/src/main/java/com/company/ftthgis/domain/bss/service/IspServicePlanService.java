package com.company.ftthgis.domain.bss.service;

import com.company.ftthgis.config.logging.AuditRequired;
import com.company.ftthgis.config.tenant.OrganizationContext;
import com.company.ftthgis.domain.bss.dto.IspServicePlanDto;
import com.company.ftthgis.domain.bss.entity.IspServicePlan;
import com.company.ftthgis.domain.bss.repository.IspServicePlanRepository;
import com.company.ftthgis.domain.bss.repository.SubscriberSubscriptionRepository;
import com.company.ftthgis.domain.tenant.entity.Organization;
import com.company.ftthgis.domain.tenant.repository.OrganizationRepository;
import com.company.ftthgis.service.TenantPackageSubscriptionService;
import jakarta.persistence.EntityNotFoundException;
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
import java.util.*;

@Service
@RequiredArgsConstructor
@Transactional
public class IspServicePlanService {

    public static final String BSS_BILLING_FEATURE_KEY = "feature.bss.customer_billing";

    private static final Set<String> ALLOWED_PLAN_TYPES = Set.of("RESIDENTIAL", "BUSINESS", "DEDICATED", "HOTSPOT");
    private static final Set<String> ALLOWED_CYCLES = Set.of("MONTHLY", "QUARTERLY", "ANNUAL");

    private final IspServicePlanRepository planRepository;
    private final SubscriberSubscriptionRepository subscriptionRepository;
    private final OrganizationRepository organizationRepository;
    private final TenantPackageSubscriptionService packageSubscriptionService;

    @Transactional(readOnly = true)
    public Page<IspServicePlanDto> listPlans(String search, String planType, Boolean activeOnly, Pageable pageable) {
        UUID orgId = requireOrgId();
        Specification<IspServicePlan> spec = (root, query, cb) -> {
            var pred = cb.equal(root.get("organization").get("id"), orgId);
            if (Boolean.TRUE.equals(activeOnly)) {
                pred = cb.and(pred, cb.isTrue(root.get("isActive")));
            }
            if (StringUtils.hasText(planType)) {
                pred = cb.and(pred, cb.equal(cb.upper(root.get("planType")), planType.trim().toUpperCase(Locale.ROOT)));
            }
            if (StringUtils.hasText(search)) {
                String pattern = "%" + search.trim().toLowerCase(Locale.ROOT) + "%";
                pred = cb.and(pred, cb.or(
                        cb.like(cb.lower(root.get("code")), pattern),
                        cb.like(cb.lower(root.get("name")), pattern),
                        cb.like(cb.lower(cb.coalesce(root.get("radiusProfileName"), "")), pattern)
                ));
            }
            return pred;
        };
        return planRepository.findAll(spec, pageable).map(p -> toDto(p, orgId));
    }

    @Transactional(readOnly = true)
    public Map<String, Object> getSummary() {
        UUID orgId = requireOrgId();
        List<IspServicePlan> plans = planRepository.findByOrganizationIdOrderByMonthlyPriceAsc(orgId);
        long activePlans = plans.stream().filter(p -> Boolean.TRUE.equals(p.getIsActive())).count();
        BigDecimal avgPrice = BigDecimal.ZERO;
        if (!plans.isEmpty()) {
            BigDecimal sum = plans.stream()
                    .map(p -> p.getMonthlyPrice() != null ? p.getMonthlyPrice() : BigDecimal.ZERO)
                    .reduce(BigDecimal.ZERO, BigDecimal::add);
            avgPrice = sum.divide(BigDecimal.valueOf(plans.size()), 0, java.math.RoundingMode.HALF_UP);
        }
        int maxDownload = plans.stream()
                .mapToInt(p -> p.getDownloadMbps() != null ? p.getDownloadMbps() : 0)
                .max()
                .orElse(0);
        boolean hasBssFeature = packageSubscriptionService != null
                && packageSubscriptionService.hasActiveFeature(orgId, BSS_BILLING_FEATURE_KEY);

        Map<String, Object> summary = new LinkedHashMap<>();
        summary.put("totalPlans", plans.size());
        summary.put("activePlans", activePlans);
        summary.put("averageMonthlyPrice", avgPrice);
        summary.put("maxDownloadMbps", maxDownload);
        summary.put("hasBssSuiteFeature", hasBssFeature);
        return summary;
    }

    @AuditRequired(
            action = "ISP_SERVICE_PLAN_CREATED",
            resourceType = "ISP_SERVICE_PLAN",
            logGroup = "BSS",
            scope = "ORGANIZATION",
            category = "BILLING",
            resourceIdExpression = "#dto.code"
    )
    public IspServicePlanDto createPlan(IspServicePlanDto dto) {
        UUID orgId = requireOrgId();
        assertBssFeatureUnlocked(orgId);
        validateDto(dto);

        String normalizedCode = dto.getCode().trim().toUpperCase(Locale.ROOT);
        if (planRepository.existsByOrganizationIdAndCodeIgnoreCase(orgId, normalizedCode)) {
            throw new IllegalArgumentException("Service plan code already exists in this organization: " + normalizedCode);
        }

        Organization org = organizationRepository.findById(orgId)
                .orElseThrow(() -> new EntityNotFoundException("Organization not found: " + orgId));

        IspServicePlan plan = new IspServicePlan();
        plan.setOrganization(org);
        applyFields(plan, dto, normalizedCode);

        IspServicePlan saved = planRepository.save(plan);
        return toDto(saved, orgId);
    }

    @AuditRequired(
            action = "ISP_SERVICE_PLAN_UPDATED",
            resourceType = "ISP_SERVICE_PLAN",
            logGroup = "BSS",
            scope = "ORGANIZATION",
            category = "BILLING",
            resourceIdExpression = "#id"
    )
    public IspServicePlanDto updatePlan(UUID id, IspServicePlanDto dto) {
        UUID orgId = requireOrgId();
        assertBssFeatureUnlocked(orgId);
        validateDto(dto);

        IspServicePlan plan = planRepository.findByIdAndOrganizationId(id, orgId)
                .orElseThrow(() -> new EntityNotFoundException("Service plan not found: " + id));

        String normalizedCode = dto.getCode().trim().toUpperCase(Locale.ROOT);
        if (planRepository.existsByOrganizationIdAndCodeIgnoreCaseAndIdNot(orgId, normalizedCode, id)) {
            throw new IllegalArgumentException("Service plan code already exists in this organization: " + normalizedCode);
        }

        applyFields(plan, dto, normalizedCode);
        return toDto(planRepository.save(plan), orgId);
    }

    @AuditRequired(
            action = "ISP_SERVICE_PLAN_DELETED",
            resourceType = "ISP_SERVICE_PLAN",
            logGroup = "BSS",
            scope = "ORGANIZATION",
            category = "BILLING",
            resourceIdExpression = "#id"
    )
    public void deletePlan(UUID id) {
        UUID orgId = requireOrgId();
        assertBssFeatureUnlocked(orgId);
        IspServicePlan plan = planRepository.findByIdAndOrganizationId(id, orgId)
                .orElseThrow(() -> new EntityNotFoundException("Service plan not found: " + id));

        long linkedCount = subscriptionRepository.countByOrganizationIdAndPlanIdAndStatusNot(orgId, id, "TERMINATED");
        if (linkedCount > 0) {
            throw new ResponseStatusException(
                    HttpStatus.CONFLICT,
                    "Cannot delete service plan '" + plan.getCode() + "' because " + linkedCount
                            + " active/pending subscriber(s) are still assigned to it. Deactivate the plan or migrate subscribers first."
            );
        }
        planRepository.delete(plan);
    }

    private void assertBssFeatureUnlocked(UUID orgId) {
        if (packageSubscriptionService != null
                && !packageSubscriptionService.hasActiveFeature(orgId, BSS_BILLING_FEATURE_KEY)) {
            throw new ResponseStatusException(
                    HttpStatus.FORBIDDEN,
                    "ISP Customer Billing & Service Plans Suite (PKG_ISP_BILLING_SUITE) is required. Activate it in the Marketplace or upgrade to PRO/ENTERPRISE."
            );
        }
    }

    private void validateDto(IspServicePlanDto dto) {
        if (dto == null || !StringUtils.hasText(dto.getCode()) || !StringUtils.hasText(dto.getName())) {
            throw new IllegalArgumentException("Service plan code and name are required.");
        }
        if (dto.getDownloadMbps() == null || dto.getDownloadMbps() < 1 || dto.getUploadMbps() == null || dto.getUploadMbps() < 1) {
            throw new IllegalArgumentException("Download and upload speeds must be at least 1 Mbps.");
        }
        if (dto.getMonthlyPrice() == null || dto.getMonthlyPrice().compareTo(BigDecimal.ZERO) < 0) {
            throw new IllegalArgumentException("Monthly price must be 0 or greater.");
        }
        if (dto.getGraceDays() != null && (dto.getGraceDays() < 0 || dto.getGraceDays() > 60)) {
            throw new IllegalArgumentException("Grace period must be between 0 and 60 days.");
        }
    }

    private void applyFields(IspServicePlan plan, IspServicePlanDto dto, String normalizedCode) {
        plan.setCode(normalizedCode);
        plan.setName(dto.getName().trim());
        plan.setDescription(dto.getDescription());
        String pType = StringUtils.hasText(dto.getPlanType()) ? dto.getPlanType().trim().toUpperCase(Locale.ROOT) : "RESIDENTIAL";
        plan.setPlanType(ALLOWED_PLAN_TYPES.contains(pType) ? pType : "RESIDENTIAL");
        plan.setDownloadMbps(dto.getDownloadMbps());
        plan.setUploadMbps(dto.getUploadMbps());
        plan.setBurstDownloadMbps(dto.getBurstDownloadMbps());
        plan.setBurstUploadMbps(dto.getBurstUploadMbps());
        plan.setFupQuotaGb(dto.getFupQuotaGb());
        plan.setMonthlyPrice(dto.getMonthlyPrice());
        plan.setCurrency(StringUtils.hasText(dto.getCurrency()) ? dto.getCurrency().trim().toUpperCase(Locale.ROOT) : "IDR");
        String cycle = StringUtils.hasText(dto.getBillingCycle()) ? dto.getBillingCycle().trim().toUpperCase(Locale.ROOT) : "MONTHLY";
        plan.setBillingCycle(ALLOWED_CYCLES.contains(cycle) ? cycle : "MONTHLY");
        plan.setGraceDays(dto.getGraceDays() != null ? dto.getGraceDays() : 7);
        if (dto.getSlaTargetPercent() != null) {
            plan.setSlaTargetPercent(dto.getSlaTargetPercent());
        } else {
            BigDecimal defaultSla = "DEDICATED".equals(plan.getPlanType())
                    ? new BigDecimal("99.90")
                    : ("BUSINESS".equals(plan.getPlanType()) ? new BigDecimal("99.50") : new BigDecimal("99.00"));
            plan.setSlaTargetPercent(defaultSla);
        }
        String defaultRadius = dto.getDownloadMbps() + "M/" + dto.getUploadMbps() + "M";
        plan.setRadiusProfileName(StringUtils.hasText(dto.getRadiusProfileName()) ? dto.getRadiusProfileName().trim() : defaultRadius);
        plan.setIsolationProfileName(StringUtils.hasText(dto.getIsolationProfileName()) ? dto.getIsolationProfileName().trim() : "ISOLIR_DEFAULT");
        plan.setIsActive(dto.getIsActive() != null ? dto.getIsActive() : Boolean.TRUE);
    }

    private IspServicePlanDto toDto(IspServicePlan plan, UUID orgId) {
        long activeCount = subscriptionRepository.countByOrganizationIdAndPlanIdAndStatusNot(orgId, plan.getId(), "TERMINATED");
        return IspServicePlanDto.builder()
                .id(plan.getId())
                .code(plan.getCode())
                .name(plan.getName())
                .description(plan.getDescription())
                .planType(plan.getPlanType())
                .downloadMbps(plan.getDownloadMbps())
                .uploadMbps(plan.getUploadMbps())
                .burstDownloadMbps(plan.getBurstDownloadMbps())
                .burstUploadMbps(plan.getBurstUploadMbps())
                .fupQuotaGb(plan.getFupQuotaGb())
                .monthlyPrice(plan.getMonthlyPrice())
                .currency(plan.getCurrency())
                .billingCycle(plan.getBillingCycle())
                .graceDays(plan.getGraceDays())
                .slaTargetPercent(plan.getSlaTargetPercent())
                .radiusProfileName(plan.getRadiusProfileName())
                .isolationProfileName(plan.getIsolationProfileName())
                .isActive(plan.getIsActive())
                .activeSubscriberCount(activeCount)
                .createdAt(plan.getCreatedAt())
                .updatedAt(plan.getUpdatedAt())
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
