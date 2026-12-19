package com.company.ftthgis.domain.wholesale.service;

import com.company.ftthgis.config.logging.AuditRequired;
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
import jakarta.persistence.EntityNotFoundException;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.util.StringUtils;
import org.springframework.web.server.ResponseStatusException;

import java.io.ByteArrayOutputStream;
import java.io.PrintWriter;
import java.math.BigDecimal;
import java.math.RoundingMode;
import java.nio.charset.StandardCharsets;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.*;
import java.util.function.Function;
import java.util.stream.Collectors;

@Service
@RequiredArgsConstructor
@Transactional
@Slf4j
public class WholesaleFiberLeaseService {

    public static final String DARK_FIBER_FEATURE_KEY = "feature.commercial.dark_fiber";

    private static final Set<String> VALID_LEASE_TYPES = Set.of("DARK_FIBER", "SUB_DUCT", "BACKHAUL_LAMBDA");
    private static final Set<String> VALID_STATUSES = Set.of("DRAFT", "ACTIVE", "SUSPENDED", "TERMINATED", "EXPIRED");
    private static final Set<String> TERMINAL_STATUSES = Set.of("TERMINATED", "EXPIRED");

    /**
     * TIA-598-C Standard 12-Color Fiber Optic Identification Sequence.
     */
    public static final List<String> TIA_598_COLORS = List.of(
            "Blue", "Orange", "Green", "Brown", "Slate", "White",
            "Red", "Black", "Yellow", "Violet", "Rose", "Aqua"
    );

    private final WholesaleFiberLeaseRepository leaseRepository;
    private final WholesaleFiberLeaseCoreRepository leaseCoreRepository;
    private final FiberCableRepository cableRepository;
    private final FiberCoreRepository fiberCoreRepository;
    private final OrganizationRepository organizationRepository;
    private final TenantPackageSubscriptionService packageSubscriptionService;
    private final JdbcTemplate jdbcTemplate;
    private final ObjectMapper objectMapper;

    // -------------------------------------------------------------------------
    // Entitlement & Summary
    // -------------------------------------------------------------------------

    @Transactional(readOnly = true)
    public boolean isEntitled(UUID orgId) {
        if (orgId == null) return false;
        Optional<Organization> orgOpt = organizationRepository.findById(orgId);
        if (orgOpt.isPresent() && Boolean.TRUE.equals(orgOpt.get().getIsPlatformRoot())) {
            return true;
        }
        return packageSubscriptionService != null
                && packageSubscriptionService.hasActiveFeature(orgId, DARK_FIBER_FEATURE_KEY);
    }

    private void assertEntitled(UUID orgId) {
        if (!isEntitled(orgId)) {
            throw new ResponseStatusException(
                    HttpStatus.FORBIDDEN,
                    "Fitur B2B Dark Fiber & Duct Space Leasing memerlukan paket PKG_WHOLESALE_LEASED (Enterprise Add-on)."
            );
        }
    }

    @Transactional(readOnly = true)
    public WholesaleSummaryDto getSummary() {
        UUID orgId = requireOrgId();
        boolean entitled = isEntitled(orgId);
        if (!entitled) {
            return WholesaleSummaryDto.builder()
                    .entitled(false)
                    .totalMonthlyMrrIdr(BigDecimal.ZERO)
                    .totalOtcIdr(BigDecimal.ZERO)
                    .build();
        }

        List<WholesaleFiberLease> leases = leaseRepository.findByOrganizationIdOrderByCreatedAtDesc(orgId);
        List<WholesaleFiberLeaseCore> activeLocks = leaseCoreRepository.findByOrganizationIdAndReleasedAtIsNull(orgId);
        Map<UUID, FiberCable> cableMap = cableRepository.findAllActiveByOrganizationId(orgId).stream()
                .collect(Collectors.toMap(FiberCable::getId, Function.identity(), (a, b) -> a));

        long activeLeases = leases.stream().filter(l -> "ACTIVE".equalsIgnoreCase(l.getStatus())).count();
        BigDecimal totalMrr = leases.stream()
                .filter(l -> "ACTIVE".equalsIgnoreCase(l.getStatus()))
                .map(l -> l.getMonthlyRecurringIdr() != null ? l.getMonthlyRecurringIdr() : BigDecimal.ZERO)
                .reduce(BigDecimal.ZERO, BigDecimal::add);
        BigDecimal totalOtc = leases.stream()
                .filter(l -> !TERMINAL_STATUSES.contains(safeUpper(l.getStatus())))
                .map(l -> l.getOtcIdr() != null ? l.getOtcIdr() : BigDecimal.ZERO)
                .reduce(BigDecimal.ZERO, BigDecimal::add);

        Set<UUID> leasedCableIds = activeLocks.stream()
                .map(WholesaleFiberLeaseCore::getCableId)
                .collect(Collectors.toSet());
        double leasedMeters = leasedCableIds.stream()
                .map(cableMap::get)
                .filter(Objects::nonNull)
                .mapToDouble(c -> c.getLengthMeters() != null ? c.getLengthMeters() : 0.0)
                .sum();
        double ductMeters = leases.stream()
                .filter(l -> "ACTIVE".equalsIgnoreCase(l.getStatus()) && "SUB_DUCT".equalsIgnoreCase(l.getLeaseType()))
                .mapToDouble(l -> l.getDuctSpaceMeters() != null ? l.getDuctSpaceMeters() : 0.0)
                .sum();

        double totalSpanKm = BigDecimal.valueOf((leasedMeters + ductMeters) / 1000.0)
                .setScale(2, RoundingMode.HALF_UP)
                .doubleValue();

        return WholesaleSummaryDto.builder()
                .entitled(true)
                .totalLeases(leases.size())
                .activeLeases(activeLeases)
                .totalLeasedCores(activeLocks.size())
                .totalLeasedSpanKm(totalSpanKm)
                .totalMonthlyMrrIdr(totalMrr)
                .totalOtcIdr(totalOtc)
                .build();
    }

