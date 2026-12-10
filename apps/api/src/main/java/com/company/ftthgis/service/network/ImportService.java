package com.company.ftthgis.service.network;

import com.company.ftthgis.domain.network.dto.ImportConflictDto;
import com.company.ftthgis.domain.network.entity.FiberCable;
import com.company.ftthgis.domain.network.entity.NetworkNode;
import com.company.ftthgis.domain.network.entity.ODC;
import com.company.ftthgis.domain.network.entity.ODP;
import com.company.ftthgis.domain.network.repository.FiberCableRepository;
import com.company.ftthgis.domain.network.repository.NetworkNodeRepository;
import com.company.ftthgis.domain.network.repository.ODCRepository;
import com.company.ftthgis.domain.network.repository.ODPRepository;
import com.company.ftthgis.domain.tenant.entity.Organization;
import com.company.ftthgis.domain.tenant.entity.Project;
import com.company.ftthgis.domain.tenant.repository.ProjectRepository;
import com.company.ftthgis.service.ProjectQuotaService;
import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.persistence.EntityManager;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.locationtech.jts.geom.Coordinate;
import org.locationtech.jts.geom.GeometryFactory;
import org.locationtech.jts.geom.LineString;
import org.locationtech.jts.geom.Point;
import org.locationtech.jts.geom.PrecisionModel;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.multipart.MultipartFile;

import java.util.*;

@Service
@RequiredArgsConstructor
@Slf4j
public class ImportService {

    private static final int MAX_IMPORT_FEATURES = 5000;
    private static final Set<Integer> ALLOWED_SRIDS = Set.of(
            4326, 3857,
            // Indonesia & regional UTM zones (South & North)
            32746, 32747, 32748, 32749, 32750, 32751, 32752, 32753, 32754,
            32646, 32647, 32648, 32649, 32650, 32651, 32652, 32653, 32654
    );

    private final NetworkNodeRepository nodeRepository;
    private final ODPRepository odpRepository;
    private final ProjectRepository projectRepository;
    private final ProjectQuotaService projectQuotaService;
    private final ObjectMapper objectMapper;
    private final EntityManager entityManager;

    @Autowired(required = false)
    private ODCRepository odcRepository;

    @Autowired(required = false)
    private FiberCableRepository fiberCableRepository;

    private final GeometryFactory geometryFactory = new GeometryFactory(new PrecisionModel(), 4326);

    @Transactional
    public Map<String, Object> processGeoJson(UUID projectId, MultipartFile file, boolean dryRun, String resolutionsJson) throws Exception {
        return processGeoJsonFromStream(projectId, file.getInputStream(), dryRun, resolutionsJson);
    }

