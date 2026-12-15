package com.company.ftthgis.domain.bss;

import com.company.ftthgis.config.tenant.OrganizationContext;
import com.company.ftthgis.domain.bss.dto.PublicInvoicePayDto;
import com.company.ftthgis.domain.bss.dto.SubscriberPaymentDto;
import com.company.ftthgis.domain.bss.dto.TenantPaymentConfigDto;
import com.company.ftthgis.domain.bss.entity.*;
import com.company.ftthgis.domain.bss.event.InvoiceOverdueIsolateEvent;
import com.company.ftthgis.domain.bss.event.InvoicePaidEvent;
import com.company.ftthgis.domain.bss.repository.*;
import com.company.ftthgis.domain.bss.service.*;
import com.company.ftthgis.domain.network.entity.Customer;
import com.company.ftthgis.domain.network.repository.CustomerRepository;
import com.company.ftthgis.domain.tenant.entity.Organization;
import com.company.ftthgis.domain.tenant.entity.Project;
import com.company.ftthgis.domain.tenant.repository.OrganizationRepository;
import com.company.ftthgis.service.TenantPackageSubscriptionService;
import com.company.ftthgis.service.WhatsAppGatewayClient;
import com.company.ftthgis.util.SecretEncryptionUtil;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.security.oauth2.server.resource.authentication.JwtAuthenticationToken;
import org.springframework.web.server.ResponseStatusException;

import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import java.math.BigDecimal;
import java.nio.charset.StandardCharsets;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.*;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

@ExtendWith(MockitoExtension.class)
class Fase4CustomerBillingAndWebhookSecurityTest {

    @Mock private TenantPaymentConfigRepository configRepository;
    @Mock private SubscriberInvoiceRepository invoiceRepository;
    @Mock private SubscriberPaymentRepository paymentRepository;
    @Mock private SubscriberSubscriptionRepository subscriptionRepository;
    @Mock private CustomerRepository customerRepository;
    @Mock private OrganizationRepository organizationRepository;
    @Mock private TenantPackageSubscriptionService packageSubscriptionService;
    @Mock private CustomerBillingGatewayClient gatewayClient;
    @Mock private WhatsAppGatewayClient whatsAppGatewayClient;
    @Mock private ApplicationEventPublisher eventPublisher;

    private SecretEncryptionUtil secretEncryptionUtil;
    private TenantPaymentConfigService configService;
    private SubscriberBillingService billingService;

    private UUID orgAId;
    private UUID orgBId;
    private Organization orgA;
    private Project projectA;
    private Customer custA;
    private IspServicePlan planA;
    private SubscriberSubscription subA;

    @BeforeEach
    void setUp() {
        secretEncryptionUtil = new SecretEncryptionUtil("fase4-test-encryption-key-with-32-plus-chars-0001", "test");
        configService = new TenantPaymentConfigService(
                configRepository, organizationRepository, secretEncryptionUtil, packageSubscriptionService);
        billingService = new SubscriberBillingService(
                invoiceRepository, paymentRepository, subscriptionRepository, customerRepository,
                organizationRepository, configService, packageSubscriptionService,
                gatewayClient, whatsAppGatewayClient, eventPublisher, new ObjectMapper());

        orgAId = UUID.randomUUID();
        orgBId = UUID.randomUUID();
        orgA = new Organization();
        orgA.setId(orgAId);
        orgA.setName("PT Fiber Nusantara");
        orgA.setSlug("fibernusantara");

        projectA = new Project();
        projectA.setId(UUID.randomUUID());
        projectA.setOrganization(orgA);
        projectA.setName("POP Dago");

        custA = new Customer();
        custA.setId(UUID.randomUUID());
        custA.setOrganization(orgA);
        custA.setProject(projectA);
        custA.setCode("CUST-0001");
        custA.setName("Budi Santoso");
        custA.setPhone("081234567890");
        custA.setStatus("ACTIVE");

        planA = IspServicePlan.builder()
                .id(UUID.randomUUID())
                .organization(orgA)
                .code("HOME-30M")
                .name("Home Fiber 30 Mbps")
                .monthlyPrice(BigDecimal.valueOf(250000))
                .graceDays(5)
                .currency("IDR")
                .isolationProfileName("ISOLIR_DEFAULT")
                .isActive(true)
                .build();

        subA = SubscriberSubscription.builder()
                .id(UUID.randomUUID())
                .organization(orgA)
                .project(projectA)
                .customer(custA)
                .plan(planA)
                .contractNumber("CTR-2026-0001")
                .status("ACTIVE")
                .build();

        OrganizationContext.setOrganizationId(orgAId);
    }