    // -------------------------------------------------------------------------
    // Lease CRUD
    // -------------------------------------------------------------------------

    @Transactional(readOnly = true)
    public List<WholesaleLeaseDto> listLeases(String statusFilter, String search) {
        UUID orgId = requireOrgId();
        assertEntitled(orgId);

        List<WholesaleFiberLease> leases = leaseRepository.findByOrganizationIdOrderByCreatedAtDesc(orgId);
        List<WholesaleFiberLeaseCore> activeLocks = leaseCoreRepository.findByOrganizationIdAndReleasedAtIsNull(orgId);
        Map<UUID, List<WholesaleFiberLeaseCore>> locksByLease = activeLocks.stream()
                .collect(Collectors.groupingBy(WholesaleFiberLeaseCore::getLeaseId));
        Map<UUID, FiberCable> cableMap = cableRepository.findAllActiveByOrganizationId(orgId).stream()
                .collect(Collectors.toMap(FiberCable::getId, Function.identity(), (a, b) -> a));

        String normStatus = StringUtils.hasText(statusFilter) && !"ALL".equalsIgnoreCase(statusFilter.trim())
                ? statusFilter.trim().toUpperCase(Locale.ROOT)
                : null;
        String q = StringUtils.hasText(search) ? search.trim().toLowerCase(Locale.ROOT) : null;

        return leases.stream()
                .filter(l -> normStatus == null || normStatus.equalsIgnoreCase(l.getStatus()))
                .filter(l -> q == null
                        || safeLower(l.getContractNumber()).contains(q)
                        || safeLower(l.getLesseeCompanyName()).contains(q)
                        || safeLower(l.getAEndLabel()).contains(q)
                        || safeLower(l.getZEndLabel()).contains(q))
                .map(l -> mapLeaseToDto(l, locksByLease.getOrDefault(l.getId(), List.of()), cableMap))
                .toList();
    }

    @AuditRequired(action = "WHOLESALE_LEASE_CREATED", resourceType = "WHOLESALE_FIBER_LEASE", logGroup = "COMMERCIAL", scope = "ORGANIZATION", category = "BILLING")
    public WholesaleLeaseDto createLease(UpsertWholesaleLeaseRequest req, String actor) {
        UUID orgId = requireOrgId();
        assertEntitled(orgId);
        validateUpsertRequest(req);

        String contractNo = req.getContractNumber().trim().toUpperCase(Locale.ROOT);
        if (leaseRepository.existsByOrganizationIdAndContractNumberIgnoreCase(orgId, contractNo)) {
            throw new ResponseStatusException(HttpStatus.CONFLICT,
                    "Nomor kontrak wholesale '" + contractNo + "' sudah terdaftar di organisasi ini.");
        }

        WholesaleFiberLease lease = WholesaleFiberLease.builder()
                .organizationId(orgId)
                .projectId(req.getProjectId())
                .contractNumber(contractNo)
                .lesseeCompanyName(req.getLesseeCompanyName().trim())
                .lesseeContactName(trimOrNull(req.getLesseeContactName()))
                .lesseeContactEmail(trimOrNull(req.getLesseeContactEmail()))
                .lesseeContactPhone(trimOrNull(req.getLesseeContactPhone()))
                .leaseType(normalizeLeaseType(req.getLeaseType()))
                .ductSpaceMeters(req.getDuctSpaceMeters())
                .aEndLabel(trimOrNull(req.getAEndLabel()))
                .zEndLabel(trimOrNull(req.getZEndLabel()))
                .slaAvailabilityPct(req.getSlaAvailabilityPct() != null ? req.getSlaAvailabilityPct() : new BigDecimal("99.90"))
                .monthlyRecurringIdr(req.getMonthlyRecurringIdr() != null ? req.getMonthlyRecurringIdr() : BigDecimal.ZERO)
                .otcIdr(req.getOtcIdr() != null ? req.getOtcIdr() : BigDecimal.ZERO)
                .startDate(req.getStartDate() != null ? req.getStartDate() : LocalDate.now(ZoneOffset.UTC))
                .endDate(req.getEndDate())
                .status(normalizeStatus(req.getStatus(), "ACTIVE"))
                .notes(trimOrNull(req.getNotes()))
                .createdBy(actor)
                .updatedBy(actor)
                .build();

        WholesaleFiberLease saved = leaseRepository.save(lease);

        if (req.getInitialCableId() != null && req.getInitialCoreNumbers() != null && !req.getInitialCoreNumbers().isEmpty()) {
            allocateCoresInternal(orgId, saved, req.getInitialCableId(), req.getInitialCoreNumbers(), actor);
        }

        return loadSingleLeaseDto(orgId, saved);
    }

