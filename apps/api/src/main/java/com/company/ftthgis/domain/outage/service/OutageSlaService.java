package com.company.ftthgis.domain.outage.service;

import com.company.ftthgis.config.logging.AuditRequired;
import com.company.ftthgis.config.security.SpatialSecurityEvaluator;
import com.company.ftthgis.config.tenant.OrganizationContext;
import com.company.ftthgis.domain.bss.entity.IspServicePlan;
import com.company.ftthgis.domain.bss.entity.SubscriberSubscription;
import com.company.ftthgis.domain.bss.repository.SubscriberSubscriptionRepository;
import com.company.ftthgis.domain.network.dto.OutageBlastResultDto;
import com.company.ftthgis.domain.network.entity.*;
import com.company.ftthgis.domain.network.repository.*;
import com.company.ftthgis.domain.network.service.WhatsAppOutageNotificationService;
import com.company.ftthgis.domain.outage.dto.*;
import com.company.ftthgis.domain.outage.entity.NetworkOutage;
import com.company.ftthgis.domain.outage.entity.PlannedMaintenance;
import com.company.ftthgis.domain.outage.repository.NetworkOutageRepository;
import com.company.ftthgis.domain.outage.repository.PlannedMaintenanceRepository;
import com.company.ftthgis.domain.task.entity.*;
import com.company.ftthgis.domain.task.repository.TaskRepository;
import com.company.ftthgis.domain.tenant.entity.Organization;
import com.company.ftthgis.domain.tenant.entity.Project;
import com.company.ftthgis.domain.tenant.repository.ProjectRepository;
import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.persistence.EntityNotFoundException;
import jakarta.persistence.criteria.Predicate;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Pageable;
import org.springframework.data.domain.Sort;
import org.springframework.data.jpa.domain.Specification;
import org.springframework.http.HttpStatus;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.util.StringUtils;
import org.springframework.web.server.ResponseStatusException;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.Duration;
import java.time.LocalDateTime;
import java.time.YearMonth;
import java.util.*;

@Service
@RequiredArgsConstructor
@Transactional
@Slf4j
public class OutageSlaService {

    private static final Set<String> VALID_ASSET_TYPES = Set.of("POP", "OLT", "PON_PORT", "ODC", "ODP");
    private static final Set<String> VALID_SEVERITIES = Set.of("CRITICAL", "MAJOR", "MINOR");
    private static final Set<String> VALID_OUTAGE_STATUSES = Set.of("INVESTIGATING", "IDENTIFIED", "MONITORING", "RESOLVED");
    private static final Set<String> VALID_MAINT_STATUSES = Set.of("SCHEDULED", "IN_PROGRESS", "COMPLETED", "CANCELLED");
    private static final ObjectMapper JSON_MAPPER = new ObjectMapper();

    private final NetworkOutageRepository outageRepository;
    private final PlannedMaintenanceRepository maintenanceRepository;
    private final ProjectRepository projectRepository;
    private final NetworkPopRepository popRepository;
    private final OLTRepository oltRepository;
    private final OltPonPortRepository ponPortRepository;
    private final ODCRepository odcRepository;
    private final ODPRepository odpRepository;
    private final CustomerRepository customerRepository;
    private final SubscriberSubscriptionRepository subscriptionRepository;
    private final TaskRepository taskRepository;
    private final WhatsAppOutageNotificationService whatsAppOutageNotificationService;

    @Autowired(required = false)
    private SpatialSecurityEvaluator spatialSecurityEvaluator;

    @Transactional(readOnly = true)
    public List<Map<String, Object>> listAssetCandidates(UUID projectId, String assetType) {
        UUID orgId = requireOrgId();
        Project project = resolveAndAuthorizeProject(orgId, projectId, "outage.view");
        String type = normalizeAssetType(assetType);

        List<Map<String, Object>> results = new ArrayList<>();
        switch (type) {
            case "POP" -> {
                for (NetworkPop pop : popRepository.findByOrganizationIdAndProjectIdOrderByCodeAsc(orgId, project.getId())) {
                    results.add(assetOption(pop.getId(), pop.getCode(), pop.getName(), "POP"));
                }
            }
            case "OLT" -> {
                for (OLT olt : oltRepository.findAll()) {
                    if (belongsToProject(olt.getOrganizationIdValue(), olt.getProject(), orgId, project.getId())) {
                        results.add(assetOption(olt.getId(), olt.getCode(), olt.getName(), "OLT"));
                    }
                }
            }
            case "PON_PORT" -> {
                for (OltPonPort port : ponPortRepository.findByOrganizationIdAndProjectIdOrderByPortIndexAsc(orgId, project.getId())) {
                    String oltCode = port.getOlt() != null ? port.getOlt().getCode() : "OLT";
                    results.add(assetOption(port.getId(), oltCode + " / PON " + port.getPortIndex(),
                            port.getDescription() != null ? port.getDescription() : ("PON " + port.getPortIndex()), "PON_PORT"));
                }
            }
            case "ODC" -> {
                for (ODC odc : odcRepository.findAll()) {
                    if (belongsToProject(odc.getOrganizationIdValue(), odc.getProject(), orgId, project.getId())) {
                        results.add(assetOption(odc.getId(), odc.getCode(), odc.getName(), "ODC"));
                    }
                }
            }
            case "ODP" -> {
                for (ODP odp : odpRepository.findAll()) {
                    if (belongsToProject(odp.getOrganizationIdValue(), odp.getProject(), orgId, project.getId())) {
                        results.add(assetOption(odp.getId(), odp.getCode(), odp.getCode(), "ODP"));
                    }
                }
            }
            default -> throw new IllegalArgumentException("Unsupported asset type: " + assetType);
        }
        return results;
    }

