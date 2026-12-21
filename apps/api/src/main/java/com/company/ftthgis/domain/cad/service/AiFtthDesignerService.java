package com.company.ftthgis.domain.cad.service;

import com.company.ftthgis.config.logging.AuditRequired;
import com.company.ftthgis.config.tenant.AuditContext;
import com.company.ftthgis.config.tenant.OrganizationContext;
import com.company.ftthgis.domain.cad.dto.AiFtthDesignerDtos.*;
import com.company.ftthgis.domain.cad.entity.AiFtthDesignRun;
import com.company.ftthgis.domain.cad.entity.CadDesignWorkspace;
import com.company.ftthgis.domain.cad.entity.CadZone;
import com.company.ftthgis.domain.cad.repository.AiFtthDesignRunRepository;
import com.company.ftthgis.domain.cad.repository.CadDesignWorkspaceRepository;
import com.company.ftthgis.domain.cad.repository.CadZoneRepository;
import com.company.ftthgis.domain.network.entity.Homepass;
import com.company.ftthgis.domain.network.entity.ODC;
import com.company.ftthgis.domain.network.repository.HomepassRepository;
import com.company.ftthgis.domain.network.repository.ODCRepository;
import com.company.ftthgis.domain.tenant.entity.Organization;
import com.company.ftthgis.domain.tenant.entity.Project;
import com.company.ftthgis.domain.tenant.repository.OrganizationRepository;
import com.company.ftthgis.domain.tenant.repository.ProjectRepository;
import com.company.ftthgis.service.TenantPackageSubscriptionService;
import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.persistence.EntityNotFoundException;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.locationtech.jts.geom.Coordinate;
import org.locationtech.jts.geom.Point;
import org.locationtech.jts.geom.Polygon;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.util.StringUtils;
import org.springframework.web.server.ResponseStatusException;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.time.LocalDate;
import java.time.Year;
import java.util.*;

@Service
@RequiredArgsConstructor
@Transactional
@Slf4j
public class AiFtthDesignerService {

    public static final String AI_DESIGNER_FEATURE_KEY = "feature.gis.ai_route_planner";
    public static final String AI_DESIGNER_PACKAGE_CODE = "PKG_AI_FTTH_DESIGNER";
    public static final int MAX_HOMEPASS_LIMIT = 2_000;

    private final AiFtthDesignRunRepository runRepository;
    private final CadZoneRepository zoneRepository;
    private final CadDesignWorkspaceRepository workspaceRepository;
    private final HomepassRepository homepassRepository;
    private final ODCRepository odcRepository;
    private final ProjectRepository projectRepository;
    private final OrganizationRepository organizationRepository;
    private final TenantPackageSubscriptionService packageSubscriptionService;
    private final ObjectMapper objectMapper;

    @Value("${app.gateway.ai-url:http://ftth-ai-gateway:5012}")
    private String aiGatewayUrl;

    @Value("${app.gateway.token:}")
    private String gatewayInternalToken;

    private final HttpClient httpClient = HttpClient.newBuilder()
            .version(HttpClient.Version.HTTP_1_1)
            .connectTimeout(Duration.ofSeconds(5))
            .build();

    // -------------------------------------------------------------------------
    // Entitlement & Context
    // -------------------------------------------------------------------------

    @Transactional(readOnly = true)
    public boolean isEntitled(UUID orgId) {
        if (orgId == null) return false;
        Optional<Organization> orgOpt = organizationRepository.findById(orgId);
        if (orgOpt.isPresent() && Boolean.TRUE.equals(orgOpt.get().getIsPlatformRoot())) {
            return true;
        }
        return packageSubscriptionService != null
                && packageSubscriptionService.hasActiveFeature(orgId, AI_DESIGNER_FEATURE_KEY);
    }

