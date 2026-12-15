package com.company.ftthgis.domain.network.service;

import com.company.ftthgis.domain.bss.entity.TenantPaymentConfig;
import com.company.ftthgis.domain.bss.repository.TenantPaymentConfigRepository;
import com.company.ftthgis.domain.network.dto.OutageBlastResultDto;
import com.company.ftthgis.domain.network.entity.Customer;
import com.company.ftthgis.domain.network.entity.ODC;
import com.company.ftthgis.domain.network.entity.ODP;
import com.company.ftthgis.domain.network.repository.CustomerRepository;
import com.company.ftthgis.domain.network.repository.ODCRepository;
import com.company.ftthgis.domain.network.repository.ODPRepository;
import com.company.ftthgis.domain.tenant.entity.Organization;
import com.company.ftthgis.domain.tenant.repository.OrganizationRepository;
import com.company.ftthgis.service.TenantPackageSubscriptionService;
import com.company.ftthgis.service.WhatsAppGatewayClient;
import com.company.ftthgis.util.SecretEncryptionUtil;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.util.StringUtils;

import java.util.*;
import java.util.stream.Collectors;

/**
 * <h1>WhatsAppOutageNotificationService</h1>
 * Handles automated WhatsApp blast notifications when network fiber outages occur.
 * Validates tenant entitlement for package PKG_WA_OUTAGE (feature.notification.wa_blast)
 * before dispatching messages to ftth-whatsapp-gateway (port 5005).
 */
@Service
@Transactional(readOnly = true)
@RequiredArgsConstructor
@Slf4j
public class WhatsAppOutageNotificationService {

    public static final String OUTAGE_FEATURE_KEY = "feature.notification.wa_blast";
    public static final String OUTAGE_PACKAGE_CODE = "PKG_WA_OUTAGE";

    private final WhatsAppGatewayClient whatsAppGatewayClient;
    private final TenantPackageSubscriptionService subscriptionService;
    private final CustomerRepository customerRepository;
    private final ODPRepository odpRepository;
    private final ODCRepository odcRepository;
    private final OrganizationRepository organizationRepository;

    @Autowired(required = false)
    private TenantPaymentConfigRepository paymentConfigRepository;

    @Autowired(required = false)
    private SecretEncryptionUtil secretEncryptionUtil;

    /**
     * Trigger an automated WhatsApp outage broadcast for a specified network asset (ODC or ODP).
     *
     * @param assetCode Code of the affected node (e.g. ODC-01, ODP-01)
     * @param assetType Type of node (ODC or ODP)
     * @param reason The incident reason (e.g. FIBERCUT, DOWN)
     * @return OutageBlastResultDto containing execution and queue status
     */
    public OutageBlastResultDto notifyOutageForAsset(String assetCode, String assetType, String reason) {
        Organization org = resolveOrganizationForAsset(assetCode, assetType);
        if (org == null) {
            log.warn("⚠️ [WA-OUTAGE] Could not resolve Organization for asset {} ({})", assetCode, assetType);
            return OutageBlastResultDto.builder()
                    .status("SKIPPED")
                    .reason("ORGANIZATION_NOT_FOUND")
                    .message("Asset organization could not be determined.")
                    .affectedCustomersCount(0)
                    .queuedCount(0)
                    .build();
        }

        List<Customer> affectedCustomers = findDownstreamCustomers(assetCode, assetType);
        return triggerOutageBlast(org, assetCode, assetType, affectedCustomers, reason);
    }

