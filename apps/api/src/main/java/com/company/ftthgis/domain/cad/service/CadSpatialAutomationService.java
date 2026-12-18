package com.company.ftthgis.domain.cad.service;

import com.company.ftthgis.config.logging.AuditRequired;
import com.company.ftthgis.config.security.SpatialSecurityEvaluator;
import com.company.ftthgis.config.tenant.OrganizationContext;
import com.company.ftthgis.domain.cad.dto.CadSpatialAutomationDto.*;
import com.company.ftthgis.domain.cad.entity.CadAnnotation;
import com.company.ftthgis.domain.cad.entity.CadZone;
import com.company.ftthgis.domain.cad.repository.CadAnnotationRepository;
import com.company.ftthgis.domain.cad.repository.CadZoneRepository;
import com.company.ftthgis.domain.network.dto.FiberCableDto;
import com.company.ftthgis.domain.network.dto.JointClosureDto;
import com.company.ftthgis.domain.network.entity.*;
import com.company.ftthgis.domain.network.repository.*;
import com.company.ftthgis.domain.network.service.FiberCableService;
import com.company.ftthgis.domain.network.service.JointClosureService;
import com.company.ftthgis.domain.tenant.entity.Project;
import com.company.ftthgis.domain.tenant.repository.ProjectRepository;
import jakarta.persistence.EntityManager;
import jakarta.persistence.EntityNotFoundException;
import jakarta.persistence.PersistenceContext;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.locationtech.jts.geom.*;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.*;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.util.StringUtils;
import org.springframework.web.client.RestTemplate;

import java.util.*;

@Service
@RequiredArgsConstructor
@Transactional
@Slf4j
public class CadSpatialAutomationService {

    private static final GeometryFactory GEOM_FACTORY = new GeometryFactory(new PrecisionModel(), 4326);

    private final ProjectRepository projectRepository;
    private final NetworkNodeRepository networkNodeRepository;
    private final NetworkPopRepository popRepository;
    private final NetworkPoleRepository poleRepository;
    private final JointClosureRepository closureRepository;
    private final HomepassRepository homepassRepository;
    private final FiberCableRepository fiberCableRepository;
    private final FiberCableService fiberCableService;
    private final JointClosureService jointClosureService;

    @Autowired(required = false)
    private SpatialSecurityEvaluator spatialSecurityEvaluator;

    @Autowired(required = false)
    private CadZoneRepository cadZoneRepository;

    @Autowired(required = false)
    private CadAnnotationRepository cadAnnotationRepository;

    @PersistenceContext
    private EntityManager entityManager;

    @Autowired(required = false)
    @Qualifier("networkGatewayRestTemplate")
    private RestTemplate restTemplate;

    @Value("${app.gateway.map-url:http://ftth-map-gateway:5003}")
    private String mapGatewayUrl;

    @Value("${app.gateway.token:}")
    private String gatewayToken;

    @Transactional(readOnly = true)
    @SuppressWarnings("unchecked")
    public SnapRouteResponse snapRoute(SnapRouteRequest req) {
        UUID orgId = requireOrgId();
        if (req == null || req.getProjectId() == null || req.getCoordinates() == null || req.getCoordinates().size() < 2) {
            throw new IllegalArgumentException("Project and at least 2 waypoints are required.");
        }
        resolveAndAuthorizeProject(orgId, req.getProjectId(), "network.view");

        if (restTemplate != null) {
            try {
                HttpHeaders headers = new HttpHeaders();
                headers.setContentType(MediaType.APPLICATION_JSON);
                headers.set("X-Tenant-ID", orgId.toString());
                if (StringUtils.hasText(gatewayToken)) {
                    headers.set("X-Gateway-Token", gatewayToken);
                }
                Map<String, Object> body = new LinkedHashMap<>();
                body.put("coordinates", req.getCoordinates());
                body.put("profile", StringUtils.hasText(req.getProfile()) ? req.getProfile() : "driving");

                String url = mapGatewayUrl.replaceAll("/+$", "") + "/api/v1/route/snap";
                ResponseEntity<Map> resp = restTemplate.exchange(url, HttpMethod.POST, new HttpEntity<>(body, headers), Map.class);
                if (resp.getStatusCode().is2xxSuccessful() && resp.getBody() != null) {
                    Map<String, Object> m = resp.getBody();
                    List<double[]> parsed = parseCoordList(m.get("coordinates"));
                    if (parsed.size() >= 2) {
                        double dist = m.get("distanceMeters") instanceof Number n ? n.doubleValue() : polylineMeters(parsed);
                        return SnapRouteResponse.builder()
                                .snapped(Boolean.TRUE.equals(m.get("snapped")))
                                .provider(String.valueOf(m.getOrDefault("provider", "osrm")))
                                .coordinates(parsed)
                                .distanceMeters(dist)
                                .warning(m.get("warning") != null ? String.valueOf(m.get("warning")) : null)
                                .build();
                    }
                }
            } catch (Exception ex) {
                log.warn("map-gateway snap-route fallback: {}", ex.getMessage());
            }
        }

        return SnapRouteResponse.builder()
                .snapped(false)
                .provider("freehand_fallback")
                .coordinates(req.getCoordinates())
                .distanceMeters(polylineMeters(req.getCoordinates()))
                .warning("Routing gateway unavailable; returned direct polyline.")
                .build();
    }