    private void assertEntitled(UUID orgId) {
        if (!isEntitled(orgId)) {
            throw new ResponseStatusException(
                    HttpStatus.FORBIDDEN,
                    "Fitur Automated Fiber Route & Splitter Auto-Planner memerlukan paket PKG_AI_FTTH_DESIGNER."
            );
        }
    }

    private UUID requireOrgId() {
        UUID orgId = OrganizationContext.getOrganizationId();
        if (orgId == null) {
            throw new AccessDeniedException("Tenant organization context is required.");
        }
        return orgId;
    }

    private Project requireProject(UUID orgId, UUID projectId) {
        Project project = projectRepository.findById(projectId)
                .orElseThrow(() -> new EntityNotFoundException("Project not found: " + projectId));
        if (project.getOrganization() == null || !orgId.equals(project.getOrganization().getId())) {
            throw new AccessDeniedException("Project does not belong to current tenant organization.");
        }
        return project;
    }

    @Transactional(readOnly = true)
    public DesignerContextResponse getContext(UUID projectId) {
        UUID orgId = requireOrgId();
        requireProject(orgId, projectId);
        boolean entitled = isEntitled(orgId);

        List<Homepass> liveHps = homepassRepository.findByOrganizationIdAndProjectId(orgId, projectId);
        List<CadZone> zones = zoneRepository.findByOrganizationIdAndProjectIdOrderByCreatedAtDesc(orgId, projectId);
        List<ODC> odcs = odcRepository.findByOrganizationIdAndProjectId(orgId, projectId);

        List<ZoneOption> zoneOptions = new ArrayList<>();
        for (CadZone z : zones) {
            int insideCount = 0;
            Polygon poly = z.getGeom();
            if (poly != null) {
                for (Homepass hp : liveHps) {
                    if (hp.getGeom() != null && poly.intersects(hp.getGeom())) {
                        insideCount++;
                    }
                }
            }
            zoneOptions.add(new ZoneOption(
                    z.getId(),
                    z.getCode(),
                    z.getName(),
                    z.getZoneType(),
                    z.getAreaSqm(),
                    insideCount
            ));
        }

        List<OdcAnchorOption> odcOptions = new ArrayList<>();
        for (ODC odc : odcs) {
            Point geom = odc.getGeom();
            if (geom != null) {
                odcOptions.add(new OdcAnchorOption(
                        odc.getId(),
                        odc.getCode(),
                        odc.getName() != null ? odc.getName() : odc.getCode(),
                        geom.getX(),
                        geom.getY()
                ));
            }
        }

        return new DesignerContextResponse(
                entitled,
                AI_DESIGNER_FEATURE_KEY,
                AI_DESIGNER_PACKAGE_CODE,
                liveHps.size(),
                MAX_HOMEPASS_LIMIT,
                zoneOptions,
                odcOptions
        );
    }

    // -------------------------------------------------------------------------
    // Execute AI Auto-Planner Simulation
    // -------------------------------------------------------------------------

