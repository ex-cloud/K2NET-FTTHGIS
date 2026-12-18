package com.company.ftthgis.domain.cad.service;

import com.company.ftthgis.config.tenant.OrganizationContext;
import com.company.ftthgis.domain.cad.entity.CadDesignWorkspace;
import com.company.ftthgis.domain.cad.repository.CadDesignWorkspaceRepository;
import com.company.ftthgis.domain.cad.service.CadGeoPackageWriter.ExportFeature;
import com.company.ftthgis.domain.tenant.entity.Project;
import com.company.ftthgis.service.TenantPackageSubscriptionService;
import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.persistence.EntityNotFoundException;
import lombok.RequiredArgsConstructor;
import org.locationtech.jts.geom.*;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.core.io.ClassPathResource;
import org.springframework.http.HttpStatus;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.util.StringUtils;
import org.springframework.web.server.ResponseStatusException;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.util.*;
import java.util.zip.ZipEntry;
import java.util.zip.ZipOutputStream;

/**
 * Service backing OGC API - Features Core (WFS 3.0) and QGIS Desktop Sync (Pull/Styles/Plugin ZIP).
 * Enforces strict tenant/project isolation and {@code feature.gis.qgis_sync} entitlement
 * ({@code PKG_QGIS_DESKTOP_SYNC} — included in PRO/ENTERPRISE, add-on for STARTER).
 */
@Service
@RequiredArgsConstructor
@Transactional(readOnly = true)
public class QgisSyncService {

    public static final String QGIS_PACKAGE_CODE = "PKG_QGIS_DESKTOP_SYNC";
    public static final String QGIS_FEATURE_KEY = "feature.gis.qgis_sync";
    private static final int DEFAULT_LIMIT = 500;
    private static final int MAX_LIMIT = 2500;
    private static final List<String> PLUGIN_FILES = List.of(
            "metadata.txt",
            "__init__.py",
            "api_client.py",
            "layer_mapper.py",
            "dock_widget.py",
            "k2net_sync.py"
    );

    private static final List<String> CONFORMANCE_CLASSES = List.of(
            "http://www.opengis.net/spec/ogcapi-features-1/1.0/conf/core",
            "http://www.opengis.net/spec/ogcapi-features-1/1.0/conf/oas30",
            "http://www.opengis.net/spec/ogcapi-features-1/1.0/conf/geojson"
    );

    private final CadExportService cadExportService;
    private final CadDesignWorkspaceRepository workspaceRepository;
    private final ObjectMapper objectMapper;

    @Autowired(required = false)
    private TenantPackageSubscriptionService packageSubscriptionService;

    public boolean isEntitled(UUID orgId) {
        return packageSubscriptionService == null
                || packageSubscriptionService.hasActiveFeature(orgId, QGIS_FEATURE_KEY);
    }

    public void assertEntitled(UUID orgId) {
        if (!isEntitled(orgId)) {
            throw new ResponseStatusException(HttpStatus.PAYMENT_REQUIRED,
                    "QGIS Desktop Live Sync requires PKG_QGIS_DESKTOP_SYNC (included in PRO/ENTERPRISE, or add-on for STARTER).");
        }
    }

    public Map<String, Object> getSyncStatus(UUID projectId) {
        UUID orgId = requireOrgId();
        Project project = cadExportService.resolveAuthorizedProject(orgId, projectId);
        List<CadDesignWorkspace> workspaces = workspaceRepository
                .findByOrganizationIdAndProjectIdOrderByUpdatedAtDesc(orgId, projectId);
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("entitled", isEntitled(orgId));
        out.put("packageCode", QGIS_PACKAGE_CODE);
        out.put("featureKey", QGIS_FEATURE_KEY);
        out.put("projectId", project.getId());
        out.put("projectName", project.getName());
        out.put("workspaceCount", workspaces.size());
        return out;
    }

    public List<Map<String, Object>> listProjects() {
        UUID orgId = requireOrgId();
        assertEntitled(orgId);
        List<Map<String, Object>> out = new ArrayList<>();
        for (Project p : cadExportService.listAuthorizedProjects(orgId)) {
            Map<String, Object> row = new LinkedHashMap<>();
            row.put("id", p.getId());
            row.put("code", p.getCode());
            row.put("name", p.getName());
            row.put("status", p.getStatus() != null ? p.getStatus().name() : "ACTIVE");
            out.add(row);
        }
        return out;
    }

