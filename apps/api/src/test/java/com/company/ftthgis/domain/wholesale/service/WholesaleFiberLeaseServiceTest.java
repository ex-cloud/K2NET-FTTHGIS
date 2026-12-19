package com.company.ftthgis.domain.wholesale.service;

import com.company.ftthgis.config.tenant.OrganizationContext;
import com.company.ftthgis.domain.network.entity.FiberCable;
import com.company.ftthgis.domain.network.entity.FiberCore;
import com.company.ftthgis.domain.network.repository.FiberCableRepository;
import com.company.ftthgis.domain.network.repository.FiberCoreRepository;
import com.company.ftthgis.domain.tenant.entity.Organization;
import com.company.ftthgis.domain.tenant.repository.OrganizationRepository;
import com.company.ftthgis.domain.wholesale.dto.WholesaleLeaseDtos.*;
import com.company.ftthgis.domain.wholesale.entity.WholesaleFiberLease;
import com.company.ftthgis.domain.wholesale.entity.WholesaleFiberLeaseCore;
import com.company.ftthgis.domain.wholesale.repository.WholesaleFiberLeaseCoreRepository;
import com.company.ftthgis.domain.wholesale.repository.WholesaleFiberLeaseRepository;
import com.company.ftthgis.service.TenantPackageSubscriptionService;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.mockito.junit.jupiter.MockitoSettings;
import org.mockito.quality.Strictness;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.web.server.ResponseStatusException;

import java.math.BigDecimal;
import java.nio.charset.StandardCharsets;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.*;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

@ExtendWith(MockitoExtension.class)
@MockitoSettings(strictness = Strictness.LENIENT)
class WholesaleFiberLeaseServiceTest {

    @Mock private WholesaleFiberLeaseRepository leaseRepository;
    @Mock private WholesaleFiberLeaseCoreRepository leaseCoreRepository;
    @Mock private FiberCableRepository cableRepository;
    @Mock private FiberCoreRepository fiberCoreRepository;
    @Mock private OrganizationRepository organizationRepository;
    @Mock private TenantPackageSubscriptionService packageSubscriptionService;
    @Mock private JdbcTemplate jdbcTemplate;

    private WholesaleFiberLeaseService service;
    private UUID orgId;
    private Organization tenantOrg;
    private FiberCable backboneCable;

    @BeforeEach
    void setUp() {
        service = new WholesaleFiberLeaseService(
                leaseRepository,
                leaseCoreRepository,
                cableRepository,
                fiberCoreRepository,
                organizationRepository,
                packageSubscriptionService,
                jdbcTemplate,
                new ObjectMapper()
        );

        orgId = UUID.randomUUID();
        OrganizationContext.setOrganizationId(orgId);

        tenantOrg = Organization.builder()
                .id(orgId)
                .slug("isp-partner")
                .name("ISP Partner")
                .isPlatformRoot(false)
                .build();
        when(organizationRepository.findById(orgId)).thenReturn(Optional.of(tenantOrg));
        when(packageSubscriptionService.hasActiveFeature(orgId, WholesaleFiberLeaseService.DARK_FIBER_FEATURE_KEY))
                .thenReturn(true);

        backboneCable = FiberCable.builder()
                .id(UUID.randomUUID())
                .code("CAB-FDR-2559")
                .fiberCount(48)
                .lengthMeters(1250.0)
                .status("ACTIVE")
                .build();

        when(leaseRepository.save(any(WholesaleFiberLease.class))).thenAnswer(inv -> {
            WholesaleFiberLease l = inv.getArgument(0);
            if (l.getId() == null) l.setId(UUID.randomUUID());
            return l;
        });
        when(leaseCoreRepository.saveAndFlush(any(WholesaleFiberLeaseCore.class))).thenAnswer(inv -> {
            WholesaleFiberLeaseCore lc = inv.getArgument(0);
            if (lc.getId() == null) lc.setId(UUID.randomUUID());
            return lc;
        });
    }

    @AfterEach
    void tearDown() {
        OrganizationContext.clear();
    }

    @Test
    @DisplayName("Entitlement gate blocks tenants without PKG_WHOLESALE_LEASED and allows entitled tenants")
    void testEntitlementGate() {
        when(packageSubscriptionService.hasActiveFeature(orgId, WholesaleFiberLeaseService.DARK_FIBER_FEATURE_KEY))
                .thenReturn(false);

        WholesaleSummaryDto summary = service.getSummary();
        assertFalse(summary.isEntitled());

        ResponseStatusException ex = assertThrows(ResponseStatusException.class,
                () -> service.listLeases(null, null));
        assertEquals(HttpStatus.FORBIDDEN, ex.getStatusCode());
    }

