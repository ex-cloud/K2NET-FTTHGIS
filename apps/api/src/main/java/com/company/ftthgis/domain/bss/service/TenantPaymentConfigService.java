package com.company.ftthgis.domain.bss.service;

import com.company.ftthgis.config.logging.AuditRequired;
import com.company.ftthgis.config.tenant.OrganizationContext;
import com.company.ftthgis.domain.bss.dto.TenantPaymentConfigDto;
import com.company.ftthgis.domain.bss.entity.TenantPaymentConfig;
import com.company.ftthgis.domain.bss.repository.TenantPaymentConfigRepository;
import com.company.ftthgis.domain.tenant.entity.Organization;
import com.company.ftthgis.domain.tenant.repository.OrganizationRepository;
import com.company.ftthgis.service.TenantPackageSubscriptionService;
import com.company.ftthgis.util.SecretEncryptionUtil;
import jakarta.persistence.EntityNotFoundException;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.util.StringUtils;
import org.springframework.web.server.ResponseStatusException;

import java.math.BigDecimal;
import java.util.Locale;
import java.util.Set;
import java.util.UUID;

@Service
@RequiredArgsConstructor
@Transactional
@Slf4j
public class TenantPaymentConfigService {

    public static final Set<String> SUPPORTED_PROVIDERS = Set.of("XENDIT", "MIDTRANS", "TRIPAY", "DUITKU");
    public static final String WA_TENANT_MAPPING_PREFIX = "wa:tenant:mapping:";

    private final TenantPaymentConfigRepository configRepository;
    private final OrganizationRepository organizationRepository;
    private final SecretEncryptionUtil secretEncryptionUtil;
    private final TenantPackageSubscriptionService packageSubscriptionService;

    @Autowired(required = false)
    private StringRedisTemplate redisTemplate;

    @Value("${app.tenant-base-domain:kdua.net}")
    private String tenantBaseDomain;

    @Transactional(readOnly = true)
    public TenantPaymentConfigDto getConfig() {
        UUID orgId = requireOrgId();
        Organization org = organizationRepository.findById(orgId)
                .orElseThrow(() -> new EntityNotFoundException("Organization not found: " + orgId));
        TenantPaymentConfig cfg = configRepository.findFirstByOrganizationId(orgId)
                .orElseGet(() -> buildDefaultUnsaved(org));
        return toDto(cfg, org);
    }

