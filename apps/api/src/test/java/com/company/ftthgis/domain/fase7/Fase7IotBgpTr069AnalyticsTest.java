package com.company.ftthgis.domain.fase7;

import com.company.ftthgis.config.tenant.OrganizationContext;
import com.company.ftthgis.domain.acs.dto.CpeAcsCommandLogDto;
import com.company.ftthgis.domain.acs.entity.CpeAcsCommandLog;
import com.company.ftthgis.domain.acs.repository.CpeAcsCommandLogRepository;
import com.company.ftthgis.domain.acs.repository.TenantAcsConfigRepository;
import com.company.ftthgis.domain.acs.service.Tr069AcsService;
import com.company.ftthgis.domain.analytics.dto.ExecutiveIspAnalyticsDto;
import com.company.ftthgis.domain.analytics.service.ExecutiveIspAnalyticsService;
import com.company.ftthgis.domain.bss.entity.SubscriberInvoice;
import com.company.ftthgis.domain.bss.entity.SubscriberSubscription;
import com.company.ftthgis.domain.bss.repository.SubscriberInvoiceRepository;
import com.company.ftthgis.domain.bss.repository.SubscriberSubscriptionRepository;
import com.company.ftthgis.domain.iot.dto.IotTelemetryDeviceDto;
import com.company.ftthgis.domain.iot.dto.IotTelemetryReadingDto;
import com.company.ftthgis.domain.iot.entity.IotTelemetryDevice;
import com.company.ftthgis.domain.iot.repository.IotTelemetryDeviceRepository;
import com.company.ftthgis.domain.iot.repository.IotTelemetryReadingRepository;
import com.company.ftthgis.domain.iot.service.IotGatewayClient;
import com.company.ftthgis.domain.iot.service.IotTelemetryService;
import com.company.ftthgis.domain.network.entity.NetworkPop;
import com.company.ftthgis.domain.network.repository.HomepassRepository;
import com.company.ftthgis.domain.network.repository.NetworkPopRepository;
import com.company.ftthgis.domain.network.repository.ODCRepository;
import com.company.ftthgis.domain.network.repository.ODPRepository;
import com.company.ftthgis.domain.outage.repository.NetworkOutageRepository;
import com.company.ftthgis.domain.tenant.entity.Organization;
import com.company.ftthgis.domain.tenant.entity.Project;
import com.company.ftthgis.domain.tenant.repository.OrganizationRepository;
import com.company.ftthgis.domain.tenant.repository.ProjectRepository;
import com.company.ftthgis.domain.upstream.dto.UpstreamBgpPeerDto;
import com.company.ftthgis.domain.upstream.entity.UpstreamBgpPeer;
import com.company.ftthgis.domain.upstream.repository.UpstreamBgpPeerRepository;
import com.company.ftthgis.domain.upstream.service.UpstreamBgpService;
import com.company.ftthgis.domain.warehouse.repository.CpeOntAssetRepository;
import com.company.ftthgis.domain.warehouse.repository.WarehouseItemRepository;
import com.company.ftthgis.service.TenantPackageSubscriptionService;
import com.company.ftthgis.util.SecretEncryptionUtil;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.data.jpa.domain.Specification;
import org.springframework.http.HttpStatus;
import org.springframework.web.client.RestTemplate;
import org.springframework.web.server.ResponseStatusException;

import java.math.BigDecimal;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.*;

@ExtendWith(MockitoExtension.class)
class Fase7IotBgpTr069AnalyticsTest {

    @Mock private IotTelemetryDeviceRepository iotDeviceRepository;
    @Mock private IotTelemetryReadingRepository iotReadingRepository;
    @Mock private ProjectRepository projectRepository;
    @Mock private NetworkPopRepository popRepository;
    @Mock private ODCRepository odcRepository;
    @Mock private SecretEncryptionUtil secretEncryptionUtil;
    @Mock private IotGatewayClient iotGatewayClient;
    @Mock private TenantPackageSubscriptionService packageSubscriptionService;

    @Mock private UpstreamBgpPeerRepository upstreamBgpPeerRepository;
    @Mock private OrganizationRepository organizationRepository;