    public Map<String, Object> getLandingPage(UUID projectId, String baseUrl) {
        UUID orgId = requireOrgId();
        assertEntitled(orgId);
        Project project = cadExportService.resolveAuthorizedProject(orgId, projectId);
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("title", "K2NET FTTH GIS — " + project.getName());
        out.put("description", "OGC API - Features (WFS 3.0) read-only live stream for project " + project.getName());
        out.put("links", List.of(
                link(baseUrl, "self", "application/json", "This document"),
                link(baseUrl + "/api", "service-desc", "application/vnd.oai.openapi+json;version=3.0", "OpenAPI 3.0 API definition"),
                link(baseUrl + "/conformance", "conformance", "application/json", "OGC API conformance classes"),
                link(baseUrl + "/collections", "data", "application/json", "Feature collections")
        ));
        return out;
    }

    public Map<String, Object> getOpenApiSpec(UUID projectId, String baseUrl) {
        UUID orgId = requireOrgId();
        assertEntitled(orgId);
        Project project = cadExportService.resolveAuthorizedProject(orgId, projectId);
        Map<String, Object> limitParam = Map.of(
                "name", "limit",
                "in", "query",
                "required", false,
                "schema", Map.of("type", "integer", "minimum", 1, "maximum", MAX_LIMIT, "default", DEFAULT_LIMIT)
        );
        Map<String, Object> bboxParam = Map.of(
                "name", "bbox",
                "in", "query",
                "required", false,
                "style", "form",
                "explode", false,
                "schema", Map.of("type", "array", "minItems", 4, "maxItems", 6, "items", Map.of("type", "number"))
        );
        Map<String, Object> paths = new LinkedHashMap<>();
        Map<String, Object> okJson = Map.of("200", Map.of("description", "OK"));
        paths.put("/", Map.of("get", Map.of("summary", "Landing page", "responses", okJson)));
        paths.put("/api", Map.of("get", Map.of("summary", "OpenAPI definition", "responses", okJson)));
        paths.put("/conformance", Map.of("get", Map.of("summary", "Conformance classes", "responses", okJson)));
        paths.put("/collections", Map.of("get", Map.of("summary", "Feature collections", "responses", okJson)));
        for (String layer : CadExportService.layerOrder()) {
            paths.put("/collections/" + layer, Map.of("get", Map.of("summary", "Collection " + layer, "responses", okJson)));
            paths.put("/collections/" + layer + "/items", Map.of("get", Map.of(
                    "summary", "Items for " + layer,
                    "parameters", List.of(
                            Map.of("$ref", "#/components/parameters/limit"),
                            Map.of("$ref", "#/components/parameters/bbox")
                    ),
                    "responses", okJson
            )));
        }
        Map<String, Object> spec = new LinkedHashMap<>();
        spec.put("openapi", "3.0.3");
        spec.put("info", Map.of("title", "K2NET FTTH GIS OGC API — " + project.getName(), "version", "1.0.0"));
        spec.put("servers", List.of(Map.of("url", baseUrl)));
        spec.put("paths", paths);
        spec.put("components", Map.of("parameters", Map.of("limit", limitParam, "bbox", bboxParam)));
        return spec;
    }

    public Map<String, Object> getConformance(UUID projectId) {
        UUID orgId = requireOrgId();
        assertEntitled(orgId);
        cadExportService.resolveAuthorizedProject(orgId, projectId);
        return Map.of("conformsTo", CONFORMANCE_CLASSES);
    }

    public Map<String, Object> getCollections(UUID projectId, String baseUrl) {
        UUID orgId = requireOrgId();
        assertEntitled(orgId);
        cadExportService.resolveAuthorizedProject(orgId, projectId);
        List<Map<String, Object>> collections = new ArrayList<>();
        for (String layer : CadExportService.layerOrder()) {
            collections.add(buildCollectionMeta(layer, baseUrl));
        }
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("links", List.of(link(baseUrl + "/collections", "self", "application/json", "Collections")));
        out.put("collections", collections);
        return out;
    }

    public Map<String, Object> getCollection(UUID projectId, String collectionId, String baseUrl) {
        UUID orgId = requireOrgId();
        assertEntitled(orgId);
        cadExportService.resolveAuthorizedProject(orgId, projectId);
        String layer = validateCollection(collectionId);
        return buildCollectionMeta(layer, baseUrl);
    }