    @AuditRequired(action = "WHOLESALE_LEASE_UPDATED", resourceType = "WHOLESALE_FIBER_LEASE", logGroup = "COMMERCIAL", scope = "ORGANIZATION", category = "BILLING")
    public WholesaleLeaseDto updateLease(UUID leaseId, UpsertWholesaleLeaseRequest req, String actor) {
        UUID orgId = requireOrgId();
        assertEntitled(orgId);
        validateUpsertRequest(req);

        WholesaleFiberLease lease = leaseRepository.findByIdAndOrganizationId(leaseId, orgId)
                .orElseThrow(() -> new EntityNotFoundException("Kontrak wholesale tidak ditemukan: " + leaseId));

        String contractNo = req.getContractNumber().trim().toUpperCase(Locale.ROOT);
        if (leaseRepository.existsByOrganizationIdAndContractNumberIgnoreCaseAndIdNot(orgId, contractNo, leaseId)) {
            throw new ResponseStatusException(HttpStatus.CONFLICT,
                    "Nomor kontrak wholesale '" + contractNo + "' sudah dipakai kontrak lain.");
        }

        String nextStatus = normalizeStatus(req.getStatus(), lease.getStatus());
        lease.setProjectId(req.getProjectId());
        lease.setContractNumber(contractNo);
        lease.setLesseeCompanyName(req.getLesseeCompanyName().trim());
        lease.setLesseeContactName(trimOrNull(req.getLesseeContactName()));
        lease.setLesseeContactEmail(trimOrNull(req.getLesseeContactEmail()));
        lease.setLesseeContactPhone(trimOrNull(req.getLesseeContactPhone()));
        lease.setLeaseType(normalizeLeaseType(req.getLeaseType()));
        lease.setDuctSpaceMeters(req.getDuctSpaceMeters());
        lease.setAEndLabel(trimOrNull(req.getAEndLabel()));
        lease.setZEndLabel(trimOrNull(req.getZEndLabel()));
        if (req.getSlaAvailabilityPct() != null) lease.setSlaAvailabilityPct(req.getSlaAvailabilityPct());
        if (req.getMonthlyRecurringIdr() != null) lease.setMonthlyRecurringIdr(req.getMonthlyRecurringIdr());
        if (req.getOtcIdr() != null) lease.setOtcIdr(req.getOtcIdr());
        if (req.getStartDate() != null) lease.setStartDate(req.getStartDate());
        lease.setEndDate(req.getEndDate());
        lease.setStatus(nextStatus);
        lease.setNotes(trimOrNull(req.getNotes()));
        lease.setUpdatedBy(actor);

        WholesaleFiberLease saved = leaseRepository.save(lease);

        // Automatically release all locked dark fiber cores when contract transitions to TERMINATED or EXPIRED
        if (TERMINAL_STATUSES.contains(nextStatus)) {
            releaseAllCoresForLease(orgId, saved.getId(), "Contract status changed to " + nextStatus);
        }

        return loadSingleLeaseDto(orgId, saved);
    }

    @AuditRequired(action = "WHOLESALE_LEASE_DELETED", resourceType = "WHOLESALE_FIBER_LEASE", logGroup = "COMMERCIAL", scope = "ORGANIZATION", category = "BILLING")
    public void deleteLease(UUID leaseId, String actor) {
        UUID orgId = requireOrgId();
        assertEntitled(orgId);

        WholesaleFiberLease lease = leaseRepository.findByIdAndOrganizationId(leaseId, orgId)
                .orElseThrow(() -> new EntityNotFoundException("Kontrak wholesale tidak ditemukan: " + leaseId));

        releaseAllCoresForLease(orgId, lease.getId(), "Contract deleted by " + (actor != null ? actor : "admin"));
        lease.setStatus("TERMINATED");
        lease.setUpdatedBy(actor);
        lease.setDeletedAt(OffsetDateTime.now(ZoneOffset.UTC));
        leaseRepository.save(lease);
    }

    // -------------------------------------------------------------------------
    // ACID Core Allocation & Release (PESSIMISTIC_WRITE + Partial Unique Index)
    // -------------------------------------------------------------------------

    @AuditRequired(action = "WHOLESALE_CORES_ALLOCATED", resourceType = "WHOLESALE_FIBER_LEASE", logGroup = "NETWORK", scope = "ORGANIZATION", category = "BILLING")
    public WholesaleLeaseDto allocateCores(UUID leaseId, AllocateCoresRequest req, String actor) {
        UUID orgId = requireOrgId();
        assertEntitled(orgId);

        if (req == null || req.getCableId() == null || req.getCoreNumbers() == null || req.getCoreNumbers().isEmpty()) {
            throw new IllegalArgumentException("Cable ID dan minimal 1 nomor core wajib dipilih.");
        }

        WholesaleFiberLease lease = leaseRepository.findByIdAndOrganizationId(leaseId, orgId)
                .orElseThrow(() -> new EntityNotFoundException("Kontrak wholesale tidak ditemukan: " + leaseId));

        if (TERMINAL_STATUSES.contains(safeUpper(lease.getStatus()))) {
            throw new ResponseStatusException(HttpStatus.CONFLICT,
                    "Tidak dapat mengunci core pada kontrak berstatus " + lease.getStatus() + ".");
        }

        allocateCoresInternal(orgId, lease, req.getCableId(), req.getCoreNumbers(), actor);
        return loadSingleLeaseDto(orgId, lease);
    }

