package com.company.ftthgis.domain.cad.service;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.company.ftthgis.config.security.SpatialSecurityEvaluator;
import com.company.ftthgis.config.tenant.OrganizationContext;
import com.company.ftthgis.domain.cad.dto.CadCommitRequestDto;
import com.company.ftthgis.domain.cad.dto.CadValidationDto;
import com.company.ftthgis.domain.cad.dto.CadValidationDto.ValidationIssue;
import com.company.ftthgis.domain.cad.entity.CadDesignWorkspace;
import com.company.ftthgis.domain.cad.repository.CadDesignWorkspaceRepository;
import com.company.ftthgis.domain.tenant.entity.Project;
import com.company.ftthgis.domain.tenant.repository.ProjectRepository;
import jakarta.persistence.EntityNotFoundException;
import lombok.RequiredArgsConstructor;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.util.StringUtils;

import java.util.*;

@Service
@RequiredArgsConstructor
@Transactional(readOnly = true)
public class CadWorkspaceValidatorService {

    private final CadDesignWorkspaceRepository workspaceRepository;
    private final ProjectRepository projectRepository;

    @Autowired(required = false)
    private SpatialSecurityEvaluator spatialSecurityEvaluator;

    @Autowired(required = false)
    private JdbcTemplate jdbcTemplate;

    @Autowired(required = false)
    private ObjectMapper objectMapper;