    /**
     * Core blast orchestrator. Validates entitlement, formats Indonesian message template,
     * and sends blast payload to Go WhatsApp gateway.
     */
    public OutageBlastResultDto triggerOutageBlast(
            Organization org,
            String assetCode,
            String assetType,
            List<Customer> affectedCustomers,
            String reason) {

        int totalAffected = affectedCustomers != null ? affectedCustomers.size() : 0;

        // 1. Entitlement Verification (Package PKG_WA_OUTAGE)
        boolean hasEntitlement = subscriptionService.hasActiveFeature(org.getId(), OUTAGE_FEATURE_KEY);
        if (!hasEntitlement) {
            log.info("📢 [WA-OUTAGE] Tenant '{}' ({}) does NOT have active entitlement '{}'. Outage WhatsApp blast skipped. (Requires package: {})",
                    org.getName(), org.getSlug(), OUTAGE_FEATURE_KEY, OUTAGE_PACKAGE_CODE);

            return OutageBlastResultDto.builder()
                    .status("SKIPPED")
                    .reason("NO_ACTIVE_ENTITLEMENT")
                    .requiredPackage(OUTAGE_PACKAGE_CODE)
                    .message("Tenant does not have an active subscription for PKG_WA_OUTAGE (" + OUTAGE_FEATURE_KEY + ").")
                    .affectedCustomersCount(totalAffected)
                    .queuedCount(0)
                    .build();
        }

        if (affectedCustomers == null || affectedCustomers.isEmpty()) {
            log.info("ℹ️ [WA-OUTAGE] No downstream customers found under asset {} ({})", assetCode, assetType);
            return OutageBlastResultDto.builder()
                    .status("SKIPPED")
                    .reason("NO_DOWNSTREAM_CUSTOMERS")
                    .message("No downstream customers connected to the impacted asset.")
                    .affectedCustomersCount(0)
                    .queuedCount(0)
                    .build();
        }

        // 2. Filter customers with valid phone numbers
        List<WhatsAppGatewayClient.BlastMessageItem> messages = new ArrayList<>();
        for (Customer c : affectedCustomers) {
            String phone = c.getPhone();
            if (phone == null || phone.isBlank()) {
                continue;
            }

            String cleanPhone = phone.replaceAll("\\D", "");
            if (cleanPhone.startsWith("0")) {
                cleanPhone = "62" + cleanPhone.substring(1);
            }
            String formattedPhone = cleanPhone.startsWith("+") ? cleanPhone : "+" + cleanPhone;

            String ispBrand = StringUtils.hasText(org.getName()) ? org.getName().trim() : org.getSlug();
            String bodyText = formatOutageMessage(
                    ispBrand,
                    c.getName() != null ? c.getName() : "Pelanggan Terhormat",
                    assetCode,
                    assetType,
                    reason
            );

            messages.add(WhatsAppGatewayClient.BlastMessageItem.builder()
                    .phone(formattedPhone)
                    .message(bodyText)
                    .language("id")
                    .build()
            );
        }

        if (messages.isEmpty()) {
            log.warn("⚠️ [WA-OUTAGE] None of the {} affected customers have a registered WhatsApp phone number.", totalAffected);
            return OutageBlastResultDto.builder()
                    .status("SKIPPED")
                    .reason("NO_VALID_PHONE_RECIPIENTS")
                    .message("Affected customers detected but none have a registered contact number.")
                    .affectedCustomersCount(totalAffected)
                    .queuedCount(0)
                    .build();
        }

        // 3. Resolve optional per-tenant Meta WhatsApp Cloud API credentials (AES-256-GCM AAD)
        String phoneNumberId = null;
        String accessToken = null;
        if (paymentConfigRepository != null) {
            TenantPaymentConfig cfg = paymentConfigRepository.findFirstByOrganizationId(org.getId()).orElse(null);
            if (cfg != null) {
                phoneNumberId = cfg.getWaPhoneNumberId();
                if (StringUtils.hasText(cfg.getWaAccessTokenEnc()) && secretEncryptionUtil != null) {
                    try {
                        accessToken = secretEncryptionUtil.decryptWithAad(cfg.getWaAccessTokenEnc(), org.getId().toString());
                    } catch (Exception ex) {
                        log.warn("⚠️ [WA-OUTAGE] Failed decrypting tenant WA token for org={}: {}", org.getSlug(), ex.getMessage());
                    }
                }
            }
        }

        // 4. Dispatch to Gateway (use 2-arg overload when no per-tenant credentials override is set)
        Optional<WhatsAppGatewayClient.BlastResponseData> blastResult =
                (StringUtils.hasText(phoneNumberId) || StringUtils.hasText(accessToken))
                        ? whatsAppGatewayClient.sendBlast(org.getSlug(), messages, phoneNumberId, accessToken)
                        : whatsAppGatewayClient.sendBlast(org.getSlug(), messages);

        if (blastResult.isPresent()) {
            String gwStatus = blastResult.get().getStatus();
            if ("skipped_unconfigured".equalsIgnoreCase(gwStatus)) {
                log.info("ℹ️ [WA-OUTAGE] WhatsApp Cloud API not configured for tenant {}; {} recipients skipped honestly.", org.getSlug(), messages.size());
                return OutageBlastResultDto.builder()
                        .status("SKIPPED_UNCONFIGURED")
                        .reason("WA_UNCONFIGURED")
                        .message("Outage blast recorded, but WhatsApp Cloud API credentials are not configured in Billing Settings.")
                        .affectedCustomersCount(totalAffected)
                        .queuedCount(0)
                        .build();
            }
            int queuedCount = blastResult.get().getCount() > 0 ? blastResult.get().getCount() : messages.size();
            log.info("✅ [WA-OUTAGE] Successfully queued {} WhatsApp outage alerts for tenant {}", queuedCount, org.getSlug());

            return OutageBlastResultDto.builder()
                    .status("QUEUED")
                    .reason("SUCCESS")
                    .message("Successfully queued " + queuedCount + " outage alerts to WhatsApp gateway.")
                    .affectedCustomersCount(totalAffected)
                    .queuedCount(queuedCount)
                    .build();
        } else {
            log.error("❌ [WA-OUTAGE] Failed dispatching blast to gateway for tenant {}", org.getSlug());
            return OutageBlastResultDto.builder()
                    .status("FAILED")
                    .reason("GATEWAY_DISPATCH_FAILED")
                    .message("ftth-whatsapp-gateway rejected or could not process blast request.")
                    .affectedCustomersCount(totalAffected)
                    .queuedCount(0)
                    .build();
        }
    }