    @Transactional
    public Map<String, Object> processGeoJsonFromStream(UUID projectId, java.io.InputStream inputStream, boolean dryRun, String resolutionsJson) throws Exception {
        Project project = projectRepository.findById(projectId)
                .orElseThrow(() -> new RuntimeException("Project not found: " + projectId));
        Organization org = project.getOrganization();
        UUID orgId = org != null ? org.getId() : null;

        Map<String, String> resolutions = new HashMap<>();
        if (resolutionsJson != null && !resolutionsJson.isBlank()) {
            resolutions = objectMapper.readValue(resolutionsJson, new TypeReference<Map<String, String>>() {});
        }

        JsonNode root = objectMapper.readTree(inputStream);
        JsonNode features = root.get("features");
        int sourceSrid = detectAndValidateSrid(root);

        if (features == null || !features.isArray()) {
            throw new RuntimeException("Invalid GeoJSON: No 'features' array found");
        }
        if (features.size() > MAX_IMPORT_FEATURES) {
            throw new IllegalArgumentException("GeoJSON exceeds maximum allowed feature count (" + MAX_IMPORT_FEATURES + ").");
        }

        List<ODC> newOdcs = new ArrayList<>();
        List<ODP> newOdps = new ArrayList<>();
        List<FiberCable> newCables = new ArrayList<>();
        int nodesIgnored = 0;
        int overwrittenCount = 0;

        for (JsonNode feature : features) {
            JsonNode geometryNode = feature.get("geometry");
            JsonNode properties = feature.get("properties");
            if (geometryNode == null || properties == null) {
                nodesIgnored++;
                continue;
            }

            String geomType = geometryNode.path("type").asText("");
            String code = extractCode(properties);
            String name = extractText(properties, "name", code);
            String assetType = detectAssetType(geomType, properties);
            String resolution = resolutions.getOrDefault(code, "SKIP");

            if ("Point".equalsIgnoreCase(geomType)) {
                Point point = parsePoint(geometryNode.get("coordinates"), sourceSrid);
                if (point == null) {
                    nodesIgnored++;
                    continue;
                }

                Optional<NetworkNode> existingNode = findScopedNode(orgId, projectId, code);
                if (existingNode.isPresent()) {
                    NetworkNode existing = existingNode.get();
                    boolean sameProject = existing.getProject() != null && projectId.equals(existing.getProject().getId());
                    if ("OVERWRITE".equalsIgnoreCase(resolution) && sameProject) {
                        if (!dryRun) {
                            nodeRepository.delete(existing);
                            nodeRepository.flush();
                        }
                        overwrittenCount++;
                    } else {
                        if (!sameProject && "OVERWRITE".equalsIgnoreCase(resolution)) {
                            log.warn("Blocked cross-project/cross-tenant OVERWRITE attempt for code '{}' targeting project {}", code, projectId);
                        }
                        nodesIgnored++;
                        continue;
                    }
                }

                if ("ODC".equalsIgnoreCase(assetType) && odcRepository != null) {
                    ODC odc = new ODC();
                    odc.setCode(code);
                    odc.setName(name);
                    odc.setCapacity(extractInt(properties, "capacity", 48));
                    odc.setUsedCapacity(0);
                    odc.setGeom(point);
                    odc.setProject(project);
                    if (org != null) odc.setOrganization(org);
                    odc.setStatus("ACTIVE");
                    odc.setHealthStatus("GOOD");
                    newOdcs.add(odc);
                } else {
                    ODP odp = new ODP();
                    odp.setCode(code);
                    odp.setTotalPort(extractInt(properties, "portCapacity", extractInt(properties, "totalPort", 16)));
                    odp.setUsedPort(0);
                    odp.setGeom(point);
                    odp.setProject(project);
                    if (org != null) odp.setOrganization(org);
                    odp.setStatus("ACTIVE");
                    odp.setHealthStatus("GOOD");
                    newOdps.add(odp);
                }
            } else if ("LineString".equalsIgnoreCase(geomType) && fiberCableRepository != null) {
                LineString line = parseLineString(geometryNode.get("coordinates"), sourceSrid);
                if (line == null) {
                    nodesIgnored++;
                    continue;
                }

                Optional<FiberCable> existingCable = findScopedCable(orgId, projectId, code);
                if (existingCable.isPresent()) {
                    FiberCable existing = existingCable.get();
                    boolean sameProject = existing.getProject() != null && projectId.equals(existing.getProject().getId());
                    if ("OVERWRITE".equalsIgnoreCase(resolution) && sameProject) {
                        if (!dryRun) {
                            fiberCableRepository.delete(existing);
                            fiberCableRepository.flush();
                        }
                        overwrittenCount++;
                    } else {
                        nodesIgnored++;
                        continue;
                    }
                }

                FiberCable cable = new FiberCable();
                cable.setCode(code);
                cable.setGeometry(line);
                cable.setFiberCount(extractFiberCount(properties));
                cable.setLengthMeters(computeLineLengthMeters(line));
                cable.setProject(project);
                if (org != null) cable.setOrganization(org);
                cable.setStatus("ACTIVE");
                newCables.add(cable);
            } else {
                nodesIgnored++;
            }
        }

        if (!dryRun) {
            if (!newOdps.isEmpty()) {
                if (projectQuotaService != null && org != null) {
                    projectQuotaService.assertCanAllocateOdps(org, newOdps.size());
                }
                odpRepository.saveAll(newOdps);
            }
            if (!newOdcs.isEmpty() && odcRepository != null) {
                if (projectQuotaService != null && org != null) {
                    projectQuotaService.assertCanCreateOdc(org);
                }
                odcRepository.saveAll(newOdcs);
            }
            if (!newCables.isEmpty() && fiberCableRepository != null) {
                fiberCableRepository.saveAll(newCables);
            }
        }

        int totalImported = newOdcs.size() + newOdps.size() + newCables.size();
        String importStatus = totalImported == 0
                ? "NO_CHANGES"
                : (nodesIgnored > 0 ? "PARTIAL" : "SUCCESS");

        Map<String, Object> summary = new HashMap<>();
        summary.put("totalFeatures", features.size());
        summary.put("importedNodes", totalImported);
        summary.put("importedOdcs", newOdcs.size());
        summary.put("importedOdps", newOdps.size());
        summary.put("importedCables", newCables.size());
        summary.put("overwrittenNodes", overwrittenCount);
        summary.put("ignoredNodes", nodesIgnored);
        summary.put("status", importStatus);
        summary.put("dryRun", dryRun);
        summary.put("projectName", project.getName());

        return summary;
    }

