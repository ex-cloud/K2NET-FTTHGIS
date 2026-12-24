package com.company.ftthgis.domain.network.service;

import com.company.ftthgis.config.logging.AuditRequired;
import com.company.ftthgis.config.security.SpatialSecurityEvaluator;
import com.company.ftthgis.config.tenant.OrganizationContext;
import com.company.ftthgis.domain.network.dto.OtdrFaultTraceDto;
import com.company.ftthgis.domain.network.entity.FiberCable;
import com.company.ftthgis.domain.network.entity.OtdrFaultTrace;
import com.company.ftthgis.domain.network.repository.FiberCableRepository;
import com.company.ftthgis.domain.network.repository.JointClosureRepository;
import com.company.ftthgis.domain.network.repository.NetworkPoleRepository;
import com.company.ftthgis.domain.network.repository.OtdrFaultTraceRepository;
import com.company.ftthgis.domain.task.dto.CreateTaskRequest;
import com.company.ftthgis.domain.task.entity.Task;
import com.company.ftthgis.domain.task.entity.TaskPriority;
import com.company.ftthgis.domain.task.entity.TaskScope;
import com.company.ftthgis.domain.task.entity.TaskType;
import com.company.ftthgis.domain.task.service.TaskService;
import com.company.ftthgis.domain.tenant.entity.Organization;
import com.company.ftthgis.domain.tenant.entity.Project;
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
import org.springframework.security.access.AccessDeniedException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.UUID;

@Service
@RequiredArgsConstructor
@Transactional
@Slf4j
public class OtdrFaultService {

    public static final String OTDR_FEATURE_KEY = "feature.gis.ai_otdr_localizer";

    private final OtdrFaultTraceRepository traceRepository;
    private final FiberCableRepository cableRepository;
    private final NetworkPoleRepository poleRepository;
    private final JointClosureRepository closureRepository;
    private final TaskService taskService;
    private final TenantPackageSubscriptionService subscriptionService;
    private final SpatialSecurityEvaluator spatialSecurityEvaluator;

    @PersistenceContext
    private EntityManager entityManager;

    private final GeometryFactory geometryFactory = new GeometryFactory(new PrecisionModel(), 4326);

    @Transactional(readOnly = true)
    public Page<OtdrFaultTraceDto> listTraces(UUID projectId, Pageable pageable) {
        UUID orgId = OrganizationContext.getOrganizationId();
        Page<OtdrFaultTrace> page = orgId != null
                ? traceRepository.findByOrganizationIdAndProjectIdOrderByCreatedAtDesc(orgId, projectId, pageable)
                : traceRepository.findByProjectIdOrderByCreatedAtDesc(projectId, pageable);
        return page.map(this::toDto);
    }

