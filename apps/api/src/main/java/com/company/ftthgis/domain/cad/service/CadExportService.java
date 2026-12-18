package com.company.ftthgis.domain.cad.service;

import com.company.ftthgis.config.security.SpatialSecurityEvaluator;
import com.company.ftthgis.config.tenant.OrganizationContext;
import com.company.ftthgis.domain.cad.entity.CadDesignWorkspace;
import com.company.ftthgis.domain.cad.repository.CadDesignWorkspaceRepository;
import com.company.ftthgis.domain.cad.service.CadGeoPackageWriter.ExportFeature;
import com.company.ftthgis.domain.cad.service.CadGeoPackageWriter.LayerSpec;
import com.company.ftthgis.domain.tenant.entity.Project;
import com.company.ftthgis.domain.tenant.repository.ProjectRepository;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.persistence.EntityNotFoundException;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.locationtech.jts.geom.*;
import org.locationtech.jts.io.WKBReader;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.util.StringUtils;
import org.springframework.web.server.ResponseStatusException;

import java.nio.charset.StandardCharsets;
import java.util.*;

@Service
@RequiredArgsConstructor
@Transactional(readOnly = true)
@Slf4j
public class CadExportService {

    private static final int MAX_FEATURES_PER_LAYER = 10_000;
    private static final GeometryFactory GF = new GeometryFactory(new PrecisionModel(), 4326);
    private static final List<String> LAYER_ORDER = List.of(
            "pops", "olts", "odcs", "odps", "poles", "closures", "homepasses", "cables", "zones", "annotations"
    );

    private final ProjectRepository projectRepository;
    private final CadDesignWorkspaceRepository workspaceRepository;
    private final ObjectMapper objectMapper;

    @Autowired(required = false)
    private SpatialSecurityEvaluator spatialSecurityEvaluator;

    @Autowired(required = false)
    private JdbcTemplate jdbcTemplate;

    public record ExportPayload(byte[] bytes, String contentType, String filename) {}

    public static List<String> layerOrder() {
        return LAYER_ORDER;
    }

    public Project resolveAuthorizedProject(UUID orgId, UUID projectId) {
        Project project = projectRepository.findById(projectId)
                .filter(p -> p.getOrganization() != null && orgId.equals(p.getOrganization().getId()))
                .orElseThrow(() -> new EntityNotFoundException("Project not found: " + projectId));
        if (spatialSecurityEvaluator != null
                && !spatialSecurityEvaluator.isCurrentUserPlatformAdmin()
                && !spatialSecurityEvaluator.hasProjectPermission(projectId, "network.view")) {
            throw new AccessDeniedException("Missing project permission: network.view");
        }
        return project;
    }

    public List<Project> listAuthorizedProjects(UUID orgId) {
        return projectRepository.findByOrganizationId(orgId).stream()
                .filter(p -> p.getId() != null)
                .filter(p -> spatialSecurityEvaluator == null
                        || spatialSecurityEvaluator.isCurrentUserPlatformAdmin()
                        || spatialSecurityEvaluator.hasProjectPermission(p.getId(), "network.view"))
                .sorted(Comparator.comparing(p -> p.getName() != null ? p.getName().toLowerCase(Locale.ROOT) : ""))
                .toList();
    }

    public Map<String, List<ExportFeature>> collectProjectBuckets(
            UUID orgId, UUID projectId, String draftJson, boolean includeLive, boolean includeDraft) {
        Map<String, List<ExportFeature>> buckets = new LinkedHashMap<>();
        for (String layer : LAYER_ORDER) {
            buckets.put(layer, new ArrayList<>());
        }
        if (includeLive && jdbcTemplate != null) {
            loadLiveLayers(orgId, projectId, buckets);
        }
        if (includeDraft && StringUtils.hasText(draftJson)) {
            loadDraftFeatures(draftJson, buckets);
        }
        return buckets;
    }