    @Transactional(readOnly = true)
    public Map<String, Object> analyzeImport(UUID projectId, java.io.InputStream inputStream) throws Exception {
        JsonNode root = objectMapper.readTree(inputStream);
        JsonNode features = root.get("features");

        if (features == null || !features.isArray()) {
            throw new RuntimeException("Invalid GeoJSON: No 'features' array found");
        }
        if (features.size() > MAX_IMPORT_FEATURES) {
            throw new IllegalArgumentException("GeoJSON exceeds maximum allowed feature count (" + MAX_IMPORT_FEATURES + ").");
        }

        Project project = projectRepository.findById(projectId).orElse(null);
        Organization org = project != null ? project.getOrganization() : null;
        UUID orgId = org != null ? org.getId() : null;

        List<ImportConflictDto> conflicts = new ArrayList<>();
        List<Map<String, Object>> previewItems = new ArrayList<>();
        int validCount = 0;
        int invalidCount = 0;
        int odcCount = 0;
        int odpCount = 0;
        int cableCount = 0;

        for (JsonNode feature : features) {
            JsonNode properties = feature.get("properties");
            JsonNode geometryNode = feature.get("geometry");
            if (properties == null || geometryNode == null) {
                invalidCount++;
                continue;
            }

            String geomType = geometryNode.path("type").asText("");
            String code = extractCode(properties);
            String name = extractText(properties, "name", code);
            String assetType = detectAssetType(geomType, properties);

            Map<String, Object> item = new LinkedHashMap<>();
            item.put("code", code);
            item.put("name", name);
            item.put("assetType", assetType);
            item.put("geometryType", geomType);

            if ("Point".equalsIgnoreCase(geomType)) {
                Point p = parsePoint(geometryNode.get("coordinates"), 4326);
                if (p == null) {
                    invalidCount++;
                    item.put("coordinatesSummary", "Invalid coordinates");
                    item.put("validationStatus", "INVALID_COORDS");
                    item.put("canOverwrite", false);
                    item.put("message", "Point coordinates missing or out of WGS84 bounds.");
                    previewItems.add(item);
                    continue;
                }
                item.put("coordinatesSummary", String.format(Locale.US, "%.5f, %.5f", p.getY(), p.getX()));

                Optional<NetworkNode> existingNode = findScopedNode(orgId, projectId, code);
                if (existingNode.isPresent()) {
                    NetworkNode node = existingNode.get();
                    boolean sameProject = node.getProject() != null && projectId.equals(node.getProject().getId());
                    String conflictType = sameProject ? "DUPLICATE_CODE" : "CODE_UNAVAILABLE";
                    String msg = sameProject
                            ? "Asset with code " + code + " already exists in this project."
                            : "Asset code " + code + " is already in use and cannot be overwritten.";
                    conflicts.add(ImportConflictDto.builder()
                            .code(code)
                            .type(sameProject ? node.getClass().getSimpleName() : "RESERVED")
                            .conflictType(conflictType)
                            .message(msg)
                            .existingData(sameProject ? Map.of("status", String.valueOf(node.getStatus()), "projectId", projectId) : Map.of())
                            .newData(Map.of("code", code))
                            .build());
                    item.put("validationStatus", conflictType);
                    item.put("canOverwrite", sameProject);
                    item.put("message", msg);
                    previewItems.add(item);
                    continue;
                }

                if ("ODC".equalsIgnoreCase(assetType)) odcCount++;
                else odpCount++;
                validCount++;
                item.put("validationStatus", "READY");
                item.put("canOverwrite", false);
                item.put("message", "Ready to import into project");
                previewItems.add(item);
            } else if ("LineString".equalsIgnoreCase(geomType)) {
                LineString line = parseLineString(geometryNode.get("coordinates"), 4326);
                if (line == null) {
                    invalidCount++;
                    item.put("coordinatesSummary", "Invalid polyline");
                    item.put("validationStatus", "INVALID_COORDS");
                    item.put("canOverwrite", false);
                    item.put("message", "LineString requires at least 2 valid coordinate pairs.");
                    previewItems.add(item);
                    continue;
                }
                double meters = computeLineLengthMeters(line);
                int fiberCount = extractFiberCount(properties);
                item.put("coordinatesSummary", String.format(Locale.US, "%.0f m (%d pts • %dc)", meters, line.getNumPoints(), fiberCount));

                Optional<FiberCable> existingCable = findScopedCable(orgId, projectId, code);
                if (existingCable.isPresent()) {
                    FiberCable c = existingCable.get();
                    boolean sameProject = c.getProject() != null && projectId.equals(c.getProject().getId());
                    String conflictType = sameProject ? "DUPLICATE_CODE" : "CODE_UNAVAILABLE";
                    String msg = sameProject
                            ? "Fiber cable " + code + " already exists in this project."
                            : "Cable code " + code + " is already in use and cannot be overwritten.";
                    conflicts.add(ImportConflictDto.builder()
                            .code(code)
                            .type(sameProject ? "FiberCable" : "RESERVED")
                            .conflictType(conflictType)
                            .message(msg)
                            .existingData(sameProject ? Map.of("status", String.valueOf(c.getStatus()), "projectId", projectId) : Map.of())
                            .newData(Map.of("code", code))
                            .build());
                    item.put("validationStatus", conflictType);
                    item.put("canOverwrite", sameProject);
                    item.put("message", msg);
                    previewItems.add(item);
                    continue;
                }

                cableCount++;
                validCount++;
                item.put("validationStatus", "READY");
                item.put("canOverwrite", false);
                item.put("message", "Ready to import fiber cable");
                previewItems.add(item);
            } else {
                invalidCount++;
                item.put("coordinatesSummary", geomType);
                item.put("validationStatus", "UNSUPPORTED_GEOM");
                item.put("canOverwrite", false);
                item.put("message", "Unsupported geometry type: " + geomType);
                previewItems.add(item);
            }
        }

        Map<String, Object> quotaImpact = buildQuotaImpact(org, odpCount, odcCount);

        Map<String, Object> result = new HashMap<>();
        result.put("totalFeatures", features.size());
        result.put("validCount", validCount);
        result.put("invalidCount", invalidCount);
        result.put("conflictCount", conflicts.size());
        result.put("conflicts", conflicts);
        result.put("countsByType", Map.of("odc", odcCount, "odp", odpCount, "cable", cableCount));
        result.put("previewItems", previewItems);
        result.put("quotaImpact", quotaImpact);

        return result;
    }