    @AuditRequired(action = "WHOLESALE_CORES_RELEASED", resourceType = "WHOLESALE_FIBER_LEASE", logGroup = "NETWORK", scope = "ORGANIZATION", category = "BILLING")
    public WholesaleLeaseDto releaseCores(UUID leaseId, ReleaseCoresRequest req, String actor) {
        UUID orgId = requireOrgId();
        assertEntitled(orgId);

        WholesaleFiberLease lease = leaseRepository.findByIdAndOrganizationId(leaseId, orgId)
                .orElseThrow(() -> new EntityNotFoundException("Kontrak wholesale tidak ditemukan: " + leaseId));

        List<WholesaleFiberLeaseCore> activeLocks = leaseCoreRepository
                .findByOrganizationIdAndLeaseIdAndReleasedAtIsNullOrderByCoreNumberAsc(orgId, leaseId);
        Set<UUID> targetIds = (req != null && req.getAllocationIds() != null && !req.getAllocationIds().isEmpty())
                ? new HashSet<>(req.getAllocationIds())
                : activeLocks.stream().map(WholesaleFiberLeaseCore::getId).collect(Collectors.toSet());

        List<WholesaleFiberLeaseCore> toRelease = activeLocks.stream()
                .filter(lock -> targetIds.contains(lock.getId()))
                .toList();

        if (toRelease.isEmpty()) {
            return loadSingleLeaseDto(orgId, lease);
        }

        List<UUID> coreIds = toRelease.stream().map(WholesaleFiberLeaseCore::getFiberCoreId).toList();
        List<FiberCore> lockedCores = fiberCoreRepository.findAllByIdInAndOrgIdForUpdate(coreIds, orgId);
        Map<UUID, FiberCore> coreMap = lockedCores.stream()
                .collect(Collectors.toMap(FiberCore::getId, Function.identity()));

        OffsetDateTime now = OffsetDateTime.now(ZoneOffset.UTC);
        String reason = (req != null && StringUtils.hasText(req.getReason()))
                ? req.getReason().trim()
                : "Manual core release by " + (actor != null ? actor : "admin");

        for (WholesaleFiberLeaseCore lock : toRelease) {
            lock.setReleasedAt(now);
            lock.setReleaseReason(reason);
            leaseCoreRepository.save(lock);

            FiberCore fc = coreMap.get(lock.getFiberCoreId());
            if (fc != null && "RESERVED".equalsIgnoreCase(fc.getStatus())) {
                fc.setStatus("AVAILABLE");
                fiberCoreRepository.save(fc);
            }
        }

        return loadSingleLeaseDto(orgId, lease);
    }

    private void allocateCoresInternal(
            UUID orgId,
            WholesaleFiberLease lease,
            UUID cableId,
            List<Integer> rawCoreNumbers,
            String actor
    ) {
        FiberCable cable = cableRepository.findActiveByIdAndOrganizationId(cableId, orgId)
                .orElseThrow(() -> new EntityNotFoundException("Kabel fiber tidak ditemukan pada organisasi ini: " + cableId));

        int maxCores = cable.getFiberCount() != null && cable.getFiberCount() > 0 ? cable.getFiberCount() : 24;
        List<Integer> requestedNumbers = rawCoreNumbers.stream()
                .filter(Objects::nonNull)
                .distinct()
                .sorted()
                .toList();
        if (requestedNumbers.isEmpty()) {
            throw new IllegalArgumentException("Minimal 1 nomor core harus dipilih.");
        }
        for (Integer num : requestedNumbers) {
            if (num < 1 || num > maxCores) {
                throw new IllegalArgumentException("Nomor core #" + num + " di luar kapasitas kabel " + cable.getCode() + " (1.." + maxCores + ").");
            }
        }

        // Lazy initialize fiber_core rows for cables that haven't had physical cores generated yet
        ensureFiberCoresExist(cable);

        // Acquire row-level exclusive locks (SELECT ... FOR UPDATE) in deterministic core_number order
        List<FiberCore> lockedCores = fiberCoreRepository.findByCableIdAndCoreNumbersForUpdate(cable.getId(), requestedNumbers, orgId);
        if (lockedCores.size() != requestedNumbers.size()) {
            throw new ResponseStatusException(HttpStatus.CONFLICT,
                    "Sebagian nomor core pada kabel " + cable.getCode() + " tidak tersedia untuk dikunci.");
        }

        List<UUID> coreIds = lockedCores.stream().map(FiberCore::getId).toList();
        List<WholesaleFiberLeaseCore> existingActiveLocks =
                leaseCoreRepository.findByOrganizationIdAndFiberCoreIdInAndReleasedAtIsNull(orgId, coreIds);
        if (!existingActiveLocks.isEmpty()) {
            String busy = existingActiveLocks.stream()
                    .map(l -> "#" + l.getCoreNumber())
                    .collect(Collectors.joining(", "));
            throw new ResponseStatusException(HttpStatus.CONFLICT,
                    "Double-booking dicegah: Core " + busy + " pada kabel " + cable.getCode() + " sedang disewa kontrak lain.");
        }

        List<String> unavailable = new ArrayList<>();
        for (FiberCore fc : lockedCores) {
            if (!"AVAILABLE".equalsIgnoreCase(fc.getStatus())) {
                unavailable.add("#" + fc.getCoreNumber() + " (" + fc.getStatus() + ")");
            }
        }
        if (!unavailable.isEmpty()) {
            throw new ResponseStatusException(HttpStatus.CONFLICT,
                    "Core tidak tersedia (bukan AVAILABLE) pada " + cable.getCode() + ": " + String.join(", ", unavailable));
        }

        OffsetDateTime now = OffsetDateTime.now(ZoneOffset.UTC);
        try {
            for (FiberCore fc : lockedCores) {
                fc.setStatus("RESERVED");
                fiberCoreRepository.save(fc);

                WholesaleFiberLeaseCore lock = WholesaleFiberLeaseCore.builder()
                        .organizationId(orgId)
                        .leaseId(lease.getId())
                        .cableId(cable.getId())
                        .fiberCoreId(fc.getId())
                        .coreNumber(fc.getCoreNumber())
                        .allocatedAt(now)
                        .allocatedBy(actor)
                        .build();
                leaseCoreRepository.saveAndFlush(lock);
            }
        } catch (DataIntegrityViolationException ex) {
            throw new ResponseStatusException(HttpStatus.CONFLICT,
                    "Konflik penguncian paralel (concurrent core lock): salah satu core baru saja dikunci oleh transaksi lain.");
        }
    }