    @Mock private TenantAcsConfigRepository acsConfigRepository;
    @Mock private CpeAcsCommandLogRepository acsCommandLogRepository;
    @Mock private RestTemplate restTemplate;

    @Mock private SubscriberSubscriptionRepository subscriptionRepository;
    @Mock private SubscriberInvoiceRepository invoiceRepository;
    @Mock private HomepassRepository homepassRepository;
    @Mock private ODPRepository odpRepository;
    @Mock private NetworkOutageRepository outageRepository;
    @Mock private WarehouseItemRepository warehouseItemRepository;
    @Mock private CpeOntAssetRepository ontAssetRepository;

    private IotTelemetryService iotService;
    private UpstreamBgpService upstreamBgpService;
    private Tr069AcsService tr069AcsService;
    private ExecutiveIspAnalyticsService analyticsService;

    private UUID orgId;
    private Organization org;
    private Project project;

    @BeforeEach
    void setUp() {
        iotService = new IotTelemetryService(
                iotDeviceRepository, iotReadingRepository, projectRepository, popRepository,
                odcRepository, secretEncryptionUtil, iotGatewayClient, packageSubscriptionService);
        upstreamBgpService = new UpstreamBgpService(
                upstreamBgpPeerRepository, organizationRepository, popRepository,
                secretEncryptionUtil, iotGatewayClient, packageSubscriptionService);
        tr069AcsService = new Tr069AcsService(
                acsConfigRepository, acsCommandLogRepository, organizationRepository,
                secretEncryptionUtil, packageSubscriptionService, restTemplate);
        analyticsService = new ExecutiveIspAnalyticsService(
                projectRepository, subscriptionRepository, invoiceRepository, homepassRepository,
                popRepository, odpRepository, outageRepository, iotDeviceRepository,
                upstreamBgpPeerRepository, warehouseItemRepository, ontAssetRepository);

        orgId = UUID.randomUUID();
        org = Organization.builder().id(orgId).slug("isp-k2net").name("K2NET Ops").build();
        project = Project.builder().id(UUID.randomUUID()).name("POP Dago").organization(org).build();
        OrganizationContext.setOrganizationId(orgId);
    }

    @AfterEach
    void tearDown() {
        OrganizationContext.clear();
    }

    @Test
    @DisplayName("✅ IoT webhook ingest authenticates via SHA-256 device token and flags PLN AC failure as CRITICAL ALARM")
    void iotWebhookIngest_detectsCriticalPowerAlarm() {
        String rawToken = "k2iot_testtoken1234567890abcdef";
        String hash = IotTelemetryService.sha256Hex(rawToken);
        IotTelemetryDevice dev = IotTelemetryDevice.builder()
                .id(UUID.randomUUID()).organization(org).project(project)
                .assetType("POP").assetId(UUID.randomUUID()).assetCode("POP-DGO-01")
                .deviceCode("IOT-POP-01").name("Rectifier Shelter Dago").ingestTokenHash(hash).build();

        when(iotDeviceRepository.findByIngestTokenHash(hash)).thenReturn(Optional.of(dev));
        when(packageSubscriptionService.hasActiveFeature(orgId, IotTelemetryService.IOT_FEATURE_KEY)).thenReturn(true);
        when(iotDeviceRepository.save(any())).thenAnswer(i -> i.getArgument(0));
        when(iotReadingRepository.save(any())).thenAnswer(i -> i.getArgument(0));

        IotTelemetryReadingDto reading = iotService.ingestWebhookReading(rawToken, IotTelemetryReadingDto.builder()
                .acPowerPresent(false)
                .dcVoltageV(new BigDecimal("43.50"))
                .batterySocPct(new BigDecimal("18.0"))
                .build());

        assertEquals("CRITICAL", reading.getSeverity());
        assertEquals("ALARM", dev.getStatus());
        assertNotNull(dev.getLastAlarmMessage());
        assertTrue(dev.getLastAlarmMessage().contains("PLN AC power failure"));
    }