    @Transactional(readOnly = true)
    @SuppressWarnings("unchecked")
    public GeocodeResponse geocodeAddress(UUID projectId, String query) {
        UUID orgId = requireOrgId();
        if (projectId == null || !StringUtils.hasText(query)) {
            throw new IllegalArgumentException("projectId and query are required.");
        }
        resolveAndAuthorizeProject(orgId, projectId, "network.view");
        String trimmed = query.trim();

        // Fast-path: direct "lat, lng" coordinate parsing
        String[] parts = trimmed.split("[,\\s]+");
        if (parts.length == 2) {
            try {
                double lat = Double.parseDouble(parts[0]);
                double lng = Double.parseDouble(parts[1]);
                if (lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180) {
                    return GeocodeResponse.builder()
                            .lat(lat).lng(lng)
                            .formattedAddress(String.format(Locale.ROOT, "%.6f, %.6f", lat, lng))
                            .provider("coordinates")
                            .build();
                }
            } catch (NumberFormatException ignored) {
                // Continue to map-gateway forward geocoding
            }
        }

        if (restTemplate == null) {
            throw new IllegalStateException("Geocoding gateway client is not configured.");
        }
        HttpHeaders headers = new HttpHeaders();
        headers.set("X-Tenant-ID", orgId.toString());
        if (StringUtils.hasText(gatewayToken)) {
            headers.set("X-Gateway-Token", gatewayToken);
        }
        String encoded = java.net.URLEncoder.encode(trimmed, java.nio.charset.StandardCharsets.UTF_8);
        String url = mapGatewayUrl.replaceAll("/+$", "") + "/api/v1/geocode?address=" + encoded;
        ResponseEntity<Map> resp = restTemplate.exchange(url, HttpMethod.GET, new HttpEntity<>(headers), Map.class);
        if (resp.getStatusCode().is2xxSuccessful() && resp.getBody() != null) {
            Map<String, Object> m = resp.getBody();
            Object latObj = m.get("lat");
            Object lngObj = m.get("lng");
            if (latObj instanceof Number latN && lngObj instanceof Number lngN) {
                return GeocodeResponse.builder()
                        .lat(latN.doubleValue())
                        .lng(lngN.doubleValue())
                        .formattedAddress(String.valueOf(m.getOrDefault("formatted_address", trimmed)))
                        .provider(String.valueOf(m.getOrDefault("provider_used", "map-gateway")))
                        .build();
            }
        }
        throw new EntityNotFoundException("Location not found for query: " + trimmed);
    }