    private void releaseAllCoresForLease(UUID orgId, UUID leaseId, String reason) {
        List<WholesaleFiberLeaseCore> activeLocks = leaseCoreRepository
                .findByOrganizationIdAndLeaseIdAndReleasedAtIsNullOrderByCoreNumberAsc(orgId, leaseId);
        if (activeLocks.isEmpty()) return;

        List<UUID> coreIds = activeLocks.stream().map(WholesaleFiberLeaseCore::getFiberCoreId).toList();
        Map<UUID, FiberCore> coreMap = fiberCoreRepository.findAllByIdInAndOrgIdForUpdate(coreIds, orgId).stream()
                .collect(Collectors.toMap(FiberCore::getId, Function.identity()));

        OffsetDateTime now = OffsetDateTime.now(ZoneOffset.UTC);
        for (WholesaleFiberLeaseCore lock : activeLocks) {
            lock.setReleasedAt(now);
            lock.setReleaseReason(reason);
            leaseCoreRepository.save(lock);

            FiberCore fc = coreMap.get(lock.getFiberCoreId());
            if (fc != null && "RESERVED".equalsIgnoreCase(fc.getStatus())) {
                fc.setStatus("AVAILABLE");
                fiberCoreRepository.save(fc);
            }
        }
    }

    // -------------------------------------------------------------------------
    // TIA-598 Core Matrix, Cables Catalog & Outage Impact Simulator
    // -------------------------------------------------------------------------

    @Transactional(readOnly = true)
    public List<WholesaleCableSummaryDto> listCables() {
        UUID orgId = requireOrgId();
        assertEntitled(orgId);

        List<FiberCable> cables = cableRepository.findAllActiveByOrganizationId(orgId);
        List<WholesaleFiberLeaseCore> activeLocks = leaseCoreRepository.findByOrganizationIdAndReleasedAtIsNull(orgId);
        Map<UUID, List<WholesaleFiberLeaseCore>> locksByCable = activeLocks.stream()
                .collect(Collectors.groupingBy(WholesaleFiberLeaseCore::getCableId));

        List<WholesaleCableSummaryDto> result = new ArrayList<>(cables.size());
        for (FiberCable c : cables) {
            int expected = c.getFiberCount() != null && c.getFiberCount() > 0 ? c.getFiberCount() : 24;
            List<FiberCore> cores = fiberCoreRepository.findByCableIdOrderByCoreNumberAsc(c.getId());
            List<WholesaleFiberLeaseCore> cableLocks = locksByCable.getOrDefault(c.getId(), List.of());
            int leased = cableLocks.size();
            int used = 0;
            int broken = 0;
            int avail;
            if (cores.isEmpty()) {
                avail = Math.max(0, expected - leased);
            } else {
                for (FiberCore fc : cores) {
                    if ("USED".equalsIgnoreCase(fc.getStatus())) used++;
                    else if ("BROKEN".equalsIgnoreCase(fc.getStatus())) broken++;
                }
                avail = (int) cores.stream().filter(fc -> "AVAILABLE".equalsIgnoreCase(fc.getStatus())).count();
            }
            int activeLeaseCount = (int) cableLocks.stream().map(WholesaleFiberLeaseCore::getLeaseId).distinct().count();
            result.add(WholesaleCableSummaryDto.builder()
                    .id(c.getId())
                    .projectId(c.getProject() != null ? c.getProject().getId() : null)
                    .code(c.getCode())
                    .fiberCount(expected)
                    .lengthMeters(c.getLengthMeters() != null ? c.getLengthMeters() : 0.0)
                    .status(c.getStatus())
                    .totalCores(cores.isEmpty() ? expected : cores.size())
                    .availableCores(avail)
                    .leasedCores(leased)
                    .usedCores(used)
                    .brokenCores(broken)
                    .activeLeaseCount(activeLeaseCount)
                    .build());
        }
        return result;
    }

    public List<Tia598CoreCellDto> getCableCoreMatrix(UUID cableId) {
        UUID orgId = requireOrgId();
        assertEntitled(orgId);

        FiberCable cable = cableRepository.findActiveByIdAndOrganizationId(cableId, orgId)
                .orElseThrow(() -> new EntityNotFoundException("Kabel fiber tidak ditemukan: " + cableId));

        List<FiberCore> cores = ensureFiberCoresExist(cable);
        List<WholesaleFiberLeaseCore> activeLocks =
                leaseCoreRepository.findByOrganizationIdAndCableIdAndReleasedAtIsNullOrderByCoreNumberAsc(orgId, cableId);
        Map<UUID, WholesaleFiberLeaseCore> lockByCore = activeLocks.stream()
                .collect(Collectors.toMap(WholesaleFiberLeaseCore::getFiberCoreId, Function.identity(), (a, b) -> a));

        Set<UUID> leaseIds = activeLocks.stream().map(WholesaleFiberLeaseCore::getLeaseId).collect(Collectors.toSet());
        Map<UUID, WholesaleFiberLease> leaseMap = leaseIds.isEmpty()
                ? Map.of()
                : leaseRepository.findAllById(leaseIds).stream()
                        .filter(l -> orgId.equals(l.getOrganizationId()))
                        .collect(Collectors.toMap(WholesaleFiberLease::getId, Function.identity()));

        List<Tia598CoreCellDto> cells = new ArrayList<>(cores.size());
        for (FiberCore fc : cores) {
            int num = fc.getCoreNumber();
            int tubeIdx = ((num - 1) / 12) + 1;
            String tubeColor = tia598Color(tubeIdx);
            String coreColor = StringUtils.hasText(fc.getColor()) ? fc.getColor() : tia598Color(num);

            WholesaleFiberLeaseCore lock = lockByCore.get(fc.getId());
            WholesaleFiberLease lease = lock != null ? leaseMap.get(lock.getLeaseId()) : null;
            String effectiveStatus = lock != null ? "LEASED" : safeUpper(fc.getStatus());

            cells.add(Tia598CoreCellDto.builder()
                    .fiberCoreId(fc.getId())
                    .coreNumber(num)
                    .tubeIndex(tubeIdx)
                    .tubeColor(tubeColor)
                    .coreColor(coreColor)
                    .status(effectiveStatus)
                    .attenuationDb(fc.getAttenuationDb())
                    .leaseId(lease != null ? lease.getId() : null)
                    .contractNumber(lease != null ? lease.getContractNumber() : null)
                    .lesseeCompanyName(lease != null ? lease.getLesseeCompanyName() : null)
                    .allocationId(lock != null ? lock.getId() : null)
                    .build());
        }
        return cells;
    }