    public ExportPayload exportProject(UUID projectId, UUID workspaceId, String format, boolean includeLive, boolean includeDraft) {
        UUID orgId = OrganizationContext.getOrganizationId();
        if (orgId == null) {
            throw new AccessDeniedException("Organization context is required.");
        }
        Project project = projectRepository.findById(projectId)
                .filter(p -> p.getOrganization() != null && orgId.equals(p.getOrganization().getId()))
                .orElseThrow(() -> new EntityNotFoundException("Project not found: " + projectId));
        if (spatialSecurityEvaluator != null
                && !spatialSecurityEvaluator.isCurrentUserPlatformAdmin()
                && !spatialSecurityEvaluator.hasProjectPermission(projectId, "network.view")) {
            throw new AccessDeniedException("Missing project permission: network.view");
        }

        String fmt = StringUtils.hasText(format) ? format.trim().toLowerCase(Locale.ROOT) : "geojson";
        if (!Set.of("geojson", "kml", "gpkg").contains(fmt)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Unsupported export format. Use geojson, kml, or gpkg.");
        }

        Map<String, List<ExportFeature>> buckets = new LinkedHashMap<>();
        for (String layer : LAYER_ORDER) {
            buckets.put(layer, new ArrayList<>());
        }

        if (includeLive && jdbcTemplate != null) {
            loadLiveLayers(orgId, projectId, buckets);
        }

        String baseName = sanitizeFileStem(project.getName(), "project");
        if (includeDraft && workspaceId != null) {
            CadDesignWorkspace ws = workspaceRepository.findByIdAndOrganizationId(workspaceId, orgId)
                    .filter(w -> w.getProject() != null && projectId.equals(w.getProject().getId()))
                    .orElseThrow(() -> new EntityNotFoundException("CAD workspace not found: " + workspaceId));
            baseName = sanitizeFileStem(ws.getCode(), baseName);
            loadDraftFeatures(ws.getDraftJson(), buckets);
        }

        try {
            return switch (fmt) {
                case "gpkg" -> {
                    Map<String, String> types = CadGeoPackageWriter.layerGeometryTypes();
                    List<LayerSpec> specs = LAYER_ORDER.stream()
                            .map(l -> new LayerSpec(l, types.get(l), buckets.get(l)))
                            .toList();
                    yield new ExportPayload(
                            CadGeoPackageWriter.write(specs),
                            "application/geopackage+sqlite3",
                            baseName + ".gpkg"
                    );
                }
                case "kml" -> new ExportPayload(
                        buildKml(baseName, buckets).getBytes(StandardCharsets.UTF_8),
                        "application/vnd.google-earth.kml+xml",
                        baseName + ".kml"
                );
                default -> new ExportPayload(
                        buildGeoJson(buckets).getBytes(StandardCharsets.UTF_8),
                        "application/geo+json",
                        baseName + ".geojson"
                );
            };
        } catch (Exception e) {
            log.error("Failed to export project {} as {}", projectId, fmt, e);
            throw new ResponseStatusException(HttpStatus.INTERNAL_SERVER_ERROR, "Failed to generate " + fmt + " export.");
        }
    }