    @Transactional(readOnly = true)
    public OutageImpactSimulationDto simulateImpact(UUID projectId, String rootAssetType, UUID rootAssetId) {
        UUID orgId = requireOrgId();
        Project project = resolveAndAuthorizeProject(orgId, projectId, "outage.view");
        return computeGraphImpact(orgId, project, rootAssetType, rootAssetId);
    }

    @Transactional(readOnly = true)
    public Page<NetworkOutageDto> listOutages(UUID projectId, String status, Pageable pageable) {
        UUID orgId = requireOrgId();
        if (projectId != null) {
            resolveAndAuthorizeProject(orgId, projectId, "outage.view");
        }
        String filterStatus = StringUtils.hasText(status) && !"ALL".equalsIgnoreCase(status)
                ? status.trim().toUpperCase(Locale.ROOT)
                : null;
        Specification<NetworkOutage> spec = (root, query, cb) -> {
            List<Predicate> predicates = new ArrayList<>();
            predicates.add(cb.equal(root.get("organization").get("id"), orgId));
            if (projectId != null) {
                predicates.add(cb.equal(root.get("project").get("id"), projectId));
            }
            if (filterStatus != null) {
                predicates.add(cb.equal(cb.upper(root.get("status")), filterStatus));
            }
            return cb.and(predicates.toArray(new Predicate[0]));
        };
        Pageable effectivePage = withDefaultSort(pageable, Sort.by(Sort.Direction.DESC, "startedAt"));
        return outageRepository.findAll(spec, effectivePage).map(this::toOutageDto);
    }

    @AuditRequired(action = "NETWORK_OUTAGE_CREATED", resourceType = "NETWORK_OUTAGE", logGroup = "NETWORK", scope = "PROJECT", category = "INFRASTRUCTURE")
    public NetworkOutageDto createOutage(
            UUID projectId,
            String rootAssetType,
            UUID rootAssetId,
            String title,
            String description,
            String severity,
            boolean autoCreateTicket) {
        UUID orgId = requireOrgId();
        Project project = resolveAndAuthorizeProject(orgId, projectId, "outage.manage");
        if (!StringUtils.hasText(title)) {
            throw new IllegalArgumentException("Outage title is required.");
        }

        OutageImpactSimulationDto impact = computeGraphImpact(orgId, project, rootAssetType, rootAssetId);
        String sev = StringUtils.hasText(severity) ? severity.trim().toUpperCase(Locale.ROOT) : "MAJOR";
        if (!VALID_SEVERITIES.contains(sev)) {
            throw new IllegalArgumentException("Invalid severity: " + severity);
        }

        List<UUID> impactedCustomerIds = impact.getAffectedSubscribers().stream()
                .map(OutageImpactSimulationDto.ImpactedSubscriberRow::getCustomerId)
                .distinct()
                .toList();

        NetworkOutage outage = NetworkOutage.builder()
                .organization(project.getOrganization())
                .project(project)
                .rootAssetType(impact.getRootAssetType())
                .rootAssetId(impact.getRootAssetId())
                .rootAssetCode(impact.getRootAssetCode())
                .rootAssetName(impact.getRootAssetName())
                .title(title.trim())
                .description(description)
                .severity(sev)
                .status("INVESTIGATING")
                .affectedCustomersCount(impact.getAffectedCustomersCount())
                .affectedCorporateCount(impact.getAffectedCorporateCount())
                .affectedCustomerIdsJson(writeUuidListJson(impactedCustomerIds))
                .waBroadcastStatus("NOT_SENT")
                .waBroadcastCount(0)
                .startedAt(LocalDateTime.now())
                .durationMinutes(0)
                .build();

        NetworkOutage saved = outageRepository.save(outage);
        if (autoCreateTicket) {
            Task ticket = buildMassIncidentTask(saved);
            Task savedTask = taskRepository.save(ticket);
            saved.setLinkedTaskId(savedTask.getId());
            saved = outageRepository.save(saved);
        }
        if (fieldPushNotificationService != null) {
            fieldPushNotificationService.triggerCriticalOutage(saved);
        }
        return toOutageDto(saved);
    }

    @org.springframework.beans.factory.annotation.Autowired(required = false)
    private com.company.ftthgis.domain.ai.service.AiKnowledgeEventPublisher aiKnowledgeEventPublisher;

