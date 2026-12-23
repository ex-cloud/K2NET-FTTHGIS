package com.company.ftthgis.service;

import com.company.ftthgis.api.system.dto.GrantPackageRequest;
import com.company.ftthgis.api.tenant.dto.*;
import com.company.ftthgis.domain.tenant.entity.*;
import com.company.ftthgis.domain.tenant.repository.*;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.data.redis.core.RedisTemplate;
import org.springframework.http.HttpEntity;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.client.RestTemplate;
import org.springframework.web.server.ResponseStatusException;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.Duration;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.*;
import java.util.concurrent.TimeUnit;
import java.util.stream.Collectors;

/**
 * Service Tata Kelola Langganan Add-on Marketplace Tenant (Application Plane / Self-Service).
 *
 * <p>Mencakup:
 * <ul>
 *   <li>Katalog marketplace dengan status kelayakan 3-lapis dinamis</li>
 *   <li>Pemesanan paket dengan kalkulasi pro-rata co-termed dan dukungan auto-bundle prasyarat</li>
 *   <li>Pemberian hak akses POC/Trial gratis oleh Super Admin</li>
 *   <li>Sinkronisasi dan invalidasi Redis cache performa tinggi (<20ms)</li>
 * </ul>
 */
@Service
@RequiredArgsConstructor
@Slf4j
public class TenantPackageSubscriptionService {

    private static final String REDIS_KEY_PREFIX = "tenant:packages:";
    private static final long CACHE_TTL_HOURS = 1;

    private final PlatformPackageRepository packageRepository;
    private final TenantPackageSubscriptionRepository subscriptionRepository;
    private final OrganizationRepository organizationRepository;
    private final TenantLicenseRepository tenantLicenseRepository;
    private final BillingInvoiceRepository billingInvoiceRepository;
    private final PackageEligibilityService eligibilityService;
    private final RedisTemplate<String, Object> redisTemplate;
    @org.springframework.context.annotation.Lazy
    private final ProjectQuotaService projectQuotaService;

    @Autowired(required = false)
    private PaymentTransactionRepository paymentTransactionRepository;

    @Autowired(required = false)
    private RestTemplate restTemplate;

    @Value("${app.billing.allow-instant-sandbox-activation:false}")
    private boolean allowInstantSandboxActivation;

    @Value("${app.gateway.payment-url:http://payment-gateway:5002}")
    private String gatewayPaymentUrl;

    @Value("${app.gateway.token:}")
    private String gatewayToken;