    @AfterEach
    void tearDown() {
        OrganizationContext.clear();
        SecurityContextHolder.clearContext();
    }

    @Test
    void paymentConfigEncryptsSecretsWithTenantAadAndNeverReturnsPlaintext() {
        when(packageSubscriptionService.hasActiveFeature(orgAId, IspServicePlanService.BSS_BILLING_FEATURE_KEY))
                .thenReturn(true);
        when(organizationRepository.findById(orgAId)).thenReturn(Optional.of(orgA));
        when(configRepository.findFirstByOrganizationId(orgAId)).thenReturn(Optional.empty());
        when(configRepository.save(any(TenantPaymentConfig.class))).thenAnswer(inv -> {
            TenantPaymentConfig c = inv.getArgument(0);
            c.setId(UUID.randomUUID());
            return c;
        });

        TenantPaymentConfigDto req = TenantPaymentConfigDto.builder()
                .provider("XENDIT")
                .isActive(true)
                .isSandbox(true)
                .apiKey("xnd_development_secret_12345")
                .webhookSecret("whsec_tenant_a_99999")
                .taxRatePercent(new BigDecimal("11.00"))
                .waBillingEnabled(true)
                .waAccessToken("EAAG_wa_secret_token")
                .build();

        TenantPaymentConfigDto saved = configService.saveConfig(req);
        assertNull(saved.getApiKey());
        assertNull(saved.getWebhookSecret());
        assertNull(saved.getWaAccessToken());
        assertTrue(saved.isHasApiKey());
        assertTrue(saved.isHasWebhookSecret());
        assertTrue(saved.isHasWaAccessToken());
        assertTrue(saved.getWebhookCallbackUrl().contains("/api/v1/webhooks/customer-billing/fibernusantara/xendit"));
    }

    @Test
    void generateMonthlyCycleAppliesDynamicTaxAndPreventsDoubleBilling() {
        when(packageSubscriptionService.hasActiveFeature(orgAId, IspServicePlanService.BSS_BILLING_FEATURE_KEY))
                .thenReturn(true);
        when(organizationRepository.findById(orgAId)).thenReturn(Optional.of(orgA));
        TenantPaymentConfig cfg = TenantPaymentConfig.builder()
                .organization(orgA)
                .taxRatePercent(new BigDecimal("11.00"))
                .invoicePrefix("FBN")
                .invoiceDueDays(7)
                .build();
        when(configRepository.findFirstByOrganizationId(orgAId)).thenReturn(Optional.of(cfg));
        when(subscriptionRepository.findAllWithPlanByScope(orgAId, null)).thenReturn(List.of(subA));
        when(invoiceRepository.existsNonVoidByOrgSubAndPeriod(orgAId, subA.getId(), "2026-12")).thenReturn(false);
        when(invoiceRepository.countByOrganizationIdAndBillingPeriod(orgAId, "2026-12")).thenReturn(0L);
        when(invoiceRepository.existsByOrganizationIdAndInvoiceNumberIgnoreCase(eq(orgAId), anyString())).thenReturn(false);
        when(invoiceRepository.save(any(SubscriberInvoice.class))).thenAnswer(inv -> inv.getArgument(0));

        Map<String, Object> result = billingService.generateMonthlyCycleForCurrentOrg("2026-12");
        assertEquals(1, result.get("generatedCount"));
        assertEquals(0, result.get("skippedExistingCount"));
        // 250,000 + 11% (27,500) = 277,500
        assertEquals(BigDecimal.valueOf(277500), result.get("generatedTotalAmount"));

        // Running again skips existing period
        when(invoiceRepository.existsNonVoidByOrgSubAndPeriod(orgAId, subA.getId(), "2026-12")).thenReturn(true);
        Map<String, Object> secondRun = billingService.generateMonthlyCycleForCurrentOrg("2026-12");
        assertEquals(0, secondRun.get("generatedCount"));
        assertEquals(1, secondRun.get("skippedExistingCount"));
    }