    @AuditRequired(
            action = "AI_FTTH_DESIGN_GENERATED",
            resourceType = "AI_FTTH_DESIGN_RUN",
            scope = "NETWORK_GIS",
            category = "GIS_NODE"
    )
    public AiDesignRunDetail runSimulation(UUID projectId, RunAiPlanRequest req) {
        UUID orgId = requireOrgId();
        assertEntitled(orgId);
        Project project = requireProject(orgId, projectId);
        Organization org = organizationRepository.findById(orgId)
                .orElseThrow(() -> new EntityNotFoundException("Organization not found: " + orgId));

        AuditContext.setProject(project.getName(), project.getId());

        CadZone zone = null;
        if (req.zoneId() != null) {
            zone = zoneRepository.findByIdAndOrganizationId(req.zoneId(), orgId)
                    .orElseThrow(() -> new EntityNotFoundException("Zone not found: " + req.zoneId()));
            if (!project.getId().equals(zone.getProject().getId())) {
                throw new AccessDeniedException("Zone does not belong to target project.");
            }
        }

        ODC odcAnchor = null;
        if (req.odcAnchorId() != null) {
            odcAnchor = odcRepository.findById(req.odcAnchorId())
                    .orElseThrow(() -> new EntityNotFoundException("ODC anchor not found: " + req.odcAnchorId()));
            if (odcAnchor.getOrganization() == null || !orgId.equals(odcAnchor.getOrganization().getId())) {
                throw new AccessDeniedException("ODC anchor does not belong to current tenant.");
            }
        }

        String requestedMode = StringUtils.hasText(req.inputMode())
                ? req.inputMode().trim().toUpperCase(Locale.ROOT)
                : "EXISTING_HOMEPASSES";
        int splitterRatio = (req.splitterRatio() != null && req.splitterRatio() == 16) ? 16 : 8;
        int sparePorts = req.sparePorts() != null ? Math.max(0, Math.min(8, req.sparePorts())) : 2;
        double maxDropMeters = req.maxDropMeters() != null ? Math.max(30.0, Math.min(300.0, req.maxDropMeters())) : 150.0;
        double poleSpacing = req.poleSpacingMeters() != null ? Math.max(25.0, Math.min(80.0, req.poleSpacingMeters())) : 45.0;
        String opticalClass = "CLASS_C_PLUS".equalsIgnoreCase(req.opticalBudgetClass())
                ? "CLASS_C_PLUS" : "CLASS_B_PLUS";
        int syntheticCount = req.syntheticHomepassCount() != null
                ? Math.max(0, Math.min(MAX_HOMEPASS_LIMIT, req.syntheticHomepassCount())) : 0;

        String rawPrefix = StringUtils.hasText(req.codePrefix())
                ? req.codePrefix()
                : (zone != null ? zone.getCode() : "AI");
        String prefix = rawPrefix.toUpperCase(Locale.ROOT).replaceAll("[^A-Z0-9-]", "");
        if (prefix.isEmpty()) prefix = "AI";
        if (prefix.length() > 10) prefix = prefix.substring(0, 10);

        List<Map<String, Object>> hpPayload = new ArrayList<>();
        if (!"SYNTHETIC_POLYGON_GRID".equals(requestedMode)) {
            List<Homepass> liveHps = homepassRepository.findByOrganizationIdAndProjectId(orgId, projectId);
            for (Homepass hp : liveHps) {
                if (hp.getGeom() == null) continue;
                if (zone != null && zone.getGeom() != null && !zone.getGeom().intersects(hp.getGeom())) {
                    continue;
                }
                Map<String, Object> item = new LinkedHashMap<>();
                item.put("lng", hp.getGeom().getX());
                item.put("lat", hp.getGeom().getY());
                item.put("code", hp.getCode());
                item.put("existingId", hp.getId().toString());
                item.put("address", hp.getAddress());
                hpPayload.add(item);
                if (hpPayload.size() >= MAX_HOMEPASS_LIMIT) break;
            }
        }

        List<List<Double>> polygonRing = null;
        if (zone != null && zone.getGeom() != null) {
            polygonRing = new ArrayList<>();
            for (Coordinate c : zone.getGeom().getExteriorRing().getCoordinates()) {
                polygonRing.add(List.of(c.x, c.y));
            }
        }

        if (hpPayload.isEmpty()) {
            if (polygonRing == null || polygonRing.size() < 3) {
                throw new ResponseStatusException(
                        HttpStatus.BAD_REQUEST,
                        "Tidak ada homepass live yang cocok. Pilih Zone Polygon dan aktifkan Synthetic Cluster Grid atau plot homepass terlebih dahulu."
                );
            }
            if (syntheticCount <= 0) {
                syntheticCount = 24;
            }
        }

        Map<String, Object> gatewayReq = new LinkedHashMap<>();
        gatewayReq.put("homepasses", hpPayload);
        if (polygonRing != null) {
            gatewayReq.put("polygonRing", polygonRing);
        }
        gatewayReq.put("syntheticHomepassCount", hpPayload.isEmpty() ? syntheticCount : 0);
        if (odcAnchor != null && odcAnchor.getGeom() != null) {
            Map<String, Object> anchorMap = new LinkedHashMap<>();
            anchorMap.put("lng", odcAnchor.getGeom().getX());
            anchorMap.put("lat", odcAnchor.getGeom().getY());
            anchorMap.put("id", odcAnchor.getId().toString());
            anchorMap.put("code", odcAnchor.getCode());
            gatewayReq.put("odcAnchor", anchorMap);
        }
        gatewayReq.put("splitterRatio", splitterRatio);
        gatewayReq.put("sparePorts", sparePorts);
        gatewayReq.put("maxDropMeters", maxDropMeters);
        gatewayReq.put("poleSpacingMeters", poleSpacing);
        gatewayReq.put("opticalBudgetClass", opticalClass);
        gatewayReq.put("codePrefix", prefix);
        gatewayReq.put("includeExistingHomepassesAsDraft", false);
        if (req.unitCosts() != null) {
            Map<String, Object> costs = new LinkedHashMap<>();
            if (req.unitCosts().odcUnitIdr() != null) costs.put("odcUnitIdr", req.unitCosts().odcUnitIdr());
            if (req.unitCosts().odpUnitIdr() != null) costs.put("odpUnitIdr", req.unitCosts().odpUnitIdr());
            if (req.unitCosts().poleUnitIdr() != null) costs.put("poleUnitIdr", req.unitCosts().poleUnitIdr());
            if (req.unitCosts().distributionPerMeterIdr() != null) costs.put("distributionPerMeterIdr", req.unitCosts().distributionPerMeterIdr());
            if (req.unitCosts().dropPerMeterIdr() != null) costs.put("dropPerMeterIdr", req.unitCosts().dropPerMeterIdr());
            gatewayReq.put("unitCosts", costs);
        }

        Map<String, Object> aiResp = callAiPlannerGateway(orgId, gatewayReq);

        @SuppressWarnings("unchecked")
        Map<String, Object> primary = (Map<String, Object>) aiResp.getOrDefault("primary", Map.of());
        @SuppressWarnings("unchecked")
        Map<String, Object> scenarios = (Map<String, Object>) aiResp.getOrDefault("scenarios", Map.of());
        @SuppressWarnings("unchecked")
        List<Map<String, Object>> draftItems = (List<Map<String, Object>>) aiResp.getOrDefault("draftItems", List.of());

        String runCode = "AIPLAN-" + Year.now().getValue() + "-" + UUID.randomUUID().toString().substring(0, 6).toUpperCase(Locale.ROOT);
        String runName = StringUtils.hasText(req.name())
                ? req.name().trim()
                : ("AI Plan " + (zone != null ? zone.getName() : project.getName()) + " (1:" + splitterRatio + ")");

        AiFtthDesignRun entity = AiFtthDesignRun.builder()
                .organization(org)
                .project(project)
                .zoneId(zone != null ? zone.getId() : null)
                .runCode(runCode)
                .name(runName)
                .inputMode(String.valueOf(aiResp.getOrDefault("inputMode", requestedMode)))
                .splitterRatio(splitterRatio)
                .sparePorts(sparePorts)
                .maxDropMeters(maxDropMeters)
                .poleSpacingMeters(poleSpacing)
                .opticalBudgetClass(opticalClass)
                .homepassCount(toInt(primary.get("homepassCount")))
                .odcCount(toInt(primary.get("odcCount")))
                .odpCount(toInt(primary.get("odpCount")))
                .poleCount(toInt(primary.get("poleCount")))
                .distributionCableMeters(toDouble(primary.get("distributionCableMeters")))
                .dropCableMeters(toDouble(primary.get("dropCableMeters")))
                .worstAttenuationDb(toDouble(primary.get("worstAttenuationDb")))
                .worstOntRxDbm(toDouble(primary.get("worstOntRxDbm")))
                .linkBudgetStatus(String.valueOf(primary.getOrDefault("linkBudgetStatus", "PASS")))
                .estimatedCapexIdr(toBigDecimal(primary.get("estimatedCapexIdr")))
                .capexPerHomepassIdr(toBigDecimal(primary.get("capexPerHomepassIdr")))
                .recommendedRatio(String.valueOf(aiResp.getOrDefault("recommendedRatio", "1:8")))
                .recommendationReason(String.valueOf(aiResp.getOrDefault("recommendationReason", "")))
                .paramsJson(writeJsonSafe(req))
                .scenariosJson(writeJsonSafe(scenarios))
                .draftItemsJson(writeJsonSafe(draftItems))
                .status("COMPLETED")
                .build();

        AiFtthDesignRun saved = runRepository.save(entity);
        AuditContext.setProject(project.getName(), project.getId());
        AuditContext.setResource(saved.getRunCode(), saved.getId().toString());
        return toDetail(saved, scenarios, draftItems.size());
    }