    @AuditRequired(action = "CAD_AS_BUILT_GEOMETRY_UPDATED", resourceType = "SPATIAL_ASSET", logGroup = "NETWORK", scope = "PROJECT", category = "INFRASTRUCTURE")
    public RedlineGeometryResponse updateAssetGeometry(RedlineGeometryRequest req) {
        UUID orgId = requireOrgId();
        if (req == null || req.getProjectId() == null || req.getAssetId() == null || !StringUtils.hasText(req.getAssetType())) {
            throw new IllegalArgumentException("projectId, assetType, and assetId are required.");
        }
        Project project = resolveAndAuthorizeProject(orgId, req.getProjectId(), "network.manage");
        String type = req.getAssetType().trim().toUpperCase(Locale.ROOT);

        if ("CABLE".equals(type)) {
            if (req.getCoordinates() == null || req.getCoordinates().size() < 2) {
                throw new IllegalArgumentException("Cable redline requires at least 2 coordinates.");
            }
            FiberCable cable = fiberCableRepository.findById(req.getAssetId())
                    .orElseThrow(() -> new EntityNotFoundException("Cable not found: " + req.getAssetId()));
            assertSameScope(orgId, project.getId(), cable.getOrganization(), cable.getProject());
            LineString line = toLineString(req.getCoordinates());
            double len = polylineMeters(req.getCoordinates());
            cable.setGeometry(line);
            cable.setGeometrySimple(null);
            cable.setLengthMeters(len);
            fiberCableRepository.save(cable);
            return RedlineGeometryResponse.builder()
                    .assetId(cable.getId()).assetType("CABLE").code(cable.getCode()).lengthMeters(len).build();
        }

        if ("ZONE".equals(type)) {
            if (cadZoneRepository == null) {
                throw new IllegalStateException("Zone repository is not available.");
            }
            if (req.getCoordinates() == null || req.getCoordinates().size() < 3) {
                throw new IllegalArgumentException("Zone redline requires at least 3 coordinates.");
            }
            CadZone zone = cadZoneRepository.findById(req.getAssetId())
                    .orElseThrow(() -> new EntityNotFoundException("Zone not found: " + req.getAssetId()));
            assertSameScope(orgId, project.getId(), zone.getOrganization(), zone.getProject());
            Polygon poly = toClosedPolygon(req.getCoordinates());
            List<double[]> closed = closeRing(req.getCoordinates());
            zone.setGeom(poly);
            zone.setPerimeterM(polylineMeters(closed));
            zone.setAreaSqm(polygonAreaSqm(closed));
            cadZoneRepository.save(zone);
            return RedlineGeometryResponse.builder()
                    .assetId(zone.getId()).assetType("ZONE").code(zone.getCode()).lengthMeters(zone.getPerimeterM()).build();
        }

        if (req.getLng() == null || req.getLat() == null) {
            throw new IllegalArgumentException("lng and lat are required for point asset redline.");
        }
        Point pt = toPoint(req.getLng(), req.getLat());

        if ("ANNOTATION".equals(type)) {
            if (cadAnnotationRepository == null) {
                throw new IllegalStateException("Annotation repository is not available.");
            }
            CadAnnotation ann = cadAnnotationRepository.findById(req.getAssetId())
                    .orElseThrow(() -> new EntityNotFoundException("Annotation not found: " + req.getAssetId()));
            assertSameScope(orgId, project.getId(), ann.getOrganization(), ann.getProject());
            ann.setGeom(pt);
            cadAnnotationRepository.save(ann);
            return RedlineGeometryResponse.builder()
                    .assetId(ann.getId()).assetType("ANNOTATION").code(ann.getCode()).lng(req.getLng()).lat(req.getLat()).build();
        }

        Point oldPt = null;
        RedlineGeometryResponse resp;
        switch (type) {
            case "POP" -> {
                NetworkPop pop = popRepository.findById(req.getAssetId())
                        .orElseThrow(() -> new EntityNotFoundException("POP not found: " + req.getAssetId()));
                assertSameScope(orgId, project.getId(), pop.getOrganization(), pop.getProject());
                oldPt = pop.getGeom();
                pop.setGeom(pt);
                popRepository.save(pop);
                resp = RedlineGeometryResponse.builder().assetId(pop.getId()).assetType("POP").code(pop.getCode()).lng(req.getLng()).lat(req.getLat()).build();
            }
            case "POLE" -> {
                NetworkPole pole = poleRepository.findById(req.getAssetId())
                        .orElseThrow(() -> new EntityNotFoundException("Pole not found: " + req.getAssetId()));
                assertSameScope(orgId, project.getId(), pole.getOrganization(), pole.getProject());
                oldPt = pole.getGeom();
                pole.setGeom(pt);
                poleRepository.save(pole);
                resp = RedlineGeometryResponse.builder().assetId(pole.getId()).assetType("POLE").code(pole.getCode()).lng(req.getLng()).lat(req.getLat()).build();
            }
            case "CLOSURE" -> {
                JointClosure jc = closureRepository.findById(req.getAssetId())
                        .orElseThrow(() -> new EntityNotFoundException("Joint Closure not found: " + req.getAssetId()));
                assertSameScope(orgId, project.getId(), jc.getOrganization(), jc.getProject());
                oldPt = jc.getGeom();
                jc.setGeom(pt);
                closureRepository.save(jc);
                resp = RedlineGeometryResponse.builder().assetId(jc.getId()).assetType("CLOSURE").code(jc.getCode()).lng(req.getLng()).lat(req.getLat()).build();
            }
            case "HOMEPASS" -> {
                Homepass hp = homepassRepository.findById(req.getAssetId())
                        .orElseThrow(() -> new EntityNotFoundException("Homepass not found: " + req.getAssetId()));
                assertSameScope(orgId, project.getId(), hp.getOrganization(), hp.getProject());
                oldPt = hp.getGeom();
                hp.setGeom(pt);
                homepassRepository.save(hp);
                resp = RedlineGeometryResponse.builder().assetId(hp.getId()).assetType("HOMEPASS").code(hp.getCode()).lng(req.getLng()).lat(req.getLat()).build();
            }
            case "ODC", "ODP", "OLT", "CUSTOMER" -> {
                NetworkNode node = networkNodeRepository.findById(req.getAssetId())
                        .orElseThrow(() -> new EntityNotFoundException("Network node not found: " + req.getAssetId()));
                assertSameScope(orgId, project.getId(), node.getOrganization(), node.getProject());
                oldPt = node.getGeom();
                node.setGeom(pt);
                networkNodeRepository.save(node);
                resp = RedlineGeometryResponse.builder().assetId(node.getId()).assetType(type).code(node.getCode()).lng(req.getLng()).lat(req.getLat()).build();
            }
            default -> throw new IllegalArgumentException("Unsupported assetType for redline: " + type);
        }
        stretchConnectedLiveCables(orgId, project.getId(), oldPt, pt);
        return resp;
    }