    @Test
    void overdueEnforcementMarksOverdueAndAutoIsolatesPastGraceDays() {
        TenantPaymentConfig cfg = TenantPaymentConfig.builder()
                .organization(orgA)
                .lateFeeAmount(BigDecimal.valueOf(15000))
                .autoIsolateOnOverdue(true)
                .build();
        SubscriberInvoice inv = SubscriberInvoice.builder()
                .id(UUID.randomUUID())
                .organization(orgA)
                .project(projectA)
                .customer(custA)
                .subscription(subA)
                .invoiceNumber("INV-202612-0001")
                .billingPeriod("2026-12")
                .totalAmount(BigDecimal.valueOf(277500))
                .paidAmount(BigDecimal.ZERO)
                .dueDate(LocalDate.now().minusDays(10)) // Past 5-day grace period
                .status("UNPAID")
                .build();

        when(configRepository.findFirstByOrganizationId(orgAId)).thenReturn(Optional.of(cfg));
        when(invoiceRepository.findOverdueCandidatesByOrg(eq(orgAId), any(LocalDate.class))).thenReturn(List.of(inv));

        Map<String, Object> res = billingService.runOverdueEnforcementForOrganization(orgA);
        assertEquals(1, res.get("markedOverdueCount"));
        assertEquals(1, res.get("autoIsolatedCount"));
        assertEquals("OVERDUE", inv.getStatus());
        assertEquals(BigDecimal.valueOf(292500), inv.getTotalAmount());
        assertEquals("ISOLATED", subA.getStatus());
        assertEquals("ISOLATED", custA.getStatus());
        verify(eventPublisher).publishEvent(any(InvoiceOverdueIsolateEvent.class));
    }

    @Test
    void manualPaymentSettlesInvoiceAutoResumesIsolatedSubscriberAndPublishesEvent() {
        subA.setStatus("ISOLATED");
        custA.setStatus("ISOLATED");
        UUID invId = UUID.randomUUID();
        SubscriberInvoice inv = SubscriberInvoice.builder()
                .id(invId)
                .organization(orgA)
                .project(projectA)
                .customer(custA)
                .subscription(subA)
                .invoiceNumber("INV-202612-0002")
                .billingPeriod("2026-12")
                .planNameSnapshot("Home Fiber 30 Mbps")
                .totalAmount(BigDecimal.valueOf(277500))
                .paidAmount(BigDecimal.ZERO)
                .currency("IDR")
                .status("OVERDUE")
                .publicPayToken("a".repeat(64))
                .build();

        when(packageSubscriptionService.hasActiveFeature(orgAId, IspServicePlanService.BSS_BILLING_FEATURE_KEY))
                .thenReturn(true);
        when(invoiceRepository.findByIdAndOrganizationId(invId, orgAId)).thenReturn(Optional.of(inv));
        when(configRepository.findFirstByOrganizationId(orgAId)).thenReturn(Optional.empty());
        when(paymentRepository.save(any(SubscriberPayment.class))).thenAnswer(invArg -> {
            SubscriberPayment p = invArg.getArgument(0);
            p.setId(UUID.randomUUID());
            return p;
        });

        SubscriberPaymentDto payment = billingService.recordManualPayment(invId, BigDecimal.valueOf(277500), "CASH", "KASIR", "Lunas tunai");
        assertEquals("SETTLED", payment.getStatus());
        assertEquals("PAID", inv.getStatus());
        assertEquals("ACTIVE", subA.getStatus());
        assertEquals("ACTIVE", custA.getStatus());
        verify(eventPublisher).publishEvent(any(InvoicePaidEvent.class));
    }

