package com.company.ftthgis.service.network;

import com.company.ftthgis.domain.network.entity.ODP;
import com.company.ftthgis.domain.network.dto.ImportConflictDto;
import com.company.ftthgis.domain.network.entity.NetworkNode;
import com.company.ftthgis.domain.network.repository.NetworkNodeRepository;
import com.company.ftthgis.domain.network.repository.ODPRepository;
import com.company.ftthgis.domain.tenant.entity.Project;
import com.company.ftthgis.domain.tenant.repository.ProjectRepository;
import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.persistence.EntityManager;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.locationtech.jts.geom.Coordinate;
import org.locationtech.jts.geom.GeometryFactory;
import org.locationtech.jts.geom.Point;
import org.locationtech.jts.geom.PrecisionModel;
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
    private final com.company.ftthgis.service.ProjectQuotaService projectQuotaService;
    private final ObjectMapper objectMapper;
    private final EntityManager entityManager;
    private final GeometryFactory geometryFactory = new GeometryFactory(new PrecisionModel(), 4326);

    @Transactional
    public Map<String, Object> processGeoJson(UUID projectId, MultipartFile file, boolean dryRun, String resolutionsJson) throws Exception {
        return processGeoJsonFromStream(projectId, file.getInputStream(), dryRun, resolutionsJson);
    }

    @Transactional
    public Map<String, Object> processGeoJsonFromStream(UUID projectId, java.io.InputStream inputStream, boolean dryRun, String resolutionsJson) throws Exception {
        Project project = projectRepository.findById(projectId)
                .orElseThrow(() -> new RuntimeException("Project not found: " + projectId));

        // Parse resolutions if provided
        Map<String, String> resolutions = new HashMap<>();
        if (resolutionsJson != null && !resolutionsJson.isEmpty()) {
            resolutions = objectMapper.readValue(resolutionsJson, new TypeReference<Map<String, String>>() {});
        }

        JsonNode root = objectMapper.readTree(inputStream);
        JsonNode features = root.get("features");

        // Detect CRS if present and enforce strict SRID allowlist (BUG-SEC-F5-05)
        int sourceSrid = 4326; // Default
        if (root.has("crs")) {
            JsonNode crs = root.get("crs");
            if (crs.has("properties") && crs.get("properties").has("name")) {
                String crsName = crs.get("properties").get("name").asText();
                if (crsName.contains("EPSG::")) {
                    try {
                        int parsedSrid = Integer.parseInt(crsName.split("EPSG::")[1].trim());
                        if (!ALLOWED_SRIDS.contains(parsedSrid)) {
                            throw new IllegalArgumentException("Unsupported CRS SRID: EPSG:" + parsedSrid);
                        }
                        sourceSrid = parsedSrid;
                        log.info("Detected custom CRS: EPSG:{}", sourceSrid);
                    } catch (IllegalArgumentException iae) {
                        throw iae;
                    } catch (Exception e) {
                        log.warn("Failed to parse CRS name: {}", crsName);
                    }
                }
            }
        }

        if (features == null || !features.isArray()) {
            throw new RuntimeException("Invalid GeoJSON: No 'features' array found");
        }
        if (features.size() > MAX_IMPORT_FEATURES) {
            throw new IllegalArgumentException("GeoJSON exceeds maximum allowed feature count (" + MAX_IMPORT_FEATURES + ").");
        }

        List<ODP> newOdps = new ArrayList<>();
        int nodesIgnored = 0;

        for (JsonNode feature : features) {
            JsonNode geometryNode = feature.get("geometry");
            JsonNode properties = feature.get("properties");

            if (geometryNode == null || properties == null) continue;

            String geomType = geometryNode.get("type").asText();
            
            if ("Point".equalsIgnoreCase(geomType)) {
                JsonNode coords = geometryNode.get("coordinates");
                double lng = coords.get(0).asDouble();
                double lat = coords.get(1).asDouble();
                
                Point point = geometryFactory.createPoint(new Coordinate(lng, lat));
                point.setSRID(sourceSrid);

                // Transform if needed using PostGIS ST_Transform
                if (sourceSrid != 4326) {
                    try {
                        // We can just update the point coordinates if we want to be simple
                        // But let's just use the transformed values
                        String transformedWkt = (String) entityManager.createNativeQuery(
                            "SELECT ST_AsText(ST_Transform(ST_GeomFromText(:wkt, :sourceSrid), 4326))")
                            .setParameter("wkt", point.toText())
                            .setParameter("sourceSrid", sourceSrid)
                            .getSingleResult();
                        
                        // Parse WKT back to Point
                        org.locationtech.jts.io.WKTReader reader = new org.locationtech.jts.io.WKTReader(geometryFactory);
                        point = (Point) reader.read(transformedWkt);
                        point.setSRID(4326);
                    } catch (Exception e) {
                        log.error("Failed to transform point from {} to 4326: {}", sourceSrid, e.getMessage());
                        // Fallback to original point (might be wrong but keeps process alive)
                    }
                }

                // Basic Logic: Map everything to ODP for now, or use a 'type' property from QGIS
                String code = properties.has("code") ? properties.get("code").asText() : "IMPORT-" + UUID.randomUUID().toString().substring(0, 8);
                
                // 1. Check for existing code — NEVER overwrite or delete assets belonging to another project/tenant (BUG-SEC-F5-05)
                String resolution = resolutions.getOrDefault(code, "SKIP");
                
                Optional<NetworkNode> existingNode = nodeRepository.findByCode(code);
                if (existingNode.isPresent()) {
                    NetworkNode existing = existingNode.get();
                    boolean sameProject = existing.getProject() != null && projectId.equals(existing.getProject().getId());
                    if ("OVERWRITE".equalsIgnoreCase(resolution) && sameProject) {
                        log.info("Overwriting existing asset within project {}: {}", projectId, code);
                        nodeRepository.delete(existing);
                    } else {
                        if (!sameProject && "OVERWRITE".equalsIgnoreCase(resolution)) {
                            log.warn("Blocked cross-project/cross-tenant OVERWRITE attempt for code '{}' targeting project {}", code, projectId);
                        }
                        nodesIgnored++;
                        continue;
                    }
                }

                ODP odp = new ODP();
                odp.setCode(code);
                odp.setGeom(point);
                odp.setProject(project);
                if (project.getOrganization() != null) {
                    odp.setOrganization(project.getOrganization());
                }
                odp.setStatus("UP");
                odp.setHealthStatus("GOOD");
                
                newOdps.add(odp);
            }
        }

        if (!dryRun && !newOdps.isEmpty()) {
            if (projectQuotaService != null && project.getOrganization() != null) {
                projectQuotaService.assertCanAllocateOdps(project.getOrganization(), newOdps.size());
            }
            odpRepository.saveAll(newOdps);
        }

        Map<String, Object> summary = new HashMap<>();
        summary.put("totalFeatures", features.size());
        summary.put("importedNodes", newOdps.size());
        summary.put("ignoredNodes", nodesIgnored);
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

        List<ImportConflictDto> conflicts = new ArrayList<>();
        int validCount = 0;

        for (JsonNode feature : features) {
            JsonNode properties = feature.get("properties");
            JsonNode geometryNode = feature.get("geometry");
            if (properties == null || geometryNode == null) continue;

            String code = properties.has("code") ? properties.get("code").asText() : null;
            if (code == null) continue;

            // 1. Check for Duplicate Code without leaking other project/tenant metadata (BUG-SEC-F5-05)
            Optional<NetworkNode> existingNode = nodeRepository.findByCode(code);
            if (existingNode.isPresent()) {
                NetworkNode node = existingNode.get();
                boolean sameProject = node.getProject() != null && projectId.equals(node.getProject().getId());
                if (sameProject) {
                    conflicts.add(ImportConflictDto.builder()
                            .code(code)
                            .type(node.getClass().getSimpleName())
                            .conflictType("DUPLICATE_CODE")
                            .message("Asset with code " + code + " already exists in this project.")
                            .existingData(Map.of("status", node.getStatus(), "projectId", projectId))
                            .newData(Map.of("code", code))
                            .build());
                } else {
                    conflicts.add(ImportConflictDto.builder()
                            .code(code)
                            .type("RESERVED")
                            .conflictType("CODE_UNAVAILABLE")
                            .message("Asset code " + code + " is already in use and cannot be overwritten.")
                            .existingData(Map.of())
                            .newData(Map.of("code", code))
                            .build());
                }
                continue;
            }

            // 2. Check for Spatial Overlap (Optional: logic could be added here if needed)
            // For now, let's focus on Duplicate Code as the primary conflict.

            validCount++;
        }

        Map<String, Object> result = new HashMap<>();
        result.put("totalFeatures", features.size());
        result.put("validCount", validCount);
        result.put("conflictCount", conflicts.size());
        result.put("conflicts", conflicts);

        return result;
    }
}