    @AuditRequired(action = "CAD_CABLE_SPLIT_AT_CLOSURE", resourceType = "FIBER_CABLE", logGroup = "NETWORK", scope = "PROJECT", category = "INFRASTRUCTURE")
    public SplitCableResponse splitCableAtClosure(SplitCableRequest req) {
        UUID orgId = requireOrgId();
        if (req == null || req.getProjectId() == null || req.getCableId() == null
                || req.getSplitLng() == null || req.getSplitLat() == null) {
            throw new IllegalArgumentException("projectId, cableId, splitLng, and splitLat are required.");
        }
        Project project = resolveAndAuthorizeProject(orgId, req.getProjectId(), "network.manage");
        FiberCable cable = fiberCableRepository.findById(req.getCableId())
                .orElseThrow(() -> new EntityNotFoundException("Cable not found: " + req.getCableId()));
        assertSameScope(orgId, project.getId(), cable.getOrganization(), cable.getProject());

        LineString geom = cable.getGeometry();
        if (geom == null || geom.getNumPoints() < 2) {
            throw new IllegalArgumentException("Target cable has no valid LineString geometry to split.");
        }

        Coordinate[] coords = geom.getCoordinates();
        double[] rawClick = new double[]{req.getSplitLng(), req.getSplitLat()};
        SegmentProjection projection = projectOntoNearestSegment(coords, rawClick);
        int bestSeg = projection.segmentIndex();
        double[] splitPt = new double[]{
                Math.round(projection.lng() * 1_000_000.0) / 1_000_000.0,
                Math.round(projection.lat() * 1_000_000.0) / 1_000_000.0
        };

        List<double[]> segA = new ArrayList<>();
        for (int i = 0; i <= bestSeg; i++) {
            segA.add(new double[]{coords[i].x, coords[i].y});
        }
        segA.add(splitPt);

        List<double[]> segB = new ArrayList<>();
        segB.add(splitPt);
        for (int i = bestSeg + 1; i < coords.length; i++) {
            segB.add(new double[]{coords[i].x, coords[i].y});
        }

        double lenA = polylineMeters(segA);
        double lenB = polylineMeters(segB);

        // 1. Update original cable to Segment A
        cable.setGeometry(toLineString(segA));
        cable.setGeometrySimple(null);
        cable.setLengthMeters(lenA);
        fiberCableRepository.save(cable);

        // 2. Create sibling cable Segment B
        String suffix = String.valueOf(System.currentTimeMillis() % 1000);
        String newCableCode = cable.getCode() + "-B" + suffix;
        FiberCableDto segBDto = new FiberCableDto();
        segBDto.setProjectId(project.getId());
        segBDto.setCode(newCableCode);
        segBDto.setCableType(StringUtils.hasText(cable.getRoadType()) ? cable.getRoadType() : "DISTRIBUTION");
        segBDto.setFiberCount(cable.getFiberCount() != null ? cable.getFiberCount() : 24);
        segBDto.setLengthMeters(lenB);
        segBDto.setStatus(StringUtils.hasText(cable.getStatus()) ? cable.getStatus() : "ACTIVE");
        segBDto.setCoordinates(segB);
        segBDto.setLastNote("Split from " + cable.getCode());
        FiberCableDto createdCableB = fiberCableService.createCable(segBDto);

        // 3. Create Joint Closure right at the split point
        String jcCode = StringUtils.hasText(req.getClosureCode())
                ? req.getClosureCode().trim().toUpperCase(Locale.ROOT)
                : "JC-SPL-" + suffix;
        String jcName = StringUtils.hasText(req.getClosureName()) ? req.getClosureName().trim() : jcCode;
        JointClosureDto createdJc = jointClosureService.createClosure(JointClosureDto.builder()
                .projectId(project.getId())
                .code(jcCode)
                .name(jcName)
                .closureType(StringUtils.hasText(req.getClosureType()) ? req.getClosureType() : "DOME")
                .coreCapacity(cable.getFiberCount() != null ? Math.max(24, cable.getFiberCount()) : 48)
                .status("ACTIVE")
                .lng(splitPt[0])
                .lat(splitPt[1])
                .notes("Split junction for " + cable.getCode() + " / " + newCableCode)
                .build());

        return SplitCableResponse.builder()
                .originalCableId(cable.getId())
                .originalCableCode(cable.getCode())
                .segmentAMeters(lenA)
                .newCableId(createdCableB.getId())
                .newCableCode(createdCableB.getCode())
                .segmentBMeters(lenB)
                .closureId(createdJc.getId())
                .closureCode(createdJc.getCode())
                .build();
    }