    public Map<String, Object> getCollectionItems(
            UUID projectId, String collectionId, String bboxRaw, Integer limitRaw, Integer offsetRaw, String baseUrl) {
        UUID orgId = requireOrgId();
        assertEntitled(orgId);
        cadExportService.resolveAuthorizedProject(orgId, projectId);
        String layer = validateCollection(collectionId);

        int limit = limitRaw == null ? DEFAULT_LIMIT : Math.max(1, Math.min(limitRaw, MAX_LIMIT));
        int offset = offsetRaw == null ? 0 : Math.max(0, offsetRaw);
        Envelope bbox = parseBbox(bboxRaw);

        Map<String, List<ExportFeature>> buckets = cadExportService.collectProjectBuckets(orgId, projectId, null, true, false);
        List<ExportFeature> all = buckets.getOrDefault(layer, List.of());
        List<ExportFeature> filtered = bbox == null ? all : all.stream()
                .filter(f -> f.geometry() != null && bbox.intersects(f.geometry().getEnvelopeInternal()))
                .toList();

        int matched = filtered.size();
        int from = Math.min(offset, matched);
        int to = Math.min(from + limit, matched);
        List<Map<String, Object>> items = new ArrayList<>(to - from);
        for (int i = from; i < to; i++) {
            items.add(toGeoJsonFeature(filtered.get(i)));
        }

        String itemsBase = baseUrl + "/collections/" + layer + "/items";
        List<Map<String, String>> links = new ArrayList<>();
        links.add(link(itemsBase + "?limit=" + limit + "&offset=" + offset, "self", "application/geo+json", "This page"));
        links.add(link(baseUrl + "/collections/" + layer, "collection", "application/json", "Collection metadata"));
        if (to < matched) {
            links.add(link(itemsBase + "?limit=" + limit + "&offset=" + to, "next", "application/geo+json", "Next page"));
        }

        Map<String, Object> fc = new LinkedHashMap<>();
        fc.put("type", "FeatureCollection");
        fc.put("numberMatched", matched);
        fc.put("numberReturned", items.size());
        fc.put("features", items);
        fc.put("links", links);
        return fc;
    }

    public Map<String, Object> pullWorkspaceBundle(UUID projectId, UUID workspaceId) {
        UUID orgId = requireOrgId();
        assertEntitled(orgId);
        cadExportService.resolveAuthorizedProject(orgId, projectId);
        CadDesignWorkspace ws = workspaceRepository.findByIdAndOrganizationId(workspaceId, orgId)
                .filter(w -> w.getProject() != null && projectId.equals(w.getProject().getId()))
                .orElseThrow(() -> new EntityNotFoundException("CAD workspace not found: " + workspaceId));

        Map<String, List<ExportFeature>> liveBuckets = cadExportService.collectProjectBuckets(orgId, projectId, null, true, false);
        Map<String, List<ExportFeature>> draftBuckets = cadExportService.collectProjectBuckets(orgId, projectId, ws.getDraftJson(), false, true);

        Map<String, Object> liveLayers = new LinkedHashMap<>();
        Map<String, Object> draftLayers = new LinkedHashMap<>();
        for (String layer : CadExportService.layerOrder()) {
            liveLayers.put(layer, wrapFeatureCollection(liveBuckets.getOrDefault(layer, List.of())));
            draftLayers.put(layer, wrapFeatureCollection(draftBuckets.getOrDefault(layer, List.of())));
        }

        Object rawDraft = List.of();
        if (StringUtils.hasText(ws.getDraftJson())) {
            try {
                rawDraft = objectMapper.readValue(ws.getDraftJson(), Object.class);
            } catch (Exception ignored) {
                rawDraft = List.of();
            }
        }

        Map<String, Object> out = new LinkedHashMap<>();
        out.put("projectId", projectId);
        out.put("workspaceId", ws.getId());
        out.put("workspaceCode", ws.getCode());
        out.put("workspaceName", ws.getName());
        out.put("status", ws.getStatus());
        out.put("updatedAt", ws.getUpdatedAt());
        out.put("live", liveLayers);
        out.put("draft", draftLayers);
        out.put("rawDraftItems", rawDraft);
        return out;
    }

    public byte[] buildStylesZip() throws IOException {
        UUID orgId = requireOrgId();
        assertEntitled(orgId);
        try (ByteArrayOutputStream baos = new ByteArrayOutputStream();
             ZipOutputStream zos = new ZipOutputStream(baos, StandardCharsets.UTF_8)) {
            for (String layer : CadExportService.layerOrder()) {
                zos.putNextEntry(new ZipEntry("k2net_styles/" + layer + ".qml"));
                zos.write(QgisQmlStyleGenerator.generateQml(layer).getBytes(StandardCharsets.UTF_8));
                zos.closeEntry();
            }
            zos.finish();
            return baos.toByteArray();
        }
    }