    @Transactional(readOnly = true)
    public BackboneOutageImpactDto analyzeBackboneOutageImpact(UUID cableId) {
        UUID orgId = requireOrgId();
        assertEntitled(orgId);

        FiberCable cable = cableRepository.findActiveByIdAndOrganizationId(cableId, orgId)
                .orElseThrow(() -> new EntityNotFoundException("Kabel fiber tidak ditemukan: " + cableId));

        List<WholesaleFiberLeaseCore> activeLocks =
                leaseCoreRepository.findByOrganizationIdAndCableIdAndReleasedAtIsNullOrderByCoreNumberAsc(orgId, cableId);

        Map<UUID, List<WholesaleFiberLeaseCore>> byLease = activeLocks.stream()
                .collect(Collectors.groupingBy(WholesaleFiberLeaseCore::getLeaseId));
        Map<UUID, WholesaleFiberLease> leaseMap = byLease.isEmpty()
                ? Map.of()
                : leaseRepository.findAllById(byLease.keySet()).stream()
                        .filter(l -> orgId.equals(l.getOrganizationId()) && !TERMINAL_STATUSES.contains(safeUpper(l.getStatus())))
                        .collect(Collectors.toMap(WholesaleFiberLease::getId, Function.identity()));

        List<AffectedLeaseItem> affected = new ArrayList<>();
        BigDecimal totalMrrAtRisk = BigDecimal.ZERO;
        int totalCoresAffected = 0;

        for (Map.Entry<UUID, List<WholesaleFiberLeaseCore>> entry : byLease.entrySet()) {
            WholesaleFiberLease lease = leaseMap.get(entry.getKey());
            if (lease == null) continue;
            List<Integer> coreNums = entry.getValue().stream()
                    .map(WholesaleFiberLeaseCore::getCoreNumber)
                    .sorted()
                    .toList();
            totalCoresAffected += coreNums.size();
            BigDecimal mrr = lease.getMonthlyRecurringIdr() != null ? lease.getMonthlyRecurringIdr() : BigDecimal.ZERO;
            totalMrrAtRisk = totalMrrAtRisk.add(mrr);

            affected.add(AffectedLeaseItem.builder()
                    .leaseId(lease.getId())
                    .contractNumber(lease.getContractNumber())
                    .lesseeCompanyName(lease.getLesseeCompanyName())
                    .lesseeContactEmail(lease.getLesseeContactEmail())
                    .lesseeContactPhone(lease.getLesseeContactPhone())
                    .slaAvailabilityPct(lease.getSlaAvailabilityPct())
                    .monthlyRecurringIdr(mrr)
                    .affectedCoreNumbers(coreNums)
                    .build());
        }

        affected.sort(Comparator.comparing(AffectedLeaseItem::getMonthlyRecurringIdr).reversed());

        return BackboneOutageImpactDto.builder()
                .cableId(cable.getId())
                .cableCode(cable.getCode())
                .fiberCount(cable.getFiberCount() != null ? cable.getFiberCount() : 24)
                .lengthMeters(cable.getLengthMeters() != null ? cable.getLengthMeters() : 0.0)
                .impactedLeaseCount(affected.size())
                .impactedCoreCount(totalCoresAffected)
                .impactedMonthlyMrrIdr(totalMrrAtRisk)
                .affectedLeases(affected)
                .build();
    }

    // -------------------------------------------------------------------------
    // PostGIS Route GeoJSON & Billing MRR CSV Export
    // -------------------------------------------------------------------------

    @Transactional(readOnly = true)
    public Map<String, Object> getLeaseRouteGeoJson(UUID leaseId) {
        UUID orgId = requireOrgId();
        assertEntitled(orgId);

        WholesaleFiberLease lease = leaseRepository.findByIdAndOrganizationId(leaseId, orgId)
                .orElseThrow(() -> new EntityNotFoundException("Kontrak wholesale tidak ditemukan: " + leaseId));

        List<WholesaleFiberLeaseCore> activeLocks = leaseCoreRepository
                .findByOrganizationIdAndLeaseIdAndReleasedAtIsNullOrderByCoreNumberAsc(orgId, leaseId);
        Map<UUID, List<Integer>> coresByCable = activeLocks.stream()
                .collect(Collectors.groupingBy(
                        WholesaleFiberLeaseCore::getCableId,
                        Collectors.mapping(WholesaleFiberLeaseCore::getCoreNumber, Collectors.toList())
                ));

        List<Map<String, Object>> features = new ArrayList<>();
        if (!coresByCable.isEmpty() && jdbcTemplate != null) {
            List<UUID> cableIds = new ArrayList<>(coresByCable.keySet());
            String placeholders = String.join(",", Collections.nCopies(cableIds.size(), "?"));
            String sql = "SELECT id::text, code, fiber_count, COALESCE(length_meters, 0) AS length_meters, status, ST_AsGeoJSON(geom) AS geom_json " +
                    "FROM network_edges " +
                    "WHERE organization_id = ? AND deleted_at IS NULL AND id IN (" + placeholders + ")";
            List<Object> params = new ArrayList<>();
            params.add(orgId);
            params.addAll(cableIds);

            jdbcTemplate.query(sql, rs -> {
                String geomJson = rs.getString("geom_json");
                if (geomJson == null || geomJson.isBlank()) return;
                try {
                    UUID cid = UUID.fromString(rs.getString("id"));
                    Object geometry = objectMapper.readValue(geomJson, Map.class);
                    Map<String, Object> props = new LinkedHashMap<>();
                    props.put("cableId", cid.toString());
                    props.put("code", rs.getString("code"));
                    props.put("fiberCount", rs.getInt("fiber_count"));
                    props.put("lengthMeters", rs.getDouble("length_meters"));
                    props.put("status", rs.getString("status"));
                    props.put("leasedCores", coresByCable.getOrDefault(cid, List.of()));
                    props.put("contractNumber", lease.getContractNumber());
                    props.put("lesseeCompanyName", lease.getLesseeCompanyName());

                    Map<String, Object> feature = new LinkedHashMap<>();
                    feature.put("type", "Feature");
                    feature.put("geometry", geometry);
                    feature.put("properties", props);
                    features.add(feature);
                } catch (Exception e) {
                    log.warn("Failed to parse GeoJSON for wholesale cable {}: {}", rs.getString("id"), e.getMessage());
                }
            }, params.toArray());
        }

        Map<String, Object> fc = new LinkedHashMap<>();
        fc.put("type", "FeatureCollection");
        fc.put("contractNumber", lease.getContractNumber());
        fc.put("lesseeCompanyName", lease.getLesseeCompanyName());
        fc.put("aEndLabel", lease.getAEndLabel());
        fc.put("zEndLabel", lease.getZEndLabel());
        fc.put("features", features);
        return fc;
    }