    private void loadLiveLayers(UUID orgId, UUID projectId, Map<String, List<ExportFeature>> buckets) {
        WKBReader reader = new WKBReader(GF);
        queryLayer(reader, buckets.get("pops"), "pops",
                "SELECT id::text, code, name, status, site_type AS category, NULL::text AS parent_code, NULL::int AS fiber_count, NULL::double precision AS length_meters, NULL::double precision AS area_sqm, ST_AsBinary(ST_Force2D(geom)) " +
                "FROM network_pops WHERE organization_id=? AND project_id=? AND deleted_at IS NULL AND geom IS NOT NULL LIMIT ?", orgId, projectId);
        queryLayer(reader, buckets.get("olts"), "olts",
                "SELECT n.id::text, n.code, COALESCE(o.name, n.code), n.status, o.vendor AS category, p.code AS parent_code, NULL::int, NULL::double precision, NULL::double precision, ST_AsBinary(ST_Force2D(n.geom)) " +
                "FROM network_nodes n JOIN olt o ON o.id=n.id LEFT JOIN network_pops p ON p.id=o.pop_id " +
                "WHERE n.organization_id=? AND n.project_id=? AND n.deleted_at IS NULL AND n.geom IS NOT NULL LIMIT ?", orgId, projectId);
        queryLayer(reader, buckets.get("odcs"), "odcs",
                "SELECT n.id::text, n.code, COALESCE(c.name, n.code), n.status, 'ODC' AS category, pn.code AS parent_code, c.capacity, NULL::double precision, NULL::double precision, ST_AsBinary(ST_Force2D(n.geom)) " +
                "FROM network_nodes n JOIN odc c ON c.id=n.id LEFT JOIN network_nodes pn ON pn.id=c.olt_id " +
                "WHERE n.organization_id=? AND n.project_id=? AND n.deleted_at IS NULL AND n.geom IS NOT NULL LIMIT ?", orgId, projectId);
        queryLayer(reader, buckets.get("odps"), "odps",
                "SELECT n.id::text, n.code, n.code, n.status, 'ODP' AS category, cn.code AS parent_code, d.total_port, NULL::double precision, NULL::double precision, ST_AsBinary(ST_Force2D(n.geom)) " +
                "FROM network_nodes n JOIN odp d ON d.id=n.id LEFT JOIN network_nodes cn ON cn.id=d.odc_id " +
                "WHERE n.organization_id=? AND n.project_id=? AND n.deleted_at IS NULL AND n.geom IS NOT NULL LIMIT ?", orgId, projectId);
        queryLayer(reader, buckets.get("poles"), "poles",
                "SELECT id::text, code, name, status, ownership_type AS category, structure_type AS parent_code, NULL::int, height_meters, NULL::double precision, ST_AsBinary(ST_Force2D(geom)) " +
                "FROM network_poles WHERE organization_id=? AND project_id=? AND deleted_at IS NULL AND geom IS NOT NULL LIMIT ?", orgId, projectId);
        queryLayer(reader, buckets.get("closures"), "closures",
                "SELECT jc.id::text, jc.code, jc.name, jc.status, jc.closure_type AS category, pl.code AS parent_code, jc.core_capacity, NULL::double precision, NULL::double precision, ST_AsBinary(ST_Force2D(jc.geom)) " +
                "FROM joint_closures jc LEFT JOIN network_poles pl ON pl.id=jc.pole_id " +
                "WHERE jc.organization_id=? AND jc.project_id=? AND jc.deleted_at IS NULL AND jc.geom IS NOT NULL LIMIT ?", orgId, projectId);
        queryLayer(reader, buckets.get("homepasses"), "homepasses",
                "SELECT hp.id::text, hp.code, hp.name, hp.status, hp.building_type AS category, dn.code AS parent_code, NULL::int, hp.estimated_drop_meters, NULL::double precision, ST_AsBinary(ST_Force2D(hp.geom)) " +
                "FROM homepasses hp LEFT JOIN network_nodes dn ON dn.id=hp.nearest_odp_id " +
                "WHERE hp.organization_id=? AND hp.project_id=? AND hp.deleted_at IS NULL AND hp.geom IS NOT NULL LIMIT ?", orgId, projectId);
        queryLayer(reader, buckets.get("cables"), "cables",
                "SELECT id::text, code, code, status, road_type AS category, NULL::text, fiber_count, length_meters, NULL::double precision, ST_AsBinary(ST_Force2D(geom)) " +
                "FROM network_edges WHERE organization_id=? AND project_id=? AND deleted_at IS NULL AND geom IS NOT NULL LIMIT ?", orgId, projectId);
        queryLayer(reader, buckets.get("zones"), "zones",
                "SELECT id::text, code, name, fill_color AS status, zone_type AS category, NULL::text, NULL::int, perimeter_m, area_sqm, ST_AsBinary(ST_Force2D(geom)) " +
                "FROM cad_zones WHERE organization_id=? AND project_id=? AND deleted_at IS NULL AND geom IS NOT NULL LIMIT ?", orgId, projectId);
        queryLayer(reader, buckets.get("annotations"), "annotations",
                "SELECT id::text, code, title, 'ACTIVE' AS status, category, photo_object_key AS parent_code, NULL::int, NULL::double precision, NULL::double precision, ST_AsBinary(ST_Force2D(geom)) " +
                "FROM cad_annotations WHERE organization_id=? AND project_id=? AND deleted_at IS NULL AND geom IS NOT NULL LIMIT ?", orgId, projectId);
    }

