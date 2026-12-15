package com.company.ftthgis.domain.bss;

import com.company.ftthgis.config.tenant.OrganizationContext;
import com.company.ftthgis.domain.bss.dto.IspServicePlanDto;
import com.company.ftthgis.domain.bss.dto.SubscriberSubscriptionDto;
import com.company.ftthgis.domain.bss.entity.IspServicePlan;
import com.company.ftthgis.domain.bss.entity.SubscriberSubscription;
import com.company.ftthgis.domain.bss.repository.IspServicePlanRepository;
import com.company.ftthgis.domain.bss.repository.SubscriberSubscriptionRepository;
import com.company.ftthgis.domain.bss.service.IspServicePlanService;
import com.company.ftthgis.domain.bss.service.SubscriberSubscriptionService;
import com.company.ftthgis.domain.network.entity.Customer;
import com.company.ftthgis.domain.network.repository.CustomerRepository;
import com.company.ftthgis.domain.tenant.entity.*;
import com.company.ftthgis.domain.tenant.repository.*;
import com.company.ftthgis.service.ProjectQuotaService;
import com.company.ftthgis.service.TenantPackageSubscriptionService;
import com.company.ftthgis.util.SecretEncryptionUtil;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;

import java.math.BigDecimal;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.*;

@ExtendWith(MockitoExtension.class)
class Fase3BssCommercialLifecycleTest {

    @Mock private IspServicePlanRepository planRepository;
    @Mock private SubscriberSubscriptionRepository subscriptionRepository;
    @Mock private CustomerRepository customerRepository;
    @Mock private OrganizationRepository organizationRepository;
    @Mock private ProjectQuotaService projectQuotaService;
    @Mock private TenantPackageSubscriptionService packageSubscriptionService;

    private SecretEncryptionUtil secretEncryptionUtil;
    private IspServicePlanService servicePlanService;
    private SubscriberSubscriptionService subscriptionService;

    private UUID orgAId;
    private UUID orgBId;
    private UUID projectAId;
    private Organization orgA;
    private Project projectA;

    @BeforeEach
    void setUp() {
        secretEncryptionUtil = new SecretEncryptionUtil("fase3-test-encryption-key-with-32-plus-chars-0001", "test");
        servicePlanService = new IspServicePlanService(
                planRepository, subscriptionRepository, organizationRepository, packageSubscriptionService);
        subscriptionService = new SubscriberSubscriptionService(
                subscriptionRepository, planRepository, customerRepository, organizationRepository,
                secretEncryptionUtil, projectQuotaService, packageSubscriptionService);

        orgAId = UUID.randomUUID();
        orgBId = UUID.randomUUID();
        projectAId = UUID.randomUUID();

        orgA = new Organization();
        orgA.setId(orgAId);
        orgA.setName("ISP Nusantara");
        orgA.setSlug("isp-nusantara");

        projectA = new Project();
        projectA.setId(projectAId);
        projectA.setOrganization(orgA);
        projectA.setName("POP Dago");
        projectA.setCode("POP-DGO");

        OrganizationContext.setOrganizationId(orgAId);
    }

    @AfterEach
    void tearDown() {
        OrganizationContext.clear();
    }

    @Test
    void servicePlanCreationRequiresBssSuiteEntitlement() {
        when(packageSubscriptionService.hasActiveFeature(orgAId, IspServicePlanService.BSS_BILLING_FEATURE_KEY))
                .thenReturn(false);

        IspServicePlanDto req = IspServicePlanDto.builder()
                .code("HOME-20M")
                .name("Home Fiber 20 Mbps")
                .downloadMbps(20)
                .uploadMbps(10)
                .monthlyPrice(BigDecimal.valueOf(250000))
                .build();

        ResponseStatusException ex = assertThrows(ResponseStatusException.class, () -> servicePlanService.createPlan(req));
        assertEquals(HttpStatus.FORBIDDEN, ex.getStatusCode());
    }

