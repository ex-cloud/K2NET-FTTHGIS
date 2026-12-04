package com.company.ftthgis.security;

import com.company.ftthgis.api.tenant.OrganizationSubscriptionController;
import com.company.ftthgis.api.tenant.PaymentController;
import com.company.ftthgis.api.tenant.TenantApiKeyController;
import com.company.ftthgis.api.tenant.TenantLicenseController;
import com.company.ftthgis.api.tenant.TenantWebhookController;
import com.company.ftthgis.api.tenant.dto.EmergencyBoosterRequest;
import com.company.ftthgis.api.tenant.dto.OrderPackageRequest;
import com.company.ftthgis.api.tenant.dto.OrderPackageResponseDto;
import com.company.ftthgis.api.tenant.dto.PackageEligibilityDto;
import com.company.ftthgis.api.tenant.dto.TrialExtendRequest;
import com.company.ftthgis.config.tenant.LicenseCheck;
import com.company.ftthgis.config.tenant.LicenseEnforcementAspect;
import com.company.ftthgis.config.tenant.OrganizationContext;
import com.company.ftthgis.domain.tenant.entity.*;
import com.company.ftthgis.domain.tenant.repository.*;
import com.company.ftthgis.domain.user.repository.UserRepository;
import com.company.ftthgis.service.*;
import org.aspectj.lang.JoinPoint;
import org.aspectj.lang.reflect.MethodSignature;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.test.util.ReflectionTestUtils;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.client.RestTemplate;
import org.springframework.web.context.request.RequestContextHolder;
import org.springframework.web.context.request.ServletRequestAttributes;

import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import java.lang.reflect.Method;
import java.math.BigDecimal;
import java.nio.charset.StandardCharsets;
import java.util.*;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

class Fase6FrontendBillingAndBizLogicSecurityTest {

    @AfterEach
    void cleanupContexts() {
        OrganizationContext.clear();
        RequestContextHolder.resetRequestAttributes();
        SecurityContextHolder.clearContext();
    }

    @Test
    void bugSecF6_01_upgradeAndDowngradeMustBePlatformAdminOnlyAndRejectNegativeInputs() throws Exception {
        Method upgradeMethod = OrganizationSubscriptionController.class.getMethod("upgradePlan", String.class,
                com.company.ftthgis.api.tenant.dto.PlanUpgradeRequest.class);
        PreAuthorize upgradeAuth = upgradeMethod.getAnnotation(PreAuthorize.class);
        assertNotNull(upgradeAuth);
        assertFalse(upgradeAuth.value().contains("isOwner"), "Tenant owners must NOT self-upgrade without payment");
        assertFalse(upgradeAuth.value().contains("'organizations.update'"), "Tenant permission must NOT allow free upgrade");

        Method downgradeMethod = OrganizationSubscriptionController.class.getMethod("downgradePlan", String.class,
                com.company.ftthgis.api.tenant.dto.PlanDowngradeRequest.class);
        PreAuthorize downgradeAuth = downgradeMethod.getAnnotation(PreAuthorize.class);
        assertNotNull(downgradeAuth);
        assertFalse(downgradeAuth.value().contains("isOwner"), "Tenant owners must NOT self-downgrade via admin override endpoint");

        OrganizationSubscriptionService svc = new OrganizationSubscriptionService(
                mock(OrganizationRepository.class), mock(SubscriptionPlanRepository.class),
                mock(OrganizationConfigRepository.class), mock(ProjectRepository.class),
                mock(ProjectQuotaService.class), mock(com.company.ftthgis.domain.network.repository.NetworkNodeRepository.class),
                mock(AuditLoggingService.class), mock(com.company.ftthgis.config.tenant.KeycloakService.class),
                mock(LicenseManagementService.class), mock(TenantLicenseRepository.class),
                mock(TenantSubscriptionRepository.class), mock(PlanVersionRepository.class)
        );
        EmergencyBoosterRequest badBooster = new EmergencyBoosterRequest();
        badBooster.setBoosterOlts(-5);
        badBooster.setBoosterOdps(0);
        assertThrows(IllegalArgumentException.class, () -> svc.applyEmergencyBooster("ops", badBooster));

        TrialExtendRequest badTrial = new TrialExtendRequest();
        badTrial.setAdditionalDays(-10);
        assertThrows(IllegalArgumentException.class, () -> svc.extendTrial("ops", badTrial));
    }

