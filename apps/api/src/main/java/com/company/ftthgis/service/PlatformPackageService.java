package com.company.ftthgis.service;

import com.company.ftthgis.api.system.dto.CreatePackageRequest;
import com.company.ftthgis.api.system.dto.PackageKpiOverviewDto;
import com.company.ftthgis.api.system.dto.UpdatePackageRequest;
import com.company.ftthgis.api.tenant.dto.PackageResponseDto;
import com.company.ftthgis.domain.tenant.entity.PackageBillingType;
import com.company.ftthgis.domain.tenant.entity.PackageSubscriptionStatus;
import com.company.ftthgis.domain.tenant.entity.PlatformPackage;
import com.company.ftthgis.domain.tenant.repository.PlatformPackageRepository;
import com.company.ftthgis.domain.tenant.repository.TenantPackageSubscriptionRepository;
import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

import java.math.BigDecimal;
import java.util.*;
import java.util.stream.Collectors;

/**
 * Service Tata Kelola Katalog Master Paket Platform K2NET (Control Plane / Super Admin).
 */
@Service
@RequiredArgsConstructor
@Slf4j
public class PlatformPackageService {

    private static final List<String> VALID_PLAN_TIERS = List.of("FREE", "STARTER", "PRO", "ENTERPRISE");

    private final PlatformPackageRepository packageRepository;
    private final TenantPackageSubscriptionRepository subscriptionRepository;
    private final PackageEligibilityService eligibilityService;
    private final ObjectMapper objectMapper;

    @Autowired(required = false)
    private StringRedisTemplate stringRedisTemplate;

    @Transactional(readOnly = true)
    public List<PackageResponseDto> getAllPackagesAdmin() {
        return packageRepository.findAllByOrderBySortOrderAsc().stream()
                .map(this::mapToDto)
                .collect(Collectors.toList());
    }

    @Transactional(readOnly = true)
    public List<PackageResponseDto> getPublishedPackages() {
        return packageRepository.findByLifecycleStatusOrderBySortOrderAsc("PUBLISHED").stream()
                .filter(PlatformPackage::isPublished)
                .map(this::mapToDto)
                .collect(Collectors.toList());
    }

    @Transactional(readOnly = true)
    public List<PackageResponseDto> getPackagesByLifecycle(String status) {
        if (status == null || status.isBlank() || "ALL".equalsIgnoreCase(status)) {
            return getAllPackagesAdmin();
        }
        return packageRepository.findByLifecycleStatusOrderBySortOrderAsc(status.trim().toUpperCase()).stream()
                .map(this::mapToDto)
                .collect(Collectors.toList());
    }

    @Transactional(readOnly = true)
    public PackageResponseDto getPackageById(UUID id) {
        return packageRepository.findById(id)
                .map(this::mapToDto)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Paket tidak ditemukan."));
    }

    @Transactional(readOnly = true)
    public PackageKpiOverviewDto getKpiOverview() {
        long totalPackages = packageRepository.count();
        long publishedPackages = packageRepository.countByIsPublishedTrue();
        long activeSubscriptions = subscriptionRepository.findAll().stream()
                .filter(s -> s.getStatus() == PackageSubscriptionStatus.ACTIVE)
                .count();
        long distinctTenants = subscriptionRepository.countDistinctActiveTenants();

        // Hitung estimasi MRR add-on dari seluruh langganan aktif RECURRING_MONTHLY
        BigDecimal estimatedMrr = subscriptionRepository.findAll().stream()
                .filter(s -> s.getStatus() == PackageSubscriptionStatus.ACTIVE)
                .filter(s -> s.getPlatformPackage().getBillingType() == PackageBillingType.RECURRING_MONTHLY)
                .map(s -> s.getPlatformPackage().getPriceMonthly())
                .reduce(BigDecimal.ZERO, BigDecimal::add);

        return PackageKpiOverviewDto.builder()
                .totalPackages(totalPackages)
                .publishedPackages(publishedPackages)
                .activeSubscriptions(activeSubscriptions)
                .distinctSubscribedTenants(distinctTenants)
                .estimatedAddonMrr(estimatedMrr)
                .build();
    }