    @Test
    @DisplayName("ACID PESSIMISTIC_WRITE core lock prevents double-booking with HTTP 409 Conflict")
    void testAllocateCoresPreventsDoubleBooking() {
        UUID leaseId = UUID.randomUUID();
        WholesaleFiberLease lease = WholesaleFiberLease.builder()
                .id(leaseId)
                .organizationId(orgId)
                .contractNumber("DF-2026-001")
                .lesseeCompanyName("PT Telco B2B")
                .status("ACTIVE")
                .startDate(LocalDate.now(ZoneOffset.UTC))
                .build();
        when(leaseRepository.findByIdAndOrganizationId(leaseId, orgId)).thenReturn(Optional.of(lease));
        when(cableRepository.findActiveByIdAndOrganizationId(backboneCable.getId(), orgId))
                .thenReturn(Optional.of(backboneCable));

        FiberCore core1 = makeCore(backboneCable, 1, "AVAILABLE");
        FiberCore core2 = makeCore(backboneCable, 2, "AVAILABLE");
        when(fiberCoreRepository.findByCableIdOrderByCoreNumberAsc(backboneCable.getId()))
                .thenReturn(buildFull48Cores(backboneCable, core1, core2));
        when(fiberCoreRepository.findByCableIdAndCoreNumbersForUpdate(backboneCable.getId(), List.of(1, 2), orgId))
                .thenReturn(List.of(core1, core2));

        // Simulate core #2 already locked by another contract
        WholesaleFiberLeaseCore existingLock = WholesaleFiberLeaseCore.builder()
                .id(UUID.randomUUID())
                .organizationId(orgId)
                .leaseId(UUID.randomUUID())
                .cableId(backboneCable.getId())
                .fiberCoreId(core2.getId())
                .coreNumber(2)
                .allocatedAt(OffsetDateTime.now(ZoneOffset.UTC))
                .build();
        when(leaseCoreRepository.findByOrganizationIdAndFiberCoreIdInAndReleasedAtIsNull(eq(orgId), anyList()))
                .thenReturn(List.of(existingLock));

        AllocateCoresRequest req = AllocateCoresRequest.builder()
                .cableId(backboneCable.getId())
                .coreNumbers(List.of(1, 2))
                .build();

        ResponseStatusException conflict = assertThrows(ResponseStatusException.class,
                () -> service.allocateCores(leaseId, req, "noc@isp.id"));
        assertEquals(HttpStatus.CONFLICT, conflict.getStatusCode());
        assertTrue(conflict.getReason() != null && conflict.getReason().contains("#2"));
        verify(leaseCoreRepository, never()).saveAndFlush(any());
    }

    @Test
    @DisplayName("Terminating a lease automatically releases locked cores and restores fiber_core status to AVAILABLE")
    void testTerminateLeaseReleasesCoresBackToAvailable() {
        UUID leaseId = UUID.randomUUID();
        WholesaleFiberLease lease = WholesaleFiberLease.builder()
                .id(leaseId)
                .organizationId(orgId)
                .contractNumber("DF-2026-002")
                .lesseeCompanyName("PT Cyber Backbone")
                .leaseType("DARK_FIBER")
                .status("ACTIVE")
                .monthlyRecurringIdr(new BigDecimal("15000000"))
                .startDate(LocalDate.of(2026, 1, 1))
                .build();
        FiberCore core5 = makeCore(backboneCable, 5, "RESERVED");
        WholesaleFiberLeaseCore activeLock = WholesaleFiberLeaseCore.builder()
                .id(UUID.randomUUID())
                .organizationId(orgId)
                .leaseId(leaseId)
                .cableId(backboneCable.getId())
                .fiberCoreId(core5.getId())
                .coreNumber(5)
                .allocatedAt(OffsetDateTime.now(ZoneOffset.UTC))
                .build();

        when(leaseRepository.findByIdAndOrganizationId(leaseId, orgId)).thenReturn(Optional.of(lease));
        when(leaseCoreRepository.findByOrganizationIdAndLeaseIdAndReleasedAtIsNullOrderByCoreNumberAsc(orgId, leaseId))
                .thenReturn(List.of(activeLock))
                .thenReturn(List.of());
        when(fiberCoreRepository.findAllByIdInAndOrgIdForUpdate(List.of(core5.getId()), orgId))
                .thenReturn(List.of(core5));

        UpsertWholesaleLeaseRequest req = UpsertWholesaleLeaseRequest.builder()
                .contractNumber("DF-2026-002")
                .lesseeCompanyName("PT Cyber Backbone")
                .leaseType("DARK_FIBER")
                .status("TERMINATED")
                .startDate(LocalDate.of(2026, 1, 1))
                .monthlyRecurringIdr(new BigDecimal("15000000"))
                .build();

        WholesaleLeaseDto updated = service.updateLease(leaseId, req, "admin@isp.id");
        assertEquals("TERMINATED", updated.getStatus());
        assertNotNull(activeLock.getReleasedAt());
        assertEquals("AVAILABLE", core5.getStatus());
        verify(fiberCoreRepository).save(core5);
    }

