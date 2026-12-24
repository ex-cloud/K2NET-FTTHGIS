package com.company.ftthgis.domain.selfcare.service;

import com.company.ftthgis.config.tenant.OrganizationContext;
import com.company.ftthgis.domain.bss.entity.TenantPaymentConfig;
import com.company.ftthgis.domain.bss.repository.SubscriberInvoiceRepository;
import com.company.ftthgis.domain.bss.repository.SubscriberSubscriptionRepository;
import com.company.ftthgis.domain.bss.repository.TenantPaymentConfigRepository;
import com.company.ftthgis.domain.bss.service.SubscriberBillingService;
import com.company.ftthgis.domain.bss.service.TenantPaymentConfigService;
import com.company.ftthgis.domain.network.entity.Customer;
import com.company.ftthgis.domain.network.repository.CustomerRepository;
import com.company.ftthgis.domain.outage.repository.NetworkOutageRepository;
import com.company.ftthgis.domain.outage.repository.PlannedMaintenanceRepository;
import com.company.ftthgis.domain.selfcare.dto.SelfCareDtos.*;
import com.company.ftthgis.domain.selfcare.entity.SubscriberPortalSession;
import com.company.ftthgis.domain.selfcare.entity.TenantSelfCareConfig;
import com.company.ftthgis.domain.selfcare.entity.WaBotInteractionLog;
import com.company.ftthgis.domain.selfcare.repository.SubscriberPortalSessionRepository;
import com.company.ftthgis.domain.selfcare.repository.TenantSelfCareConfigRepository;
import com.company.ftthgis.domain.selfcare.repository.WaBotInteractionLogRepository;
import com.company.ftthgis.domain.task.entity.Task;
import com.company.ftthgis.domain.task.repository.TaskRepository;
import com.company.ftthgis.domain.tenant.entity.Organization;
import com.company.ftthgis.domain.tenant.repository.OrganizationRepository;
import com.company.ftthgis.service.TenantPackageSubscriptionService;
import com.company.ftthgis.service.WhatsAppGatewayClient;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.test.util.ReflectionTestUtils;
import org.springframework.web.server.ResponseStatusException;

import java.time.LocalDateTime;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.*;

@ExtendWith(MockitoExtension.class)
class SubscriberSelfCareServiceTest {

    @Mock private TenantSelfCareConfigRepository selfCareConfigRepository;
    @Mock private SubscriberPortalSessionRepository sessionRepository;
    @Mock private WaBotInteractionLogRepository botLogRepository;
    @Mock private TenantPaymentConfigRepository paymentConfigRepository;
    @Mock private TenantPaymentConfigService paymentConfigService;
    @Mock private SubscriberBillingService billingService;
    @Mock private SubscriberInvoiceRepository invoiceRepository;
    @Mock private SubscriberSubscriptionRepository subscriptionRepository;
    @Mock private CustomerRepository customerRepository;
    @Mock private NetworkOutageRepository outageRepository;
    @Mock private PlannedMaintenanceRepository maintenanceRepository;
    @Mock private TaskRepository taskRepository;
    @Mock private OrganizationRepository organizationRepository;
    @Mock private TenantPackageSubscriptionService packageSubscriptionService;
    @Mock private WhatsAppGatewayClient whatsAppGatewayClient;

    @InjectMocks
    private SubscriberSelfCareService service;

    private Organization org;
    private Customer customer;

    @BeforeEach
    void setUp() {
        ReflectionTestUtils.setField(service, "tenantBaseDomain", "kdua.net");

        org = new Organization();
        org.setId(UUID.randomUUID());
        org.setName("K2NET Fiber");
        org.setSlug("k2net-demo");
        org.setIsPlatformRoot(false);

        customer = new Customer();
        customer.setId(UUID.randomUUID());
        customer.setOrganization(org);
        customer.setCode("CUST-1001");
        customer.setName("Budi Santoso");
        customer.setPhone("0812-3456-7890");
        customer.setStatus("ACTIVE");
    }

    @AfterEach
    void tearDown() {
        OrganizationContext.clear();
    }

