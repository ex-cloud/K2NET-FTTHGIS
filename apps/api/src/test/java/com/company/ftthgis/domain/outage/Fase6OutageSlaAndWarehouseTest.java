package com.company.ftthgis.domain.outage;

import com.company.ftthgis.config.tenant.OrganizationContext;
import com.company.ftthgis.domain.bss.entity.IspServicePlan;
import com.company.ftthgis.domain.bss.entity.SubscriberSubscription;
import com.company.ftthgis.domain.bss.repository.SubscriberSubscriptionRepository;
import com.company.ftthgis.domain.network.entity.*;
import com.company.ftthgis.domain.network.repository.*;
import com.company.ftthgis.domain.network.service.WhatsAppOutageNotificationService;
import com.company.ftthgis.domain.outage.dto.CorporateSlaSummaryDto;
import com.company.ftthgis.domain.outage.dto.OutageImpactSimulationDto;
import com.company.ftthgis.domain.outage.entity.NetworkOutage;
import com.company.ftthgis.domain.outage.repository.NetworkOutageRepository;
import com.company.ftthgis.domain.outage.repository.PlannedMaintenanceRepository;
import com.company.ftthgis.domain.outage.service.OutageSlaService;
import com.company.ftthgis.domain.task.repository.TaskRepository;
import com.company.ftthgis.domain.tenant.entity.Organization;
import com.company.ftthgis.domain.tenant.entity.Project;
import com.company.ftthgis.domain.tenant.repository.OrganizationRepository;
import com.company.ftthgis.domain.tenant.repository.ProjectRepository;
import com.company.ftthgis.domain.warehouse.dto.CpeOntAssetDto;
import com.company.ftthgis.domain.warehouse.entity.CpeOntAsset;
import com.company.ftthgis.domain.warehouse.entity.WarehouseItem;
import com.company.ftthgis.domain.warehouse.repository.CpeOntAssetRepository;
import com.company.ftthgis.domain.warehouse.repository.CpeStockMovementRepository;
import com.company.ftthgis.domain.warehouse.repository.WarehouseItemRepository;
import com.company.ftthgis.domain.warehouse.service.WarehouseService;
import com.company.ftthgis.service.TenantPackageSubscriptionService;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.http.HttpStatus;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.web.server.ResponseStatusException;

import java.math.BigDecimal;
import java.time.LocalDateTime;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.*;

@ExtendWith(MockitoExtension.class)
class Fase6OutageSlaAndWarehouseTest {

    @Mock private NetworkOutageRepository outageRepository;
    @Mock private PlannedMaintenanceRepository maintenanceRepository;
    @Mock private ProjectRepository projectRepository;
    @Mock private NetworkPopRepository popRepository;
    @Mock private OLTRepository oltRepository;
    @Mock private OltPonPortRepository ponPortRepository;
    @Mock private ODCRepository odcRepository;
    @Mock private ODPRepository odpRepository;
    @Mock private CustomerRepository customerRepository;
    @Mock private SubscriberSubscriptionRepository subscriptionRepository;
    @Mock private TaskRepository taskRepository;
    @Mock private WhatsAppOutageNotificationService whatsAppOutageNotificationService;

    @Mock private WarehouseItemRepository itemRepository;
    @Mock private CpeOntAssetRepository ontAssetRepository;
    @Mock private CpeStockMovementRepository movementRepository;
    @Mock private OrganizationRepository organizationRepository;
    @Mock private TenantPackageSubscriptionService packageSubscriptionService;

    private OutageSlaService outageSlaService;
    private WarehouseService warehouseService;

    private UUID orgId;
    private Organization org;
    private Project project;

    @BeforeEach
    void setUp() {
        outageSlaService = new OutageSlaService(
                outageRepository, maintenanceRepository, projectRepository, popRepository,
                oltRepository, ponPortRepository, odcRepository, odpRepository,
                customerRepository, subscriptionRepository, taskRepository, whatsAppOutageNotificationService);

        warehouseService = new WarehouseService(
                itemRepository, ontAssetRepository, movementRepository, organizationRepository,
                projectRepository, subscriptionRepository, packageSubscriptionService);

        orgId = UUID.randomUUID();
        org = Organization.builder().id(orgId).slug("isp-alpha").name("PT Alpha Fiber").build();
        project = Project.builder().id(UUID.randomUUID()).name("POP Dago").organization(org).build();
        OrganizationContext.setOrganizationId(orgId);
    }