    /**
     * Mengambil katalog marketplace lengkap beserta evaluasi status kelayakan tenant pemanggil.
     */
    @Transactional(readOnly = true)
    public List<PackageResponseDto> getMarketplaceCatalog(UUID orgId) {
        Organization org = organizationRepository.findById(orgId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Organisasi tenant tidak ditemukan."));

        LocalDateTime now = LocalDateTime.now();
        List<TenantPackageSubscription> activeSubs = subscriptionRepository
                .findActiveSubscriptionsByOrganizationId(orgId, now);

        Map<UUID, TenantPackageSubscription> activeMap = activeSubs.stream()
                .collect(Collectors.toMap(s -> s.getPlatformPackage().getId(), s -> s, (a, b) -> a));

        List<PlatformPackage> allPackages = packageRepository.findByIsPublishedTrueOrderBySortOrderAsc();

        return allPackages.stream().map(pkg -> {
            PackageResponseDto dto = mapToPackageDto(pkg);
            boolean isSubscribed = activeMap.containsKey(pkg.getId());
            dto.setSubscribed(isSubscribed);

            if (isSubscribed) {
                dto.setCurrentExpiresAt(activeMap.get(pkg.getId()).getExpiresAt());
                dto.setEligibility(PackageEligibilityDto.builder()
                        .isEligible(false)
                        .eligibilityState("ALREADY_ACTIVE")
                        .message("Paket ini sedang aktif.")
                        .build());
            } else {
                PackageEligibilityDto eligibility = eligibilityService.evaluateEligibility(org, pkg);
                dto.setEligibility(eligibility);
            }
            return dto;
        }).collect(Collectors.toList());
    }

    /**
     * Mengambil daftar seluruh langganan paket aktif milik tenant.
     */
    @Transactional(readOnly = true)
    public List<TenantPackageSubscriptionDto> getActiveSubscriptions(UUID orgId) {
        LocalDateTime now = LocalDateTime.now();
        return subscriptionRepository.findActiveSubscriptionsByOrganizationId(orgId, now).stream()
                .map(this::mapToSubscriptionDto)
                .collect(Collectors.toList());
    }

    /**
     * Memproses pesanan paket add-on dengan validasi 3 lapis, pro-rata co-termed, dan faktur penagihan.
     */
    @Transactional
    public OrderPackageResponseDto orderPackage(UUID orgId, OrderPackageRequest request, String callerUser) {
        Organization org = organizationRepository.findById(orgId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Organisasi tenant tidak ditemukan."));

        PlatformPackage targetPackage = packageRepository.findById(request.getPackageId())
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Paket add-on tidak ditemukan."));

        LocalDateTime now = LocalDateTime.now();

        // 1. Evaluasi Kelayakan
        PackageEligibilityDto eligibility = eligibilityService.evaluateEligibility(org, targetPackage);
        List<PlatformPackage> packagesToActivate = new ArrayList<>();
        packagesToActivate.add(targetPackage);

        if (!eligibility.isEligible()) {
            // Auto-bundle handling
            if ("PREREQUISITE_REQUIRED".equals(eligibility.getEligibilityState()) && request.isIncludePrerequisites()) {
                List<String> missingPrereqs = eligibility.getMissingPrerequisites();
                for (String code : missingPrereqs) {
                    PlatformPackage prereqPkg = packageRepository.findByCode(code)
                            .orElseThrow(() -> new ResponseStatusException(HttpStatus.INTERNAL_SERVER_ERROR,
                                    "Paket prasyarat " + code + " tidak ditemukan di katalog master."));
                    packagesToActivate.add(prereqPkg);
                }
                log.info("📦 AUTO-BUNDLE: Menambahkan {} paket prasyarat ke pesanan org '{}'",
                        missingPrereqs.size(), org.getSlug());
            } else {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST, eligibility.getMessage());
            }
        }

        // 2. Dapatkan Lisensi Aktif untuk Co-Terming
        Optional<TenantLicense> activeLicenseOpt = tenantLicenseRepository
                .findFirstByOrganizationIdAndStatusOrderByCreatedAtDesc(orgId, LicenseStatus.ACTIVE);

        LocalDateTime renewalExpiryDate = null;
        BigDecimal baseSum = BigDecimal.ZERO;

        for (PlatformPackage pkg : packagesToActivate) {
            BigDecimal pkgCost = pkg.getPriceMonthly();

            // Hitung pro-rata jika paket recurring dan lisensi memiliki tanggal jatuh tempo
            if (pkg.getBillingType() == PackageBillingType.RECURRING_MONTHLY && activeLicenseOpt.isPresent()) {
                TenantLicense lic = activeLicenseOpt.get();
                renewalExpiryDate = lic.getValidUntil();
                long daysRemaining = Duration.between(now, lic.getValidUntil()).toDays();
                if (daysRemaining > 0 && daysRemaining < 30) {
                    BigDecimal proRataRatio = BigDecimal.valueOf(daysRemaining)
                            .divide(BigDecimal.valueOf(30), 4, RoundingMode.HALF_UP);
                    pkgCost = pkgCost.multiply(proRataRatio).setScale(2, RoundingMode.HALF_UP);
                }
            } else if (pkg.getBillingType() == PackageBillingType.ONE_TIME) {
                renewalExpiryDate = null; // Permanen
            } else {
                renewalExpiryDate = now.plusMonths(1);
            }
            baseSum = baseSum.add(pkgCost);
        }

        // PPN 11%
        BigDecimal taxAmount = baseSum.multiply(new BigDecimal("0.11")).setScale(2, RoundingMode.HALF_UP);
        BigDecimal totalAmount = baseSum.add(taxAmount);

        // 3. Buat Faktur Penagihan BillingInvoice (BUG-SEC-F6-03: fail-closed, wajib Xendit untuk paket berbayar)
        String invNumber = "INV/" + LocalDate.now().getYear() + "/PKG-" + UUID.randomUUID().toString().substring(0, 8).toUpperCase();
        String description = "Add-on Subscription: " + packagesToActivate.stream()
                .map(PlatformPackage::getName)
                .collect(Collectors.joining(" + "));
        String packageCodesCsv = packagesToActivate.stream()
                .map(PlatformPackage::getCode)
                .collect(Collectors.joining(","));

        boolean requiresExternalPayment = totalAmount.compareTo(BigDecimal.ZERO) > 0 && !allowInstantSandboxActivation;
        if (requiresExternalPayment) {
            String externalRefId = "PKG:" + org.getSlug() + ":" + UUID.randomUUID();
            String paymentUrl = createExternalXenditInvoice(externalRefId, totalAmount, description, callerUser);

            BillingInvoice pendingInvoice = BillingInvoice.builder()
                    .organization(org)
                    .license(activeLicenseOpt.orElse(null))
                    .invoiceNumber(invNumber)
                    .description(description)
                    .amount(totalAmount)
                    .currency("IDR")
                    .status(InvoiceStatus.PENDING)
                    .dueDate(now.plusDays(3))
                    .paidAt(null)
                    .paymentMethod(request.getPaymentMethod())
                    .paymentChannel("XENDIT")
                    .externalInvoiceUrl(paymentUrl)
                    .externalReferenceId(externalRefId)
                    .build();
            BillingInvoice savedPendingInvoice = billingInvoiceRepository.save(pendingInvoice);

            if (paymentTransactionRepository != null) {
                PaymentTransaction tx = PaymentTransaction.builder()
                        .externalId(externalRefId)
                        .orgSlug(org.getSlug())
                        .planName("PKG:" + packageCodesCsv)
                        .amount(totalAmount)
                        .status("PENDING")
                        .payerEmail(callerUser)
                        .build();
                paymentTransactionRepository.save(tx);
            }

            log.info("💳 PACKAGE ORDER PENDING PAYMENT: Org '{}' membuat faktur {} (Total: Rp {}, Ref: {})",
                    org.getSlug(), savedPendingInvoice.getInvoiceNumber(), totalAmount, externalRefId);

            return OrderPackageResponseDto.builder()
                    .success(true)
                    .message("Faktur pembayaran telah dibuat. Paket add-on akan aktif otomatis setelah pembayaran Xendit terverifikasi.")
                    .invoiceId(savedPendingInvoice.getId())
                    .invoiceNumber(savedPendingInvoice.getInvoiceNumber())
                    .baseAmount(baseSum)
                    .taxAmount(taxAmount)
                    .totalAmount(totalAmount)
                    .currency("IDR")
                    .paymentUrl(paymentUrl)
                    .dueDate(savedPendingInvoice.getDueDate())
                    .activatedSubscriptions(List.of())
                    .isImmediateActivation(false)
                    .build();
        }

        BillingInvoice invoice = BillingInvoice.builder()
                .organization(org)
                .license(activeLicenseOpt.orElse(null))
                .invoiceNumber(invNumber)
                .description(description)
                .amount(totalAmount)
                .currency("IDR")
                .status(InvoiceStatus.PAID)
                .dueDate(now.plusDays(3))
                .paidAt(now)
                .paymentMethod(request.getPaymentMethod())
                .paymentChannel(totalAmount.compareTo(BigDecimal.ZERO) == 0 ? "FREE_ADDON" : "SANDBOX")
                .externalInvoiceUrl(null)
                .externalReferenceId("REF-" + invNumber)
                .build();

        BillingInvoice savedInvoice = billingInvoiceRepository.save(invoice);

        // 4. Buat / Perbarui Langganan Paket (hanya untuk paket gratis Rp 0 atau mode sandbox eksplisit)
        List<TenantPackageSubscriptionDto> activatedDtos = activatePackagesForInvoice(
                org, packagesToActivate, savedInvoice, renewalExpiryDate, callerUser, now);

        // 5. Invalidate Redis Cache
        evictTenantPackagesCache(orgId);

        log.info("🛒 PACKAGE ORDER COMPLETED: Org '{}' mengaktifkan {} paket add-on (Total: Rp {})",
                org.getSlug(), packagesToActivate.size(), totalAmount);

        return OrderPackageResponseDto.builder()
                .success(true)
                .message("Paket add-on berhasil diaktifkan.")
                .invoiceId(savedInvoice.getId())
                .invoiceNumber(savedInvoice.getInvoiceNumber())
                .baseAmount(baseSum)
                .taxAmount(taxAmount)
                .totalAmount(totalAmount)
                .currency("IDR")
                .paymentUrl(savedInvoice.getExternalInvoiceUrl())
                .dueDate(savedInvoice.getDueDate())
                .activatedSubscriptions(activatedDtos)
                .isImmediateActivation(true)
                .build();
    }

    /**
     * Mengaktifkan paket add-on marketplace setelah callback pembayaran Xendit terverifikasi HMAC.
     */
    @Transactional
    public boolean activatePackagesFromVerifiedPayment(String externalReferenceId, String packageCodesPlanName) {
        Optional<BillingInvoice> invoiceOpt = billingInvoiceRepository.findByExternalReferenceId(externalReferenceId);
        if (invoiceOpt.isEmpty()) {
            log.warn("Marketplace invoice not found for externalReferenceId={}", externalReferenceId);
            return false;
        }

        BillingInvoice invoice = invoiceOpt.get();
        if (invoice.getStatus() == InvoiceStatus.PAID) {
            return true;
        }

        Organization org = invoice.getOrganization();
        if (org == null) {
            return false;
        }

        String rawCodes = packageCodesPlanName != null && packageCodesPlanName.startsWith("PKG:")
                ? packageCodesPlanName.substring(4)
                : "";
        List<PlatformPackage> packages = new ArrayList<>();
        for (String code : rawCodes.split(",")) {
            String trimmed = code.trim();
            if (!trimmed.isEmpty()) {
                packageRepository.findByCode(trimmed).ifPresent(packages::add);
            }
        }
        if (packages.isEmpty()) {
            log.error("No valid platform packages found for verified callback ref={} codes={}", externalReferenceId, rawCodes);
            return false;
        }

        LocalDateTime now = LocalDateTime.now();
        Optional<TenantLicense> activeLicenseOpt = tenantLicenseRepository
                .findFirstByOrganizationIdAndStatusOrderByCreatedAtDesc(org.getId(), LicenseStatus.ACTIVE);
        LocalDateTime renewalExpiryDate = activeLicenseOpt.map(TenantLicense::getValidUntil).orElse(now.plusMonths(1));

        invoice.setStatus(InvoiceStatus.PAID);
        invoice.setPaidAt(now);
        BillingInvoice paidInvoice = billingInvoiceRepository.save(invoice);

        activatePackagesForInvoice(org, packages, paidInvoice, renewalExpiryDate, "XENDIT_WEBHOOK", now);
        evictTenantPackagesCache(org.getId());

        log.info("✅ MARKETPLACE PAYMENT SETTLED: Org '{}' mengaktifkan {} paket via callback {}",
                org.getSlug(), packages.size(), externalReferenceId);
        return true;
    }

    private List<TenantPackageSubscriptionDto> activatePackagesForInvoice(
            Organization org,
            List<PlatformPackage> packagesToActivate,
            BillingInvoice savedInvoice,
            LocalDateTime renewalExpiryDate,
            String callerUser,
            LocalDateTime now) {
        UUID orgId = org.getId();
        List<TenantPackageSubscriptionDto> activatedDtos = new ArrayList<>();
        for (PlatformPackage pkg : packagesToActivate) {
            LocalDateTime pkgExpiry = pkg.getBillingType() == PackageBillingType.ONE_TIME ? null : renewalExpiryDate;
            Optional<TenantPackageSubscription> existingSubOpt = subscriptionRepository
                    .findByOrganizationIdAndPlatformPackageId(orgId, pkg.getId());

            TenantPackageSubscription sub;
            if (existingSubOpt.isPresent()) {
                sub = existingSubOpt.get();
                sub.setStatus(PackageSubscriptionStatus.ACTIVE);
                sub.setActivatedAt(now);
                sub.setExpiresAt(pkgExpiry);
                sub.setAutoRenew(true);
                sub.setLastInvoice(savedInvoice);
            } else {
                sub = TenantPackageSubscription.builder()
                        .organization(org)
                        .platformPackage(pkg)
                        .status(PackageSubscriptionStatus.ACTIVE)
                        .grantedBy("PAYMENT_GATEWAY")
                        .grantNotes("Pembelian mandiri via marketplace oleh " + callerUser)
                        .activatedAt(now)
                        .expiresAt(pkgExpiry)
                        .autoRenew(true)
                        .lastInvoice(savedInvoice)
                        .build();
            }
            TenantPackageSubscription savedSub = subscriptionRepository.save(sub);
            activatedDtos.add(mapToSubscriptionDto(savedSub));
        }
        return activatedDtos;
    }

    @SuppressWarnings("unchecked")
    private String createExternalXenditInvoice(String externalRefId, BigDecimal amount, String description, String email) {
        if (restTemplate == null) {
            throw new ResponseStatusException(HttpStatus.BAD_GATEWAY,
                    "Payment gateway tidak tersedia. Aktivasi paket berbayar memerlukan verifikasi pembayaran.");
        }
        try {
            HttpHeaders headers = new HttpHeaders();
            headers.setContentType(MediaType.APPLICATION_JSON);
            if (gatewayToken != null && !gatewayToken.isBlank()) {
                headers.set("X-Gateway-Token", gatewayToken);
            }
            Map<String, Object> payload = Map.of(
                    "external_id", externalRefId,
                    "amount", amount,
                    "description", description,
                    "email", email != null && !email.isBlank() ? email : "billing@kdua.net"
            );
            String targetUrl = gatewayPaymentUrl + "/api/v1/invoice";
            ResponseEntity<Map> resp = restTemplate.postForEntity(targetUrl, new HttpEntity<>(payload, headers), Map.class);
            if (!resp.getStatusCode().is2xxSuccessful() || resp.getBody() == null || resp.getBody().get("invoice_url") == null) {
                throw new ResponseStatusException(HttpStatus.BAD_GATEWAY,
                        "Gagal membuat faktur pembayaran Xendit. Silakan coba lagi.");
            }
            return String.valueOf(resp.getBody().get("invoice_url"));
        } catch (ResponseStatusException rse) {
            throw rse;
        } catch (Exception ex) {
            log.error("Failed to create Xendit invoice via payment-gateway for {}: {}", externalRefId, ex.getMessage());
            throw new ResponseStatusException(HttpStatus.BAD_GATEWAY,
                    "Gagal terhubung ke Payment Gateway untuk pembuatan tagihan Xendit.");
        }
    }

    /**
     * Memberikan paket gratis / POC uji coba kepada tenant oleh Super Admin.
     */
    @Transactional
    public TenantPackageSubscriptionDto grantPackageManually(UUID orgId, GrantPackageRequest request, String adminActor) {
        Organization org = organizationRepository.findById(orgId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Organisasi tenant tidak ditemukan."));

        PlatformPackage pkg;
        if (request.getPackageId() != null) {
            pkg = packageRepository.findById(request.getPackageId())
                    .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Paket platform tidak ditemukan."));
        } else if (request.getPackageCode() != null && !request.getPackageCode().isBlank()) {
            pkg = packageRepository.findByCode(request.getPackageCode().trim().toUpperCase(Locale.ROOT))
                    .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND,
                            "Paket platform tidak ditemukan: " + request.getPackageCode()));
        } else {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "packageId atau packageCode wajib diisi.");
        }