    @Test
    void publicMagicLinkMasksPiiAndRejectsExpiredTokens() {
        String token = "0123456789abcdef".repeat(4);
        SubscriberInvoice inv = SubscriberInvoice.builder()
                .id(UUID.randomUUID())
                .organization(orgA)
                .customer(custA)
                .subscription(subA)
                .invoiceNumber("INV-202612-0005")
                .billingPeriod("2026-12")
                .planNameSnapshot("Home Fiber 30 Mbps")
                .subtotalAmount(BigDecimal.valueOf(250000))
                .taxRatePercent(BigDecimal.valueOf(11))
                .taxAmount(BigDecimal.valueOf(27500))
                .totalAmount(BigDecimal.valueOf(277500))
                .paidAmount(BigDecimal.ZERO)
                .currency("IDR")
                .issueDate(LocalDate.now())
                .dueDate(LocalDate.now().plusDays(7))
                .status("UNPAID")
                .publicPayToken(token)
                .publicTokenExpiresAt(LocalDateTime.now().plusDays(30))
                .build();

        when(invoiceRepository.findByPublicPayTokenWithRelations(token)).thenReturn(Optional.of(inv));
        when(configRepository.findFirstByOrganizationId(orgAId)).thenReturn(Optional.empty());

        PublicInvoicePayDto dto = billingService.getPublicInvoiceByToken(token);
        assertEquals("PT Fiber Nusantara", dto.getOrganizationName());
        assertFalse(dto.getMaskedCustomerName().contains("Santoso"), "Full customer name must be masked");
        assertTrue(dto.getMaskedPhone().contains("****"), "Phone number must be masked");

        inv.setPublicTokenExpiresAt(LocalDateTime.now().minusMinutes(5));
        ResponseStatusException gone = assertThrows(ResponseStatusException.class,
                () -> billingService.getPublicInvoiceByToken(token));
        assertEquals(HttpStatus.GONE, gone.getStatusCode());
    }

    @Test
    void byoWebhookEnforcesPerTenantCryptoSignatureAndBlocksCrossTenantInvoiceSettlement() throws Exception {
        String tripayPrivateKey = "tripay_priv_key_org_a_secret";
        TenantPaymentConfig cfgA = TenantPaymentConfig.builder()
                .organization(orgA)
                .provider("TRIPAY")
                .isActive(true)
                .privateKeyEnc(secretEncryptionUtil.encryptWithAad(tripayPrivateKey, orgAId.toString()))
                .build();

        when(organizationRepository.findBySlug("fibernusantara")).thenReturn(Optional.of(orgA));
        when(configRepository.findFirstByOrganizationId(orgAId)).thenReturn(Optional.of(cfgA));

        String rawBody = "{\"merchant_ref\":\"INV-ORGB-9999\",\"reference\":\"T12345\",\"status\":\"PAID\",\"total_amount\":277500}";
        // 1. Forged signature -> 401 UNAUTHORIZED
        ResponseStatusException unauth = assertThrows(ResponseStatusException.class, () ->
                billingService.handleProviderWebhook("fibernusantara", "tripay", rawBody,
                        Map.of("X-Callback-Signature", "forged_bad_sig")));
        assertEquals(HttpStatus.UNAUTHORIZED, unauth.getStatusCode());

        // 2. Valid Org A signature, but invoice belongs to Org B -> 404 NOT_FOUND (cross-tenant blocked!)
        Mac mac = Mac.getInstance("HmacSHA256");
        mac.init(new SecretKeySpec(tripayPrivateKey.getBytes(StandardCharsets.UTF_8), "HmacSHA256"));
        byte[] sigBytes = mac.doFinal(rawBody.getBytes(StandardCharsets.UTF_8));
        StringBuilder validSig = new StringBuilder();
        for (byte b : sigBytes) validSig.append(String.format("%02x", b));

        when(paymentRepository.existsByOrganizationIdAndExternalTxId(orgAId, "T12345")).thenReturn(false);
        when(invoiceRepository.findByOrganizationIdAndInvoiceNumberIgnoreCase(orgAId, "INV-ORGB-9999")).thenReturn(Optional.empty());
        when(invoiceRepository.findByOrganizationIdAndGatewayExternalId(orgAId, "INV-ORGB-9999")).thenReturn(Optional.empty());

        ResponseStatusException notFound = assertThrows(ResponseStatusException.class, () ->
                billingService.handleProviderWebhook("fibernusantara", "tripay", rawBody,
                        Map.of("X-Callback-Signature", validSig.toString())));
        assertEquals(HttpStatus.NOT_FOUND, notFound.getStatusCode());
    }