    @AfterEach
    void tearDown() {
        OrganizationContext.clear();
    }

    @Test
    @DisplayName("✅ Outage Radar traverses POP -> OLT -> ODC -> ODP -> Subscribers strictly within org/project")
    void simulateImpact_traversesFullPopGraphAndClassifiesCorporate() {
        UUID popId = UUID.randomUUID();
        NetworkPop pop = NetworkPop.builder().id(popId).code("POP-DGO-01").name("POP Dago").organization(org).project(project).build();
        OLT olt = new OLT();
        olt.setId(UUID.randomUUID());
        olt.setCode("OLT-DGO-01");
        olt.setName("Huawei MA5800");
        olt.setOrganization(org);
        olt.setProject(project);

        ODC odc = new ODC();
        odc.setId(UUID.randomUUID());
        odc.setCode("ODC-01");
        odc.setOrganization(org);
        odc.setProject(project);

        ODP odp = new ODP();
        odp.setId(UUID.randomUUID());
        odp.setCode("ODP-01");
        odp.setOrganization(org);
        odp.setProject(project);

        Customer cust = new Customer();
        cust.setId(UUID.randomUUID());
        cust.setCode("CUST-CORP-1");
        cust.setName("PT Bank Nusantara");
        cust.setPhone("081234567890");
        cust.setOrganization(org);
        cust.setProject(project);
        cust.setOdp(odp);

        IspServicePlan corpPlan = IspServicePlan.builder()
                .id(UUID.randomUUID()).name("Dedicated 100M").planType("DEDICATED")
                .slaTargetPercent(new BigDecimal("99.90")).build();
        SubscriberSubscription sub = SubscriberSubscription.builder()
                .id(UUID.randomUUID()).customer(cust).plan(corpPlan).contractNumber("CTR-CORP-01").status("ACTIVE").build();

        when(projectRepository.findById(project.getId())).thenReturn(Optional.of(project));
        when(popRepository.findById(popId)).thenReturn(Optional.of(pop));
        when(oltRepository.findByPopId(popId)).thenReturn(List.of(olt));
        when(odcRepository.findByOlt(olt)).thenReturn(List.of(odc));
        when(odpRepository.findByOdc(odc)).thenReturn(List.of(odp));
        when(customerRepository.findByOdp(odp)).thenReturn(List.of(cust));
        when(subscriptionRepository.findAllWithPlanByScope(orgId, project.getId())).thenReturn(List.of(sub));

        OutageImpactSimulationDto sim = outageSlaService.simulateImpact(project.getId(), "POP", popId);

        assertEquals(1, sim.getImpactedOltCount());
        assertEquals(1, sim.getImpactedOdcCount());
        assertEquals(1, sim.getImpactedOdpCount());
        assertEquals(1, sim.getAffectedCustomersCount());
        assertEquals(1, sim.getAffectedCorporateCount());
        assertEquals(1, sim.getRecipientsWithPhoneCount());
        assertTrue(sim.getAffectedSubscribers().get(0).isCorporate());
    }

    @Test
    @DisplayName("🔒 Cross-tenant POP outage simulation is blocked with AccessDeniedException")
    void simulateImpact_blocksCrossTenantProject() {
        Organization otherOrg = Organization.builder().id(UUID.randomUUID()).slug("isp-beta").build();
        Project otherProject = Project.builder().id(UUID.randomUUID()).name("POP Beta").organization(otherOrg).build();
        when(projectRepository.findById(otherProject.getId())).thenReturn(Optional.of(otherProject));

        assertThrows(AccessDeniedException.class,
                () -> outageSlaService.simulateImpact(otherProject.getId(), "POP", UUID.randomUUID()));
    }