    private record SegmentProjection(int segmentIndex, double lng, double lat) {}

    private SegmentProjection projectOntoNearestSegment(Coordinate[] coords, double[] target) {
        int bestIdx = 0;
        double bestDist = Double.MAX_VALUE;
        double bestX = target[0];
        double bestY = target[1];
        for (int i = 0; i < coords.length - 1; i++) {
            double x1 = coords[i].x;
            double y1 = coords[i].y;
            double x2 = coords[i + 1].x;
            double y2 = coords[i + 1].y;
            double dx = x2 - x1;
            double dy = y2 - y1;
            double lenSq = dx * dx + dy * dy;
            double t = lenSq < 1e-12 ? 0.0 : Math.max(0.0, Math.min(1.0, ((target[0] - x1) * dx + (target[1] - y1) * dy) / lenSq));
            double projX = x1 + t * dx;
            double projY = y1 + t * dy;
            double d = (target[0] - projX) * (target[0] - projX) + (target[1] - projY) * (target[1] - projY);
            if (d < bestDist) {
                bestDist = d;
                bestIdx = i;
                bestX = projX;
                bestY = projY;
            }
        }
        return new SegmentProjection(bestIdx, bestX, bestY);
    }

    @Transactional(readOnly = true)
    public Map<String, Object> getLiveAssetGeometry(UUID projectId, String assetType, UUID assetId) {
        UUID orgId = requireOrgId();
        resolveAndAuthorizeProject(orgId, projectId, "network.view");
        String type = assetType == null ? "" : assetType.trim().toUpperCase(Locale.ROOT);
        if ("CABLE".equals(type)) {
            FiberCable cable = fiberCableRepository.findById(assetId)
                    .orElseThrow(() -> new EntityNotFoundException("Cable not found: " + assetId));
            assertSameScope(orgId, projectId, cable.getOrganization(), cable.getProject());
            LineString ls = cable.getGeometry();
            List<double[]> coords = new ArrayList<>();
            if (ls != null) {
                for (Coordinate c : ls.getCoordinates()) coords.add(new double[]{c.x, c.y});
            }
            Map<String, Object> out = new LinkedHashMap<>();
            out.put("assetId", cable.getId());
            out.put("assetType", "CABLE");
            out.put("code", cable.getCode());
            out.put("fiberCount", cable.getFiberCount());
            out.put("roadType", cable.getRoadType());
            out.put("coordinates", coords);
            return out;
        }
        if ("ZONE".equals(type)) {
            if (cadZoneRepository == null) throw new IllegalStateException("Zone repository is not available.");
            CadZone zone = cadZoneRepository.findById(assetId)
                    .orElseThrow(() -> new EntityNotFoundException("Zone not found: " + assetId));
            assertSameScope(orgId, projectId, zone.getOrganization(), zone.getProject());
            List<double[]> coords = new ArrayList<>();
            if (zone.getGeom() != null) {
                Coordinate[] ring = zone.getGeom().getExteriorRing().getCoordinates();
                int len = ring.length > 1 && ring[0].equals2D(ring[ring.length - 1]) ? ring.length - 1 : ring.length;
                for (int i = 0; i < len; i++) coords.add(new double[]{ring[i].x, ring[i].y});
            }
            Map<String, Object> out = new LinkedHashMap<>();
            out.put("assetId", zone.getId());
            out.put("assetType", "ZONE");
            out.put("code", zone.getCode());
            out.put("name", zone.getName());
            out.put("zoneType", zone.getZoneType());
            out.put("fillColor", zone.getFillColor());
            out.put("coordinates", coords);
            return out;
        }
        throw new IllegalArgumentException("Unsupported live geometry checkout type: " + type);
    }