    @Test
    void servicePlanDeletionBlockedWhenSubscribersLinked() {
        UUID planId = UUID.randomUUID();
        IspServicePlan plan = IspServicePlan.builder().id(planId).code("HOME-50M").name("Home 50M").build();
        when(packageSubscriptionService.hasActiveFeature(orgAId, IspServicePlanService.BSS_BILLING_FEATURE_KEY))
                .thenReturn(true);
        when(planRepository.findByIdAndOrganizationId(planId, orgAId)).thenReturn(Optional.of(plan));
        when(subscriptionRepository.countByOrganizationIdAndPlanIdAndStatusNot(orgAId, planId, "TERMINATED"))
                .thenReturn(3L);

        ResponseStatusException ex = assertThrows(ResponseStatusException.class, () -> servicePlanService.deletePlan(planId));
        assertEquals(HttpStatus.CONFLICT, ex.getStatusCode());
    }

    @Test
    void subscriptionEncryptsPppoePasswordWithTenantAadAndNeverExposesPlaintext() {
        UUID custId = UUID.randomUUID();
        UUID planId = UUID.randomUUID();

        Customer customer = new Customer();
        customer.setId(custId);
        customer.setOrganization(orgA);
        customer.setProject(projectA);
        customer.setCode("CUST-001");
        customer.setName("Budi Santoso");

        IspServicePlan plan = IspServicePlan.builder()
                .id(planId)
                .organization(orgA)
                .code("HOME-50M")
                .name("Home 50 Mbps")
                .downloadMbps(50)
                .uploadMbps(25)
                .monthlyPrice(BigDecimal.valueOf(350000))
                .isActive(true)
                .build();

        when(packageSubscriptionService.hasActiveFeature(orgAId, IspServicePlanService.BSS_BILLING_FEATURE_KEY))
                .thenReturn(true);
        when(customerRepository.findById(custId)).thenReturn(Optional.of(customer));
        when(planRepository.findByIdAndOrganizationId(planId, orgAId)).thenReturn(Optional.of(plan));
        when(subscriptionRepository.findNonTerminatedByOrgAndCustomerId(orgAId, custId)).thenReturn(Optional.empty());
        when(subscriptionRepository.existsByOrganizationIdAndPppoeUsernameIgnoreCaseAndStatusNot(orgAId, "budi@isp.net", "TERMINATED"))
                .thenReturn(false);
        when(subscriptionRepository.existsByOrganizationIdAndContractNumberIgnoreCase(eq(orgAId), anyString()))
                .thenReturn(false);
        when(subscriptionRepository.save(any(SubscriberSubscription.class))).thenAnswer(inv -> {
            SubscriberSubscription s = inv.getArgument(0);
            s.setId(UUID.randomUUID());
            return s;
        });

        SubscriberSubscriptionDto req = SubscriberSubscriptionDto.builder()
                .customerId(custId)
                .planId(planId)
                .pppoeUsername("budi@isp.net")
                .pppoePassword("SuperSecretPPPoE#2026")
                .ontSerialNumber("zteg1234abcd")
                .vlanId(210)
                .billingDay(5)
                .status("ACTIVE")
                .build();

        SubscriberSubscriptionDto res = subscriptionService.createSubscription(req);

        assertNull(res.getPppoePassword(), "Plaintext PPPoE password must NEVER be returned in DTO");
        assertTrue(res.isHasPppoePassword());
        assertEquals("ZTEG1234ABCD", res.getOntSerialNumber());
        assertEquals("ACTIVE", res.getStatus());

        ArgumentCaptor<SubscriberSubscription> captor = ArgumentCaptor.forClass(SubscriberSubscription.class);
        verify(subscriptionRepository).save(captor.capture());
        String enc = captor.getValue().getPppoePasswordEnc();
        assertNotNull(enc);
        assertNotEquals("SuperSecretPPPoE#2026", enc);
        assertEquals("SuperSecretPPPoE#2026", secretEncryptionUtil.decryptWithAad(enc, orgAId.toString()));
        assertThrows(RuntimeException.class, () -> secretEncryptionUtil.decryptWithAad(enc, orgBId.toString()));
    }