    @org.springframework.beans.factory.annotation.Autowired(required = false)
    private com.company.ftthgis.domain.field.service.FieldPushNotificationService fieldPushNotificationService;

    @AuditRequired(action = "NETWORK_OUTAGE_UPDATED", resourceType = "NETWORK_OUTAGE", logGroup = "NETWORK", scope = "PROJECT", category = "INFRASTRUCTURE")
    public NetworkOutageDto updateOutageStatus(UUID outageId, String status, String rootCauseSummary) {
        UUID orgId = requireOrgId();
        NetworkOutage outage = outageRepository.findByIdAndOrganizationId(outageId, orgId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Outage incident not found."));
        resolveAndAuthorizeProject(orgId, outage.getProject().getId(), "outage.manage");

        String nextStatus = StringUtils.hasText(status) ? status.trim().toUpperCase(Locale.ROOT) : outage.getStatus();
        if (!VALID_OUTAGE_STATUSES.contains(nextStatus)) {
            throw new IllegalArgumentException("Invalid outage status: " + status);
        }
        outage.setStatus(nextStatus);
        if (StringUtils.hasText(rootCauseSummary)) {
            outage.setRootCauseSummary(rootCauseSummary.trim());
        }
        if ("RESOLVED".equals(nextStatus)) {
            LocalDateTime now = LocalDateTime.now();
            outage.setResolvedAt(now);
            long mins = Math.max(1L, Duration.between(outage.getStartedAt(), now).toMinutes());
            outage.setDurationMinutes((int) Math.min(Integer.MAX_VALUE, mins));
        } else {
            outage.setResolvedAt(null);
        }
        NetworkOutage saved = outageRepository.save(outage);
        if ("RESOLVED".equals(nextStatus) && aiKnowledgeEventPublisher != null) {
            aiKnowledgeEventPublisher.publishIncidentResolved(
                    orgId,
                    saved.getProject() != null ? saved.getProject().getId() : null,
                    "outage:" + saved.getId()
            );
        }
        return toOutageDto(saved);
    }

    @AuditRequired(action = "MASS_INCIDENT_TICKET_CREATED", resourceType = "NETWORK_OUTAGE", logGroup = "NETWORK", scope = "PROJECT", category = "INFRASTRUCTURE")
    public NetworkOutageDto createMassTicketForOutage(UUID outageId) {
        UUID orgId = requireOrgId();
        NetworkOutage outage = outageRepository.findByIdAndOrganizationId(outageId, orgId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Outage incident not found."));
        resolveAndAuthorizeProject(orgId, outage.getProject().getId(), "outage.manage");

        if (outage.getLinkedTaskId() != null) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "Mass incident ticket is already linked to this outage.");
        }
        Task savedTask = taskRepository.save(buildMassIncidentTask(outage));
        outage.setLinkedTaskId(savedTask.getId());
        return toOutageDto(outageRepository.save(outage));
    }