    private void stretchConnectedLiveCables(UUID orgId, UUID projectId, Point oldPt, Point newPt) {
        if (entityManager == null || oldPt == null || newPt == null) return;
        if (Math.abs(oldPt.getX() - newPt.getX()) < 1e-7 && Math.abs(oldPt.getY() - newPt.getY()) < 1e-7) return;
        String updateStart = "UPDATE network_edges " +
                "SET geom = ST_SetPoint(geom, 0, ST_SetSRID(ST_MakePoint(?5, ?6), 4326)), " +
                "    length_meters = ROUND(ST_Length(ST_SetPoint(geom, 0, ST_SetSRID(ST_MakePoint(?5, ?6), 4326))::geography)::numeric, 1)::double precision, " +
                "    geometry_simple = NULL, updated_at = NOW() " +
                "WHERE organization_id = ?1 AND project_id = ?2 AND deleted_at IS NULL " +
                "  AND ST_DWithin(ST_StartPoint(geom)::geography, ST_SetSRID(ST_MakePoint(?3, ?4), 4326)::geography, 3.0)";
        String updateEnd = "UPDATE network_edges " +
                "SET geom = ST_SetPoint(geom, ST_NPoints(geom) - 1, ST_SetSRID(ST_MakePoint(?5, ?6), 4326)), " +
                "    length_meters = ROUND(ST_Length(ST_SetPoint(geom, ST_NPoints(geom) - 1, ST_SetSRID(ST_MakePoint(?5, ?6), 4326))::geography)::numeric, 1)::double precision, " +
                "    geometry_simple = NULL, updated_at = NOW() " +
                "WHERE organization_id = ?1 AND project_id = ?2 AND deleted_at IS NULL " +
                "  AND ST_DWithin(ST_EndPoint(geom)::geography, ST_SetSRID(ST_MakePoint(?3, ?4), 4326)::geography, 3.0)";
        entityManager.createNativeQuery(updateStart)
                .setParameter(1, orgId).setParameter(2, projectId)
                .setParameter(3, oldPt.getX()).setParameter(4, oldPt.getY())
                .setParameter(5, newPt.getX()).setParameter(6, newPt.getY())
                .executeUpdate();
        entityManager.createNativeQuery(updateEnd)
                .setParameter(1, orgId).setParameter(2, projectId)
                .setParameter(3, oldPt.getX()).setParameter(4, oldPt.getY())
                .setParameter(5, newPt.getX()).setParameter(6, newPt.getY())
                .executeUpdate();
    }

    private static List<double[]> closeRing(List<double[]> raw) {
        List<double[]> ring = new ArrayList<>(raw);
        double[] first = ring.get(0);
        double[] last = ring.get(ring.size() - 1);
        if (Math.abs(first[0] - last[0]) > 1e-7 || Math.abs(first[1] - last[1]) > 1e-7) {
            ring.add(new double[]{first[0], first[1]});
        }
        return ring;
    }

