package com.company.ftthgis.domain.network.service;

import com.company.ftthgis.config.logging.AuditRequired;
import com.company.ftthgis.config.security.SpatialSecurityEvaluator;
import com.company.ftthgis.config.tenant.OrganizationContext;
import com.company.ftthgis.domain.network.dto.FeasibilityCheckRequest;
import com.company.ftthgis.domain.network.dto.FeasibilityCheckResponse;
import com.company.ftthgis.domain.network.dto.HomepassDto;
import com.company.ftthgis.domain.network.entity.Homepass;
import com.company.ftthgis.domain.network.repository.CustomerRepository;
import com.company.ftthgis.domain.network.repository.HomepassRepository;
import com.company.ftthgis.domain.task.dto.CreateTaskRequest;
import com.company.ftthgis.domain.task.entity.Task;
import com.company.ftthgis.domain.task.entity.TaskPriority;
import com.company.ftthgis.domain.task.entity.TaskScope;
import com.company.ftthgis.domain.task.entity.TaskType;
import com.company.ftthgis.domain.task.service.TaskService;
import com.company.ftthgis.domain.tenant.entity.Organization;
import com.company.ftthgis.domain.tenant.entity.Project;
import com.company.ftthgis.domain.tenant.repository.OrganizationRepository;
import com.company.ftthgis.domain.tenant.repository.ProjectRepository;
import com.company.ftthgis.service.ProjectQuotaService;
import com.company.ftthgis.service.TenantPackageSubscriptionService;
import jakarta.persistence.EntityManager;
import jakarta.persistence.EntityNotFoundException;
import jakarta.persistence.PersistenceContext;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.locationtech.jts.geom.Coordinate;
import org.locationtech.jts.geom.GeometryFactory;
import org.locationtech.jts.geom.Point;
import org.locationtech.jts.geom.PrecisionModel;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.domain.Specification;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.util.StringUtils;

import java.util.*;

@Service
@RequiredArgsConstructor
@Transactional
@Slf4j
public class HomepassFeasibilityService {

    public static final String COVERAGE_WIDGET_FEATURE_KEY = "feature.sales.coverage_checker";
    private static final double DEFAULT_MAX_DROP_METERS = 250.0;
    private static final double NOMINAL_OLT_TX_DBM = 3.0; // ITU-T G.984 Class B+ GPON baseline
    private static final double FIBER_ATTENUATION_DB_PER_KM = 0.35;
    private static final double SPLITTER_AND_PASSIVE_LOSS_DB = 15.5; // 1:16 splitter (13.5dB) + connectors/splices (2.0dB)
    private static final double RX_SENSITIVITY_THRESHOLD_DBM = -27.0;

    private final HomepassRepository homepassRepository;
    private final ProjectRepository projectRepository;
    private final OrganizationRepository organizationRepository;
    private final CustomerRepository customerRepository;
    private final ProjectQuotaService projectQuotaService;
    private final TenantPackageSubscriptionService subscriptionService;
    private final SpatialSecurityEvaluator spatialSecurityEvaluator;
    private final TaskService taskService;

    @PersistenceContext
    private EntityManager entityManager;

    private final GeometryFactory geometryFactory = new GeometryFactory(new PrecisionModel(), 4326);