    @Test
    void normalizePhoneAndParseCommands() {
        assertEquals("6281234567890", SubscriberSelfCareService.normalizePhoneE164Digits("0812-3456-7890"));
        assertEquals("6281234567890", SubscriberSelfCareService.normalizePhoneE164Digits("+62 812 3456 7890"));
        assertEquals("6281234567890", SubscriberSelfCareService.normalizePhoneE164Digits("006281234567890"));

        var ticketCmd = SubscriberSelfCareService.parseBotCommand("/TIKET Lampu LOS merah berkedip");
        assertEquals("TIKET", ticketCmd.commandKey());
        assertEquals("Lampu LOS merah berkedip", ticketCmd.argument());

        assertEquals("TAGIHAN", SubscriberSelfCareService.parseBotCommand("bill").commandKey());
        assertEquals("BAYAR", SubscriberSelfCareService.parseBotCommand("PAY").commandKey());
        assertEquals("GANGGUAN", SubscriberSelfCareService.parseBotCommand("outage").commandKey());
        assertEquals("MENU", SubscriberSelfCareService.parseBotCommand("halo admin").commandKey());
    }

    @Test
    void handleInboundWaBotFailsClosedOnUnregisteredPhoneNumberId() {
        when(paymentConfigRepository.findFirstByWaPhoneNumberId("999999999")).thenReturn(Optional.empty());

        WaBotInboundResponse resp = service.handleInboundWaBot(new WaBotInboundRequest(
                "999999999", null, "wamid.1", "6281234567890", "Budi", "TAGIHAN"
        ));

        assertFalse(resp.handled());
        assertEquals("UNKNOWN_TENANT", resp.status());
        assertNull(resp.tenantSlug());
        verify(botLogRepository, never()).save(any());
    }

    @Test
    void handleInboundWaBotCreatesRealTicketAndRespectsAntiSpamCap() {
        TenantPaymentConfig payCfg = TenantPaymentConfig.builder()
                .organization(org)
                .waPhoneNumberId("123456789")
                .build();
        when(paymentConfigRepository.findFirstByWaPhoneNumberId("123456789")).thenReturn(Optional.of(payCfg));
        when(packageSubscriptionService.hasActiveFeature(org.getId(), SubscriberSelfCareService.SELF_CARE_FEATURE_KEY))
                .thenReturn(true);
        when(selfCareConfigRepository.findFirstByOrganizationId(org.getId())).thenReturn(Optional.of(
                TenantSelfCareConfig.builder().organization(org).waBotEnabled(true).allowSelfTicket(true).maxOpenTicketsPerCustomer(3).build()
        ));
        when(botLogRepository.existsByOrganizationIdAndWaMessageId(org.getId(), "wamid.ticket.1")).thenReturn(false);
        when(customerRepository.findByOrganizationIdOrderByNameAsc(org.getId())).thenReturn(List.of(customer));
        when(taskRepository.countOpenSubscriberTicketsByOrgAndCustomer(org.getId(), customer.getId().toString()))
                .thenReturn(0L);
        UUID createdTaskId = UUID.randomUUID();
        when(taskRepository.save(any(Task.class))).thenAnswer(inv -> {
            Task t = inv.getArgument(0);
            t.setId(createdTaskId);
            return t;
        });
        when(botLogRepository.save(any(WaBotInteractionLog.class))).thenAnswer(inv -> inv.getArgument(0));

        WaBotInboundResponse resp = service.handleInboundWaBot(new WaBotInboundRequest(
                "123456789", null, "wamid.ticket.1", "+6281234567890", "Budi", "TIKET Lampu LOS merah sejak pagi"
        ));

        assertTrue(resp.handled());
        assertEquals("TIKET", resp.commandKey());
        assertEquals("REPLIED", resp.status());
        assertEquals(createdTaskId, resp.linkedTaskId());
        assertTrue(resp.replyText().contains("Tiket Gangguan Berhasil Dibuat"));
        verify(customerRepository).findByIdAndOrganizationIdForUpdate(customer.getId(), org.getId());
        verify(taskRepository).save(any(Task.class));
        verify(paymentConfigService).syncWhatsAppPhoneMapping("k2net-demo", null, "123456789");
    }