    @Test
    void manualPaymentRejectsOverpaymentAndRecordsReadableJwtEmail() {
        UUID invId = UUID.randomUUID();
        SubscriberInvoice inv = SubscriberInvoice.builder()
                .id(invId)
                .organization(orgA)
                .project(projectA)
                .customer(custA)
                .subscription(subA)
                .invoiceNumber("INV-202612-0099")
                .billingPeriod("2026-12")
                .planNameSnapshot("Home Fiber 30 Mbps")
                .totalAmount(BigDecimal.valueOf(277500))
                .paidAmount(BigDecimal.ZERO)
                .currency("IDR")
                .status("UNPAID")
                .publicPayToken("b".repeat(64))
                .build();

        Jwt jwt = Jwt.withTokenValue("tok")
                .header("alg", "RS256")
                .subject("ae6582e2-9759-4e65-a169-d2219f0fd61b")
                .claim("email", "admin@kdua.net")
                .claim("preferred_username", "admin")
                .build();
        SecurityContextHolder.getContext().setAuthentication(new JwtAuthenticationToken(jwt));

        when(packageSubscriptionService.hasActiveFeature(orgAId, IspServicePlanService.BSS_BILLING_FEATURE_KEY))
                .thenReturn(true);
        when(invoiceRepository.findByIdAndOrganizationId(invId, orgAId)).thenReturn(Optional.of(inv));

        // 1. Overpayment (2775001 > 277500) must be rejected with IllegalArgumentException (400)
        IllegalArgumentException overpay = assertThrows(IllegalArgumentException.class, () ->
                billingService.recordManualPayment(invId, BigDecimal.valueOf(2775001), "CASH", "COUNTER", "Typo"));
        assertTrue(overpay.getMessage().contains("exceeds remaining invoice balance"));
        verify(paymentRepository, never()).save(any());

        // 2. Exact payment succeeds and records readable JWT email instead of raw UUID subject
        when(configRepository.findFirstByOrganizationId(orgAId)).thenReturn(Optional.empty());
        when(paymentRepository.save(any(SubscriberPayment.class))).thenAnswer(invArg -> {
            SubscriberPayment p = invArg.getArgument(0);
            p.setId(UUID.randomUUID());
            return p;
        });

        SubscriberPaymentDto settled = billingService.recordManualPayment(
                invId, BigDecimal.valueOf(277500), "CASH", "COUNTER", "Exact amount");
        assertEquals("admin@kdua.net", settled.getRecordedBy());
        assertEquals("PAID", inv.getStatus());
    }
}