    /**
     * Calls Python gateway-ai:5012 over internal mesh with X-Gateway-Token + X-Tenant-ID.
     * Package-private so unit tests can stub gateway responses cleanly without network calls.
     */
    Map<String, Object> callAiPlannerGateway(UUID orgId, Map<String, Object> requestBody) {
        try {
            String base = StringUtils.hasText(aiGatewayUrl) ? aiGatewayUrl.replaceAll("/+$", "") : "http://ftth-ai-gateway:5012";
            String payloadJson = objectMapper.writeValueAsString(requestBody);

            HttpRequest.Builder reqBuilder = HttpRequest.newBuilder()
                    .uri(URI.create(base + "/api/v1/ai/ftth-designer/plan"))
                    .timeout(Duration.ofSeconds(25))
                    .header("Content-Type", "application/json")
                    .header("X-Tenant-ID", orgId.toString())
                    .POST(HttpRequest.BodyPublishers.ofString(payloadJson));

            if (StringUtils.hasText(gatewayInternalToken)) {
                reqBuilder.header("X-Gateway-Token", gatewayInternalToken.trim());
            }

            HttpResponse<String> response = httpClient.send(reqBuilder.build(), HttpResponse.BodyHandlers.ofString());
            if (response.statusCode() < 200 || response.statusCode() >= 300) {
                log.warn("gateway-ai planner error status={} body={}", response.statusCode(), response.body());
                throw new ResponseStatusException(
                        HttpStatus.BAD_GATEWAY,
                        "AI Auto-Planner engine returned HTTP " + response.statusCode()
                );
            }
            return objectMapper.readValue(response.body(), new TypeReference<>() {});
        } catch (ResponseStatusException e) {
            throw e;
        } catch (Exception e) {
            log.error("Failed to call gateway-ai FTTH planner: {}", e.getMessage(), e);
            throw new ResponseStatusException(
                    HttpStatus.BAD_GATEWAY,
                    "AI Auto-Planner engine unavailable: " + e.getMessage()
            );
        }
    }