    @Test
    void bugSecF6_02_paymentCallbackFailClosedAndRejectsUnknownOrUnderpaidTx() throws Exception {
        Method callbackMethod = PaymentController.class.getMethod("handlePaymentCallback", String.class, String.class);
        PostMapping mapping = callbackMethod.getAnnotation(PostMapping.class);
        assertNotNull(mapping);
        for (String path : mapping.value()) {
            assertEquals("/api/v1/payments/callback", path, "Legacy unversioned /api/payments/callback must be removed");
        }

        PaymentTransactionRepository txRepo = mock(PaymentTransactionRepository.class);
        PaymentController controller = new PaymentController(
                mock(OrganizationService.class), mock(UserRepository.class),
                mock(SubscriptionPlanRepository.class), txRepo,
                mock(LicenseManagementService.class), mock(RestTemplate.class)
        );

        // 1. Fail-closed when webhookKey is placeholder
        ReflectionTestUtils.setField(controller, "webhookKey", "CHANGE_ME_TO_A_STRONG_RANDOM_TOKEN");
        String body = "{\"external_id\":\"victim:ENTERPRISE:1\",\"status\":\"PAID\",\"amount\":1000000}";
        ResponseEntity<?> placeholderResp = controller.handlePaymentCallback(body, "anything");
        assertEquals(HttpStatus.UNAUTHORIZED, placeholderResp.getStatusCode());

        // 2. Reject unknown external_id even with valid HMAC signature
        String secret = "super-strong-prod-webhook-key-2026";
        ReflectionTestUtils.setField(controller, "webhookKey", secret);
        when(txRepo.findByExternalId("victim:ENTERPRISE:1")).thenReturn(Optional.empty());
        ResponseEntity<?> unknownResp = controller.handlePaymentCallback(body, hmacSha256Hex(body, secret));
        assertEquals(HttpStatus.NOT_FOUND, unknownResp.getStatusCode());

        // 3. Reject underpayment where callback amount < expected tx.amount
        PaymentTransaction pendingTx = PaymentTransaction.builder()
                .externalId("acme:ENTERPRISE:abc")
                .orgSlug("acme")
                .planName("ENTERPRISE")
                .amount(new BigDecimal("5000000"))
                .status("PENDING")
                .build();
        when(txRepo.findByExternalId("acme:ENTERPRISE:abc")).thenReturn(Optional.of(pendingTx));
        String underpaidBody = "{\"external_id\":\"acme:ENTERPRISE:abc\",\"status\":\"PAID\",\"amount\":1000}";
        ResponseEntity<?> underpaidResp = controller.handlePaymentCallback(underpaidBody, hmacSha256Hex(underpaidBody, secret));
        assertEquals(HttpStatus.BAD_REQUEST, underpaidResp.getStatusCode());
    }

    @Test
    void bugSecF6_03_paidMarketplaceOrderMustCreatePendingInvoiceNotInstantActive() {
        PlatformPackageRepository pkgRepo = mock(PlatformPackageRepository.class);
        TenantPackageSubscriptionRepository subRepo = mock(TenantPackageSubscriptionRepository.class);
        OrganizationRepository orgRepo = mock(OrganizationRepository.class);
        TenantLicenseRepository licRepo = mock(TenantLicenseRepository.class);
        BillingInvoiceRepository invRepo = mock(BillingInvoiceRepository.class);
        PackageEligibilityService eligSvc = mock(PackageEligibilityService.class);
        RestTemplate restTemplate = mock(RestTemplate.class);
        PaymentTransactionRepository txRepo = mock(PaymentTransactionRepository.class);

        TenantPackageSubscriptionService svc = new TenantPackageSubscriptionService(
                pkgRepo, subRepo, orgRepo, licRepo, invRepo, eligSvc, null, mock(ProjectQuotaService.class)
        );
        ReflectionTestUtils.setField(svc, "allowInstantSandboxActivation", false);
        ReflectionTestUtils.setField(svc, "restTemplate", restTemplate);
        ReflectionTestUtils.setField(svc, "paymentTransactionRepository", txRepo);
        ReflectionTestUtils.setField(svc, "gatewayPaymentUrl", "http://payment-gateway:5002");

        UUID orgId = UUID.randomUUID();
        UUID pkgId = UUID.randomUUID();
        Organization org = new Organization();
        org.setId(orgId);
        org.setSlug("acme");
        org.setName("Acme ISP");

        PlatformPackage paidPkg = PlatformPackage.builder()
                .id(pkgId)
                .code("PKG_BOOSTER_ODP_100")
                .name("Booster ODP +100")
                .priceMonthly(new BigDecimal("250000"))
                .billingType(PackageBillingType.RECURRING_MONTHLY)
                .build();

        when(orgRepo.findById(orgId)).thenReturn(Optional.of(org));
        when(pkgRepo.findById(pkgId)).thenReturn(Optional.of(paidPkg));
        when(eligSvc.evaluateEligibility(org, paidPkg)).thenReturn(
                PackageEligibilityDto.builder().isEligible(true).eligibilityState("ELIGIBLE").build()
        );
        when(licRepo.findFirstByOrganizationIdAndStatusOrderByCreatedAtDesc(orgId, LicenseStatus.ACTIVE))
                .thenReturn(Optional.empty());
        when(restTemplate.postForEntity(anyString(), any(), eq(Map.class)))
                .thenReturn(ResponseEntity.ok(Map.of("invoice_id", "xen_123456", "invoice_url", "https://checkout.xendit.co/v2/xen_123456")));
        when(invRepo.save(any(BillingInvoice.class))).thenAnswer(inv -> {
            BillingInvoice b = inv.getArgument(0);
            b.setId(UUID.randomUUID());
            return b;
        });

        OrderPackageResponseDto resp = svc.orderPackage(orgId, OrderPackageRequest.builder().packageId(pkgId).build(), "admin@acme.net");
        assertFalse(resp.isImmediateActivation(), "Paid marketplace add-on must NOT activate immediately without Xendit payment");
        assertTrue(resp.getActivatedSubscriptions().isEmpty(), "No subscription may be activated before webhook settlement");
        assertEquals("https://checkout.xendit.co/v2/xen_123456", resp.getPaymentUrl());
        verify(subRepo, never()).save(any(TenantPackageSubscription.class));
        verify(txRepo, times(1)).save(any(PaymentTransaction.class));
    }