        String normalizedNotes = (request.getGrantNotes() != null && !request.getGrantNotes().isBlank())
                ? request.getGrantNotes().trim()
                : "Manual POC Grant";

        LocalDateTime now = LocalDateTime.now();
        LocalDateTime expiresAt = now.plusDays(request.getDurationDays());

        Optional<TenantPackageSubscription> existingSubOpt = subscriptionRepository
                .findByOrganizationIdAndPlatformPackageId(orgId, pkg.getId());

        TenantPackageSubscription sub;
        if (existingSubOpt.isPresent()) {
            sub = existingSubOpt.get();
            sub.setStatus(PackageSubscriptionStatus.ACTIVE);
            sub.setGrantedBy("ADMIN_MANUAL");
            sub.setGrantNotes(normalizedNotes + " (Diberikan oleh: " + adminActor + ")");
            sub.setActivatedAt(now);
            sub.setExpiresAt(expiresAt);
            sub.setAutoRenew(false);
        } else {
            sub = TenantPackageSubscription.builder()
                    .organization(org)
                    .platformPackage(pkg)
                    .status(PackageSubscriptionStatus.ACTIVE)
                    .grantedBy("ADMIN_MANUAL")
                    .grantNotes(normalizedNotes + " (Diberikan oleh: " + adminActor + ")")
                    .activatedAt(now)
                    .expiresAt(expiresAt)
                    .autoRenew(false)
                    .build();
        }