    private void queryLayer(WKBReader reader, List<ExportFeature> target, String layer, String sql, UUID orgId, UUID projectId) {
        jdbcTemplate.query(sql, ps -> {
            ps.setObject(1, orgId);
            ps.setObject(2, projectId);
            ps.setInt(3, MAX_FEATURES_PER_LAYER);
        }, rs -> {
            byte[] wkb = rs.getBytes(10);
            Geometry geom = null;
            if (wkb != null && wkb.length > 0) {
                try {
                    geom = reader.read(wkb);
                    geom.setSRID(4326);
                } catch (Exception ignored) {
                    return;
                }
            }
            if (geom == null) return;
            target.add(new ExportFeature(
                    rs.getString(1),
                    layer,
                    "LIVE",
                    rs.getString(2),
                    rs.getString(3),
                    rs.getString(4),
                    rs.getString(5),
                    rs.getString(6),
                    rs.getObject(7) != null ? rs.getInt(7) : null,
                    rs.getObject(8) != null ? rs.getDouble(8) : null,
                    rs.getObject(9) != null ? rs.getDouble(9) : null,
                    geom,
                    null
            ));
        });
    }

    private void loadDraftFeatures(String draftJson, Map<String, List<ExportFeature>> buckets) {
        if (!StringUtils.hasText(draftJson)) return;
        try {
            JsonNode arr = objectMapper.readTree(draftJson);
            if (!arr.isArray()) return;
            for (JsonNode n : arr) {
                String kind = n.path("kind").asText("").toLowerCase(Locale.ROOT);
                String id = n.path("id").asText(UUID.randomUUID().toString());
                String code = n.path("code").asText("");
                String name = n.path("name").asText(n.path("title").asText(code));
                if ("cable".equals(kind)) {
                    LineString ls = parseLine(n.path("coordinates"));
                    if (ls != null) {
                        buckets.get("cables").add(new ExportFeature(
                                id, "cables", "DRAFT", code, name, "DRAFT",
                                n.path("cableTier").asText("distribution").toUpperCase(Locale.ROOT),
                                n.path("fromRefCode").asText(null),
                                n.path("fiberCount").isInt() ? n.path("fiberCount").asInt() : null,
                                n.path("lengthMeters").isNumber() ? n.path("lengthMeters").asDouble() : null,
                                null, ls, null));
                    }
                } else if ("zone".equals(kind)) {
                    Polygon poly = parsePolygon(n.path("coordinates"));
                    if (poly != null) {
                        buckets.get("zones").add(new ExportFeature(
                                id, "zones", "DRAFT", code, name, n.path("fillColor").asText("#38bdf8"),
                                n.path("zoneType").asText("CLUSTER_BOUNDARY"), null, null,
                                n.path("perimeterM").isNumber() ? n.path("perimeterM").asDouble() : null,
                                n.path("areaSqm").isNumber() ? n.path("areaSqm").asDouble() : null,
                                poly, null));
                    }
                } else if ("annotation".equals(kind)) {
                    Point pt = parsePoint(n);
                    if (pt != null) {
                        buckets.get("annotations").add(new ExportFeature(
                                id, "annotations", "DRAFT", code, name, "DRAFT",
                                n.path("category").asText("SURVEY_NOTE"),
                                n.path("photoObjectKey").asText(null), null, null, null, pt, null));
                    }
                } else {
                    String layer = switch (kind) {
                        case "pop" -> "pops";
                        case "olt" -> "olts";
                        case "odc" -> "odcs";
                        case "odp" -> "odps";
                        case "pole" -> "poles";
                        case "closure" -> "closures";
                        case "homepass" -> "homepasses";
                        default -> null;
                    };
                    if (layer != null) {
                        Point pt = parsePoint(n);
                        if (pt != null) {
                            buckets.get(layer).add(new ExportFeature(
                                    id, layer, "DRAFT", code, name, "DRAFT",
                                    n.path("ownershipType").asText(kind.toUpperCase(Locale.ROOT)),
                                    n.path("parentRefCode").asText(null),
                                    n.path("totalPort").isInt() ? n.path("totalPort").asInt() : null,
                                    null, null, pt, null));
                        }
                    }
                }
            }
        } catch (Exception e) {
            log.warn("Could not parse draft_json during export: {}", e.getMessage());
        }
    }