    // -------------------------------------------------------------------------
    // History & Draft-First CAD Studio Handoff
    // -------------------------------------------------------------------------

    @Transactional(readOnly = true)
    public List<AiDesignRunSummary> listRuns(UUID projectId) {
        UUID orgId = requireOrgId();
        requireProject(orgId, projectId);
        return runRepository.findByOrganizationIdAndProjectIdOrderByCreatedAtDesc(orgId, projectId)
                .stream()
                .map(this::toSummary)
                .toList();
    }

    @Transactional(readOnly = true)
    public AiDesignRunDetail getRun(UUID runId) {
        UUID orgId = requireOrgId();
        AiFtthDesignRun run = runRepository.findByIdAndOrganizationId(runId, orgId)
                .orElseThrow(() -> new EntityNotFoundException("AI Design Run not found: " + runId));
        Map<String, Object> scenarios = readMapSafe(run.getScenariosJson());
        List<Map<String, Object>> items = readListSafe(run.getDraftItemsJson());
        return toDetail(run, scenarios, items.size());
    }

    @AuditRequired(
            action = "AI_FTTH_DESIGN_OPENED_IN_CAD",
            resourceType = "CAD_DESIGN_WORKSPACE",
            scope = "NETWORK_GIS",
            category = "GIS_NODE"
    )
    public OpenInCadDraftResponse openInCadDraft(UUID runId, OpenInCadDraftRequest req) {
        UUID orgId = requireOrgId();
        assertEntitled(orgId);
        AiFtthDesignRun run = runRepository.findByIdAndOrganizationId(runId, orgId)
                .orElseThrow(() -> new EntityNotFoundException("AI Design Run not found: " + runId));

        Project project = run.getProject();
        AuditContext.setProject(project.getName(), project.getId());

        List<Map<String, Object>> items = readListSafe(run.getDraftItemsJson());
        int nodesCount = 0;
        int cablesCount = 0;
        double totalMeters = 0.0;
        for (Map<String, Object> it : items) {
            String kind = String.valueOf(it.getOrDefault("kind", ""));
            if ("cable".equals(kind)) {
                cablesCount++;
                totalMeters += toDouble(it.get("lengthMeters"));
            } else if (!"move".equals(kind) && !"split".equals(kind) && !"zone".equals(kind) && !"annotation".equals(kind)) {
                nodesCount++;
            }
        }

        String wsCode = (req != null && StringUtils.hasText(req.workspaceCode()))
                ? req.workspaceCode().trim().toUpperCase(Locale.ROOT)
                : ("DES-AI-" + UUID.randomUUID().toString().substring(0, 6).toUpperCase(Locale.ROOT));
        if (workspaceRepository.existsByOrganizationIdAndProjectIdAndCodeIgnoreCase(orgId, project.getId(), wsCode)) {
            wsCode = wsCode + "-" + UUID.randomUUID().toString().substring(0, 3).toUpperCase(Locale.ROOT);
        }
        String wsName = (req != null && StringUtils.hasText(req.workspaceName()))
                ? req.workspaceName().trim()
                : (run.getName() + " [AI Draft]");

        CadDesignWorkspace workspace = CadDesignWorkspace.builder()
                .organization(run.getOrganization())
                .project(project)
                .code(wsCode)
                .name(wsName)
                .designStage("HLD")
                .status("DRAFT")
                .surveyDate(LocalDate.now())
                .surveyNotes("Generated by K2NET AI FTTH Auto-Planner (" + run.getRunCode()
                        + ", 1:" + run.getSplitterRatio()
                        + ", " + run.getHomepassCount() + " HP, "
                        + run.getOdpCount() + " ODP, Rx " + run.getWorstOntRxDbm() + " dBm [" + run.getLinkBudgetStatus() + "]).")
                .defaultBasemap("SATELLITE_HYBRID")
                .odpCoverageRadiusM((int) Math.round(run.getMaxDropMeters()))
                .opticalBudgetClass(run.getOpticalBudgetClass())
                .defaultPoleSpacingM((int) Math.round(run.getPoleSpacingMeters()))
                .draftJson(run.getDraftItemsJson())
                .plannedNodesCount(nodesCount)
                .plannedCablesCount(cablesCount)
                .plannedLengthMeters(BigDecimal.valueOf(totalMeters).setScale(2, RoundingMode.HALF_UP))
                .estimatedBoqIdr(run.getEstimatedCapexIdr())
                .build();

        CadDesignWorkspace savedWs = workspaceRepository.save(workspace);
        run.setWorkspaceId(savedWs.getId());
        run.setStatus("HANDED_OFF_TO_CAD");
        runRepository.save(run);

        AuditContext.setProject(project.getName(), project.getId());
        AuditContext.setResource(savedWs.getCode(), savedWs.getId().toString());

        return new OpenInCadDraftResponse(
                savedWs.getId(),
                savedWs.getCode(),
                savedWs.getName(),
                nodesCount,
                cablesCount,
                savedWs.getEstimatedBoqIdr()
        );
    }