    @Test
    @DisplayName("🔒 IoT webhook rejects invalid or missing device token with HTTP 401")
    void iotWebhookIngest_rejectsInvalidToken() {
        when(iotDeviceRepository.findByIngestTokenHash(any())).thenReturn(Optional.empty());
        ResponseStatusException ex = assertThrows(ResponseStatusException.class,
                () -> iotService.ingestWebhookReading("k2iot_wrong", new IotTelemetryReadingDto()));
        assertEquals(HttpStatus.UNAUTHORIZED, ex.getStatusCode());
    }

    @Test
    @DisplayName("🔒 Upstream BGP mutations are blocked with 402 when PKG_BGP_UPSTREAM_SLA is inactive")
    void upstreamBgp_requiresEntitlement() {
        when(packageSubscriptionService.hasActiveFeature(orgId, UpstreamBgpService.BGP_FEATURE_KEY)).thenReturn(false);
        ResponseStatusException ex = assertThrows(ResponseStatusException.class,
                () -> upstreamBgpService.createPeer(UpstreamBgpPeerDto.builder()
                        .providerName("Telkom").localAsn(135000).remoteAsn(7713).peerIp("103.10.10.1").committedCapacityMbps(1000).build()));
        assertEquals(HttpStatus.PAYMENT_REQUIRED, ex.getStatusCode());
    }

    @Test
    @DisplayName("✅ Upstream BGP probe honestly records ESTABLISHED from gateway-iot SNMP result")
    void upstreamBgp_probeUpdatesState() {
        when(packageSubscriptionService.hasActiveFeature(orgId, UpstreamBgpService.BGP_FEATURE_KEY)).thenReturn(true);
        UpstreamBgpPeer peer = UpstreamBgpPeer.builder()
                .id(UUID.randomUUID()).organization(org).providerName("IIX Jakarta").peerType("IX_PEERING")
                .localAsn(135000).remoteAsn(7597).peerIp("103.10.20.1").routerIp("10.10.1.1")
                .snmpPort(161).snmpCommunityEnc("ENC").committedCapacityMbps(10000).bgpState("UNPOLLED").build();

        when(upstreamBgpPeerRepository.findByIdAndOrganizationId(peer.getId(), orgId)).thenReturn(Optional.of(peer));
        when(secretEncryptionUtil.decryptWithAad("ENC", orgId.toString())).thenReturn("public-ro");
        when(iotGatewayClient.probeBgpPeer(orgId, "10.10.1.1", 161, "public-ro", "103.10.20.1", null))
                .thenReturn(Map.of("reachable", true, "bgpState", "ESTABLISHED", "latencyMs", 4.25, "prefixesOrUpdates", 48200));
        when(upstreamBgpPeerRepository.save(any())).thenAnswer(i -> i.getArgument(0));

        UpstreamBgpPeerDto probed = upstreamBgpService.probePeerNow(peer.getId());
        assertEquals("ESTABLISHED", probed.getBgpState());
        assertEquals(new BigDecimal("4.25"), probed.getLatencyMs());
        assertEquals(48200, probed.getPrefixesReceived());
    }

    @Test
    @DisplayName("🔒 TR-069 GenieACS anti-SSRF validator blocks localhost, metadata & Docker internal hosts")
    void tr069UrlValidator_blocksSsrfTargets() {
        assertThrows(IllegalArgumentException.class, () -> Tr069AcsService.validateSafeNbiUrl("http://127.0.0.1:7557"));
        assertThrows(IllegalArgumentException.class, () -> Tr069AcsService.validateSafeNbiUrl("http://169.254.169.254/latest/meta-data"));
        assertThrows(IllegalArgumentException.class, () -> Tr069AcsService.validateSafeNbiUrl("http://ftth-postgres:5432"));
        assertDoesNotThrow(() -> Tr069AcsService.validateSafeNbiUrl("https://acs.isp-k2net.id:7557"));
    }