    @Transactional
    public PackageResponseDto createPackage(CreatePackageRequest request) {
        if (packageRepository.existsByCode(request.getCode().trim())) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "Kode paket '" + request.getCode() + "' sudah terdaftar.");
        }

        String prereqJson = writeJson(request.getPrerequisiteCodes());
        String conflictJson = writeJson(request.getConflictCodes());

        PlatformPackage pkg = PlatformPackage.builder()
                .code(request.getCode().trim().toUpperCase())
                .name(request.getName().trim())
                .category(request.getCategory())
                .billingType(request.getBillingType() != null ? request.getBillingType() : PackageBillingType.RECURRING_MONTHLY)
                .priceMonthly(request.getPriceMonthly())
                .minPlanTier(request.getMinPlanTier() != null ? request.getMinPlanTier().toUpperCase() : "FREE")
                .includedInTiers(writeJson(normalizeTiers(request.getIncludedInTiers())))
                .prerequisiteCodes(prereqJson)
                .conflictCodes(conflictJson)
                .featureKey(request.getFeatureKey() != null ? request.getFeatureKey().trim() : null)
                .quotaDeltaJson(request.getQuotaDeltaJson() != null ? request.getQuotaDeltaJson().trim() : "{}")
                .metadataJson(request.getMetadataJson() != null ? request.getMetadataJson().trim() : "{}")
                .isPublished(request.isPublished())
                .lifecycleStatus(request.getLifecycleStatus() != null ? request.getLifecycleStatus().trim() : "PUBLISHED")
                .iconName(request.getIconName() != null ? request.getIconName().trim() : "Package")
                .badgeLabel(request.getBadgeLabel() != null ? request.getBadgeLabel().trim() : null)
                .sortOrder(request.getSortOrder())
                .build();

        PlatformPackage saved = packageRepository.save(pkg);
        log.info("📦 PACKAGE CREATED: Code '{}' [{}] oleh sistem", saved.getCode(), saved.getName());
        return mapToDto(saved);
    }

    @Transactional
    public PlatformPackage resolvePackage(String identifier) {
        if (identifier == null || identifier.isBlank()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Package identifier cannot be empty.");
        }
        try {
            UUID uuid = UUID.fromString(identifier.trim());
            Optional<PlatformPackage> byId = packageRepository.findById(uuid);
            if (byId.isPresent()) return byId.get();
        } catch (IllegalArgumentException ignored) {
            // Not a UUID, fallback to lookup by unique package code
        }
        return packageRepository.findByCode(identifier.trim().toUpperCase())
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Paket tidak ditemukan: " + identifier));
    }

    public PackageResponseDto getPackageByIdOrCode(String identifier) {
        return mapToDto(resolvePackage(identifier));
    }

    @Transactional
    public PackageResponseDto updatePackage(String identifier, UpdatePackageRequest request) {
        PlatformPackage pkg = resolvePackage(identifier);

        pkg.setName(request.getName().trim());
        pkg.setCategory(request.getCategory());
        if (request.getBillingType() != null) pkg.setBillingType(request.getBillingType());
        if (request.getPriceMonthly() != null) pkg.setPriceMonthly(request.getPriceMonthly());
        boolean tierChanged = false;
        if (request.getMinPlanTier() != null) {
            String nextMin = request.getMinPlanTier().toUpperCase();
            if (!nextMin.equals(pkg.getMinPlanTier())) tierChanged = true;
            pkg.setMinPlanTier(nextMin);
        }
        if (request.getIncludedInTiers() != null) {
            String nextInc = writeJson(normalizeTiers(request.getIncludedInTiers()));
            if (!nextInc.equals(pkg.getIncludedInTiers())) tierChanged = true;
            pkg.setIncludedInTiers(nextInc);
        }
        if (request.getPrerequisiteCodes() != null) pkg.setPrerequisiteCodes(writeJson(request.getPrerequisiteCodes()));
        if (request.getConflictCodes() != null) pkg.setConflictCodes(writeJson(request.getConflictCodes()));
        if (request.getFeatureKey() != null) pkg.setFeatureKey(request.getFeatureKey().trim());
        if (request.getQuotaDeltaJson() != null) pkg.setQuotaDeltaJson(request.getQuotaDeltaJson().trim());
        if (request.getMetadataJson() != null) pkg.setMetadataJson(request.getMetadataJson().trim());
        if (request.getIsPublished() != null) pkg.setPublished(request.getIsPublished());
        if (request.getLifecycleStatus() != null) pkg.setLifecycleStatus(request.getLifecycleStatus().trim());
        if (request.getIconName() != null) pkg.setIconName(request.getIconName().trim());
        if (request.getBadgeLabel() != null) pkg.setBadgeLabel(request.getBadgeLabel().trim());
        if (request.getSortOrder() != null) pkg.setSortOrder(request.getSortOrder());

        PlatformPackage updated = packageRepository.save(pkg);
        if (tierChanged) {
            evictAllTenantPackageCaches();
        }
        log.info("📦 PACKAGE UPDATED: Code '{}' [{}]", updated.getCode(), updated.getName());
        return mapToDto(updated);
    }

    @Transactional
    public PackageResponseDto updatePackage(UUID id, UpdatePackageRequest request) {
        return updatePackage(id.toString(), request);
    }

    @Transactional
    public PackageResponseDto togglePublish(String identifier, Boolean published) {
        PlatformPackage pkg = resolvePackage(identifier);

        boolean newStatus = (published != null) ? published : !pkg.isPublished();
        pkg.setPublished(newStatus);
        if (newStatus && "DRAFT".equalsIgnoreCase(pkg.getLifecycleStatus())) {
            pkg.setLifecycleStatus("PUBLISHED");
        } else if (!newStatus && "PUBLISHED".equalsIgnoreCase(pkg.getLifecycleStatus())) {
            pkg.setLifecycleStatus("DRAFT");
        }
        PlatformPackage updated = packageRepository.save(pkg);
        log.info("📦 PACKAGE TOGGLED: Code '{}' published={}", updated.getCode(), updated.isPublished());
        return mapToDto(updated);
    }

    @Transactional
    public PackageResponseDto togglePublish(UUID id) {
        return togglePublish(id.toString(), null);
    }

    @Transactional
    public void deletePackage(String identifier) {
        PlatformPackage pkg = resolvePackage(identifier);

        long activeSubs = subscriptionRepository.countByPlatformPackageIdAndStatus(pkg.getId(), PackageSubscriptionStatus.ACTIVE);
        if (activeSubs > 0) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                    "Paket tidak dapat dihapus karena masih memiliki " + activeSubs + " langganan aktif. Silakan unpublish paket.");
        }

        packageRepository.delete(pkg);
        log.info("📦 PACKAGE DELETED: Code '{}'", pkg.getCode());
    }

    @Transactional
    public void deletePackage(UUID id) {
        deletePackage(id.toString());
    }

    public PackageResponseDto mapToDto(PlatformPackage pkg) {
        return PackageResponseDto.builder()
                .id(pkg.getId())
                .code(pkg.getCode())
                .name(pkg.getName())
                .category(pkg.getCategory())
                .billingType(pkg.getBillingType())
                .priceMonthly(pkg.getPriceMonthly())
                .minPlanTier(pkg.getMinPlanTier())
                .includedInTiers(eligibilityService.parseJsonStringList(pkg.getIncludedInTiers()))
                .prerequisiteCodes(eligibilityService.parseJsonStringList(pkg.getPrerequisiteCodes()))
                .conflictCodes(eligibilityService.parseJsonStringList(pkg.getConflictCodes()))
                .featureKey(pkg.getFeatureKey())
                .quotaDeltaJson(pkg.getQuotaDeltaJson())
                .metadataJson(pkg.getMetadataJson())
                .isPublished(pkg.isPublished())
                .lifecycleStatus(pkg.getLifecycleStatus())
                .iconName(pkg.getIconName())
                .badgeLabel(pkg.getBadgeLabel())
                .sortOrder(pkg.getSortOrder())
                .createdAt(pkg.getCreatedAt())
                .updatedAt(pkg.getUpdatedAt())
                .build();
    }

    private List<String> normalizeTiers(List<String> raw) {
        if (raw == null || raw.isEmpty()) return List.of();
        Set<String> cleaned = new LinkedHashSet<>();
        for (String item : raw) {
            if (item == null) continue;
            String upper = item.trim().toUpperCase(Locale.ROOT);
            if (VALID_PLAN_TIERS.contains(upper)) cleaned.add(upper);
        }
        return VALID_PLAN_TIERS.stream().filter(cleaned::contains).toList();
    }

    private void evictAllTenantPackageCaches() {
        if (stringRedisTemplate == null) return;
        try {
            Set<String> keys = stringRedisTemplate.keys("tenant:packages:*");
            if (keys != null && !keys.isEmpty()) {
                stringRedisTemplate.delete(keys);
                log.info("🧹 Evicted {} cached tenant package/feature keys after tier update.", keys.size());
            }
        } catch (Exception e) {
            log.warn("Gagal evict cache global tenant packages: {}", e.getMessage());
        }
    }

    private String writeJson(List<String> list) {
        if (list == null || list.isEmpty()) return "[]";
        try {
            return objectMapper.writeValueAsString(list);
        } catch (JsonProcessingException e) {
            return "[]";
        }
    }
}