    @Transactional(readOnly = true)
    public Page<HomepassDto> getHomepasses(
            UUID projectId, String search, String status, String buildingType, Pageable pageable) {
        UUID orgId = OrganizationContext.getOrganizationId();
        Specification<Homepass> spec = (root, query, cb) -> {
            var predicates = cb.conjunction();
            if (orgId != null) {
                predicates = cb.and(predicates, cb.equal(root.get("organization").get("id"), orgId));
            }
            if (projectId != null) {
                predicates = cb.and(predicates, cb.equal(root.get("project").get("id"), projectId));
            }
            if (StringUtils.hasText(search)) {
                String pattern = "%" + search.trim().toLowerCase(Locale.ROOT) + "%";
                predicates = cb.and(predicates, cb.or(
                        cb.like(cb.lower(root.get("code")), pattern),
                        cb.like(cb.lower(root.get("name")), pattern),
                        cb.like(cb.lower(root.get("address")), pattern),
                        cb.like(cb.lower(root.get("leadName")), pattern)
                ));
            }
            if (StringUtils.hasText(status) && !"ALL".equalsIgnoreCase(status)) {
                predicates = cb.and(predicates, cb.equal(cb.upper(root.get("status")), status.trim().toUpperCase(Locale.ROOT)));
            }
            if (StringUtils.hasText(buildingType) && !"ALL".equalsIgnoreCase(buildingType)) {
                predicates = cb.and(predicates, cb.equal(cb.upper(root.get("buildingType")), buildingType.trim().toUpperCase(Locale.ROOT)));
            }
            return predicates;
        };
        return homepassRepository.findAll(spec, pageable).map(this::toDto);
    }

    @Transactional(readOnly = true)
    public Map<String, Object> getHomepassSummary(UUID projectId) {
        Project project = projectRepository.findById(projectId)
                .orElseThrow(() -> new EntityNotFoundException("Project not found: " + projectId));
        Organization org = project.getOrganization();
        UUID orgId = org != null ? org.getId() : OrganizationContext.getOrganizationId();
        boolean hasWidgetFeature = spatialSecurityEvaluator.isCurrentUserPlatformAdmin()
                || (orgId != null && subscriptionService.hasActiveFeature(orgId, COVERAGE_WIDGET_FEATURE_KEY));

        long totalHomepasses = homepassRepository.countByProjectId(projectId);
        long coveredCount = homepassRepository.countByProjectIdAndStatus(projectId, "COVERED");
        long leadCount = homepassRepository.countByProjectIdAndStatus(projectId, "LEAD");
        long surveyedCount = homepassRepository.countByProjectIdAndStatus(projectId, "SURVEYED");
        long convertedCount = homepassRepository.countByProjectIdAndStatus(projectId, "CONVERTED");
        long activeSubscribers = customerRepository.count((root, q, cb) -> cb.equal(root.get("project").get("id"), projectId));

        double takeUpRatePct = totalHomepasses > 0
                ? Math.round((Math.max(convertedCount, activeSubscribers) * 1000.0) / totalHomepasses) / 10.0
                : 0.0;
        int maxQuota = org != null ? projectQuotaService.getEffectiveMaxHomepasses(org) : 2500;
        long orgUsed = orgId != null ? projectQuotaService.getUsedHomepasses(orgId) : totalHomepasses;

        Map<String, Object> summary = new LinkedHashMap<>();
        summary.put("projectId", projectId);
        summary.put("totalHomepasses", totalHomepasses);
        summary.put("coveredCount", coveredCount);
        summary.put("leadCount", leadCount);
        summary.put("surveyedCount", surveyedCount);
        summary.put("convertedCount", convertedCount);
        summary.put("activeSubscribers", activeSubscribers);
        summary.put("takeUpRatePct", Math.min(100.0, takeUpRatePct));
        summary.put("maxHomepassesQuota", maxQuota);
        summary.put("usedHomepassesOrg", orgUsed);
        summary.put("hasCoverageWidgetFeature", hasWidgetFeature);
        return summary;
    }