    @Transactional(readOnly = true)
    public byte[] exportBillingMrrCsv() {
        UUID orgId = requireOrgId();
        assertEntitled(orgId);

        List<WholesaleLeaseDto> leases = listLeases(null, null);
        ByteArrayOutputStream baos = new ByteArrayOutputStream();
        try (PrintWriter writer = new PrintWriter(baos, true, StandardCharsets.UTF_8)) {
            baos.write(new byte[]{(byte) 0xEF, (byte) 0xBB, (byte) 0xBF});
            writer.println("Contract Number,Lessee Company,Lease Type,Status,A-End,Z-End,Allocated Cores,Leased Span (Km),SLA (%),Monthly MRR (IDR),OTC (IDR),Start Date,End Date,Contact Email");
            for (WholesaleLeaseDto l : leases) {
                writer.println(String.join(",",
                        csvCell(l.getContractNumber()),
                        csvCell(l.getLesseeCompanyName()),
                        csvCell(l.getLeaseType()),
                        csvCell(l.getStatus()),
                        csvCell(l.getAEndLabel()),
                        csvCell(l.getZEndLabel()),
                        String.valueOf(l.getAllocatedCoreCount()),
                        String.format(Locale.ROOT, "%.2f", l.getLeasedSpanKm()),
                        l.getSlaAvailabilityPct() != null ? l.getSlaAvailabilityPct().toPlainString() : "99.90",
                        l.getMonthlyRecurringIdr() != null ? l.getMonthlyRecurringIdr().toPlainString() : "0",
                        l.getOtcIdr() != null ? l.getOtcIdr().toPlainString() : "0",
                        l.getStartDate() != null ? l.getStartDate().toString() : "",
                        l.getEndDate() != null ? l.getEndDate().toString() : "",
                        csvCell(l.getLesseeContactEmail())
                ));
            }
            writer.flush();
        } catch (Exception e) {
            throw new RuntimeException("Gagal menghasilkan ekspor CSV Billing MRR Wholesale", e);
        }
        return baos.toByteArray();
    }

    // -------------------------------------------------------------------------
    // Internal Helpers
    // -------------------------------------------------------------------------

    private List<FiberCore> ensureFiberCoresExist(FiberCable cable) {
        List<FiberCore> existing = fiberCoreRepository.findByCableIdOrderByCoreNumberAsc(cable.getId());
        int expected = cable.getFiberCount() != null && cable.getFiberCount() > 0 ? cable.getFiberCount() : 24;
        if (existing.size() >= expected) {
            return existing;
        }
        Set<Integer> present = existing.stream().map(FiberCore::getCoreNumber).collect(Collectors.toSet());
        List<FiberCore> created = new ArrayList<>();
        for (int num = 1; num <= expected; num++) {
            if (present.contains(num)) continue;
            FiberCore fc = new FiberCore();
            fc.setCable(cable);
            fc.setCoreNumber(num);
            fc.setStatus("AVAILABLE");
            fc.setColor(tia598Color(num));
            fc.setAttenuationDb(0.35);
            created.add(fc);
        }
        if (!created.isEmpty()) {
            fiberCoreRepository.saveAll(created);
            fiberCoreRepository.flush();
        }
        return fiberCoreRepository.findByCableIdOrderByCoreNumberAsc(cable.getId());
    }

    private WholesaleLeaseDto loadSingleLeaseDto(UUID orgId, WholesaleFiberLease lease) {
        List<WholesaleFiberLeaseCore> locks = leaseCoreRepository
                .findByOrganizationIdAndLeaseIdAndReleasedAtIsNullOrderByCoreNumberAsc(orgId, lease.getId());
        Set<UUID> cableIds = locks.stream().map(WholesaleFiberLeaseCore::getCableId).collect(Collectors.toSet());
        Map<UUID, FiberCable> cableMap = cableIds.isEmpty()
                ? Map.of()
                : cableRepository.findAllById(cableIds).stream()
                        .collect(Collectors.toMap(FiberCable::getId, Function.identity()));
        return mapLeaseToDto(lease, locks, cableMap);
    }