    @Test
    @DisplayName("✅ Corporate SLA calculation detects real BREACHED status when downtime exceeds 99.90% budget")
    void getCorporateSlaSummary_computesRealBreachedStatus() {
        Customer cust = new Customer();
        cust.setId(UUID.randomUUID());
        cust.setCode("CUST-01");
        cust.setName("PT Corp");
        IspServicePlan plan = IspServicePlan.builder()
                .id(UUID.randomUUID()).name("Dedicated 100M").planType("DEDICATED")
                .slaTargetPercent(new BigDecimal("99.90")).build();
        SubscriberSubscription sub = SubscriberSubscription.builder()
                .id(UUID.randomUUID()).customer(cust).plan(plan).contractNumber("CTR-01").status("ACTIVE").build();

        // 120 minutes downtime in Dec 2026 (44,640 mins) -> 99.731% < 99.90% target -> BREACHED
        NetworkOutage outage = NetworkOutage.builder()
                .id(UUID.randomUUID())
                .organization(org)
                .project(project)
                .affectedCustomerIdsJson("[\"" + cust.getId() + "\"]")
                .startedAt(LocalDateTime.of(2026, 12, 10, 10, 0))
                .resolvedAt(LocalDateTime.of(2026, 12, 10, 12, 0))
                .durationMinutes(120)
                .status("RESOLVED")
                .build();

        when(projectRepository.findById(project.getId())).thenReturn(Optional.of(project));
        when(subscriptionRepository.findAllWithPlanByScope(orgId, project.getId())).thenReturn(List.of(sub));
        when(outageRepository.findOverlappingWindow(eq(orgId), eq(project.getId()), any(), any())).thenReturn(List.of(outage));

        CorporateSlaSummaryDto summary = outageSlaService.getCorporateSlaSummary(project.getId(), "2026-12");

        assertEquals(1, summary.getCorporateSubscribersCount());
        assertEquals(1, summary.getBreachedSlaCount());
        assertEquals(0, summary.getMeetingSlaCount());
        assertEquals("BREACHED", summary.getItems().get(0).getComplianceStatus());
        assertEquals(120L, summary.getItems().get(0).getDowntimeMinutes());
    }

    @Test
    @DisplayName("✅ Warehouse ONT lifecycle INSTALL_SUBSCRIBER syncs ontSerialNumber to live contract & decrements SKU stock")
    void transitionOntLifecycle_installsAndSyncsContract() {
        when(packageSubscriptionService.hasActiveFeature(orgId, WarehouseService.WAREHOUSE_FEATURE_KEY)).thenReturn(true);
        WarehouseItem sku = WarehouseItem.builder().id(UUID.randomUUID()).organization(org).sku("ONT-HG8245H").quantityOnHand(5).build();
        CpeOntAsset ont = CpeOntAsset.builder()
                .id(UUID.randomUUID()).organization(org).item(sku).serialNumber("HWTC99887766")
                .vendor("HUAWEI").model("HG8245H5").status("IN_WAREHOUSE").build();
        Customer cust = new Customer();
        cust.setId(UUID.randomUUID());
        cust.setCode("CUST-01");
        cust.setName("Andi");
        SubscriberSubscription sub = SubscriberSubscription.builder()
                .id(UUID.randomUUID()).organization(org).project(project).customer(cust).contractNumber("CTR-01").status("ACTIVE").build();

        when(ontAssetRepository.findByIdAndOrganizationId(ont.getId(), orgId)).thenReturn(Optional.of(ont));
        when(subscriptionRepository.findByIdAndOrganizationId(sub.getId(), orgId)).thenReturn(Optional.of(sub));
        when(ontAssetRepository.save(any(CpeOntAsset.class))).thenAnswer(i -> i.getArgument(0));
        when(itemRepository.save(any(WarehouseItem.class))).thenAnswer(i -> i.getArgument(0));
        when(subscriptionRepository.save(any(SubscriberSubscription.class))).thenAnswer(i -> i.getArgument(0));
        when(movementRepository.save(any())).thenAnswer(i -> i.getArgument(0));

        CpeOntAssetDto result = warehouseService.transitionOntLifecycle(
                ont.getId(), "INSTALLED_SUBSCRIBER", "tech@isp.id", project.getId(), sub.getId(), "Installed at living room");

        assertEquals("INSTALLED_SUBSCRIBER", result.getStatus());
        assertEquals("HWTC99887766", sub.getOntSerialNumber());
        assertEquals(4, sku.getQuantityOnHand());
        verify(movementRepository, times(1)).save(any());
    }