    @AuditRequired(
            action = "TENANT_BILLING_CONFIG_UPDATED",
            resourceType = "TENANT_PAYMENT_CONFIG",
            logGroup = "BSS",
            scope = "ORGANIZATION",
            category = "BILLING",
            severity = "WARN"
    )
    public TenantPaymentConfigDto saveConfig(TenantPaymentConfigDto dto) {
        UUID orgId = requireOrgId();
        assertBssFeatureUnlocked(orgId);
        if (dto == null) {
            throw new IllegalArgumentException("Billing configuration payload is required.");
        }

        Organization org = organizationRepository.findById(orgId)
                .orElseThrow(() -> new EntityNotFoundException("Organization not found: " + orgId));

        TenantPaymentConfig cfg = configRepository.findFirstByOrganizationId(orgId)
                .orElseGet(() -> buildDefaultUnsaved(org));

        if (StringUtils.hasText(dto.getProvider())) {
            String normalized = dto.getProvider().trim().toUpperCase(Locale.ROOT);
            if (!SUPPORTED_PROVIDERS.contains(normalized)) {
                throw new IllegalArgumentException("Unsupported payment gateway provider: " + normalized);
            }
            cfg.setProvider(normalized);
        }

        if (dto.getIsActive() != null) cfg.setIsActive(dto.getIsActive());
        if (dto.getIsSandbox() != null) cfg.setIsSandbox(dto.getIsSandbox());
        if (dto.getMerchantCode() != null) {
            cfg.setMerchantCode(StringUtils.hasText(dto.getMerchantCode()) ? dto.getMerchantCode().trim() : null);
        }

        // Write-only AES-256-GCM AAD encryption (only overwrite when non-blank value provided)
        if (StringUtils.hasText(dto.getApiKey())) {
            cfg.setApiKeyEnc(secretEncryptionUtil.encryptWithAad(dto.getApiKey().trim(), orgId.toString()));
        }
        if (StringUtils.hasText(dto.getPrivateKey())) {
            cfg.setPrivateKeyEnc(secretEncryptionUtil.encryptWithAad(dto.getPrivateKey().trim(), orgId.toString()));
        }
        if (StringUtils.hasText(dto.getWebhookSecret())) {
            cfg.setWebhookSecretEnc(secretEncryptionUtil.encryptWithAad(dto.getWebhookSecret().trim(), orgId.toString()));
        }

        if (dto.getTaxRatePercent() != null) {
            if (dto.getTaxRatePercent().compareTo(BigDecimal.ZERO) < 0
                    || dto.getTaxRatePercent().compareTo(new BigDecimal("100")) > 0) {
                throw new IllegalArgumentException("Tax rate must be between 0% and 100%.");
            }
            cfg.setTaxRatePercent(dto.getTaxRatePercent());
        }
        if (dto.getLateFeeAmount() != null) {
            if (dto.getLateFeeAmount().compareTo(BigDecimal.ZERO) < 0) {
                throw new IllegalArgumentException("Late fee amount cannot be negative.");
            }
            cfg.setLateFeeAmount(dto.getLateFeeAmount());
        }
        if (dto.getInvoiceDueDays() != null) {
            int dueDays = Math.max(1, Math.min(60, dto.getInvoiceDueDays()));
            cfg.setInvoiceDueDays(dueDays);
        }
        if (StringUtils.hasText(dto.getInvoicePrefix())) {
            String prefix = dto.getInvoicePrefix().trim().replaceAll("[^A-Za-z0-9_-]", "").toUpperCase(Locale.ROOT);
            cfg.setInvoicePrefix(prefix.isEmpty() ? "INV" : prefix.substring(0, Math.min(prefix.length(), 16)));
        }
        if (dto.getAutoGenerateEnabled() != null) cfg.setAutoGenerateEnabled(dto.getAutoGenerateEnabled());
        if (dto.getAutoIsolateOnOverdue() != null) cfg.setAutoIsolateOnOverdue(dto.getAutoIsolateOnOverdue());

        String previousWaPhoneNumberId = cfg.getWaPhoneNumberId();
        if (dto.getWaBillingEnabled() != null) cfg.setWaBillingEnabled(dto.getWaBillingEnabled());
        if (dto.getWaPhoneNumberId() != null) {
            cfg.setWaPhoneNumberId(StringUtils.hasText(dto.getWaPhoneNumberId()) ? dto.getWaPhoneNumberId().trim() : null);
        }
        if (dto.getWaWabaId() != null) {
            cfg.setWaWabaId(StringUtils.hasText(dto.getWaWabaId()) ? dto.getWaWabaId().trim() : null);
        }
        if (StringUtils.hasText(dto.getWaAccessToken())) {
            cfg.setWaAccessTokenEnc(secretEncryptionUtil.encryptWithAad(dto.getWaAccessToken().trim(), orgId.toString()));
        }
        if (dto.getWaReminderDaysBefore() != null) {
            cfg.setWaReminderDaysBefore(Math.max(0, Math.min(14, dto.getWaReminderDaysBefore())));
        }
        if (dto.getBankTransferInstructions() != null) {
            cfg.setBankTransferInstructions(StringUtils.hasText(dto.getBankTransferInstructions())
                    ? dto.getBankTransferInstructions().trim()
                    : null);
        }

        TenantPaymentConfig saved = configRepository.save(cfg);
        syncWhatsAppPhoneMapping(org.getSlug(), previousWaPhoneNumberId, saved.getWaPhoneNumberId());
        return toDto(saved, org);
    }

    public void syncWhatsAppPhoneMapping(String orgSlug, String previousPhoneNumberId, String currentPhoneNumberId) {
        if (redisTemplate == null) {
            return;
        }
        try {
            if (StringUtils.hasText(previousPhoneNumberId)
                    && !previousPhoneNumberId.equals(currentPhoneNumberId)) {
                redisTemplate.delete(WA_TENANT_MAPPING_PREFIX + previousPhoneNumberId.trim());
            }
            if (StringUtils.hasText(currentPhoneNumberId) && StringUtils.hasText(orgSlug)) {
                redisTemplate.opsForValue().set(
                        WA_TENANT_MAPPING_PREFIX + currentPhoneNumberId.trim(),
                        orgSlug.trim().toLowerCase(Locale.ROOT)
                );
            }
        } catch (Exception ex) {
            log.warn("Non-fatal: failed syncing WA phoneNumberId mapping to Redis for org={}: {}", orgSlug, ex.getMessage());
        }
    }