    /**
     * Resolves all downstream Customers under an ODC or ODP.
     */
    public List<Customer> findDownstreamCustomers(String assetCode, String assetType) {
        List<Customer> results = new ArrayList<>();
        if ("ODP".equalsIgnoreCase(assetType)) {
            odpRepository.findByCode(assetCode).ifPresent(odp -> {
                results.addAll(customerRepository.findByOdp(odp));
            });
        } else if ("ODC".equalsIgnoreCase(assetType)) {
            odcRepository.findByCode(assetCode).ifPresent(odc -> {
                List<ODP> childOdps = odpRepository.findByOdc(odc);
                for (ODP odp : childOdps) {
                    results.addAll(customerRepository.findByOdp(odp));
                }
            });
        }
        return results;
    }

    private Organization resolveOrganizationForAsset(String assetCode, String assetType) {
        UUID orgId = null;
        if ("ODC".equalsIgnoreCase(assetType)) {
            orgId = odcRepository.findByCode(assetCode)
                    .map(ODC::getOrganizationIdValue)
                    .orElse(null);
        } else if ("ODP".equalsIgnoreCase(assetType)) {
            orgId = odpRepository.findByCode(assetCode)
                    .map(ODP::getOrganizationIdValue)
                    .orElse(null);
        }

        if (orgId == null) {
            orgId = com.company.ftthgis.config.tenant.OrganizationContext.getOrganizationId();
        }

        if (orgId != null) {
            return organizationRepository.findById(orgId).orElse(null);
        }
        return null;
    }

    private String formatOutageMessage(String ispBrand, String customerName, String assetCode, String assetType, String reason) {
        return String.format(
                "⚠️ *Pemberitahuan Gangguan Fiber Optik (%s)*\n\n" +
                "Halo *%s*,\n\n" +
                "Terdeteksi gangguan jaringan fiber optik yang berpotensi memengaruhi koneksi internet di lokasi Anda:\n" +
                "• Klaster Node: *%s* (%s)\n" +
                "• Indikasi Gangguan: *%s*\n\n" +
                "Tim teknisi lapangan saat ini sedang dalam perjalanan untuk penanganan darurat dan splicing fiber.\n" +
                "Layanan akan segera dipulihkan secepatnya.\n\n" +
                "Terima kasih atas kesabaran dan pengertian Anda.",
                ispBrand,
                customerName,
                assetCode,
                assetType,
                reason != null && !reason.isBlank() ? reason : "FIBERCUT"
        );
    }
}