    @Test
    void subscriptionRejectsCrossTenantCustomerAndDuplicatePppoe() {
        UUID foreignCustId = UUID.randomUUID();
        Organization orgB = new Organization();
        orgB.setId(orgBId);
        Customer foreignCustomer = new Customer();
        foreignCustomer.setId(foreignCustId);
        foreignCustomer.setOrganization(orgB);
        foreignCustomer.setCode("CUST-B");

        when(packageSubscriptionService.hasActiveFeature(orgAId, IspServicePlanService.BSS_BILLING_FEATURE_KEY))
                .thenReturn(true);
        when(customerRepository.findById(foreignCustId)).thenReturn(Optional.of(foreignCustomer));

        SubscriberSubscriptionDto req = SubscriberSubscriptionDto.builder()
                .customerId(foreignCustId)
                .planId(UUID.randomUUID())
                .build();

        ResponseStatusException ex = assertThrows(ResponseStatusException.class, () -> subscriptionService.createSubscription(req));
        assertEquals(HttpStatus.FORBIDDEN, ex.getStatusCode());
    }

    @Test
    void subscriptionLifecycleTransitionsWorkAndPreventPostTerminateReactivation() {
        UUID subId = UUID.randomUUID();
        Customer cust = new Customer();
        cust.setId(UUID.randomUUID());
        cust.setCode("CUST-02");
        IspServicePlan plan = IspServicePlan.builder()
                .id(UUID.randomUUID())
                .code("HOME-30M")
                .name("Home 30M")
                .monthlyPrice(BigDecimal.valueOf(290000))
                .build();

        SubscriberSubscription sub = SubscriberSubscription.builder()
                .id(subId)
                .organization(orgA)
                .project(projectA)
                .customer(cust)
                .plan(plan)
                .contractNumber("CTR-2026-002")
                .billingDay(10)
                .status("PENDING_INSTALL")
                .build();

        when(packageSubscriptionService.hasActiveFeature(orgAId, IspServicePlanService.BSS_BILLING_FEATURE_KEY))
                .thenReturn(true);
        when(subscriptionRepository.findByIdAndOrganizationId(subId, orgAId)).thenReturn(Optional.of(sub));
        when(subscriptionRepository.save(any(SubscriberSubscription.class))).thenAnswer(inv -> inv.getArgument(0));

        SubscriberSubscriptionDto active = subscriptionService.transitionLifecycle(subId, "ACTIVATE", "Installed");
        assertEquals("ACTIVE", active.getStatus());
        assertNotNull(active.getActivatedAt());
        assertNotNull(active.getNextBillingDate());

        SubscriberSubscriptionDto isolated = subscriptionService.transitionLifecycle(subId, "ISOLATE", "Overdue");
        assertEquals("ISOLATED", isolated.getStatus());
        assertNotNull(isolated.getIsolatedAt());

        SubscriberSubscriptionDto resumed = subscriptionService.transitionLifecycle(subId, "RESUME", "Paid");
        assertEquals("ACTIVE", resumed.getStatus());
        assertNull(resumed.getIsolatedAt());

        SubscriberSubscriptionDto terminated = subscriptionService.transitionLifecycle(subId, "TERMINATE", "Churn");
        assertEquals("TERMINATED", terminated.getStatus());
        assertNotNull(terminated.getTerminatedAt());

        assertThrows(IllegalArgumentException.class,
                () -> subscriptionService.transitionLifecycle(subId, "ACTIVATE", "Retry"));
    }