    @Test
    void issueMagicLinkHashesTokenAndRevokedSessionRejectsPortalOverview() {
        OrganizationContext.setOrganizationId(org.getId());
        when(organizationRepository.findById(org.getId())).thenReturn(Optional.of(org));
        when(packageSubscriptionService.hasActiveFeature(org.getId(), SubscriberSelfCareService.SELF_CARE_FEATURE_KEY))
                .thenReturn(true);
        when(customerRepository.findByIdAndOrganizationId(customer.getId(), org.getId())).thenReturn(Optional.of(customer));
        when(selfCareConfigRepository.findFirstByOrganizationId(org.getId())).thenReturn(Optional.empty());
        when(sessionRepository.save(any(SubscriberPortalSession.class))).thenAnswer(inv -> {
            SubscriberPortalSession s = inv.getArgument(0);
            if (s.getId() == null) s.setId(UUID.randomUUID());
            return s;
        });

        IssuedMagicLinkResponse issued = service.issueMagicLink(new IssueMagicLinkRequest(customer.getId(), 48, false));

        assertNotNull(issued.rawToken());
        assertTrue(issued.rawToken().startsWith(SubscriberSelfCareService.TOKEN_PREFIX));
        assertTrue(issued.portalMagicUrl().contains("/portal/k2net-demo?token=" + issued.rawToken()));

        // Verify revoked session throws 401 UNAUTHORIZED
        SubscriberPortalSession revoked = SubscriberPortalSession.builder()
                .id(UUID.randomUUID())
                .organization(org)
                .customer(customer)
                .tokenHash(SubscriberSelfCareService.sha256Hex(issued.rawToken()))
                .tokenPrefix("k2_sub_test...")
                .expiresAt(LocalDateTime.now().plusHours(24))
                .revokedAt(LocalDateTime.now())
                .build();
        when(sessionRepository.findByTokenHashWithRelations(revoked.getTokenHash())).thenReturn(Optional.of(revoked));

        ResponseStatusException ex = assertThrows(ResponseStatusException.class,
                () -> service.getPublicOverview(issued.rawToken(), "10.0.0.1"));
        assertEquals(401, ex.getStatusCode().value());
    }

    @Test
    void publicPortalReadEndpointsDoNotIncrementSessionVersionOnConcurrentReads() {
        String rawToken = "k2_sub_concurrent_test_token";
        SubscriberPortalSession activeSession = SubscriberPortalSession.builder()
                .id(UUID.randomUUID())
                .organization(org)
                .customer(customer)
                .tokenHash(SubscriberSelfCareService.sha256Hex(rawToken))
                .tokenPrefix("k2_sub_concur...")
                .expiresAt(LocalDateTime.now().plusHours(24))
                .build();
        when(sessionRepository.findByTokenHashWithRelations(activeSession.getTokenHash()))
                .thenReturn(Optional.of(activeSession));
        when(packageSubscriptionService.hasActiveFeature(org.getId(), SubscriberSelfCareService.SELF_CARE_FEATURE_KEY))
                .thenReturn(true);
        when(selfCareConfigRepository.findFirstByOrganizationId(org.getId())).thenReturn(Optional.empty());
        when(paymentConfigService.resolveEffectiveConfig(org)).thenReturn(new TenantPaymentConfig());
        when(invoiceRepository.findByOrganizationIdAndCustomerIdOrderByIssueDateDesc(org.getId(), customer.getId()))
                .thenReturn(List.of());
        when(taskRepository.findSubscriberTicketsByOrgAndCustomer(org.getId(), customer.getId().toString()))
                .thenReturn(List.of());

        assertTrue(service.getPublicInvoices(rawToken, "10.0.0.1").isEmpty());
        assertTrue(service.getPublicTickets(rawToken, "10.0.0.1").isEmpty());
        // Must NEVER call sessionRepository.save() during read endpoints (prevents @Version lock race)
        verify(sessionRepository, never()).save(any());
        verify(sessionRepository, never()).touchLastSeenIfStale(any(), any(), any(), any());
    }
}