    private Point parsePoint(JsonNode n) {
        JsonNode coords = n.path("coordinates");
        if (coords.isArray() && coords.size() >= 2 && coords.get(0).isNumber() && coords.get(1).isNumber()) {
            Point p = GF.createPoint(new Coordinate(coords.get(0).asDouble(), coords.get(1).asDouble()));
            p.setSRID(4326);
            return p;
        }
        return null;
    }

    private LineString parseLine(JsonNode coords) {
        List<Coordinate> list = readCoordList(coords);
        if (list.size() < 2) return null;
        LineString ls = GF.createLineString(list.toArray(new Coordinate[0]));
        ls.setSRID(4326);
        return ls;
    }

    private Polygon parsePolygon(JsonNode coords) {
        List<Coordinate> list = readCoordList(coords);
        if (list.size() < 3) return null;
        if (!list.get(0).equals2D(list.get(list.size() - 1))) {
            list.add(new Coordinate(list.get(0)));
        }
        if (list.size() < 4) return null;
        Polygon poly = GF.createPolygon(list.toArray(new Coordinate[0]));
        poly.setSRID(4326);
        return poly;
    }

    private List<Coordinate> readCoordList(JsonNode coords) {
        List<Coordinate> out = new ArrayList<>();
        if (coords != null && coords.isArray()) {
            for (JsonNode c : coords) {
                if (c.isArray() && c.size() >= 2 && c.get(0).isNumber() && c.get(1).isNumber()) {
                    out.add(new Coordinate(c.get(0).asDouble(), c.get(1).asDouble()));
                }
            }
        }
        return out;
    }

    private String buildGeoJson(Map<String, List<ExportFeature>> buckets) throws Exception {
        List<Map<String, Object>> features = new ArrayList<>();
        for (List<ExportFeature> list : buckets.values()) {
            for (ExportFeature f : list) {
                Map<String, Object> props = new LinkedHashMap<>();
                props.put("id", f.id());
                props.put("layer", f.layer());
                props.put("source", f.source());
                props.put("code", f.code());
                props.put("name", f.name());
                props.put("status", f.status());
                props.put("category", f.category());
                if (f.parentCode() != null) props.put("parent_code", f.parentCode());
                if (f.fiberCount() != null) props.put("fiber_count", f.fiberCount());
                if (f.lengthMeters() != null) props.put("length_meters", f.lengthMeters());
                if (f.areaSqm() != null) props.put("area_sqm", f.areaSqm());

                Map<String, Object> feat = new LinkedHashMap<>();
                feat.put("type", "Feature");
                feat.put("geometry", geometryToGeoJsonMap(f.geometry()));
                feat.put("properties", props);
                features.add(feat);
            }
        }
        return objectMapper.writeValueAsString(Map.of("type", "FeatureCollection", "features", features));
    }