    @Test
    @DisplayName("Backbone outage impact simulator aggregates affected B2B leases, core numbers & MRR at risk")
    void testBackboneOutageImpactSimulator() {
        when(cableRepository.findActiveByIdAndOrganizationId(backboneCable.getId(), orgId))
                .thenReturn(Optional.of(backboneCable));

        UUID leaseAId = UUID.randomUUID();
        WholesaleFiberLease leaseA = WholesaleFiberLease.builder()
                .id(leaseAId)
                .organizationId(orgId)
                .contractNumber("DF-2026-010")
                .lesseeCompanyName("PT Mitra Carrier A")
                .slaAvailabilityPct(new BigDecimal("99.95"))
                .monthlyRecurringIdr(new BigDecimal("25000000"))
                .status("ACTIVE")
                .build();

        WholesaleFiberLeaseCore lock1 = WholesaleFiberLeaseCore.builder()
                .id(UUID.randomUUID()).organizationId(orgId).leaseId(leaseAId)
                .cableId(backboneCable.getId()).fiberCoreId(UUID.randomUUID()).coreNumber(3).build();
        WholesaleFiberLeaseCore lock2 = WholesaleFiberLeaseCore.builder()
                .id(UUID.randomUUID()).organizationId(orgId).leaseId(leaseAId)
                .cableId(backboneCable.getId()).fiberCoreId(UUID.randomUUID()).coreNumber(4).build();

        when(leaseCoreRepository.findByOrganizationIdAndCableIdAndReleasedAtIsNullOrderByCoreNumberAsc(orgId, backboneCable.getId()))
                .thenReturn(List.of(lock1, lock2));
        when(leaseRepository.findAllById(anyCollection())).thenReturn(List.of(leaseA));

        BackboneOutageImpactDto impact = service.analyzeBackboneOutageImpact(backboneCable.getId());
        assertEquals("CAB-FDR-2559", impact.getCableCode());
        assertEquals(1, impact.getImpactedLeaseCount());
        assertEquals(2, impact.getImpactedCoreCount());
        assertEquals(new BigDecimal("25000000"), impact.getImpactedMonthlyMrrIdr());
        assertEquals(List.of(3, 4), impact.getAffectedLeases().get(0).getAffectedCoreNumbers());
    }

    @Test
    @DisplayName("Billing MRR CSV export writes UTF-8 BOM and neutralizes CSV formula injection")
    void testExportBillingMrrCsvNeutralizesFormulaInjection() {
        WholesaleFiberLease lease = WholesaleFiberLease.builder()
                .id(UUID.randomUUID())
                .organizationId(orgId)
                .contractNumber("DF-2026-099")
                .lesseeCompanyName("=HYPERLINK(\"http://evil\",\"Click\")")
                .leaseType("DARK_FIBER")
                .status("ACTIVE")
                .slaAvailabilityPct(new BigDecimal("99.90"))
                .monthlyRecurringIdr(new BigDecimal("12000000"))
                .otcIdr(new BigDecimal("5000000"))
                .startDate(LocalDate.of(2026, 6, 1))
                .build();
        when(leaseRepository.findByOrganizationIdOrderByCreatedAtDesc(orgId)).thenReturn(List.of(lease));
        when(leaseCoreRepository.findByOrganizationIdAndReleasedAtIsNull(orgId)).thenReturn(List.of());
        when(cableRepository.findAllActiveByOrganizationId(orgId)).thenReturn(List.of());

        byte[] csvBytes = service.exportBillingMrrCsv();
        assertEquals((byte) 0xEF, csvBytes[0]);
        assertEquals((byte) 0xBB, csvBytes[1]);
        assertEquals((byte) 0xBF, csvBytes[2]);

        String csv = new String(csvBytes, StandardCharsets.UTF_8);
        assertTrue(csv.contains("\"'=HYPERLINK("));
        assertTrue(csv.contains("12000000"));
        assertEquals("Blue", WholesaleFiberLeaseService.tia598Color(1));
        assertEquals("Aqua", WholesaleFiberLeaseService.tia598Color(12));
        assertEquals("Blue", WholesaleFiberLeaseService.tia598Color(13));
    }

    private FiberCore makeCore(FiberCable cable, int num, String status) {
        FiberCore fc = new FiberCore();
        fc.setId(UUID.randomUUID());
        fc.setCable(cable);
        fc.setCoreNumber(num);
        fc.setStatus(status);
        fc.setColor(WholesaleFiberLeaseService.tia598Color(num));
        return fc;
    }

    private List<FiberCore> buildFull48Cores(FiberCable cable, FiberCore c1, FiberCore c2) {
        List<FiberCore> all = new ArrayList<>();
        all.add(c1);
        all.add(c2);
        for (int i = 3; i <= 48; i++) {
            all.add(makeCore(cable, i, "AVAILABLE"));
        }
        return all;
    }
}