    @AuditRequired(
            action = "HOMEPASS_CREATED",
            resourceType = "HOMEPASS",
            logGroup = "NETWORK",
            scope = "PROJECT",
            category = "COVERAGE_DEMAND",
            resourceIdExpression = "#dto.code",
            projectIdExpression = "#dto.projectId != null ? #dto.projectId.toString() : ''"
    )
    public HomepassDto createHomepass(HomepassDto dto) {
        if (dto == null || dto.getProjectId() == null) {
            throw new IllegalArgumentException("Project ID is required for Homepass");
        }
        if (!StringUtils.hasText(dto.getCode()) || !StringUtils.hasText(dto.getAddress())) {
            throw new IllegalArgumentException("Homepass code and address are required");
        }
        Project project = projectRepository.findById(dto.getProjectId())
                .orElseThrow(() -> new EntityNotFoundException("Project not found: " + dto.getProjectId()));
        Organization org = project.getOrganization();
        UUID orgId = org != null ? org.getId() : OrganizationContext.getOrganizationId();

        String normalizedCode = dto.getCode().trim().toUpperCase(Locale.ROOT);
        if (orgId != null && homepassRepository.existsByOrganizationIdAndProjectIdAndCode(orgId, project.getId(), normalizedCode)) {
            throw new IllegalArgumentException("Homepass with code '" + normalizedCode + "' already exists in this project");
        }

        if (org != null) {
            organizationRepository.findByIdForUpdate(org.getId())
                    .or(() -> Optional.of(org))
                    .ifPresent(projectQuotaService::assertCanCreateHomepass);
        }

        Homepass hp = new Homepass();
        hp.setProject(project);
        if (org != null) hp.setOrganization(org);
        applyFields(hp, dto, normalizedCode);

        // Automatically compute nearest ODP + link budget if coordinates provided
        if (hp.getGeom() != null) {
            FeasibilityCheckResponse check = evaluateFeasibilityInternal(orgId, project.getId(), hp.getGeom().getY(), hp.getGeom().getX(), DEFAULT_MAX_DROP_METERS);
            if (check.getNearestOdpId() != null) {
                hp.setNearestOdpId(check.getNearestOdpId());
                hp.setEstimatedDropMeters(check.getDistanceMeters());
                hp.setEstimatedRxDbm(check.getEstimatedRxDbm());
            }
            if (!StringUtils.hasText(dto.getStatus())) {
                hp.setStatus("FEASIBLE".equals(check.getFeasibilityStatus()) ? "COVERED" : "UNCOVERED");
            }
        }

        hp = homepassRepository.save(hp);
        return toDto(hp);
    }

    @AuditRequired(
            action = "HOMEPASS_UPDATED",
            resourceType = "HOMEPASS",
            logGroup = "NETWORK",
            scope = "PROJECT",
            category = "COVERAGE_DEMAND",
            resourceIdExpression = "#id.toString()"
    )
    public HomepassDto updateHomepass(UUID id, HomepassDto dto) {
        Homepass hp = homepassRepository.findById(id)
                .orElseThrow(() -> new EntityNotFoundException("Homepass not found: " + id));
        String normalizedCode = StringUtils.hasText(dto.getCode())
                ? dto.getCode().trim().toUpperCase(Locale.ROOT)
                : hp.getCode();
        applyFields(hp, dto, normalizedCode);
        hp = homepassRepository.save(hp);
        return toDto(hp);
    }

    @AuditRequired(
            action = "HOMEPASS_DELETED",
            resourceType = "HOMEPASS",
            logGroup = "NETWORK",
            scope = "PROJECT",
            category = "COVERAGE_DEMAND",
            severity = "WARN",
            resourceIdExpression = "#id.toString()"
    )
    public void deleteHomepass(UUID id) {
        Homepass hp = homepassRepository.findById(id)
                .orElseThrow(() -> new EntityNotFoundException("Homepass not found: " + id));
        homepassRepository.delete(hp);
    }