    private Map<String, Object> geometryToGeoJsonMap(Geometry g) {
        if (g instanceof Point p) {
            return Map.of("type", "Point", "coordinates", List.of(p.getX(), p.getY()));
        }
        if (g instanceof LineString ls) {
            return Map.of("type", "LineString", "coordinates", coordsToList(ls.getCoordinates()));
        }
        if (g instanceof Polygon poly) {
            return Map.of("type", "Polygon", "coordinates", List.of(coordsToList(poly.getExteriorRing().getCoordinates())));
        }
        Coordinate c = g.getCoordinate();
        return Map.of("type", "Point", "coordinates", List.of(c.x, c.y));
    }

    private List<List<Double>> coordsToList(Coordinate[] coords) {
        List<List<Double>> out = new ArrayList<>(coords.length);
        for (Coordinate c : coords) {
            out.add(List.of(c.x, c.y));
        }
        return out;
    }

    private String buildKml(String docName, Map<String, List<ExportFeature>> buckets) {
        StringBuilder sb = new StringBuilder(4096);
        sb.append("<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n");
        sb.append("<kml xmlns=\"http://www.opengis.net/kml/2.2\"><Document>\n");
        sb.append("<name>").append(xmlEsc(docName)).append("</name>\n");
        for (Map.Entry<String, List<ExportFeature>> e : buckets.entrySet()) {
            if (e.getValue().isEmpty()) continue;
            sb.append("<Folder><name>").append(xmlEsc(e.getKey().toUpperCase(Locale.ROOT))).append("</name>\n");
            for (ExportFeature f : e.getValue()) {
                sb.append("<Placemark><name>").append(xmlEsc(StringUtils.hasText(f.code()) ? f.code() : f.name())).append("</name>");
                sb.append("<ExtendedData>");
                appendKmlData(sb, "layer", f.layer());
                appendKmlData(sb, "source", f.source());
                appendKmlData(sb, "status", f.status());
                appendKmlData(sb, "category", f.category());
                if (f.parentCode() != null) appendKmlData(sb, "parent_code", f.parentCode());
                if (f.fiberCount() != null) appendKmlData(sb, "fiber_count", String.valueOf(f.fiberCount()));
                sb.append("</ExtendedData>");
                Geometry g = f.geometry();
                if (g instanceof Point p) {
                    sb.append("<Point><coordinates>").append(p.getX()).append(',').append(p.getY()).append(",0</coordinates></Point>");
                } else if (g instanceof LineString ls) {
                    sb.append("<LineString><coordinates>").append(kmlCoords(ls.getCoordinates())).append("</coordinates></LineString>");
                } else if (g instanceof Polygon poly) {
                    sb.append("<Polygon><outerBoundaryIs><LinearRing><coordinates>")
                            .append(kmlCoords(poly.getExteriorRing().getCoordinates()))
                            .append("</coordinates></LinearRing></outerBoundaryIs></Polygon>");
                }
                sb.append("</Placemark>\n");
            }
            sb.append("</Folder>\n");
        }
        sb.append("</Document></kml>\n");
        return sb.toString();
    }

    private void appendKmlData(StringBuilder sb, String name, String value) {
        if (value == null) return;
        sb.append("<Data name=\"").append(xmlEsc(name)).append("\"><value>").append(xmlEsc(value)).append("</value></Data>");
    }

    private String kmlCoords(Coordinate[] coords) {
        StringBuilder sb = new StringBuilder();
        for (int i = 0; i < coords.length; i++) {
            if (i > 0) sb.append(' ');
            sb.append(coords[i].x).append(',').append(coords[i].y).append(",0");
        }
        return sb.toString();
    }

    private String xmlEsc(String s) {
        if (s == null) return "";
        return s.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;").replace("\"", "&quot;");
    }

    private String sanitizeFileStem(String raw, String fallback) {
        if (!StringUtils.hasText(raw)) return fallback;
        String clean = raw.trim().replaceAll("[^a-zA-Z0-9_-]", "_").replaceAll("_+", "_");
        return clean.isBlank() ? fallback : clean.substring(0, Math.min(clean.length(), 64));
    }
}