    private Optional<NetworkNode> findScopedNode(UUID orgId, UUID projectId, String code) {
        if (orgId != null && projectId != null) {
            Optional<NetworkNode> scoped = nodeRepository.findFirstByOrganizationIdAndProjectIdAndCode(orgId, projectId, code);
            if (scoped.isPresent()) {
                return scoped;
            }
        }
        return nodeRepository.findByCode(code);
    }

    private Optional<FiberCable> findScopedCable(UUID orgId, UUID projectId, String code) {
        if (fiberCableRepository == null) return Optional.empty();
        if (orgId != null && projectId != null) {
            Optional<FiberCable> scoped = fiberCableRepository.findFirstByOrganizationIdAndProjectIdAndCode(orgId, projectId, code);
            if (scoped.isPresent()) {
                return scoped;
            }
        }
        return fiberCableRepository.findByCode(code);
    }

    private Map<String, Object> buildQuotaImpact(Organization org, int incomingOdps, int incomingOdcs) {
        Map<String, Object> quota = new LinkedHashMap<>();
        if (org == null || projectQuotaService == null) {
            quota.put("usedOdps", 0);
            quota.put("maxOdps", 0);
            quota.put("remainingOdps", 0);
            quota.put("incomingOdps", incomingOdps);
            quota.put("exceedsOdpQuota", false);
            quota.put("usedOdcs", 0);
            quota.put("maxOdcs", 0);
            quota.put("remainingOdcs", 0);
            quota.put("incomingOdcs", incomingOdcs);
            quota.put("exceedsOdcQuota", false);
            return quota;
        }
        int maxOdps = projectQuotaService.getEffectiveMaxOdps(org);
        long usedOdps = projectQuotaService.getUsedBillableOdps(org.getId());
        long remainingOdps = Math.max(0, maxOdps - usedOdps);
        int maxOdcs = projectQuotaService.getEffectiveMaxOdcs(org);
        long usedOdcs = projectQuotaService.getUsedOdcs(org.getId());
        long remainingOdcs = Math.max(0, maxOdcs - usedOdcs);

        quota.put("usedOdps", usedOdps);
        quota.put("maxOdps", maxOdps);
        quota.put("remainingOdps", remainingOdps);
        quota.put("incomingOdps", incomingOdps);
        quota.put("exceedsOdpQuota", incomingOdps > remainingOdps && maxOdps > 0);
        quota.put("usedOdcs", usedOdcs);
        quota.put("maxOdcs", maxOdcs);
        quota.put("remainingOdcs", remainingOdcs);
        quota.put("incomingOdcs", incomingOdcs);
        quota.put("exceedsOdcQuota", incomingOdcs > remainingOdcs && maxOdcs > 0);
        return quota;
    }