    public CadValidationDto validateBatch(UUID workspaceId, CadCommitRequestDto req) {
        UUID orgId = OrganizationContext.getOrganizationId();
        if (orgId == null) {
            throw new AccessDeniedException("Organization context is required.");
        }
        CadDesignWorkspace ws = workspaceRepository.findByIdAndOrganizationId(workspaceId, orgId)
                .orElseThrow(() -> new EntityNotFoundException("CAD workspace not found: " + workspaceId));
        Project project = projectRepository.findById(ws.getProject().getId())
                .orElseThrow(() -> new EntityNotFoundException("Project not found"));
        if (spatialSecurityEvaluator != null
                && !spatialSecurityEvaluator.isCurrentUserPlatformAdmin()
                && !spatialSecurityEvaluator.hasProjectPermission(project.getId(), "network.view")) {
            throw new AccessDeniedException("Missing project permission: network.view");
        }

        UUID projectId = project.getId();
        List<CadCommitRequestDto.CadDraftNodePayload> nodes = req != null && req.getNodes() != null ? req.getNodes() : List.of();
        List<CadCommitRequestDto.CadDraftCablePayload> cables = req != null && req.getCables() != null ? req.getCables() : List.of();
        List<CadCommitRequestDto.CadDraftZonePayload> zones = req != null && req.getZones() != null ? req.getZones() : List.of();
        List<CadCommitRequestDto.CadDraftSplitPayload> splits = req != null && req.getSplits() != null ? req.getSplits() : List.of();

        List<ValidationIssue> issues = new ArrayList<>();
        Set<String> seenNodeKeys = new HashSet<>();
        Map<String, String> batchTempKinds = new HashMap<>();
        for (CadCommitRequestDto.CadDraftNodePayload n : nodes) {
            if (StringUtils.hasText(n.getClientTempId())) {
                String nk = n.getKind() != null ? n.getKind().trim().toUpperCase(Locale.ROOT) : "UNKNOWN";
                batchTempKinds.put(n.getClientTempId(), nk);
            }
        }

        Map<String, Set<String>> existingCodes = loadExistingProjectCodes(projectId);
        Map<String, String> otherWorkspaceCodes = loadOtherActiveWorkspaceCodes(orgId, projectId, workspaceId);

        for (CadCommitRequestDto.CadDraftNodePayload n : nodes) {
            String kind = n.getKind() != null ? n.getKind().trim().toUpperCase(Locale.ROOT) : "UNKNOWN";
            String code = n.getCode() != null ? n.getCode().trim() : "";
            String upper = code.toUpperCase(Locale.ROOT);
            if (!StringUtils.hasText(code)) {
                issues.add(error("INVALID_GEOMETRY", n.getClientTempId(), kind, "", "Asset code is empty."));
                continue;
            }
            if (n.getLng() == null || n.getLat() == null) {
                issues.add(error("INVALID_GEOMETRY", n.getClientTempId(), kind, code, "Missing coordinates."));
            }
            String bucket = bucketForKind(kind);
            String dedupKey = bucket + "::" + upper;
            if (!seenNodeKeys.add(dedupKey)) {
                issues.add(error("DUPLICATE_IN_BATCH", n.getClientTempId(), kind, code,
                        "Duplicate " + kind + " code '" + code + "' inside this draft batch."));
            } else if (existingCodes.getOrDefault(bucket, Set.of()).contains(upper)) {
                issues.add(error("EXISTS_IN_DB", n.getClientTempId(), kind, code,
                        kind + " code '" + code + "' already exists in live PostGIS for this project."));
            } else if (otherWorkspaceCodes.containsKey(dedupKey)) {
                issues.add(warning("CONFLICT_OTHER_WORKSPACE", n.getClientTempId(), kind, code,
                        kind + " code '" + code + "' also exists in " + otherWorkspaceCodes.get(dedupKey) + "."));
            }
            if (StringUtils.hasText(n.getParentRefId())) {
                String expectedParent = CadWorkspaceService.expectedParentKind(kind);
                String refId = n.getParentRefId().trim();
                String refLabel = StringUtils.hasText(n.getParentRefCode()) ? n.getParentRefCode().trim() : refId;
                if (expectedParent != null) {
                    if (batchTempKinds.containsKey(refId)) {
                        String actual = batchTempKinds.get(refId);
                        if (!expectedParent.equals(actual)) {
                            issues.add(warning("INVALID_PARENT", n.getClientTempId(), kind, code,
                                    kind + " '" + code + "' linked to " + actual + " '" + refLabel
                                            + "' (expected " + expectedParent + "); link will be saved in notes only."));
                        }
                    } else if (isUuid(refId)) {
                        if (!existsParentInProject(projectId, expectedParent, UUID.fromString(refId))) {
                            issues.add(warning("INVALID_PARENT", n.getClientTempId(), kind, code,
                                    kind + " '" + code + "' snapped to '" + refLabel
                                            + "' which is not a live " + expectedParent + "; link will be saved in notes only."));
                        }
                    } else {
                        issues.add(warning("MISSING_PARENT", n.getClientTempId(), kind, code,
                                "Parent reference '" + refLabel + "' is no longer in this draft."));
                    }
                }
            }
        }

        Set<String> seenCables = new HashSet<>();
        for (CadCommitRequestDto.CadDraftCablePayload c : cables) {
            String code = c.getCode() != null ? c.getCode().trim() : "";
            String upper = code.toUpperCase(Locale.ROOT);
            if (!StringUtils.hasText(code)) {
                issues.add(error("INVALID_GEOMETRY", c.getClientTempId(), "CABLE", "", "Cable code is empty."));
                continue;
            }
            if (c.getCoordinates() == null || c.getCoordinates().size() < 2) {
                issues.add(error("INVALID_GEOMETRY", c.getClientTempId(), "CABLE", code, "Cable needs at least 2 vertices."));
            }
            if (!seenCables.add(upper)) {
                issues.add(error("DUPLICATE_IN_BATCH", c.getClientTempId(), "CABLE", code,
                        "Duplicate CABLE code '" + code + "' inside this draft batch."));
            } else if (existingCodes.getOrDefault("CABLE", Set.of()).contains(upper)) {
                issues.add(error("EXISTS_IN_DB", c.getClientTempId(), "CABLE", code,
                        "CABLE code '" + code + "' already exists in live PostGIS."));
            } else if (otherWorkspaceCodes.containsKey("CABLE::" + upper)) {
                issues.add(warning("CONFLICT_OTHER_WORKSPACE", c.getClientTempId(), "CABLE", code,
                        "CABLE code '" + code + "' also exists in " + otherWorkspaceCodes.get("CABLE::" + upper) + "."));
            }
        }

        Set<String> seenZones = new HashSet<>();
        for (CadCommitRequestDto.CadDraftZonePayload z : zones) {
            String code = z.getCode() != null ? z.getCode().trim() : "";
            String upper = code.toUpperCase(Locale.ROOT);
            if (!StringUtils.hasText(code)) {
                issues.add(error("INVALID_GEOMETRY", z.getClientTempId(), "ZONE", "", "Zone code is empty."));
                continue;
            }
            if (z.getCoordinates() == null || z.getCoordinates().size() < 3) {
                issues.add(error("INVALID_GEOMETRY", z.getClientTempId(), "ZONE", code, "Polygon zone needs at least 3 vertices."));
            }
            if (!seenZones.add(upper)) {
                issues.add(error("DUPLICATE_IN_BATCH", z.getClientTempId(), "ZONE", code,
                        "Duplicate ZONE code '" + code + "' inside this draft batch."));
            } else if (existingCodes.getOrDefault("ZONE", Set.of()).contains(upper)) {
                issues.add(error("EXISTS_IN_DB", z.getClientTempId(), "ZONE", code,
                        "ZONE code '" + code + "' already exists in live PostGIS."));
            } else if (otherWorkspaceCodes.containsKey("ZONE::" + upper)) {
                issues.add(warning("CONFLICT_OTHER_WORKSPACE", z.getClientTempId(), "ZONE", code,
                        "ZONE code '" + code + "' also exists in " + otherWorkspaceCodes.get("ZONE::" + upper) + "."));
            }
        }

        for (CadCommitRequestDto.CadDraftSplitPayload s : splits) {
            String code = s.getClosureCode() != null ? s.getClosureCode().trim() : "";
            String upper = code.toUpperCase(Locale.ROOT);
            if (StringUtils.hasText(upper)) {
                String dedupKey = "CLOSURE::" + upper;
                if (!seenNodeKeys.add(dedupKey)) {
                    issues.add(error("DUPLICATE_IN_BATCH", s.getClientTempId(), "SPLIT", code,
                            "Duplicate Joint Closure code '" + code + "' in staged splits."));
                } else if (existingCodes.getOrDefault("CLOSURE", Set.of()).contains(upper)) {
                    issues.add(error("EXISTS_IN_DB", s.getClientTempId(), "SPLIT", code,
                            "Joint Closure code '" + code + "' already exists in live PostGIS."));
                }
            }
        }

        int errors = (int) issues.stream().filter(i -> "ERROR".equals(i.getSeverity())).count();
        int warnings = (int) issues.stream().filter(i -> "WARNING".equals(i.getSeverity())).count();
        return CadValidationDto.builder()
                .valid(errors == 0)
                .errorCount(errors)
                .warningCount(warnings)
                .issues(issues)
                .build();
    }