    @Transactional(readOnly = true)
    public TenantPaymentConfig resolveEffectiveConfig(Organization org) {
        return configRepository.findFirstByOrganizationId(org.getId())
                .orElseGet(() -> buildDefaultUnsaved(org));
    }

    public String decryptForOrg(UUID orgId, String ciphertext) {
        if (!StringUtils.hasText(ciphertext)) return null;
        return secretEncryptionUtil.decryptWithAad(ciphertext, orgId.toString());
    }

    public String buildWebhookUrl(String orgSlug, String provider) {
        String cleanSlug = StringUtils.hasText(orgSlug) ? orgSlug.trim().toLowerCase(Locale.ROOT) : "tenant";
        String cleanProvider = StringUtils.hasText(provider) ? provider.trim().toLowerCase(Locale.ROOT) : "xendit";
        String domain = StringUtils.hasText(tenantBaseDomain) ? tenantBaseDomain.trim() : "kdua.net";
        return "https://" + cleanSlug + "." + domain + "/api/v1/webhooks/customer-billing/" + cleanSlug + "/" + cleanProvider;
    }

    public String buildPublicPayUrl(String orgSlug, String token) {
        String cleanSlug = StringUtils.hasText(orgSlug) ? orgSlug.trim().toLowerCase(Locale.ROOT) : "tenant";
        String domain = StringUtils.hasText(tenantBaseDomain) ? tenantBaseDomain.trim() : "kdua.net";
        return "https://" + cleanSlug + "." + domain + "/pay/" + token;
    }

    private TenantPaymentConfig buildDefaultUnsaved(Organization org) {
        TenantPaymentConfig cfg = new TenantPaymentConfig();
        cfg.setOrganization(org);
        cfg.setProvider("XENDIT");
        cfg.setIsActive(false);
        cfg.setIsSandbox(true);
        cfg.setTaxRatePercent(new BigDecimal("11.00"));
        cfg.setLateFeeAmount(BigDecimal.ZERO);
        cfg.setInvoiceDueDays(7);
        cfg.setInvoicePrefix("INV");
        cfg.setAutoGenerateEnabled(true);
        cfg.setAutoIsolateOnOverdue(true);
        cfg.setWaBillingEnabled(false);
        cfg.setWaReminderDaysBefore(3);
        return cfg;
    }

    private TenantPaymentConfigDto toDto(TenantPaymentConfig cfg, Organization org) {
        boolean hasBssFeature = packageSubscriptionService != null
                && packageSubscriptionService.hasActiveFeature(org.getId(), IspServicePlanService.BSS_BILLING_FEATURE_KEY);
        return TenantPaymentConfigDto.builder()
                .id(cfg.getId())
                .provider(cfg.getProvider())
                .isActive(cfg.getIsActive())
                .isSandbox(cfg.getIsSandbox())
                .merchantCode(cfg.getMerchantCode())
                .hasApiKey(StringUtils.hasText(cfg.getApiKeyEnc()))
                .hasPrivateKey(StringUtils.hasText(cfg.getPrivateKeyEnc()))
                .hasWebhookSecret(StringUtils.hasText(cfg.getWebhookSecretEnc()))
                .taxRatePercent(cfg.getTaxRatePercent())
                .lateFeeAmount(cfg.getLateFeeAmount())
                .invoiceDueDays(cfg.getInvoiceDueDays())
                .invoicePrefix(cfg.getInvoicePrefix())
                .autoGenerateEnabled(cfg.getAutoGenerateEnabled())
                .autoIsolateOnOverdue(cfg.getAutoIsolateOnOverdue())
                .waBillingEnabled(cfg.getWaBillingEnabled())
                .waPhoneNumberId(cfg.getWaPhoneNumberId())
                .waWabaId(cfg.getWaWabaId())
                .hasWaAccessToken(StringUtils.hasText(cfg.getWaAccessTokenEnc()))
                .waReminderDaysBefore(cfg.getWaReminderDaysBefore())
                .bankTransferInstructions(cfg.getBankTransferInstructions())
                .organizationSlug(org.getSlug())
                .webhookCallbackUrl(buildWebhookUrl(org.getSlug(), cfg.getProvider()))
                .hasBssSuiteFeature(hasBssFeature)
                .updatedAt(cfg.getUpdatedAt())
                .build();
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

    private UUID requireOrgId() {
        UUID orgId = OrganizationContext.getOrganizationId();
        if (orgId == null) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Organization context is required.");
        }
        return orgId;
    }
}