    private int detectAndValidateSrid(JsonNode root) {
        int sourceSrid = 4326;
        if (root.has("crs")) {
            JsonNode crs = root.get("crs");
            if (crs.has("properties") && crs.get("properties").has("name")) {
                String crsName = crs.get("properties").get("name").asText();
                if (crsName.contains("EPSG::")) {
                    int parsedSrid = Integer.parseInt(crsName.split("EPSG::")[1].trim());
                    if (!ALLOWED_SRIDS.contains(parsedSrid)) {
                        throw new IllegalArgumentException("Unsupported CRS SRID: EPSG:" + parsedSrid);
                    }
                    sourceSrid = parsedSrid;
                    log.info("Detected custom CRS: EPSG:{}", sourceSrid);
                }
            }
        }
        return sourceSrid;
    }

    private String extractCode(JsonNode properties) {
        if (properties.has("code") && !properties.get("code").asText("").isBlank()) {
            return properties.get("code").asText().trim();
        }
        if (properties.has("name") && !properties.get("name").asText("").isBlank()) {
            return properties.get("name").asText().trim();
        }
        return "IMPORT-" + UUID.randomUUID().toString().substring(0, 8).toUpperCase(Locale.ROOT);
    }

    private String extractText(JsonNode properties, String field, String fallback) {
        if (properties.has(field) && !properties.get(field).asText("").isBlank()) {
            return properties.get(field).asText().trim();
        }
        return fallback;
    }

    private int extractInt(JsonNode properties, String field, int fallback) {
        if (properties.has(field) && properties.get(field).isNumber()) {
            int v = properties.get(field).asInt(fallback);
            return v > 0 ? v : fallback;
        }
        return fallback;
    }