    public byte[] buildPluginZip() throws IOException {
        UUID orgId = requireOrgId();
        assertEntitled(orgId);
        try (ByteArrayOutputStream baos = new ByteArrayOutputStream();
             ZipOutputStream zos = new ZipOutputStream(baos, StandardCharsets.UTF_8)) {
            for (String file : PLUGIN_FILES) {
                ClassPathResource res = new ClassPathResource("qgis-plugin/k2net_sync/" + file);
                if (!res.exists()) continue;
                zos.putNextEntry(new ZipEntry("k2net_sync/" + file));
                try (InputStream is = res.getInputStream()) {
                    is.transferTo(zos);
                }
                zos.closeEntry();
            }
            zos.finish();
            return baos.toByteArray();
        }
    }

    public String getLayerQml(String collectionId) {
        UUID orgId = requireOrgId();
        assertEntitled(orgId);
        String layer = validateCollection(collectionId);
        return QgisQmlStyleGenerator.generateQml(layer);
    }

    private Map<String, Object> buildCollectionMeta(String layer, String baseUrl) {
        Map<String, Object> col = new LinkedHashMap<>();
        col.put("id", layer);
        col.put("title", "K2NET " + layer.toUpperCase(Locale.ROOT));
        col.put("itemType", "feature");
        col.put("crs", List.of("http://www.opengis.net/def/crs/OGC/1.3/CRS84"));
        col.put("extent", Map.of("spatial", Map.of("bbox", List.of(List.of(-180.0, -90.0, 180.0, 90.0)))));
        col.put("links", List.of(
                link(baseUrl + "/collections/" + layer, "self", "application/json", layer),
                link(baseUrl + "/collections/" + layer + "/items", "items", "application/geo+json", layer + " items")
        ));
        return col;
    }

    private Map<String, Object> wrapFeatureCollection(List<ExportFeature> list) {
        List<Map<String, Object>> feats = new ArrayList<>(list.size());
        for (ExportFeature f : list) feats.add(toGeoJsonFeature(f));
        return Map.of("type", "FeatureCollection", "features", feats);
    }

    private Map<String, Object> toGeoJsonFeature(ExportFeature f) {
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
        feat.put("id", f.id());
        feat.put("geometry", geometryToMap(f.geometry()));
        feat.put("properties", props);
        return feat;
    }

    private Map<String, Object> geometryToMap(Geometry g) {
        if (g == null) return null;
        if (g instanceof Point p) {
            return Map.of("type", "Point", "coordinates", List.of(p.getX(), p.getY()));
        }
        if (g instanceof LineString ls) {
            List<List<Double>> pts = new ArrayList<>();
            for (Coordinate c : ls.getCoordinates()) pts.add(List.of(c.x, c.y));
            return Map.of("type", "LineString", "coordinates", pts);
        }
        if (g instanceof Polygon poly) {
            List<List<Double>> ring = new ArrayList<>();
            for (Coordinate c : poly.getExteriorRing().getCoordinates()) ring.add(List.of(c.x, c.y));
            return Map.of("type", "Polygon", "coordinates", List.of(ring));
        }
        return null;
    }

    private Envelope parseBbox(String raw) {
        if (!StringUtils.hasText(raw)) return null;
        String[] parts = raw.split(",");
        if (parts.length != 4 && parts.length != 6) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Invalid bbox parameter. Expected minx,miny,maxx,maxy.");
        }
        try {
            double minX = Double.parseDouble(parts[0].trim());
            double minY = Double.parseDouble(parts[1].trim());
            double maxX = Double.parseDouble(parts[parts.length == 6 ? 3 : 2].trim());
            double maxY = Double.parseDouble(parts[parts.length == 6 ? 4 : 3].trim());
            return new Envelope(minX, maxX, minY, maxY);
        } catch (NumberFormatException ex) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Invalid bbox coordinates.");
        }
    }

    private String validateCollection(String raw) {
        String layer = raw == null ? "" : raw.trim().toLowerCase(Locale.ROOT);
        if (layer.endsWith(".qml")) layer = layer.substring(0, layer.length() - 4);
        if (!CadExportService.layerOrder().contains(layer)) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Unknown collection: " + raw);
        }
        return layer;
    }

    private static Map<String, String> link(String href, String rel, String type, String title) {
        Map<String, String> m = new LinkedHashMap<>();
        m.put("href", href);
        m.put("rel", rel);
        m.put("type", type);
        m.put("title", title);
        return m;
    }

    private UUID requireOrgId() {
        UUID orgId = OrganizationContext.getOrganizationId();
        if (orgId == null) throw new AccessDeniedException("Organization context is required.");
        return orgId;
    }
}