    private static Polygon toClosedPolygon(List<double[]> raw) {
        List<double[]> closed = closeRing(raw);
        Coordinate[] arr = new Coordinate[closed.size()];
        for (int i = 0; i < closed.size(); i++) {
            arr[i] = new Coordinate(closed.get(i)[0], closed.get(i)[1]);
        }
        Polygon poly = GEOM_FACTORY.createPolygon(arr);
        poly.setSRID(4326);
        return poly;
    }

    private static double polygonAreaSqm(List<double[]> closed) {
        if (closed.size() < 4) return 0.0;
        double refLat = 0.0;
        for (int i = 0; i < closed.size() - 1; i++) refLat += closed.get(i)[1];
        refLat /= (closed.size() - 1);
        double mLat = 111_320.0;
        double mLng = 111_320.0 * Math.max(0.05, Math.cos(Math.toRadians(refLat)));
        double sum = 0.0;
        for (int i = 0; i < closed.size() - 1; i++) {
            double x1 = closed.get(i)[0] * mLng;
            double y1 = closed.get(i)[1] * mLat;
            double x2 = closed.get(i + 1)[0] * mLng;
            double y2 = closed.get(i + 1)[1] * mLat;
            sum += (x1 * y2 - x2 * y1);
        }
        return Math.round(Math.abs(sum) * 5.0) / 10.0;
    }

    private static Point toPoint(double lng, double lat) {
        Point p = GEOM_FACTORY.createPoint(new Coordinate(lng, lat));
        p.setSRID(4326);
        return p;
    }

    private static LineString toLineString(List<double[]> coords) {
        Coordinate[] arr = new Coordinate[coords.size()];
        for (int i = 0; i < coords.size(); i++) {
            arr[i] = new Coordinate(coords.get(i)[0], coords.get(i)[1]);
        }
        LineString line = GEOM_FACTORY.createLineString(arr);
        line.setSRID(4326);
        return line;
    }

    private static double polylineMeters(List<double[]> coords) {
        double total = 0;
        for (int i = 1; i < coords.size(); i++) {
            double[] a = coords.get(i - 1);
            double[] b = coords.get(i);
            double lat1 = Math.toRadians(a[1]);
            double lat2 = Math.toRadians(b[1]);
            double dLat = Math.toRadians(b[1] - a[1]);
            double dLng = Math.toRadians(b[0] - a[0]);
            double h = Math.sin(dLat / 2) * Math.sin(dLat / 2)
                    + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
            total += 2 * 6371000.0 * Math.asin(Math.min(1.0, Math.sqrt(h)));
        }
        return Math.round(total * 10.0) / 10.0;
    }

    private static List<double[]> parseCoordList(Object raw) {
        if (!(raw instanceof List<?> list)) return List.of();
        List<double[]> out = new ArrayList<>();
        for (Object item : list) {
            if (item instanceof List<?> pair && pair.size() >= 2
                    && pair.get(0) instanceof Number n0 && pair.get(1) instanceof Number n1) {
                out.add(new double[]{n0.doubleValue(), n1.doubleValue()});
            }
        }
        return out;
    }

    private void assertSameScope(UUID orgId, UUID projectId, com.company.ftthgis.domain.tenant.entity.Organization entityOrg, Project entityProject) {
        if (entityOrg == null || !orgId.equals(entityOrg.getId())
                || entityProject == null || !projectId.equals(entityProject.getId())) {
            throw new AccessDeniedException("Asset does not belong to current organization/project.");
        }
    }

    private Project resolveAndAuthorizeProject(UUID orgId, UUID projectId, String permission) {
        Project project = projectRepository.findById(projectId)
                .orElseThrow(() -> new EntityNotFoundException("Project not found: " + projectId));
        if (project.getOrganization() == null || !orgId.equals(project.getOrganization().getId())) {
            throw new AccessDeniedException("Project does not belong to current organization.");
        }
        if (spatialSecurityEvaluator != null && !spatialSecurityEvaluator.hasProjectPermission(projectId, permission)) {
            throw new AccessDeniedException("Insufficient project permission: " + permission);
        }
        return project;
    }

    private UUID requireOrgId() {
        UUID orgId = OrganizationContext.getOrganizationId();
        if (orgId == null) throw new AccessDeniedException("Organization context is required.");
        return orgId;
    }
}