    private int extractFiberCount(JsonNode properties) {
        if (properties.has("fiberCount") && properties.get("fiberCount").isNumber()) {
            int v = properties.get("fiberCount").asInt(24);
            return v > 0 ? v : 24;
        }
        String text = (extractText(properties, "description", "") + " " + extractText(properties, "name", "")).toLowerCase(Locale.ROOT);
        for (int cores : new int[]{288, 144, 96, 48, 24, 12, 6, 4, 2}) {
            if (text.contains(cores + "c") || text.contains(cores + " core")) {
                return cores;
            }
        }
        return 24;
    }

    private String detectAssetType(String geomType, JsonNode properties) {
        if ("LineString".equalsIgnoreCase(geomType)) {
            return "CABLE";
        }
        String explicitType = extractText(properties, "type", "").toUpperCase(Locale.ROOT);
        String folder = extractText(properties, "folder", "").toUpperCase(Locale.ROOT);
        String code = extractText(properties, "code", "").toUpperCase(Locale.ROOT);
        if ("ODC".equals(explicitType) || folder.contains("ODC") || folder.contains("CLOSURE") || code.startsWith("ODC-")) {
            return "ODC";
        }
        return "ODP";
    }

    private Point parsePoint(JsonNode coords, int sourceSrid) {
        if (coords == null || !coords.isArray() || coords.size() < 2) {
            return null;
        }
        double lng = coords.get(0).asDouble(Double.NaN);
        double lat = coords.get(1).asDouble(Double.NaN);
        if (!Double.isFinite(lng) || !Double.isFinite(lat)) {
            return null;
        }
        if (sourceSrid == 4326 && (lat < -90 || lat > 90 || lng < -180 || lng > 180)) {
            return null;
        }
        Point point = geometryFactory.createPoint(new Coordinate(lng, lat));
        point.setSRID(sourceSrid);
        if (sourceSrid != 4326) {
            try {
                String transformedWkt = (String) entityManager.createNativeQuery(
                        "SELECT ST_AsText(ST_Transform(ST_GeomFromText(:wkt, :sourceSrid), 4326))")
                        .setParameter("wkt", point.toText())
                        .setParameter("sourceSrid", sourceSrid)
                        .getSingleResult();
                org.locationtech.jts.io.WKTReader reader = new org.locationtech.jts.io.WKTReader(geometryFactory);
                point = (Point) reader.read(transformedWkt);
                point.setSRID(4326);
            } catch (Exception e) {
                log.error("Failed to transform point from {} to 4326: {}", sourceSrid, e.getMessage());
            }
        }
        return point;
    }

    private LineString parseLineString(JsonNode coords, int sourceSrid) {
        if (coords == null || !coords.isArray() || coords.size() < 2) {
            return null;
        }
        List<Coordinate> coordList = new ArrayList<>();
        for (JsonNode pair : coords) {
            if (!pair.isArray() || pair.size() < 2) continue;
            double lng = pair.get(0).asDouble(Double.NaN);
            double lat = pair.get(1).asDouble(Double.NaN);
            if (Double.isFinite(lng) && Double.isFinite(lat)) {
                if (sourceSrid == 4326 && (lat < -90 || lat > 90 || lng < -180 || lng > 180)) {
                    return null;
                }
                coordList.add(new Coordinate(lng, lat));
            }
        }
        if (coordList.size() < 2) return null;
        LineString line = geometryFactory.createLineString(coordList.toArray(new Coordinate[0]));
        line.setSRID(4326);
        return line;
    }

    private double computeLineLengthMeters(LineString line) {
        Coordinate[] coords = line.getCoordinates();
        double total = 0.0;
        for (int i = 1; i < coords.length; i++) {
            total += haversineMeters(coords[i - 1].y, coords[i - 1].x, coords[i].y, coords[i].x);
        }
        return Math.round(total * 100.0) / 100.0;
    }

    private double haversineMeters(double lat1, double lon1, double lat2, double lon2) {
        double r = 6371000.0;
        double dLat = Math.toRadians(lat2 - lat1);
        double dLon = Math.toRadians(lon2 - lon1);
        double a = Math.sin(dLat / 2) * Math.sin(dLat / 2)
                + Math.cos(Math.toRadians(lat1)) * Math.cos(Math.toRadians(lat2))
                * Math.sin(dLon / 2) * Math.sin(dLon / 2);
        return r * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    }
}