    public FeasibilityCheckResponse checkProjectFeasibility(FeasibilityCheckRequest req) {
        if (req == null || req.getProjectId() == null || req.getLat() == null || req.getLng() == null) {
            throw new IllegalArgumentException("projectId, lat, and lng are required for feasibility check");
        }
        Project project = projectRepository.findById(req.getProjectId())
                .orElseThrow(() -> new EntityNotFoundException("Project not found: " + req.getProjectId()));
        UUID orgId = project.getOrganization() != null ? project.getOrganization().getId() : OrganizationContext.getOrganizationId();
        double maxDrop = req.getMaxDropMeters() != null && req.getMaxDropMeters() > 0 ? req.getMaxDropMeters() : DEFAULT_MAX_DROP_METERS;

        FeasibilityCheckResponse resp = evaluateFeasibilityInternal(orgId, project.getId(), req.getLat(), req.getLng(), maxDrop);

        if (Boolean.TRUE.equals(req.getSaveAsHomepass())) {
            HomepassDto saveDto = HomepassDto.builder()
                    .projectId(project.getId())
                    .code(StringUtils.hasText(req.getCode()) ? req.getCode() : "HP-" + String.valueOf(System.currentTimeMillis()).substring(7))
                    .name(req.getLeadName())
                    .address(StringUtils.hasText(req.getAddress()) ? req.getAddress() : String.format("%.6f, %.6f", req.getLat(), req.getLng()))
                    .buildingType(StringUtils.hasText(req.getBuildingType()) ? req.getBuildingType() : "RESIDENTIAL")
                    .status(StringUtils.hasText(req.getLeadName()) ? "LEAD" : ("FEASIBLE".equals(resp.getFeasibilityStatus()) ? "COVERED" : "UNCOVERED"))
                    .leadName(req.getLeadName())
                    .leadPhone(req.getLeadPhone())
                    .lat(req.getLat())
                    .lng(req.getLng())
                    .build();
            HomepassDto saved = createHomepass(saveDto);
            resp.setSavedHomepassId(saved.getId());
        }
        return resp;
    }

    public FeasibilityCheckResponse checkPublicCoverageByOrgSlug(String orgSlug, FeasibilityCheckRequest req) {
        if (req == null || req.getLat() == null || req.getLng() == null) {
            throw new IllegalArgumentException("lat and lng are required");
        }
        Organization org = organizationRepository.findBySlug(orgSlug)
                .orElseThrow(() -> new EntityNotFoundException("Organization not found: " + orgSlug));
        if (!subscriptionService.hasActiveFeature(org.getId(), COVERAGE_WIDGET_FEATURE_KEY)) {
            throw new AccessDeniedException("Public Coverage Checker widget is not active on this organization's plan.");
        }
        double maxDrop = req.getMaxDropMeters() != null && req.getMaxDropMeters() > 0 ? req.getMaxDropMeters() : DEFAULT_MAX_DROP_METERS;
        FeasibilityCheckResponse resp = evaluateFeasibilityInternal(org.getId(), req.getProjectId(), req.getLat(), req.getLng(), maxDrop);

        // If caller submitted lead info, register LEAD homepass inside matched ODP's project cleanly
        if (Boolean.TRUE.equals(req.getSaveAsHomepass()) && StringUtils.hasText(req.getLeadName()) && StringUtils.hasText(req.getLeadPhone())) {
            UUID targetProjId = req.getProjectId();
            if (targetProjId == null && resp.getNearestOdpId() != null) {
                Object projObj = entityManager.createNativeQuery("SELECT project_id FROM network_nodes WHERE id = :id")
                        .setParameter("id", resp.getNearestOdpId())
                        .getResultStream().findFirst().orElse(null);
                if (projObj instanceof UUID u) targetProjId = u;
            }
            if (targetProjId != null) {
                OrganizationContext.setOrganizationId(org.getId());
                try {
                    Project proj = projectRepository.findById(targetProjId).orElse(null);
                    if (proj != null && org.getId().equals(proj.getOrganization().getId())) {
                        HomepassDto leadDto = HomepassDto.builder()
                                .projectId(targetProjId)
                                .code("LEAD-" + String.valueOf(System.currentTimeMillis()).substring(7))
                                .name(req.getLeadName())
                                .address(StringUtils.hasText(req.getAddress()) ? req.getAddress() : String.format("%.6f, %.6f", req.getLat(), req.getLng()))
                                .buildingType(StringUtils.hasText(req.getBuildingType()) ? req.getBuildingType() : "RESIDENTIAL")
                                .status("LEAD")
                                .leadName(req.getLeadName())
                                .leadPhone(req.getLeadPhone())
                                .lat(req.getLat())
                                .lng(req.getLng())
                                .build();
                        HomepassDto saved = createHomepass(leadDto);
                        resp.setSavedHomepassId(saved.getId());
                    }
                } finally {
                    OrganizationContext.clear();
                }
            }
        }
        return resp;
    }