        TenantPackageSubscription saved = subscriptionRepository.save(sub);
        evictTenantPackagesCache(orgId);
        if (projectQuotaService != null) {
            projectQuotaService.evictQuotaCache(orgId);
        }

        log.info("🎁 PACKAGE MANUAL GRANT: Org '{}' menerima paket '{}' selama {} hari oleh Admin '{}'",
                org.getSlug(), pkg.getCode(), request.getDurationDays(), adminActor);

        return mapToSubscriptionDto(saved);
    }

    /**
     * Membatalkan perpanjangan otomatis (*auto-renew*) paket oleh tenant.
     */
    @Transactional
    public TenantPackageSubscriptionDto cancelAutoRenew(UUID subscriptionId, UUID orgId) {
        TenantPackageSubscription sub = subscriptionRepository.findById(subscriptionId)
                .filter(s -> s.getOrganization().getId().equals(orgId))
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Langganan paket tidak ditemukan."));

        sub.setAutoRenew(false);
        TenantPackageSubscription updated = subscriptionRepository.save(sub);
        log.info("🚫 AUTO-RENEW CANCELLED: Sub ID '{}' org '{}'", subscriptionId, orgId);
        return mapToSubscriptionDto(updated);
    }

    /**
     * Mengambil seluruh langganan paket tenant untuk kebutuhan Super Admin.
     */
    @Transactional(readOnly = true)
    public List<TenantPackageSubscriptionDto> getAllSubscriptionsAdmin() {
        return subscriptionRepository.findAll().stream()
                .map(this::mapToSubscriptionDto)
                .collect(Collectors.toList());
    }

    /**
     * Memeriksa apakah suatu organisasi memiliki paket aktif tertentu dengan Redis Caching.
     */
    @Transactional(readOnly = true)
    public boolean hasActivePackage(UUID orgId, String packageCode) {
        if (orgId == null || packageCode == null) return false;

        String cacheKey = REDIS_KEY_PREFIX + orgId;
        try {
            Object cached = redisTemplate.opsForValue().get(cacheKey);
            if (cached instanceof Set<?> set) {
                return set.contains(packageCode.toUpperCase());
            }
        } catch (Exception e) {
            log.warn("Redis lookup failed for key '{}': {}", cacheKey, e.getMessage());
        }

        // Cache miss -> Query DB
        LocalDateTime now = LocalDateTime.now();
        List<TenantPackageSubscription> activeSubs = subscriptionRepository
                .findActiveSubscriptionsByOrganizationId(orgId, now);

        Set<String> activeCodes = activeSubs.stream()
                .map(s -> s.getPlatformPackage().getCode().toUpperCase())
                .collect(Collectors.toSet());

        try {
            redisTemplate.opsForValue().set(cacheKey, activeCodes, CACHE_TTL_HOURS, TimeUnit.HOURS);
        } catch (Exception e) {
            log.warn("Failed caching packages for key '{}': {}", cacheKey, e.getMessage());
        }

        return activeCodes.contains(packageCode.toUpperCase());
    }

    /**
     * Memeriksa apakah suatu organisasi memiliki fitur aktif tertentu dari paket add-on,
     * bawaan tier subscription plan ({@code included_in_tiers}), atau Platform Root Org (ops.kdua.net)
     * dengan Redis Caching.
     * Evaluasi mencocokkan featureKey paket (misal 'feature.telemetry.olt_poller') atau package code (misal 'PKG_OLT_POLLER').
     */
    @Transactional(readOnly = true)
    public boolean hasActiveFeature(UUID orgId, String featureKey) {
        if (orgId == null || featureKey == null || featureKey.isBlank()) return false;

        String cacheKey = REDIS_KEY_PREFIX + "features:" + orgId;
        try {
            if (redisTemplate != null) {
                Object cached = redisTemplate.opsForValue().get(cacheKey);
                if (cached instanceof Set<?> set) {
                    return set.contains(featureKey.toLowerCase()) || set.contains(featureKey.toUpperCase());
                }
            }
        } catch (Exception e) {
            log.warn("Redis lookup failed for key '{}': {}", cacheKey, e.getMessage());
        }

        Set<String> activeKeys = resolveEffectiveActiveFeatureKeys(orgId);

        try {
            if (redisTemplate != null) {
                redisTemplate.opsForValue().set(cacheKey, activeKeys, CACHE_TTL_HOURS, TimeUnit.HOURS);
            }
        } catch (Exception e) {
            log.warn("Failed caching features for key '{}': {}", cacheKey, e.getMessage());
        }

        return activeKeys.contains(featureKey.toLowerCase()) || activeKeys.contains(featureKey.toUpperCase());
    }

    private Set<String> resolveEffectiveActiveFeatureKeys(UUID orgId) {
        Set<String> activeKeys = new HashSet<>();
        LocalDateTime now = LocalDateTime.now();

        List<TenantPackageSubscription> activeSubs = subscriptionRepository != null
                ? subscriptionRepository.findActiveSubscriptionsByOrganizationId(orgId, now)
                : Collections.emptyList();
        for (TenantPackageSubscription sub : activeSubs) {
            addPackageKeys(activeKeys, sub.getPlatformPackage());
        }

        // Evaluate included_in_tiers JSONB from platform_packages and platform root status (ADR-0038)
        if (organizationRepository != null && packageRepository != null) {
            organizationRepository.findById(orgId).ifPresent(org -> {
                boolean isRoot = org.isPlatformRootOrg() || "system".equalsIgnoreCase(org.getSlug());
                String planTier = (org.getSubscriptionPlan() != null && org.getSubscriptionPlan().getName() != null)
                        ? org.getSubscriptionPlan().getName().toUpperCase(Locale.ROOT)
                        : "FREE";

                for (PlatformPackage pkg : packageRepository.findAll()) {
                    if (isRoot) {
                        addPackageKeys(activeKeys, pkg);
                        continue;
                    }
                    List<String> includedTiers = parseIncludedTiers(pkg.getIncludedInTiers());
                    if (includedTiers.stream().anyMatch(t -> t != null && t.equalsIgnoreCase(planTier))) {
                        addPackageKeys(activeKeys, pkg);
                    }
                }
            });
        }
        return activeKeys;
    }

    private void addPackageKeys(Set<String> activeKeys, PlatformPackage pkg) {
        if (pkg == null) return;
        if (pkg.getCode() != null && !pkg.getCode().isBlank()) {
            activeKeys.add(pkg.getCode().toUpperCase(Locale.ROOT));
        }
        if (pkg.getFeatureKey() != null && !pkg.getFeatureKey().isBlank()) {
            activeKeys.add(pkg.getFeatureKey().toLowerCase(Locale.ROOT));
            activeKeys.add(pkg.getFeatureKey().toUpperCase(Locale.ROOT));
        }
    }

    private List<String> parseIncludedTiers(String json) {
        if (json == null || json.isBlank()) return Collections.emptyList();
        try {
            com.fasterxml.jackson.databind.ObjectMapper mapper = new com.fasterxml.jackson.databind.ObjectMapper();
            return mapper.readValue(json, new com.fasterxml.jackson.core.type.TypeReference<List<String>>() {});
        } catch (Exception e) {
            return Collections.emptyList();
        }
    }

    /**
     * Mengambil ikhtisar hak fitur aktif (Entitlements) dan alokasi booster kuota tenant.
     */
    @Transactional(readOnly = true)
    public TenantEntitlementsResponseDto getTenantEntitlements(UUID orgId) {
        Organization org = organizationRepository.findById(orgId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Organisasi tenant tidak ditemukan."));

        LocalDateTime now = LocalDateTime.now();
        List<TenantPackageSubscription> activeSubs = subscriptionRepository
                .findActiveSubscriptionsByOrganizationId(orgId, now);

        Set<String> packageCodeSet = new LinkedHashSet<>();
        Set<String> featureKeySet = new LinkedHashSet<>();

        for (TenantPackageSubscription s : activeSubs) {
            if (s.getPlatformPackage() != null) {
                if (s.getPlatformPackage().getCode() != null) packageCodeSet.add(s.getPlatformPackage().getCode());
                if (s.getPlatformPackage().getFeatureKey() != null && !s.getPlatformPackage().getFeatureKey().isBlank()) {
                    featureKeySet.add(s.getPlatformPackage().getFeatureKey());
                }
            }
        }

        boolean isRoot = org.isPlatformRootOrg() || "system".equalsIgnoreCase(org.getSlug());
        String planTier = (org.getSubscriptionPlan() != null && org.getSubscriptionPlan().getName() != null)
                ? org.getSubscriptionPlan().getName().toUpperCase(Locale.ROOT)
                : "FREE";
        for (PlatformPackage pkg : packageRepository.findAll()) {
            boolean unlockedByPlan = isRoot || parseIncludedTiers(pkg.getIncludedInTiers()).stream()
                    .anyMatch(t -> t != null && t.equalsIgnoreCase(planTier));
            if (unlockedByPlan) {
                if (pkg.getCode() != null) packageCodeSet.add(pkg.getCode());
                if (pkg.getFeatureKey() != null && !pkg.getFeatureKey().isBlank()) {
                    featureKeySet.add(pkg.getFeatureKey());
                }
            }
        }

        List<String> activePackages = new ArrayList<>(packageCodeSet);
        List<String> activeFeatures = new ArrayList<>(featureKeySet);

        Map<String, Integer> quotaDeltas = projectQuotaService.getActiveQuotaDeltas(orgId);
        Map<String, Object> quotaSummary = projectQuotaService.getQuotaSummary(org);

        return TenantEntitlementsResponseDto.builder()
                .activeFeatures(activeFeatures)
                .activePackages(activePackages)
                .quotaDeltas(quotaDeltas)
                .quotaSummary(quotaSummary)
                .build();
    }

    /**
     * Menghapus cache paket dan fitur in-memory Redis tenant.
     */
    public void evictTenantPackagesCache(UUID orgId) {
        if (orgId == null) return;
        String cacheKey1 = REDIS_KEY_PREFIX + orgId;
        String cacheKey2 = REDIS_KEY_PREFIX + "features:" + orgId;
        try {
            redisTemplate.delete(List.of(cacheKey1, cacheKey2));
            log.debug("🧹 REDIS EVICTION: Kunci paket & fitur tenant '{}' berhasil dihapus.", orgId);
        } catch (Exception e) {
            log.warn("Gagal evict Redis key untuk org '{}': {}", orgId, e.getMessage());
        }
    }

    public TenantPackageSubscriptionDto mapToSubscriptionDto(TenantPackageSubscription sub) {
        PlatformPackage pkg = sub.getPlatformPackage();
        return TenantPackageSubscriptionDto.builder()
                .id(sub.getId())
                .organizationId(sub.getOrganization() != null ? sub.getOrganization().getId() : null)
                .organizationName(sub.getOrganization() != null ? sub.getOrganization().getName() : null)
                .packageId(pkg.getId())
                .packageCode(pkg.getCode())
                .packageName(pkg.getName())
                .packageCategory(pkg.getCategory())
                .billingType(pkg.getBillingType())
                .priceMonthly(pkg.getPriceMonthly())
                .iconName(pkg.getIconName())
                .badgeLabel(pkg.getBadgeLabel())
                .featureKey(pkg.getFeatureKey())
                .quotaDeltaJson(pkg.getQuotaDeltaJson())
                .status(sub.getStatus())
                .grantedBy(sub.getGrantedBy())
                .grantNotes(sub.getGrantNotes())
                .activatedAt(sub.getActivatedAt())
                .expiresAt(sub.getExpiresAt())
                .autoRenew(sub.isAutoRenew())
                .isActive(sub.isActive())
                .lastInvoiceId(sub.getLastInvoice() != null ? sub.getLastInvoice().getId() : null)
                .lastInvoiceNumber(sub.getLastInvoice() != null ? sub.getLastInvoice().getInvoiceNumber() : null)
                .createdAt(sub.getCreatedAt())
                .updatedAt(sub.getUpdatedAt())
                .build();
    }

    private PackageResponseDto mapToPackageDto(PlatformPackage pkg) {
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
                .iconName(pkg.getIconName())
                .badgeLabel(pkg.getBadgeLabel())
                .sortOrder(pkg.getSortOrder())
                .createdAt(pkg.getCreatedAt())
                .updatedAt(pkg.getUpdatedAt())
                .build();
    }
}