    @AuditRequired(
            action = "AI_FTTH_DESIGN_DELETED",
            resourceType = "AI_FTTH_DESIGN_RUN",
            scope = "NETWORK_GIS",
            category = "GIS_NODE"
    )
    public void deleteRun(UUID runId) {
        UUID orgId = requireOrgId();
        AiFtthDesignRun run = runRepository.findByIdAndOrganizationId(runId, orgId)
                .orElseThrow(() -> new EntityNotFoundException("AI Design Run not found: " + runId));
        AuditContext.setProject(run.getProject().getName(), run.getProject().getId());
        AuditContext.setResource(run.getRunCode(), run.getId().toString());
        runRepository.delete(run);
    }

    // -------------------------------------------------------------------------
    // Helpers
    // -------------------------------------------------------------------------

    private AiDesignRunSummary toSummary(AiFtthDesignRun r) {
        return new AiDesignRunSummary(
                r.getId(),
                r.getProject().getId(),
                r.getZoneId(),
                r.getWorkspaceId(),
                r.getRunCode(),
                r.getName(),
                r.getInputMode(),
                r.getSplitterRatio(),
                r.getSparePorts(),
                r.getMaxDropMeters(),
                r.getPoleSpacingMeters(),
                r.getOpticalBudgetClass(),
                r.getHomepassCount(),
                r.getOdcCount(),
                r.getOdpCount(),
                r.getPoleCount(),
                r.getDistributionCableMeters(),
                r.getDropCableMeters(),
                r.getWorstAttenuationDb(),
                r.getWorstOntRxDbm(),
                r.getLinkBudgetStatus(),
                r.getEstimatedCapexIdr(),
                r.getCapexPerHomepassIdr(),
                r.getRecommendedRatio(),
                r.getRecommendationReason(),
                r.getStatus(),
                r.getCreatedAt(),
                r.getCreatedBy()
        );
    }