    /**
     * Validates a workspace's stored draftJson before transitioning to IN_REVIEW or APPROVED.
     * Blocks empty drafts, internal/live duplicate codes, and code collisions with other
     * IN_REVIEW/APPROVED workspaces in the same project.
     */
    public List<String> findWorkflowBlockingConflicts(CadDesignWorkspace ws) {
        if (ws == null || !StringUtils.hasText(ws.getDraftJson())) {
            return List.of("Workspace draft is empty. Draw and save at least 1 asset before submitting or approving.");
        }
        ObjectMapper mapper = objectMapper != null ? objectMapper : new ObjectMapper();
        JsonNode root;
        try {
            root = mapper.readTree(ws.getDraftJson());
        } catch (Exception ex) {
            return List.of("Workspace draft JSON is invalid.");
        }
        if (!root.isArray() || root.isEmpty()) {
            return List.of("Workspace draft is empty. Draw and save at least 1 asset before submitting or approving.");
        }
        UUID orgId = ws.getOrganization().getId();
        UUID projectId = ws.getProject().getId();
        Map<String, Set<String>> existingCodes = loadExistingProjectCodes(projectId);
        Map<String, String> reviewedCodes = loadOtherActiveWorkspaceCodes(orgId, projectId, ws.getId(), Set.of("IN_REVIEW", "APPROVED"));
        Set<String> seen = new HashSet<>();
        List<String> conflicts = new ArrayList<>();
        for (JsonNode item : root) {
            String kind = item.path("kind").asText("").trim().toUpperCase(Locale.ROOT);
            if ("MOVE".equals(kind) || StringUtils.hasText(item.path("liveAssetId").asText(""))) continue;
            String code = item.path("code").asText("").trim();
            if (code.isEmpty()) continue;
            String bucket = "CABLE".equals(kind) ? "CABLE" : "ZONE".equals(kind) ? "ZONE" : "SPLIT".equals(kind) ? "CLOSURE" : bucketForKind(kind);
            String key = bucket + "::" + code.toUpperCase(Locale.ROOT);
            if (!seen.add(key)) {
                conflicts.add(code + " (duplicate inside draft)");
            } else if (existingCodes.getOrDefault(bucket, Set.of()).contains(code.toUpperCase(Locale.ROOT))) {
                conflicts.add(code + " (already exists in live PostGIS)");
            } else if (reviewedCodes.containsKey(key)) {
                conflicts.add(code + " (conflicts with " + reviewedCodes.get(key) + ")");
            }
        }
        return conflicts;
    }

    private Map<String, String> loadOtherActiveWorkspaceCodes(UUID orgId, UUID projectId, UUID currentWsId) {
        return loadOtherActiveWorkspaceCodes(orgId, projectId, currentWsId, Set.of("DRAFT", "IN_REVIEW", "APPROVED"));
    }