    @AuditRequired(
            action = "PSB_WORK_ORDER_DISPATCHED",
            resourceType = "HOMEPASS",
            logGroup = "OPERATIONS",
            scope = "PROJECT",
            category = "PSB_SURVEY",
            resourceIdExpression = "#homepassId.toString()"
    )
    public Map<String, Object> dispatchPsbWorkOrder(UUID homepassId, String reporterId) {
        Homepass hp = homepassRepository.findById(homepassId)
                .orElseThrow(() -> new EntityNotFoundException("Homepass not found: " + homepassId));
        UUID orgId = hp.getOrganizationIdValue() != null ? hp.getOrganizationIdValue() : OrganizationContext.getOrganizationId();

        String odpCode = resolveOdpCode(hp.getNearestOdpId());
        String title = String.format("[PSB SURVEY] %s — %s",
                hp.getCode(),
                StringUtils.hasText(hp.getLeadName()) ? hp.getLeadName() : hp.getAddress());
        String desc = String.format(
                "PSB Installation / Survey at %s. Nearest ODP: %s (Drop est: %.1f m, Rx est: %.2f dBm). Lead contact: %s (%s).",
                hp.getAddress(),
                odpCode != null ? odpCode : "TBD",
                hp.getEstimatedDropMeters() != null ? hp.getEstimatedDropMeters() : 0.0,
                hp.getEstimatedRxDbm() != null ? hp.getEstimatedRxDbm() : -19.0,
                hp.getLeadName() != null ? hp.getLeadName() : "-",
                hp.getLeadPhone() != null ? hp.getLeadPhone() : "-"
        );
        Double[] coords = hp.getGeom() != null ? new Double[]{hp.getGeom().getX(), hp.getGeom().getY()} : null;

        CreateTaskRequest req = new CreateTaskRequest(
                TaskType.TICKET,
                title,
                desc,
                TaskPriority.NORMAL,
                null,
                "HOMEPASS_PSB",
                hp.getId().toString(),
                null,
                null,
                null,
                coords,
                TaskScope.TENANT_INTERNAL,
                hp.getProject() != null ? hp.getProject().getId() : null,
                "PSB"
        );
        Task created = taskService.create(req, reporterId != null ? reporterId : "sales-psb", orgId, false);
        hp.setStatus("SURVEYED");
        homepassRepository.save(hp);

        Map<String, Object> res = new LinkedHashMap<>();
        res.put("homepassId", hp.getId());
        res.put("taskId", created.getId());
        res.put("obsidianRef", created.getObsidianRef());
        res.put("status", hp.getStatus());
        return res;
    }