    private WholesaleLeaseDto mapLeaseToDto(
            WholesaleFiberLease lease,
            List<WholesaleFiberLeaseCore> locks,
            Map<UUID, FiberCable> cableMap
    ) {
        List<WholesaleCoreAllocationDto> allocDtos = locks.stream()
                .map(lock -> {
                    FiberCable c = cableMap.get(lock.getCableId());
                    int tubeIdx = ((lock.getCoreNumber() - 1) / 12) + 1;
                    return WholesaleCoreAllocationDto.builder()
                            .id(lock.getId())
                            .leaseId(lock.getLeaseId())
                            .cableId(lock.getCableId())
                            .cableCode(c != null ? c.getCode() : lock.getCableId().toString().substring(0, 8))
                            .cableLengthMeters(c != null && c.getLengthMeters() != null ? c.getLengthMeters() : 0.0)
                            .fiberCoreId(lock.getFiberCoreId())
                            .coreNumber(lock.getCoreNumber())
                            .tubeColor(tia598Color(tubeIdx))
                            .coreColor(tia598Color(lock.getCoreNumber()))
                            .coreStatus("LEASED")
                            .allocatedAt(lock.getAllocatedAt())
                            .allocatedBy(lock.getAllocatedBy())
                            .build();
                })
                .toList();

        double cableMeters = locks.stream()
                .map(WholesaleFiberLeaseCore::getCableId)
                .distinct()
                .map(cableMap::get)
                .filter(Objects::nonNull)
                .mapToDouble(c -> c.getLengthMeters() != null ? c.getLengthMeters() : 0.0)
                .sum();
        double totalMeters = cableMeters + ("SUB_DUCT".equalsIgnoreCase(lease.getLeaseType()) && lease.getDuctSpaceMeters() != null
                ? lease.getDuctSpaceMeters() : 0.0);
        double spanKm = BigDecimal.valueOf(totalMeters / 1000.0).setScale(2, RoundingMode.HALF_UP).doubleValue();

        return WholesaleLeaseDto.builder()
                .id(lease.getId())
                .projectId(lease.getProjectId())
                .contractNumber(lease.getContractNumber())
                .lesseeCompanyName(lease.getLesseeCompanyName())
                .lesseeContactName(lease.getLesseeContactName())
                .lesseeContactEmail(lease.getLesseeContactEmail())
                .lesseeContactPhone(lease.getLesseeContactPhone())
                .leaseType(lease.getLeaseType())
                .ductSpaceMeters(lease.getDuctSpaceMeters())
                .aEndLabel(lease.getAEndLabel())
                .zEndLabel(lease.getZEndLabel())
                .slaAvailabilityPct(lease.getSlaAvailabilityPct())
                .monthlyRecurringIdr(lease.getMonthlyRecurringIdr())
                .otcIdr(lease.getOtcIdr())
                .startDate(lease.getStartDate())
                .endDate(lease.getEndDate())
                .status(lease.getStatus())
                .notes(lease.getNotes())
                .allocatedCoreCount(allocDtos.size())
                .leasedSpanKm(spanKm)
                .allocatedCores(allocDtos)
                .createdAt(lease.getCreatedAt())
                .createdBy(lease.getCreatedBy())
                .updatedAt(lease.getUpdatedAt())
                .build();
    }

    public static String tia598Color(int index1Based) {
        int idx = Math.floorMod(Math.max(1, index1Based) - 1, TIA_598_COLORS.size());
        return TIA_598_COLORS.get(idx);
    }

    private void validateUpsertRequest(UpsertWholesaleLeaseRequest req) {
        if (req == null) {
            throw new IllegalArgumentException("Payload kontrak wholesale tidak boleh kosong.");
        }
        if (!StringUtils.hasText(req.getContractNumber())) {
            throw new IllegalArgumentException("Nomor kontrak wajib diisi.");
        }
        if (!StringUtils.hasText(req.getLesseeCompanyName())) {
            throw new IllegalArgumentException("Nama perusahaan mitra (Lessee) wajib diisi.");
        }
        if (req.getMonthlyRecurringIdr() != null && req.getMonthlyRecurringIdr().compareTo(BigDecimal.ZERO) < 0) {
            throw new IllegalArgumentException("Biaya bulanan (MRR) tidak boleh negatif.");
        }
        if (req.getEndDate() != null && req.getStartDate() != null && req.getEndDate().isBefore(req.getStartDate())) {
            throw new IllegalArgumentException("Tanggal akhir kontrak tidak boleh lebih awal dari tanggal mulai.");
        }
    }

    private String normalizeLeaseType(String raw) {
        if (!StringUtils.hasText(raw)) return "DARK_FIBER";
        String up = raw.trim().toUpperCase(Locale.ROOT);
        if (!VALID_LEASE_TYPES.contains(up)) {
            throw new IllegalArgumentException("Tipe sewa tidak valid: " + raw);
        }
        return up;
    }

    private String normalizeStatus(String raw, String fallback) {
        if (!StringUtils.hasText(raw)) return fallback;
        String up = raw.trim().toUpperCase(Locale.ROOT);
        if (!VALID_STATUSES.contains(up)) {
            throw new IllegalArgumentException("Status kontrak tidak valid: " + raw);
        }
        return up;
    }

    private UUID requireOrgId() {
        UUID orgId = OrganizationContext.getOrganizationId();
        if (orgId == null) {
            throw new AccessDeniedException("Organization context wajib tersedia untuk modul Wholesale Dark Fiber.");
        }
        return orgId;
    }

    private String trimOrNull(String v) {
        return StringUtils.hasText(v) ? v.trim() : null;
    }

    private String safeLower(String v) {
        return v != null ? v.toLowerCase(Locale.ROOT) : "";
    }

    private String safeUpper(String v) {
        return v != null ? v.toUpperCase(Locale.ROOT) : "";
    }

    private String csvCell(String value) {
        String s = value != null ? value.replace("\r", " ").replace("\n", " ") : "";
        if (!s.isEmpty()) {
            char c = s.charAt(0);
            if (c == '=' || c == '+' || c == '-' || c == '@' || c == '\t') {
                s = "'" + s;
            }
        }
        return "\"" + s.replace("\"", "\"\"") + "\"";
    }
}