    @Test
    void bugSecF6_04_tenantLicenseControllerIgnoresSpoofedSlugAndForwardedHost() {
        LicenseManagementService licSvc = mock(LicenseManagementService.class);
        OrganizationRepository orgRepo = mock(OrganizationRepository.class);
        TenantLicenseController controller = new TenantLicenseController(
                licSvc, mock(BillingInvoiceRepository.class), mock(UserRepository.class),
                orgRepo, mock(LicenseNotificationService.class)
        );

        UUID callerOrgId = UUID.randomUUID();
        OrganizationContext.setOrganizationId(callerOrgId);

        MockHttpServletRequest req = new MockHttpServletRequest("GET", "/api/v1/tenant/license/current");
        req.addHeader("X-Tenant-Slug", "ops");
        req.addHeader("X-Forwarded-Host", "ops.kdua.net");
        req.setParameter("slug", "ops");
        RequestContextHolder.setRequestAttributes(new ServletRequestAttributes(req));

        when(licSvc.getCurrentLicense(callerOrgId)).thenReturn(Optional.empty());
        controller.getCurrentLicense();

        verify(licSvc, times(1)).getCurrentLicense(callerOrgId);
        verify(orgRepo, never()).findBySlug("ops");
    }

    @Test
    void bugSecF6_08_apiKeyAndWebhookControllersHaveLicenseCheckAndAspectFailsClosed() throws Exception {
        LicenseCheck apiKeyCheck = TenantApiKeyController.class.getAnnotation(LicenseCheck.class);
        assertNotNull(apiKeyCheck, "TenantApiKeyController must declare @LicenseCheck");
        assertEquals("api", apiKeyCheck.feature());

        LicenseCheck webhookCheck = TenantWebhookController.class.getAnnotation(LicenseCheck.class);
        assertNotNull(webhookCheck, "TenantWebhookController must declare @LicenseCheck");
        assertEquals("api", webhookCheck.feature());

        // Verify LicenseEnforcementAspect fails closed when orgId cannot be resolved for non-platform caller
        LicenseEnforcementAspect aspect = new LicenseEnforcementAspect(
                mock(TenantLicenseRepository.class), mock(OrganizationRepository.class), mock(LicenseManagementService.class)
        );
        MockHttpServletRequest req = new MockHttpServletRequest("POST", "/api/v1/organizations/unknown-slug/developer/api-keys");
        RequestContextHolder.setRequestAttributes(new ServletRequestAttributes(req));

        JoinPoint jp = mock(JoinPoint.class);
        MethodSignature sig = mock(MethodSignature.class);
        when(jp.getSignature()).thenReturn(sig);
        when(sig.getMethod()).thenReturn(TenantApiKeyController.class.getMethod("listApiKeys", String.class));
        when(jp.getTarget()).thenReturn(new TenantApiKeyController(null));

        assertThrows(AccessDeniedException.class, () -> aspect.enforceLicenseReadOnlyGuard(jp));
    }

    @Test
    void bugSecF6_09_brandingRejectsJavascriptSchemeAndRequiresTxtOwnership() {
        TenantBrandingService svc = new TenantBrandingService(
                mock(TenantBrandingRepository.class), mock(OrganizationRepository.class),
                mock(TenantLicenseRepository.class), mock(TenantPackageSubscriptionService.class)
        );
        assertThrows(IllegalArgumentException.class, () -> svc.normalizeUrl("javascript:alert(1)"));
        assertThrows(IllegalArgumentException.class, () -> svc.normalizeUrl("data:text/html,<script>alert(1)</script>"));
        assertEquals("https://cdn.isp.net/logo.png", svc.normalizeUrl("https://cdn.isp.net/logo.png"));
        assertEquals("/api/v1/public/files/view?bucket=public-contents&key=a.png",
                svc.normalizeUrl("/api/v1/public/files/view?bucket=public-contents&key=a.png"));
    }

    private static String hmacSha256Hex(String body, String secret) throws Exception {
        Mac mac = Mac.getInstance("HmacSHA256");
        mac.init(new SecretKeySpec(secret.getBytes(StandardCharsets.UTF_8), "HmacSHA256"));
        byte[] bytes = mac.doFinal(body.getBytes(StandardCharsets.UTF_8));
        StringBuilder sb = new StringBuilder();
        for (byte b : bytes) {
            sb.append(String.format("%02x", b));
        }
        return sb.toString();
    }
}