    @SuppressWarnings("unchecked")
    private FeasibilityCheckResponse evaluateFeasibilityInternal(UUID orgId, UUID projectId, double lat, double lng, double maxDropMeters) {
        StringBuilder sql = new StringBuilder();
        sql.append("SELECT n.id, n.code, COALESCE(o.total_port, 16) AS total_port, COALESCE(o.used_port, 0) AS used_port, ");
        sql.append("       ST_Distance(n.geom::geography, ST_SetSRID(ST_MakePoint(:lng, :lat), 4326)::geography) AS dist_m, ");
        sql.append("       odc_node.code AS odc_code, ");
        sql.append("       COALESCE(pp.tx_power_dbm, :nominalTx) AS olt_tx_dbm ");
        sql.append("FROM network_nodes n ");
        sql.append("JOIN odp o ON o.id = n.id ");
        sql.append("LEFT JOIN odc c ON c.id = o.odc_id ");
        sql.append("LEFT JOIN network_nodes odc_node ON odc_node.id = c.id ");
        sql.append("LEFT JOIN olt_pon_ports pp ON pp.id = c.pon_port_id ");
        sql.append("WHERE n.deleted_at IS NULL AND n.node_type = 'ODP' AND n.geom IS NOT NULL ");
        if (orgId != null) {
            sql.append("  AND n.organization_id = :orgId ");
        }
        if (projectId != null) {
            sql.append("  AND n.project_id = :projectId ");
        }
        sql.append("ORDER BY dist_m ASC LIMIT 5");

        var q = entityManager.createNativeQuery(sql.toString())
                .setParameter("lng", lng)
                .setParameter("lat", lat)
                .setParameter("nominalTx", NOMINAL_OLT_TX_DBM);
        if (orgId != null) q.setParameter("orgId", orgId);
        if (projectId != null) q.setParameter("projectId", projectId);

        List<Object[]> rows = q.getResultList();
        List<FeasibilityCheckResponse.CandidateOdp> candidates = new ArrayList<>();

        FeasibilityCheckResponse.CandidateOdp bestFeasible = null;
        String bestParentOdc = null;
        double bestTxDbm = NOMINAL_OLT_TX_DBM;
        double bestFiberLoss = 0.0;

        for (Object[] row : rows) {
            UUID odpId = (UUID) row[0];
            String odpCode = row[1] != null ? row[1].toString() : "";
            int totalPort = row[2] != null ? ((Number) row[2]).intValue() : 16;
            int usedPort = row[3] != null ? ((Number) row[3]).intValue() : 0;
            int freePorts = Math.max(0, totalPort - usedPort);
            double distMeters = row[4] != null ? ((Number) row[4]).doubleValue() : 0.0;
            String odcCode = row[5] != null ? row[5].toString() : null;
            double txDbm = row[6] != null ? ((Number) row[6]).doubleValue() : NOMINAL_OLT_TX_DBM;

            // Total optical span estimate: assume feeder/dist overhead up to ODP (avg 1.5km) + drop distance
            double spanKm = (distMeters / 1000.0) + 1.5;
            double fiberLoss = Math.round((spanKm * FIBER_ATTENUATION_DB_PER_KM) * 100.0) / 100.0;
            double rxDbm = Math.round((txDbm - fiberLoss - SPLITTER_AND_PASSIVE_LOSS_DB) * 100.0) / 100.0;

            String candStatus;
            if (distMeters > maxDropMeters) {
                candStatus = "OUT_OF_COVERAGE";
            } else if (freePorts <= 0) {
                candStatus = "PORT_FULL";
            } else if (rxDbm < RX_SENSITIVITY_THRESHOLD_DBM) {
                candStatus = "MARGINAL_SIGNAL";
            } else {
                candStatus = "FEASIBLE";
            }

            FeasibilityCheckResponse.CandidateOdp cand = FeasibilityCheckResponse.CandidateOdp.builder()
                    .odpId(odpId)
                    .odpCode(odpCode)
                    .distanceMeters(Math.round(distMeters * 10.0) / 10.0)
                    .freePorts(freePorts)
                    .totalPorts(totalPort)
                    .estimatedRxDbm(rxDbm)
                    .status(candStatus)
                    .build();
            candidates.add(cand);

            if (bestFeasible == null || ("FEASIBLE".equals(candStatus) && !"FEASIBLE".equals(bestFeasible.getStatus()))) {
                bestFeasible = cand;
                bestParentOdc = odcCode;
                bestTxDbm = txDbm;
                bestFiberLoss = fiberLoss;
            }
        }

        if (bestFeasible == null) {
            return FeasibilityCheckResponse.builder()
                    .feasibilityStatus("OUT_OF_COVERAGE")
                    .signalThresholdDbm(RX_SENSITIVITY_THRESHOLD_DBM)
                    .estimatedOltTxDbm(NOMINAL_OLT_TX_DBM)
                    .estimatedSplitterAndConnectorLossDb(SPLITTER_AND_PASSIVE_LOSS_DB)
                    .candidates(Collections.emptyList())
                    .build();
        }

        return FeasibilityCheckResponse.builder()
                .feasibilityStatus(bestFeasible.getStatus())
                .nearestOdpId(bestFeasible.getOdpId())
                .nearestOdpCode(bestFeasible.getOdpCode())
                .parentOdcCode(bestParentOdc)
                .distanceMeters(bestFeasible.getDistanceMeters())
                .freePorts(bestFeasible.getFreePorts())
                .totalPorts(bestFeasible.getTotalPorts())
                .estimatedOltTxDbm(bestTxDbm)
                .estimatedFiberLossDb(bestFiberLoss)
                .estimatedSplitterAndConnectorLossDb(SPLITTER_AND_PASSIVE_LOSS_DB)
                .estimatedRxDbm(bestFeasible.getEstimatedRxDbm())
                .signalThresholdDbm(RX_SENSITIVITY_THRESHOLD_DBM)
                .candidates(candidates)
                .build();
    }