    @Test
    @DisplayName("✅ TR-069 executeCommand records honest UNCONFIGURED audit log when BYO GenieACS is disabled")
    void tr069Execute_recordsHonestUnconfiguredStatus() {
        when(packageSubscriptionService.hasActiveFeature(orgId, Tr069AcsService.TR069_FEATURE_KEY)).thenReturn(true);
        when(organizationRepository.findById(orgId)).thenReturn(Optional.of(org));
        when(acsConfigRepository.findByOrganizationId(orgId)).thenReturn(Optional.empty());
        when(acsCommandLogRepository.save(any(CpeAcsCommandLog.class))).thenAnswer(i -> i.getArgument(0));

        CpeAcsCommandLogDto res = tr069AcsService.executeCommand("HWTC77889900", null, null, "REBOOT_ONT", null, null);
        assertEquals("UNCONFIGURED", res.getStatus());
        assertEquals("HWTC77889900", res.getOntSerialNumber());
    }

    @Test
    @DisplayName("✅ Executive ISP Analytics computes real MRR, ARPU, Collection Ratio, Take-Up Rate & Gross Margin")
    void executiveAnalytics_computesRealMetrics() {
        SubscriberSubscription s1 = SubscriberSubscription.builder()
                .id(UUID.randomUUID()).project(project).status("ACTIVE").monthlyPriceOverride(new BigDecimal("500000")).build();
        SubscriberSubscription s2 = SubscriberSubscription.builder()
                .id(UUID.randomUUID()).project(project).status("ACTIVE").monthlyPriceOverride(new BigDecimal("300000")).build();
        SubscriberInvoice inv1 = SubscriberInvoice.builder()
                .id(UUID.randomUUID()).billingPeriod("2026-12").status("PAID")
                .totalAmount(new BigDecimal("500000")).paidAmount(new BigDecimal("500000")).build();
        SubscriberInvoice inv2 = SubscriberInvoice.builder()
                .id(UUID.randomUUID()).billingPeriod("2026-12").status("UNPAID")
                .totalAmount(new BigDecimal("300000")).paidAmount(BigDecimal.ZERO).build();
        UpstreamBgpPeer peer = UpstreamBgpPeer.builder()
                .id(UUID.randomUUID()).committedCapacityMbps(2000).bgpState("ESTABLISHED")
                .monthlyCostIdr(new BigDecimal("200000")).build();

        when(projectRepository.findByOrganizationId(orgId)).thenReturn(List.of(project));
        when(subscriptionRepository.findAllWithPlanByScope(orgId, project.getId())).thenReturn(List.of(s1, s2));
        when(invoiceRepository.findByOrganizationId(orgId)).thenReturn(List.of(inv1, inv2));
        when(odpRepository.findAll()).thenReturn(List.of());
        when(outageRepository.findAll(any(Specification.class))).thenReturn(List.of());
        when(homepassRepository.countByProjectId(project.getId())).thenReturn(10L);
        when(popRepository.findByOrganizationIdAndProjectIdOrderByCodeAsc(orgId, project.getId()))
                .thenReturn(List.of(NetworkPop.builder().id(UUID.randomUUID()).build()));
        when(iotDeviceRepository.countByOrganizationIdAndProjectIdAndStatusIgnoreCase(orgId, project.getId(), "ALARM")).thenReturn(1L);
        when(upstreamBgpPeerRepository.findByOrganizationIdOrderByProviderNameAsc(orgId)).thenReturn(List.of(peer));
        when(warehouseItemRepository.findByOrganizationIdOrderByNameAsc(orgId)).thenReturn(List.of());
        when(ontAssetRepository.findByOrganizationIdOrderByCreatedAtDesc(orgId)).thenReturn(List.of());

        ExecutiveIspAnalyticsDto dto = analyticsService.getExecutiveSummary("2026-12");

        assertEquals(2, dto.getActiveSubscribers());
        assertEquals(new BigDecimal("800000"), dto.getMrrIdr());
        assertEquals(new BigDecimal("400000.00"), dto.getArpuIdr());
        assertEquals(new BigDecimal("62.50"), dto.getCollectionRatioPercent());
        assertEquals(new BigDecimal("20.00"), dto.getTakeUpRatePercent());
        assertEquals(new BigDecimal("600000"), dto.getEstimatedGrossMarginIdr());
        assertEquals(1, dto.getActiveIotAlarms());
        assertEquals(6, dto.getRevenueTrend().size());
    }
}