    @AuditRequired(
            action = "OTDR_FAULT_LOCALIZED",
            resourceType = "OTDR_FAULT_TRACE",
            logGroup = "NETWORK",
            scope = "PROJECT",
            category = "OTDR_DIAGNOSTIC",
            resourceIdExpression = "#result != null && #result.id != null ? #result.id.toString() : ''"
    )
    public OtdrFaultTraceDto analyzeAndLocalizeFault(
            UUID cableId,
            Double manualDistanceMeters,
            Integer manualWavelengthNm,
            String traceFilename,
            byte[] sorFileBytes,
            String notes) {
        FiberCable cable = cableRepository.findById(cableId)
                .orElseThrow(() -> new EntityNotFoundException("Fiber cable not found: " + cableId));
        if (!spatialSecurityEvaluator.canAccessCable(cableId, "network.view")) {
            throw new AccessDeniedException("Not authorized to analyze cable: " + cableId);
        }
        Project project = cable.getProject();
        Organization org = cable.getOrganization() != null
                ? cable.getOrganization()
                : (project != null ? project.getOrganization() : null);
        UUID orgId = org != null ? org.getId() : OrganizationContext.getOrganizationId();
        assertOtdrFeatureUnlocked(orgId);

        String formatVersion = "MANUAL_OTDR";
        Integer wavelengthNm = manualWavelengthNm != null ? manualWavelengthNm : 1550;
        Double distanceMeters = manualDistanceMeters;
        Double totalLossDb = null;
        Double reflectanceDb = null;

        if (sorFileBytes != null && sorFileBytes.length > 0) {
            TelcordiaSorParser.SorParseResult parsed = TelcordiaSorParser.parse(sorFileBytes);
            formatVersion = parsed.formatVersion();
            wavelengthNm = parsed.wavelengthNm();
            distanceMeters = parsed.faultDistanceMeters();
            totalLossDb = parsed.totalLossDb();
            reflectanceDb = parsed.reflectanceDb();
        }

        if (distanceMeters == null || distanceMeters <= 0.0) {
            throw new IllegalArgumentException("Either a valid .SOR OTDR file or faultDistanceMeters > 0 is required");
        }

        // Interpolate exact WGS84 coordinates along the physical cable path in PostGIS
        Object[] geoRow = (Object[]) entityManager.createNativeQuery(
                        "SELECT " +
                        "  ST_Y(ST_LineInterpolatePoint(e.geom, LEAST(1.0, GREATEST(0.0, :dist / GREATEST(COALESCE(NULLIF(e.length_meters, 0), ST_Length(e.geom::geography), 1.0), 1.0))))) AS lat, " +
                        "  ST_X(ST_LineInterpolatePoint(e.geom, LEAST(1.0, GREATEST(0.0, :dist / GREATEST(COALESCE(NULLIF(e.length_meters, 0), ST_Length(e.geom::geography), 1.0), 1.0))))) AS lng, " +
                        "  COALESCE(NULLIF(e.length_meters, 0), ST_Length(e.geom::geography)) AS total_len " +
                        "FROM network_edges e WHERE e.id = :cableId")
                .setParameter("dist", distanceMeters)
                .setParameter("cableId", cableId)
                .getSingleResult();

        double faultLat = geoRow[0] != null ? ((Number) geoRow[0]).doubleValue() : cable.getGeometry().getCoordinate().y;
        double faultLng = geoRow[1] != null ? ((Number) geoRow[1]).doubleValue() : cable.getGeometry().getCoordinate().x;
        double totalCableLen = geoRow[2] != null ? ((Number) geoRow[2]).doubleValue() : (cable.getLengthMeters() != null ? cable.getLengthMeters() : distanceMeters);

        UUID projectId = project != null ? project.getId() : null;
        String nearestPole = projectId != null ? poleRepository.findNearestPoleCode(projectId, faultLat, faultLng) : null;
        String nearestClosure = projectId != null ? closureRepository.findNearestClosureCode(projectId, faultLat, faultLng) : null;

        Point pt = geometryFactory.createPoint(new Coordinate(faultLng, faultLat));
        pt.setSRID(4326);

        OtdrFaultTrace trace = OtdrFaultTrace.builder()
                .organization(org)
                .project(project)
                .cable(cable)
                .traceFilename(traceFilename)
                .sorFormatVersion(formatVersion)
                .wavelengthNm(wavelengthNm)
                .faultDistanceMeters(Math.round(distanceMeters * 100.0) / 100.0)
                .cableLengthMeters(Math.round(totalCableLen * 100.0) / 100.0)
                .totalLossDb(totalLossDb)
                .reflectanceDb(reflectanceDb)
                .faultLat(Math.round(faultLat * 1_000_000.0) / 1_000_000.0)
                .faultLng(Math.round(faultLng * 1_000_000.0) / 1_000_000.0)
                .faultGeom(pt)
                .nearestPoleCode(nearestPole)
                .nearestClosureCode(nearestClosure)
                .status("DETECTED")
                .notes(notes)
                .build();

        trace = traceRepository.save(trace);
        return toDto(trace);
    }