    @Test
    @DisplayName("🔒 Deleting installed ONT asset is blocked with 409 Conflict")
    void deleteOntAsset_blocksInstalledUnit() {
        when(packageSubscriptionService.hasActiveFeature(orgId, WarehouseService.WAREHOUSE_FEATURE_KEY)).thenReturn(true);
        CpeOntAsset installed = CpeOntAsset.builder()
                .id(UUID.randomUUID()).organization(org).serialNumber("ZTEG11112222").status("INSTALLED_SUBSCRIBER").build();
        when(ontAssetRepository.findByIdAndOrganizationId(installed.getId(), orgId)).thenReturn(Optional.of(installed));

        ResponseStatusException ex = assertThrows(ResponseStatusException.class,
                () -> warehouseService.deleteOntAsset(installed.getId()));
        assertEquals(HttpStatus.CONFLICT, ex.getStatusCode());
    }

    @Test
    @DisplayName("🔒 Warehouse mutations are blocked with 402 Payment Required when PKG_WAREHOUSE_ONT_LIFECYCLE is inactive")
    void createItem_requiresEntitlement() {
        when(packageSubscriptionService.hasActiveFeature(orgId, WarehouseService.WAREHOUSE_FEATURE_KEY)).thenReturn(false);

        ResponseStatusException ex = assertThrows(ResponseStatusException.class,
                () -> warehouseService.createItem(com.company.ftthgis.domain.warehouse.dto.WarehouseItemDto.builder()
                        .sku("CAB-1C").name("Drop Cable 1C").build()));
        assertEquals(HttpStatus.PAYMENT_REQUIRED, ex.getStatusCode());
    }

    @Test
    @DisplayName("✅ Updating ONT metadata updates MAC/warranty and syncs renamed S/N onto live installed contract")
    void updateOntAsset_updatesMetadataAndSyncsInstalledContract() {
        when(packageSubscriptionService.hasActiveFeature(orgId, WarehouseService.WAREHOUSE_FEATURE_KEY)).thenReturn(true);
        SubscriberSubscription sub = SubscriberSubscription.builder()
                .id(UUID.randomUUID()).organization(org).project(project).contractNumber("CTR-02")
                .ontSerialNumber("HWTC11112222").status("ACTIVE").build();
        CpeOntAsset ont = CpeOntAsset.builder()
                .id(UUID.randomUUID()).organization(org).serialNumber("HWTC11112222")
                .vendor("HUAWEI").model("HG8245H5").status("INSTALLED_SUBSCRIBER").subscription(sub).build();

        when(ontAssetRepository.findByIdAndOrganizationId(ont.getId(), orgId)).thenReturn(Optional.of(ont));
        when(ontAssetRepository.existsByOrganizationIdAndSerialNumberIgnoreCase(orgId, "HWTC33334444")).thenReturn(false);
        when(ontAssetRepository.save(any(CpeOntAsset.class))).thenAnswer(i -> i.getArgument(0));
        when(subscriptionRepository.save(any(SubscriberSubscription.class))).thenAnswer(i -> i.getArgument(0));

        CpeOntAssetDto updated = warehouseService.updateOntAsset(ont.getId(), CpeOntAssetDto.builder()
                .serialNumber("hwtc33334444")
                .macAddress("aa:bb:cc:dd:ee:ff")
                .vendor("HUAWEI")
                .model("HG8245H5-V2")
                .warehouseLocation("Rak B2")
                .notes("Updated warranty & MAC")
                .build());

        assertEquals("HWTC33334444", updated.getSerialNumber());
        assertEquals("AA:BB:CC:DD:EE:FF", updated.getMacAddress());
        assertEquals("HG8245H5-V2", updated.getModel());
        assertEquals("HWTC33334444", sub.getOntSerialNumber());
        verify(subscriptionRepository, times(1)).save(sub);
    }
}