    private AiDesignRunDetail toDetail(AiFtthDesignRun r, Map<String, Object> scenarios, int draftCount) {
        return new AiDesignRunDetail(toSummary(r), scenarios, draftCount);
    }

    private String writeJsonSafe(Object obj) {
        try {
            return objectMapper.writeValueAsString(obj);
        } catch (Exception e) {
            return "{}";
        }
    }

    private Map<String, Object> readMapSafe(String json) {
        if (!StringUtils.hasText(json)) return Map.of();
        try {
            return objectMapper.readValue(json, new TypeReference<>() {});
        } catch (Exception e) {
            return Map.of();
        }
    }

    private List<Map<String, Object>> readListSafe(String json) {
        if (!StringUtils.hasText(json)) return List.of();
        try {
            return objectMapper.readValue(json, new TypeReference<>() {});
        } catch (Exception e) {
            return List.of();
        }
    }

    private static int toInt(Object val) {
        if (val instanceof Number n) return n.intValue();
        try { return Integer.parseInt(String.valueOf(val)); } catch (Exception e) { return 0; }
    }

    private static double toDouble(Object val) {
        if (val instanceof Number n) return n.doubleValue();
        try { return Double.parseDouble(String.valueOf(val)); } catch (Exception e) { return 0.0; }
    }

    private static BigDecimal toBigDecimal(Object val) {
        if (val instanceof BigDecimal b) return b;
        if (val instanceof Number n) return BigDecimal.valueOf(n.doubleValue()).setScale(2, RoundingMode.HALF_UP);
        try { return new BigDecimal(String.valueOf(val)).setScale(2, RoundingMode.HALF_UP); } catch (Exception e) { return BigDecimal.ZERO; }
    }
}