    @Test
    void customerCapacityBoosterExpandsEffectiveCustomerAndHomepassQuota() {
        ProjectRepository projRepo = mock(ProjectRepository.class);
        OrganizationConfigRepository cfgRepo = mock(OrganizationConfigRepository.class);
        TenantLicenseRepository licRepo = mock(TenantLicenseRepository.class);
        TenantPackageSubscriptionRepository pkgSubRepo = mock(TenantPackageSubscriptionRepository.class);

        SubscriptionPlan starter = new SubscriptionPlan();
        starter.setName("STARTER");
        starter.setMaxCustomers(500);
        orgA.setSubscriptionPlan(starter);

        PlatformPackage booster = PlatformPackage.builder()
                .code("PKG_BOOSTER_CUSTOMERS_1000")
                .quotaDeltaJson("{\"deltaCustomers\": 1000}")
                .build();
        TenantPackageSubscription sub = TenantPackageSubscription.builder()
                .organization(orgA)
                .platformPackage(booster)
                .status(PackageSubscriptionStatus.ACTIVE)
                .build();

        when(licRepo.findFirstByOrganizationIdAndStatusOrderByCreatedAtDesc(orgAId, LicenseStatus.ACTIVE))
                .thenReturn(Optional.empty());
        when(cfgRepo.findByOrganizationAndConfigKeyIgnoreCase(eq(orgA), anyString()))
                .thenReturn(Optional.empty());
        when(pkgSubRepo.findActiveSubscriptionsByOrganizationId(eq(orgAId), any()))
                .thenReturn(List.of(sub));

        ProjectQuotaService realQuotaService = new ProjectQuotaService(
                projRepo, cfgRepo, null, licRepo, pkgSubRepo, new com.fasterxml.jackson.databind.ObjectMapper(), null);

        assertEquals(1500, realQuotaService.getEffectiveMaxCustomers(orgA));
        assertEquals(7500, realQuotaService.getEffectiveMaxHomepasses(orgA));
    }

    @Test
    void subscriptionRejectsDuplicateActivePppoeButAllowsReuseAfterTerminate() {
        UUID custId = UUID.randomUUID();
        UUID planId = UUID.randomUUID();
        Customer customer = new Customer();
        customer.setId(custId);
        customer.setOrganization(orgA);
        customer.setProject(projectA);
        customer.setCode("CUST-0001");
        IspServicePlan plan = IspServicePlan.builder()
                .id(planId)
                .organization(orgA)
                .code("HOME-30M")
                .name("Home 30M")
                .downloadMbps(30)
                .uploadMbps(15)
                .monthlyPrice(BigDecimal.valueOf(250000))
                .isActive(true)
                .build();

        when(packageSubscriptionService.hasActiveFeature(orgAId, IspServicePlanService.BSS_BILLING_FEATURE_KEY))
                .thenReturn(true);
        when(customerRepository.findById(custId)).thenReturn(Optional.of(customer));
        when(planRepository.findByIdAndOrganizationId(planId, orgAId)).thenReturn(Optional.of(plan));
        when(subscriptionRepository.findNonTerminatedByOrgAndCustomerId(orgAId, custId)).thenReturn(Optional.empty());
        when(subscriptionRepository.existsByOrganizationIdAndPppoeUsernameIgnoreCaseAndStatusNot(orgAId, "andi@kdua.net", "TERMINATED"))
                .thenReturn(true);

        SubscriberSubscriptionDto req = SubscriberSubscriptionDto.builder()
                .customerId(custId)
                .planId(planId)
                .pppoeUsername("andi@kdua.net")
                .status("ACTIVE")
                .build();

        ResponseStatusException conflict = assertThrows(ResponseStatusException.class,
                () -> subscriptionService.createSubscription(req));
        assertEquals(HttpStatus.CONFLICT, conflict.getStatusCode());

        // Once previous contract is TERMINATED, statusNot("TERMINATED") returns false -> reuse succeeds
        when(subscriptionRepository.existsByOrganizationIdAndPppoeUsernameIgnoreCaseAndStatusNot(orgAId, "andi@kdua.net", "TERMINATED"))
                .thenReturn(false);
        when(subscriptionRepository.existsByOrganizationIdAndContractNumberIgnoreCase(eq(orgAId), anyString()))
                .thenReturn(false);
        when(subscriptionRepository.save(any(SubscriberSubscription.class))).thenAnswer(inv -> {
            SubscriberSubscription s = inv.getArgument(0);
            s.setId(UUID.randomUUID());
            return s;
        });

        SubscriberSubscriptionDto created = subscriptionService.createSubscription(req);
        assertEquals("andi@kdua.net", created.getPppoeUsername());
        assertEquals("ACTIVE", created.getStatus());
    }
}