    @AuditRequired(action = "OUTAGE_WHATSAPP_BROADCAST", resourceType = "NETWORK_OUTAGE", logGroup = "NETWORK", scope = "PROJECT", category = "INFRASTRUCTURE")
    public Map<String, Object> broadcastOutageWhatsApp(UUID outageId) {
        UUID orgId = requireOrgId();
        NetworkOutage outage = outageRepository.findByIdAndOrganizationId(outageId, orgId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Outage incident not found."));
        resolveAndAuthorizeProject(orgId, outage.getProject().getId(), "outage.broadcast");

        List<UUID> customerIds = readUuidListJson(outage.getAffectedCustomerIdsJson());
        List<Customer> customers = customerIds.isEmpty()
                ? Collections.emptyList()
                : customerRepository.findAllById(customerIds).stream()
                        .filter(c -> orgId.equals(c.getOrganizationIdValue()))
                        .toList();

        Organization org = outage.getOrganization();
        OutageBlastResultDto result = whatsAppOutageNotificationService.triggerOutageBlast(
                org,
                outage.getRootAssetCode(),
                outage.getRootAssetType(),
                customers,
                outage.getTitle()
        );

        String mappedStatus = switch (result.getStatus() != null ? result.getStatus().toUpperCase(Locale.ROOT) : "FAILED") {
            case "QUEUED" -> "QUEUED";
            case "SKIPPED_UNCONFIGURED" -> "SKIPPED_UNCONFIGURED";
            case "SKIPPED" -> "NO_ACTIVE_ENTITLEMENT".equals(result.getReason()) ? "NO_ENTITLEMENT" : "SKIPPED_UNCONFIGURED";
            default -> "FAILED";
        };

        outage.setWaBroadcastStatus(mappedStatus);
        outage.setWaBroadcastCount(result.getQueuedCount());
        outage.setWaBroadcastAt(LocalDateTime.now());
        outageRepository.save(outage);

        Map<String, Object> resp = new LinkedHashMap<>();
        resp.put("outage", toOutageDto(outage));
        resp.put("blastResult", result);
        return resp;
    }

    @Transactional(readOnly = true)
    public CorporateSlaSummaryDto getCorporateSlaSummary(UUID projectId, String billingPeriod) {
        UUID orgId = requireOrgId();
        Project project = resolveAndAuthorizeProject(orgId, projectId, "outage.view");

        YearMonth ym = parseBillingPeriod(billingPeriod);
        LocalDateTime periodStart = ym.atDay(1).atStartOfDay();
        LocalDateTime periodEnd = ym.plusMonths(1).atDay(1).atStartOfDay();
        long totalPeriodMinutes = Duration.between(periodStart, periodEnd).toMinutes();
        LocalDateTime effectiveNow = LocalDateTime.now().isBefore(periodEnd) ? LocalDateTime.now() : periodEnd;

        List<SubscriberSubscription> subs = subscriptionRepository.findAllWithPlanByScope(orgId, project.getId()).stream()
                .filter(s -> !"TERMINATED".equalsIgnoreCase(s.getStatus()))
                .toList();

        List<NetworkOutage> outages = outageRepository.findOverlappingWindow(orgId, project.getId(), periodStart, periodEnd);

        // Pre-parse impacted customer sets per outage
        Map<UUID, Set<UUID>> outageCustomerSets = new HashMap<>();
        Map<UUID, Long> outageMinutesInWindow = new HashMap<>();
        for (NetworkOutage o : outages) {
            outageCustomerSets.put(o.getId(), new HashSet<>(readUuidListJson(o.getAffectedCustomerIdsJson())));
            LocalDateTime effStart = o.getStartedAt().isBefore(periodStart) ? periodStart : o.getStartedAt();
            LocalDateTime rawEnd = o.getResolvedAt() != null ? o.getResolvedAt() : effectiveNow;
            LocalDateTime effEnd = rawEnd.isAfter(periodEnd) ? periodEnd : rawEnd;
            long mins = effEnd.isAfter(effStart) ? Math.max(1L, Duration.between(effStart, effEnd).toMinutes()) : 0L;
            outageMinutesInWindow.put(o.getId(), mins);
        }

        List<CorporateSlaSummaryDto.SubscriberSlaItem> items = new ArrayList<>();
        int corporateCount = 0;
        int meetingCount = 0;
        int breachedCount = 0;
        BigDecimal uptimeSum = BigDecimal.ZERO;

        for (SubscriberSubscription sub : subs) {
            Customer cust = sub.getCustomer();
            IspServicePlan plan = sub.getPlan();
            if (cust == null || plan == null) continue;

            boolean isCorp = "BUSINESS".equalsIgnoreCase(plan.getPlanType()) || "DEDICATED".equalsIgnoreCase(plan.getPlanType());
            if (isCorp) corporateCount++;

            long downtimeMins = 0L;
            int incidentCount = 0;
            for (NetworkOutage o : outages) {
                Set<UUID> impacted = outageCustomerSets.getOrDefault(o.getId(), Collections.emptySet());
                if (impacted.contains(cust.getId())) {
                    downtimeMins += outageMinutesInWindow.getOrDefault(o.getId(), 0L);
                    incidentCount++;
                }
            }
            long clampedDown = Math.min(downtimeMins, totalPeriodMinutes);
            double uptimePct = totalPeriodMinutes > 0
                    ? ((double) (totalPeriodMinutes - clampedDown) / (double) totalPeriodMinutes) * 100.0
                    : 100.0;
            BigDecimal achieved = BigDecimal.valueOf(uptimePct).setScale(3, RoundingMode.HALF_UP);
            BigDecimal target = plan.getSlaTargetPercent() != null ? plan.getSlaTargetPercent() : new BigDecimal("99.00");
            boolean meeting = achieved.compareTo(target) >= 0;
            if (meeting) meetingCount++;
            else breachedCount++;
            uptimeSum = uptimeSum.add(achieved);

            items.add(CorporateSlaSummaryDto.SubscriberSlaItem.builder()
                    .subscriptionId(sub.getId())
                    .customerId(cust.getId())
                    .customerCode(cust.getCode())
                    .customerName(cust.getName())
                    .contractNumber(sub.getContractNumber())
                    .planName(plan.getName())
                    .planType(plan.getPlanType())
                    .corporate(isCorp)
                    .slaTargetPercent(target)
                    .downtimeMinutes(clampedDown)
                    .outageCount(incidentCount)
                    .achievedUptimePercent(achieved)
                    .complianceStatus(meeting ? "MEETING_SLA" : "BREACHED")
                    .build());
        }

        // Prioritize corporate/dedicated & breached contracts at the top
        items.sort(Comparator
                .comparing((CorporateSlaSummaryDto.SubscriberSlaItem i) -> !"BREACHED".equals(i.getComplianceStatus()))
                .thenComparing(i -> !i.isCorporate())
                .thenComparing(CorporateSlaSummaryDto.SubscriberSlaItem::getAchievedUptimePercent));

        BigDecimal avgUptime = items.isEmpty()
                ? new BigDecimal("100.000")
                : uptimeSum.divide(BigDecimal.valueOf(items.size()), 3, RoundingMode.HALF_UP);

        return CorporateSlaSummaryDto.builder()
                .projectId(project.getId())
                .billingPeriod(ym.toString())
                .totalMinutesInPeriod(totalPeriodMinutes)
                .totalMonitoredSubscribers(items.size())
                .corporateSubscribersCount(corporateCount)
                .meetingSlaCount(meetingCount)
                .breachedSlaCount(breachedCount)
                .averageUptimePercent(avgUptime)
                .totalOutageIncidentsInPeriod(outages.size())
                .items(items)
                .build();
    }

    // ── Planned Maintenance CRUD ──────────────────────────────────────────────

    @Transactional(readOnly = true)
    public Page<PlannedMaintenanceDto> listMaintenances(UUID projectId, Pageable pageable) {
        UUID orgId = requireOrgId();
        if (projectId != null) {
            resolveAndAuthorizeProject(orgId, projectId, "outage.view");
        }
        Specification<PlannedMaintenance> spec = (root, query, cb) -> {
            List<Predicate> predicates = new ArrayList<>();
            predicates.add(cb.equal(root.get("organization").get("id"), orgId));
            if (projectId != null) {
                predicates.add(cb.equal(root.get("project").get("id"), projectId));
            }
            return cb.and(predicates.toArray(new Predicate[0]));
        };
        Pageable effectivePage = withDefaultSort(pageable, Sort.by(Sort.Direction.DESC, "scheduledStart"));
        return maintenanceRepository.findAll(spec, effectivePage).map(this::toMaintenanceDto);
    }

    @AuditRequired(action = "PLANNED_MAINTENANCE_CREATED", resourceType = "PLANNED_MAINTENANCE", logGroup = "NETWORK", scope = "PROJECT", category = "INFRASTRUCTURE")
    public PlannedMaintenanceDto createMaintenance(PlannedMaintenanceDto dto) {
        UUID orgId = requireOrgId();
        Project project = resolveAndAuthorizeProject(orgId, dto.getProjectId(), "outage.manage");
        if (!StringUtils.hasText(dto.getTitle()) || dto.getScheduledStart() == null || dto.getScheduledEnd() == null) {
            throw new IllegalArgumentException("Title, scheduledStart, and scheduledEnd are required.");
        }
        if (!dto.getScheduledEnd().isAfter(dto.getScheduledStart())) {
            throw new IllegalArgumentException("Scheduled end time must be after start time.");
        }
        String assetType = normalizeAssetType(dto.getTargetAssetType());
        int estimatedAffected = 0;
        String resolvedCode = StringUtils.hasText(dto.getTargetAssetCode()) ? dto.getTargetAssetCode().trim() : assetType;
        if (dto.getTargetAssetId() != null) {
            OutageImpactSimulationDto sim = computeGraphImpact(orgId, project, assetType, dto.getTargetAssetId());
            estimatedAffected = sim.getAffectedCustomersCount();
            resolvedCode = sim.getRootAssetCode();
        }

        PlannedMaintenance entity = PlannedMaintenance.builder()
                .organization(project.getOrganization())
                .project(project)
                .targetAssetType(assetType)
                .targetAssetId(dto.getTargetAssetId())
                .targetAssetCode(resolvedCode)
                .title(dto.getTitle().trim())
                .description(dto.getDescription())
                .scheduledStart(dto.getScheduledStart())
                .scheduledEnd(dto.getScheduledEnd())
                .status("SCHEDULED")
                .notifySubscribers(dto.getNotifySubscribers() != null ? dto.getNotifySubscribers() : Boolean.TRUE)
                .estimatedAffectedCount(estimatedAffected)
                .build();
        return toMaintenanceDto(maintenanceRepository.save(entity));
    }

    @AuditRequired(action = "PLANNED_MAINTENANCE_UPDATED", resourceType = "PLANNED_MAINTENANCE", logGroup = "NETWORK", scope = "PROJECT", category = "INFRASTRUCTURE")
    public PlannedMaintenanceDto updateMaintenanceStatus(UUID id, String status) {
        UUID orgId = requireOrgId();
        PlannedMaintenance entity = maintenanceRepository.findByIdAndOrganizationId(id, orgId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Planned maintenance not found."));
        resolveAndAuthorizeProject(orgId, entity.getProject().getId(), "outage.manage");
        String nextStatus = StringUtils.hasText(status) ? status.trim().toUpperCase(Locale.ROOT) : entity.getStatus();
        if (!VALID_MAINT_STATUSES.contains(nextStatus)) {
            throw new IllegalArgumentException("Invalid maintenance status: " + status);
        }
        entity.setStatus(nextStatus);
        return toMaintenanceDto(maintenanceRepository.save(entity));
    }

    @AuditRequired(action = "PLANNED_MAINTENANCE_DELETED", resourceType = "PLANNED_MAINTENANCE", logGroup = "NETWORK", scope = "PROJECT", category = "INFRASTRUCTURE")
    public void deleteMaintenance(UUID id) {
        UUID orgId = requireOrgId();
        PlannedMaintenance entity = maintenanceRepository.findByIdAndOrganizationId(id, orgId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Planned maintenance not found."));
        resolveAndAuthorizeProject(orgId, entity.getProject().getId(), "outage.manage");
        maintenanceRepository.delete(entity);
    }

    // ── Core Graph Traversal (POP -> OLT -> PON Port -> ODC -> ODP -> Customers) ──

    private OutageImpactSimulationDto computeGraphImpact(UUID orgId, Project project, String rawAssetType, UUID rootAssetId) {
        if (rootAssetId == null) {
            throw new IllegalArgumentException("Root asset ID is required.");
        }
        String assetType = normalizeAssetType(rawAssetType);

        String rootCode;
        String rootName;
        Set<UUID> oltIds = new LinkedHashSet<>();
        Set<ODC> impactedOdcs = new LinkedHashSet<>();
        Set<ODP> impactedOdps = new LinkedHashSet<>();

        switch (assetType) {
            case "POP" -> {
                NetworkPop pop = popRepository.findById(rootAssetId)
                        .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "POP not found."));
                if (!orgId.equals(pop.getOrganizationIdValue()) || pop.getProject() == null || !project.getId().equals(pop.getProject().getId())) {
                    throw new AccessDeniedException("Cross-tenant or cross-project POP access denied.");
                }
                rootCode = pop.getCode();
                rootName = pop.getName();
                for (OLT olt : oltRepository.findByPopId(pop.getId())) {
                    if (belongsToProject(olt.getOrganizationIdValue(), olt.getProject(), orgId, project.getId())) {
                        oltIds.add(olt.getId());
                        impactedOdcs.addAll(odcRepository.findByOlt(olt));
                    }
                }
            }
            case "OLT" -> {
                OLT olt = oltRepository.findById(rootAssetId)
                        .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "OLT not found."));
                if (!belongsToProject(olt.getOrganizationIdValue(), olt.getProject(), orgId, project.getId())) {
                    throw new AccessDeniedException("Cross-tenant or cross-project OLT access denied.");
                }
                rootCode = olt.getCode();
                rootName = olt.getName();
                oltIds.add(olt.getId());
                impactedOdcs.addAll(odcRepository.findByOlt(olt));
            }
            case "PON_PORT" -> {
                OltPonPort port = ponPortRepository.findById(rootAssetId)
                        .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "OLT PON Port not found."));
                if (!orgId.equals(port.getOrganizationIdValue()) || port.getProject() == null || !project.getId().equals(port.getProject().getId())) {
                    throw new AccessDeniedException("Cross-tenant or cross-project PON Port access denied.");
                }
                String oltCode = port.getOlt() != null ? port.getOlt().getCode() : "OLT";
                rootCode = oltCode + " / PON " + port.getPortIndex();
                rootName = port.getDescription() != null ? port.getDescription() : rootCode;
                if (port.getOlt() != null) oltIds.add(port.getOlt().getId());
                impactedOdcs.addAll(odcRepository.findByPonPortId(port.getId()));
            }
            case "ODC" -> {
                ODC odc = odcRepository.findById(rootAssetId)
                        .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "ODC not found."));
                if (!belongsToProject(odc.getOrganizationIdValue(), odc.getProject(), orgId, project.getId())) {
                    throw new AccessDeniedException("Cross-tenant or cross-project ODC access denied.");
                }
                rootCode = odc.getCode();
                rootName = odc.getName();
                impactedOdcs.add(odc);
            }
            case "ODP" -> {
                ODP odp = odpRepository.findById(rootAssetId)
                        .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "ODP not found."));
                if (!belongsToProject(odp.getOrganizationIdValue(), odp.getProject(), orgId, project.getId())) {
                    throw new AccessDeniedException("Cross-tenant or cross-project ODP access denied.");
                }
                rootCode = odp.getCode();
                rootName = odp.getCode();
                impactedOdps.add(odp);
            }
            default -> throw new IllegalArgumentException("Unsupported root asset type: " + rawAssetType);
        }

        // Expand ODCs -> ODPs scoped strictly to (orgId, projectId)
        for (ODC odc : impactedOdcs) {
            if (belongsToProject(odc.getOrganizationIdValue(), odc.getProject(), orgId, project.getId())) {
                for (ODP odp : odpRepository.findByOdc(odc)) {
                    if (belongsToProject(odp.getOrganizationIdValue(), odp.getProject(), orgId, project.getId())) {
                        impactedOdps.add(odp);
                    }
                }
            }
        }

        // Expand ODPs -> Customers scoped strictly to (orgId, projectId)
        Map<UUID, Customer> affectedCustomerMap = new LinkedHashMap<>();
        for (ODP odp : impactedOdps) {
            for (Customer c : customerRepository.findByOdp(odp)) {
                if (belongsToProject(c.getOrganizationIdValue(), c.getProject(), orgId, project.getId())) {
                    affectedCustomerMap.putIfAbsent(c.getId(), c);
                }
            }
        }

        // Map active/non-terminated subscriptions for corporate classification & contract info
        Map<UUID, SubscriberSubscription> subByCustomer = new HashMap<>();
        for (SubscriberSubscription sub : subscriptionRepository.findAllWithPlanByScope(orgId, project.getId())) {
            if (!"TERMINATED".equalsIgnoreCase(sub.getStatus()) && sub.getCustomer() != null) {
                subByCustomer.putIfAbsent(sub.getCustomer().getId(), sub);
            }
        }

        List<OutageImpactSimulationDto.ImpactedSubscriberRow> rows = new ArrayList<>();
        int corpCount = 0;
        int phoneCount = 0;
        for (Customer c : affectedCustomerMap.values()) {
            SubscriberSubscription sub = subByCustomer.get(c.getId());
            IspServicePlan plan = sub != null ? sub.getPlan() : null;
            boolean isCorp = plan != null && ("BUSINESS".equalsIgnoreCase(plan.getPlanType()) || "DEDICATED".equalsIgnoreCase(plan.getPlanType()));
            if (isCorp) corpCount++;
            if (StringUtils.hasText(c.getPhone())) phoneCount++;

            rows.add(OutageImpactSimulationDto.ImpactedSubscriberRow.builder()
                    .customerId(c.getId())
                    .customerCode(c.getCode())
                    .customerName(c.getName())
                    .phone(c.getPhone())
                    .odpCode(c.getOdp() != null ? c.getOdp().getCode() : null)
                    .contractNumber(sub != null ? sub.getContractNumber() : null)
                    .planName(plan != null ? plan.getName() : null)
                    .planType(plan != null ? plan.getPlanType() : null)
                    .corporate(isCorp)
                    .subscriptionStatus(sub != null ? sub.getStatus() : "UNSUBSCRIBED")
                    .build());
        }

        return OutageImpactSimulationDto.builder()
                .projectId(project.getId())
                .rootAssetType(assetType)
                .rootAssetId(rootAssetId)
                .rootAssetCode(rootCode)
                .rootAssetName(rootName)
                .impactedOltCount(oltIds.size())
                .impactedOdcCount(impactedOdcs.size())
                .impactedOdpCount(impactedOdps.size())
                .affectedCustomersCount(rows.size())
                .affectedCorporateCount(corpCount)
                .recipientsWithPhoneCount(phoneCount)
                .affectedSubscribers(rows)
                .build();
    }

    private Task buildMassIncidentTask(NetworkOutage outage) {
        TaskPriority prio = "CRITICAL".equalsIgnoreCase(outage.getSeverity())
                ? TaskPriority.URGENT
                : ("MAJOR".equalsIgnoreCase(outage.getSeverity()) ? TaskPriority.HIGH : TaskPriority.NORMAL);

        String desc = String.format(
                "Mass Outage Incident on %s [%s]%nImpacted Subscribers: %d (Corporate: %d)%n%n%s",
                outage.getRootAssetType(),
                outage.getRootAssetCode(),
                outage.getAffectedCustomersCount(),
                outage.getAffectedCorporateCount(),
                outage.getDescription() != null ? outage.getDescription() : ""
        );
        return Task.builder()
                .organization(outage.getOrganization())
                .projectId(outage.getProject() != null ? outage.getProject().getId() : null)
                .ticketSource("OUTAGE")
                .type(TaskType.TICKET)
                .status(TaskStatus.TODO)
                .priority(prio)
                .scope(TaskScope.TENANT_INTERNAL)
                .title("[OUTAGE " + outage.getRootAssetCode() + "] " + outage.getTitle())
                .description(desc.trim())
                .reporterId(resolveActorName())
                .referenceType(outage.getRootAssetType())
                .referenceId(outage.getRootAssetId().toString())
                .build();
    }

    private Project resolveAndAuthorizeProject(UUID orgId, UUID projectId, String permission) {
        if (projectId == null) {
            throw new IllegalArgumentException("Project ID is required.");
        }
        Project project = projectRepository.findById(projectId)
                .orElseThrow(() -> new EntityNotFoundException("Project not found: " + projectId));
        UUID projOrgId = project.getOrganization() != null ? project.getOrganization().getId() : null;
        if (!orgId.equals(projOrgId)) {
            throw new AccessDeniedException("Cross-tenant project access denied.");
        }
        if (spatialSecurityEvaluator != null && !spatialSecurityEvaluator.hasProjectPermission(projectId, permission)) {
            throw new AccessDeniedException("Missing project permission '" + permission + "'.");
        }
        return project;
    }

    private boolean belongsToProject(UUID entityOrgId, Project entityProject, UUID orgId, UUID projectId) {
        if (entityProject == null || !projectId.equals(entityProject.getId())) return false;
        UUID resolvedOrg = entityOrgId != null ? entityOrgId
                : (entityProject.getOrganization() != null ? entityProject.getOrganization().getId() : null);
        return orgId.equals(resolvedOrg);
    }

    private Map<String, Object> assetOption(UUID id, String code, String name, String type) {
        Map<String, Object> map = new LinkedHashMap<>();
        map.put("id", id);
        map.put("code", code);
        map.put("name", name != null ? name : code);
        map.put("assetType", type);
        return map;
    }

    private String normalizeAssetType(String raw) {
        String type = StringUtils.hasText(raw) ? raw.trim().toUpperCase(Locale.ROOT) : "";
        if (!VALID_ASSET_TYPES.contains(type)) {
            throw new IllegalArgumentException("Asset type must be one of: POP, OLT, PON_PORT, ODC, ODP.");
        }
        return type;
    }

    private YearMonth parseBillingPeriod(String period) {
        if (!StringUtils.hasText(period)) {
            return YearMonth.now();
        }
        try {
            return YearMonth.parse(period.trim());
        } catch (Exception ex) {
            throw new IllegalArgumentException("Billing period must follow YYYY-MM format.");
        }
    }

    private String writeUuidListJson(List<UUID> ids) {
        try {
            return JSON_MAPPER.writeValueAsString(ids);
        } catch (Exception ex) {
            return "[]";
        }
    }

    private List<UUID> readUuidListJson(String json) {
        if (!StringUtils.hasText(json)) return Collections.emptyList();
        try {
            return JSON_MAPPER.readValue(json, new TypeReference<>() {});
        } catch (Exception ex) {
            return Collections.emptyList();
        }
    }

    private NetworkOutageDto toOutageDto(NetworkOutage o) {
        int liveDuration = o.getDurationMinutes() != null ? o.getDurationMinutes() : 0;
        if (o.getResolvedAt() == null && o.getStartedAt() != null) {
            liveDuration = (int) Math.max(0L, Duration.between(o.getStartedAt(), LocalDateTime.now()).toMinutes());
        }
        return NetworkOutageDto.builder()
                .id(o.getId())
                .projectId(o.getProject() != null ? o.getProject().getId() : null)
                .projectName(o.getProject() != null ? o.getProject().getName() : null)
                .rootAssetType(o.getRootAssetType())
                .rootAssetId(o.getRootAssetId())
                .rootAssetCode(o.getRootAssetCode())
                .rootAssetName(o.getRootAssetName())
                .title(o.getTitle())
                .description(o.getDescription())
                .severity(o.getSeverity())
                .status(o.getStatus())
                .affectedCustomersCount(o.getAffectedCustomersCount())
                .affectedCorporateCount(o.getAffectedCorporateCount())
                .affectedCustomerIds(readUuidListJson(o.getAffectedCustomerIdsJson()))
                .waBroadcastStatus(o.getWaBroadcastStatus())
                .waBroadcastCount(o.getWaBroadcastCount())
                .waBroadcastAt(o.getWaBroadcastAt())
                .linkedTaskId(o.getLinkedTaskId())
                .startedAt(o.getStartedAt())
                .resolvedAt(o.getResolvedAt())
                .durationMinutes(liveDuration)
                .rootCauseSummary(o.getRootCauseSummary())
                .createdAt(o.getCreatedAt())
                .createdBy(o.getCreatedBy())
                .build();
    }

    private PlannedMaintenanceDto toMaintenanceDto(PlannedMaintenance m) {
        return PlannedMaintenanceDto.builder()
                .id(m.getId())
                .projectId(m.getProject() != null ? m.getProject().getId() : null)
                .projectName(m.getProject() != null ? m.getProject().getName() : null)
                .targetAssetType(m.getTargetAssetType())
                .targetAssetId(m.getTargetAssetId())
                .targetAssetCode(m.getTargetAssetCode())
                .title(m.getTitle())
                .description(m.getDescription())
                .scheduledStart(m.getScheduledStart())
                .scheduledEnd(m.getScheduledEnd())
                .status(m.getStatus())
                .notifySubscribers(m.getNotifySubscribers())
                .estimatedAffectedCount(m.getEstimatedAffectedCount())
                .waNotifiedAt(m.getWaNotifiedAt())
                .createdAt(m.getCreatedAt())
                .createdBy(m.getCreatedBy())
                .build();
    }

    private String resolveActorName() {
        Authentication auth = SecurityContextHolder.getContext().getAuthentication();
        if (auth == null) return "system";
        if (auth.getPrincipal() instanceof Jwt jwt) {
            String email = jwt.getClaimAsString("email");
            if (StringUtils.hasText(email)) return email.trim();
            String username = jwt.getClaimAsString("preferred_username");
            if (StringUtils.hasText(username)) return username.trim();
        }
        return StringUtils.hasText(auth.getName()) ? auth.getName() : "system";
    }

    private Pageable withDefaultSort(Pageable pageable, Sort defaultSort) {
        if (pageable == null || pageable.isUnpaged()) {
            return PageRequest.of(0, 50, defaultSort);
        }
        if (pageable.getSort().isUnsorted()) {
            return PageRequest.of(pageable.getPageNumber(), pageable.getPageSize(), defaultSort);
        }
        return pageable;
    }

    private UUID requireOrgId() {
        UUID orgId = OrganizationContext.getOrganizationId();
        if (orgId == null) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Organization context is required.");
        }
        return orgId;
    }
}