    private void applyFields(Homepass hp, HomepassDto dto, String normalizedCode) {
        hp.setCode(normalizedCode);
        if (dto.getName() != null) hp.setName(dto.getName().trim());
        if (StringUtils.hasText(dto.getAddress())) hp.setAddress(dto.getAddress().trim());
        hp.setBuildingType(StringUtils.hasText(dto.getBuildingType()) ? dto.getBuildingType().trim().toUpperCase(Locale.ROOT) : "RESIDENTIAL");
        if (StringUtils.hasText(dto.getStatus())) hp.setStatus(dto.getStatus().trim().toUpperCase(Locale.ROOT));
        if (dto.getLeadName() != null) hp.setLeadName(dto.getLeadName().trim());
        if (dto.getLeadPhone() != null) hp.setLeadPhone(dto.getLeadPhone().trim());
        if (dto.getNotes() != null) hp.setNotes(dto.getNotes());
        if (dto.getLat() != null && dto.getLng() != null) {
            Point pt = geometryFactory.createPoint(new Coordinate(dto.getLng(), dto.getLat()));
            pt.setSRID(4326);
            hp.setGeom(pt);
        } else if (hp.getGeom() == null) {
            throw new IllegalArgumentException("Valid latitude & longitude coordinates are required for Homepass");
        }
    }

    private String resolveOdpCode(UUID odpId) {
        if (odpId == null) return null;
        return (String) entityManager.createNativeQuery("SELECT code FROM network_nodes WHERE id = :id")
                .setParameter("id", odpId)
                .getResultStream().findFirst().orElse(null);
    }

    private HomepassDto toDto(Homepass hp) {
        return HomepassDto.builder()
                .id(hp.getId())
                .organizationId(hp.getOrganizationIdValue())
                .projectId(hp.getProjectIdValue())
                .code(hp.getCode())
                .name(hp.getName())
                .address(hp.getAddress())
                .buildingType(hp.getBuildingType())
                .status(hp.getStatus())
                .nearestOdpId(hp.getNearestOdpId())
                .nearestOdpCode(resolveOdpCode(hp.getNearestOdpId()))
                .convertedCustomerId(hp.getConvertedCustomerId())
                .estimatedDropMeters(hp.getEstimatedDropMeters())
                .estimatedRxDbm(hp.getEstimatedRxDbm())
                .leadName(hp.getLeadName())
                .leadPhone(hp.getLeadPhone())
                .lat(hp.getGeom() != null ? hp.getGeom().getY() : null)
                .lng(hp.getGeom() != null ? hp.getGeom().getX() : null)
                .notes(hp.getNotes())
                .createdAt(hp.getCreatedAt())
                .build();
    }
}