    @AuditRequired(
            action = "OTDR_REPAIR_TICKET_DISPATCHED",
            resourceType = "OTDR_FAULT_TRACE",
            logGroup = "OPERATIONS",
            scope = "PROJECT",
            category = "OTDR_DIAGNOSTIC",
            resourceIdExpression = "#traceId.toString()"
    )
    public OtdrFaultTraceDto dispatchRepairTicket(UUID traceId, String reporterId) {
        OtdrFaultTrace trace = traceRepository.findById(traceId)
                .orElseThrow(() -> new EntityNotFoundException("OTDR trace not found: " + traceId));
        UUID orgId = trace.getOrganizationIdValue() != null ? trace.getOrganizationIdValue() : OrganizationContext.getOrganizationId();
        assertOtdrFeatureUnlocked(orgId);

        if (trace.getLinkedTaskId() != null) {
            return toDto(trace);
        }

        final FiberCable traceCable = trace.getCable();
        String cableCode = com.company.ftthgis.domain.common.JpaProxyUtils.safeGet(
                () -> traceCable != null ? traceCable.getCode() : null);
        if (cableCode == null) cableCode = "CABLE";
        String landmark = trace.getNearestPoleCode() != null
                ? "near Pole " + trace.getNearestPoleCode()
                : (trace.getNearestClosureCode() != null ? "near Closure " + trace.getNearestClosureCode() : "along route");
        String title = String.format("[OTDR BREAK] %s @ %.0fm (%s)", cableCode, trace.getFaultDistanceMeters(), landmark);
        String desc = String.format(
                "Localized via %s (%d nm). Fault GPS: %.6f, %.6f. Total loss: %s dB. Nearest Pole: %s | Closure: %s.",
                trace.getSorFormatVersion(),
                trace.getWavelengthNm() != null ? trace.getWavelengthNm() : 1550,
                trace.getFaultLat() != null ? trace.getFaultLat() : 0.0,
                trace.getFaultLng() != null ? trace.getFaultLng() : 0.0,
                trace.getTotalLossDb() != null ? String.valueOf(trace.getTotalLossDb()) : "-",
                trace.getNearestPoleCode() != null ? trace.getNearestPoleCode() : "-",
                trace.getNearestClosureCode() != null ? trace.getNearestClosureCode() : "-"
        );

        Double[] coords = (trace.getFaultLng() != null && trace.getFaultLat() != null)
                ? new Double[]{trace.getFaultLng(), trace.getFaultLat()}
                : null;

        CreateTaskRequest req = new CreateTaskRequest(
                TaskType.TICKET,
                title,
                desc,
                TaskPriority.URGENT,
                null,
                "OTDR_TRACE",
                trace.getId().toString(),
                null,
                null,
                null,
                coords,
                TaskScope.TENANT_INTERNAL,
                trace.getProject() != null ? trace.getProject().getId() : null,
                "OTDR"
        );
        Task created = taskService.create(req, reporterId != null ? reporterId : "noc-system", orgId, false);
        trace.setLinkedTaskId(created.getId());
        trace.setStatus("DISPATCHED");
        trace = traceRepository.save(trace);
        return toDto(trace);
    }

    private void assertOtdrFeatureUnlocked(UUID orgId) {
        if (spatialSecurityEvaluator.isCurrentUserPlatformAdmin()) return;
        if (orgId == null || !subscriptionService.hasActiveFeature(orgId, OTDR_FEATURE_KEY)) {
            throw new AccessDeniedException(
                    "OTDR Fault Localizer requires PKG_AI_OTDR add-on or ENTERPRISE plan.");
        }
    }

    private OtdrFaultTraceDto toDto(OtdrFaultTrace t) {
        String cableCode = com.company.ftthgis.domain.common.JpaProxyUtils.safeGet(
                () -> t.getCable() != null ? t.getCable().getCode() : null);
        UUID cableId = com.company.ftthgis.domain.common.JpaProxyUtils.safeGet(
                () -> t.getCable() != null ? t.getCable().getId() : null);
        return OtdrFaultTraceDto.builder()
                .id(t.getId())
                .organizationId(t.getOrganizationIdValue())
                .projectId(t.getProjectIdValue())
                .cableId(cableId)
                .cableCode(cableCode)
                .sourceNodeId(t.getSourceNodeId())
                .traceFilename(t.getTraceFilename())
                .sorFormatVersion(t.getSorFormatVersion())
                .wavelengthNm(t.getWavelengthNm())
                .faultDistanceMeters(t.getFaultDistanceMeters())
                .cableLengthMeters(t.getCableLengthMeters())
                .totalLossDb(t.getTotalLossDb())
                .reflectanceDb(t.getReflectanceDb())
                .faultLat(t.getFaultLat())
                .faultLng(t.getFaultLng())
                .nearestPoleCode(t.getNearestPoleCode())
                .nearestClosureCode(t.getNearestClosureCode())
                .status(t.getStatus())
                .linkedTaskId(t.getLinkedTaskId())
                .notes(t.getNotes())
                .createdAt(t.getCreatedAt())
                .build();
    }
}