    private Map<String, String> loadOtherActiveWorkspaceCodes(UUID orgId, UUID projectId, UUID currentWsId, Set<String> statuses) {
        Map<String, String> out = new HashMap<>();
        List<CadDesignWorkspace> others = workspaceRepository.findByOrganizationIdAndProjectIdOrderByUpdatedAtDesc(orgId, projectId);
        if (others == null || others.isEmpty()) return out;
        ObjectMapper mapper = objectMapper != null ? objectMapper : new ObjectMapper();
        for (CadDesignWorkspace w : others) {
            if (w.getId().equals(currentWsId) || !statuses.contains(w.getStatus()) || !StringUtils.hasText(w.getDraftJson())) continue;
            try {
                JsonNode arr = mapper.readTree(w.getDraftJson());
                if (!arr.isArray()) continue;
                String label = w.getCode() + " [" + w.getStatus() + "]";
                for (JsonNode item : arr) {
                    String kind = item.path("kind").asText("").trim().toUpperCase(Locale.ROOT);
                    if ("MOVE".equals(kind) || StringUtils.hasText(item.path("liveAssetId").asText(""))) continue;
                    String code = item.path("code").asText("").trim();
                    if (code.isEmpty()) continue;
                    String bucket = "CABLE".equals(kind) ? "CABLE" : "ZONE".equals(kind) ? "ZONE" : "SPLIT".equals(kind) ? "CLOSURE" : bucketForKind(kind);
                    out.putIfAbsent(bucket + "::" + code.toUpperCase(Locale.ROOT), label);
                }
            } catch (Exception ignored) {
                // Ignore malformed historical draft JSON
            }
        }
        return out;
    }

    private Map<String, Set<String>> loadExistingProjectCodes(UUID projectId) {
        Map<String, Set<String>> map = new HashMap<>();
        if (jdbcTemplate == null) return map;
        queryInto(map, "NODE", "SELECT UPPER(code) FROM network_nodes WHERE project_id = ? AND deleted_at IS NULL AND code IS NOT NULL", projectId);
        queryInto(map, "POP", "SELECT UPPER(code) FROM network_pops WHERE project_id = ? AND deleted_at IS NULL AND code IS NOT NULL", projectId);
        queryInto(map, "POLE", "SELECT UPPER(code) FROM network_poles WHERE project_id = ? AND deleted_at IS NULL AND code IS NOT NULL", projectId);
        queryInto(map, "CLOSURE", "SELECT UPPER(code) FROM joint_closures WHERE project_id = ? AND deleted_at IS NULL AND code IS NOT NULL", projectId);
        queryInto(map, "HOMEPASS", "SELECT UPPER(code) FROM homepasses WHERE project_id = ? AND deleted_at IS NULL AND code IS NOT NULL", projectId);
        queryInto(map, "CABLE", "SELECT UPPER(code) FROM network_edges WHERE project_id = ? AND deleted_at IS NULL AND code IS NOT NULL", projectId);
        queryInto(map, "ZONE", "SELECT UPPER(code) FROM cad_zones WHERE project_id = ? AND deleted_at IS NULL AND code IS NOT NULL", projectId);
        return map;
    }

    private void queryInto(Map<String, Set<String>> map, String bucket, String sql, UUID projectId) {
        try {
            List<String> codes = jdbcTemplate.queryForList(sql, String.class, projectId);
            map.put(bucket, new HashSet<>(codes));
        } catch (Exception ignored) {
            map.putIfAbsent(bucket, Set.of());
        }
    }

    private static String bucketForKind(String kind) {
        return switch (kind) {
            case "POP" -> "POP";
            case "POLE" -> "POLE";
            case "CLOSURE" -> "CLOSURE";
            case "HOMEPASS" -> "HOMEPASS";
            default -> "NODE";
        };
    }

    private boolean existsParentInProject(UUID projectId, String expectedParent, UUID parentId) {
        if (jdbcTemplate == null) return true;
        String sql = "POLE".equals(expectedParent)
                ? "SELECT COUNT(*) FROM network_poles WHERE id = ? AND project_id = ? AND deleted_at IS NULL"
                : "SELECT COUNT(*) FROM network_nodes WHERE id = ? AND project_id = ? AND node_type = ? AND deleted_at IS NULL";
        try {
            Integer cnt = "POLE".equals(expectedParent)
                    ? jdbcTemplate.queryForObject(sql, Integer.class, parentId, projectId)
                    : jdbcTemplate.queryForObject(sql, Integer.class, parentId, projectId, expectedParent);
            return cnt != null && cnt > 0;
        } catch (Exception ignored) {
            return true;
        }
    }

    private static boolean isUuid(String val) {
        try {
            UUID.fromString(val);
            return true;
        } catch (Exception ex) {
            return false;
        }
    }

    private static ValidationIssue error(String category, String tempId, String kind, String code, String msg) {
        return ValidationIssue.builder().severity("ERROR").category(category).clientTempId(tempId).kind(kind).code(code).message(msg).build();
    }

    private static ValidationIssue warning(String category, String tempId, String kind, String code, String msg) {
        return ValidationIssue.builder().severity("WARNING").category(category).clientTempId(tempId).kind(kind).code(code).message(msg).build();
    }
}
