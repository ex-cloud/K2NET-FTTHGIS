package com.company.ftthgis.domain.cad.service;

import com.company.ftthgis.config.logging.AuditRequired;
import com.company.ftthgis.config.security.SpatialSecurityEvaluator;
import com.company.ftthgis.config.tenant.OrganizationContext;
import com.company.ftthgis.domain.cad.dto.CadAnnotationDto;
import com.company.ftthgis.domain.cad.dto.CadCommitRequestDto;
import com.company.ftthgis.domain.cad.dto.CadDesignWorkspaceDto;
import com.company.ftthgis.domain.cad.dto.CadSpatialAutomationDto;
import com.company.ftthgis.domain.cad.dto.CadZoneDto;
import com.company.ftthgis.domain.cad.entity.CadDesignWorkspace;
import com.company.ftthgis.domain.cad.repository.CadDesignWorkspaceRepository;
import com.company.ftthgis.domain.network.dto.*;
import com.company.ftthgis.domain.network.entity.NetworkPop;
import com.company.ftthgis.domain.network.entity.OLT;
import com.company.ftthgis.domain.network.repository.NetworkPopRepository;
import com.company.ftthgis.domain.network.repository.OLTRepository;
import com.company.ftthgis.domain.network.service.*;
import com.company.ftthgis.domain.tenant.entity.Project;
import com.company.ftthgis.domain.tenant.entity.TenantSecurityPolicy;
import com.company.ftthgis.domain.tenant.repository.ProjectRepository;
import com.company.ftthgis.domain.tenant.repository.TenantSecurityPolicyRepository;
import jakarta.persistence.EntityNotFoundException;
import jakarta.persistence.criteria.Predicate;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Pageable;
import org.springframework.data.domain.Sort;
import org.springframework.data.jpa.domain.Specification;
import org.springframework.http.HttpStatus;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.util.StringUtils;
import org.springframework.web.server.ResponseStatusException;

import java.math.BigDecimal;
import java.time.LocalDateTime;
import java.util.*;

@Service
@RequiredArgsConstructor
@Transactional
@Slf4j
public class CadWorkspaceService {

    private static final Set<String> VALID_STAGES = Set.of("HLD", "LLD", "AS_BUILT", "EXPANSION");
    private static final Set<String> VALID_STATUSES = Set.of("DRAFT", "IN_REVIEW", "APPROVED", "COMMITTED", "AS_BUILT", "ARCHIVED");
    private static final Set<String> VALID_BASEMAPS = Set.of("SATELLITE_HYBRID", "SATELLITE", "DARK", "LIGHT");
    private static final Set<String> VALID_BUDGETS = Set.of("CLASS_B_PLUS", "CLASS_C_PLUS");

    private final CadDesignWorkspaceRepository workspaceRepository;
    private final ProjectRepository projectRepository;
    private final NetworkPopRepository popRepository;
    private final OLTRepository oltRepository;
    private final NetworkPopService networkPopService;
    private final NetworkPoleService networkPoleService;
    private final JointClosureService jointClosureService;
    private final ODCService odcService;
    private final ODPService odpService;
    private final HomepassFeasibilityService homepassFeasibilityService;
    private final FiberCableService fiberCableService;
    private final CadSpatialAutomationService spatialAutomationService;
    private final CadZoneService cadZoneService;

    @Autowired(required = false)
    private SpatialSecurityEvaluator spatialSecurityEvaluator;

    @Autowired(required = false)
    private JdbcTemplate jdbcTemplate;

    @Autowired(required = false)
    private TenantSecurityPolicyRepository tenantSecurityPolicyRepository;

    @Autowired(required = false)
    private CadAnnotationService cadAnnotationService;

    @Autowired(required = false)
    private CadWorkspaceValidatorService validatorService;

    @Transactional(readOnly = true)
    public Map<String, Object> getProjectSummary(UUID projectId) {
        UUID orgId = requireOrgId();
        Project project = resolveAndAuthorizeProject(orgId, projectId, "network.view");
        List<CadDesignWorkspace> list = workspaceRepository.findByOrganizationIdAndProjectIdOrderByUpdatedAtDesc(orgId, project.getId());

        long activeDrafts = list.stream()
                .filter(w -> "DRAFT".equals(w.getStatus()) || "IN_REVIEW".equals(w.getStatus()) || "APPROVED".equals(w.getStatus()))
                .count();
        long committed = list.stream()
                .filter(w -> "COMMITTED".equals(w.getStatus()) || "AS_BUILT".equals(w.getStatus()))
                .count();
        BigDecimal plannedMeters = list.stream()
                .filter(w -> "DRAFT".equals(w.getStatus()) || "IN_REVIEW".equals(w.getStatus()) || "APPROVED".equals(w.getStatus()))
                .map(w -> w.getPlannedLengthMeters() != null ? w.getPlannedLengthMeters() : BigDecimal.ZERO)
                .reduce(BigDecimal.ZERO, BigDecimal::add);
        BigDecimal estBoq = list.stream()
                .filter(w -> "DRAFT".equals(w.getStatus()) || "IN_REVIEW".equals(w.getStatus()) || "APPROVED".equals(w.getStatus()))
                .map(w -> w.getEstimatedBoqIdr() != null ? w.getEstimatedBoqIdr() : BigDecimal.ZERO)
                .reduce(BigDecimal.ZERO, BigDecimal::add);
        int totalCommittedAssets = list.stream()
                .mapToInt(w -> w.getCommittedAssetsCount() != null ? w.getCommittedAssetsCount() : 0)
                .sum();

        Map<String, Object> out = new LinkedHashMap<>();
        out.put("totalWorkspaces", list.size());
        out.put("activeDrafts", activeDrafts);
        out.put("committedPlans", committed);
        out.put("totalPlannedLengthMeters", plannedMeters);
        out.put("totalEstimatedBoqIdr", estBoq);
        out.put("totalCommittedAssets", totalCommittedAssets);
        return out;
    }

    @Transactional(readOnly = true)
    public Page<CadDesignWorkspaceDto> listWorkspaces(
            UUID projectId, String status, String designStage, String search, Pageable pageable) {
        UUID orgId = requireOrgId();
        Project project = resolveAndAuthorizeProject(orgId, projectId, "network.view");

        String normStatus = StringUtils.hasText(status) && !"ALL".equalsIgnoreCase(status)
                ? status.trim().toUpperCase(Locale.ROOT) : null;
        String normStage = StringUtils.hasText(designStage) && !"ALL".equalsIgnoreCase(designStage)
                ? designStage.trim().toUpperCase(Locale.ROOT) : null;
        String normSearch = StringUtils.hasText(search) ? search.trim().toLowerCase(Locale.ROOT) : null;

        Specification<CadDesignWorkspace> spec = (root, query, cb) -> {
            List<Predicate> p = new ArrayList<>();
            p.add(cb.equal(root.get("organization").get("id"), orgId));
            p.add(cb.equal(root.get("project").get("id"), project.getId()));
            if (normStatus != null) p.add(cb.equal(cb.upper(root.get("status")), normStatus));
            if (normStage != null) p.add(cb.equal(cb.upper(root.get("designStage")), normStage));
            if (normSearch != null) {
                String pattern = "%" + normSearch + "%";
                p.add(cb.or(
                        cb.like(cb.lower(root.get("code")), pattern),
                        cb.like(cb.lower(root.get("name")), pattern),
                        cb.like(cb.lower(cb.coalesce(root.get("surveyorName"), "")), pattern)
                ));
            }
            return cb.and(p.toArray(new Predicate[0]));
        };

        Pageable effective = pageable.getSort().isSorted()
                ? pageable
                : PageRequest.of(pageable.getPageNumber(), pageable.getPageSize(), Sort.by(Sort.Direction.DESC, "updatedAt"));

        return workspaceRepository.findAll(spec, effective).map(w -> toDto(w, false));
    }

    @Transactional(readOnly = true)
    public CadDesignWorkspaceDto getWorkspace(UUID id) {
        UUID orgId = requireOrgId();
        CadDesignWorkspace ws = findWorkspaceForOrg(id, orgId);
        resolveAndAuthorizeProject(orgId, ws.getProject().getId(), "network.view");
        return toDto(ws, true);
    }

    @AuditRequired(action = "CAD_WORKSPACE_CREATED", resourceType = "CAD_DESIGN_WORKSPACE", logGroup = "NETWORK", scope = "PROJECT", category = "INFRASTRUCTURE")
    public CadDesignWorkspaceDto createWorkspace(CadDesignWorkspaceDto dto) {
        UUID orgId = requireOrgId();
        if (dto == null || dto.getProjectId() == null || !StringUtils.hasText(dto.getCode()) || !StringUtils.hasText(dto.getName())) {
            throw new IllegalArgumentException("Project, design code, and design name are required.");
        }
        Project project = resolveAndAuthorizeProject(orgId, dto.getProjectId(), "network.manage");
        String code = dto.getCode().trim().toUpperCase(Locale.ROOT);
        if (workspaceRepository.existsByOrganizationIdAndProjectIdAndCodeIgnoreCase(orgId, project.getId(), code)) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "Design workspace code '" + code + "' already exists in this project.");
        }

        validateHierarchyRefs(orgId, project.getId(), dto.getTargetPopId(), dto.getTargetOltId());

        CadDesignWorkspace entity = CadDesignWorkspace.builder()
                .organization(project.getOrganization())
                .project(project)
                .code(code)
                .name(dto.getName().trim())
                .designStage(normalizeEnum(dto.getDesignStage(), VALID_STAGES, "HLD"))
                .status("DRAFT")
                .surveyorName(trimOrNull(dto.getSurveyorName()))
                .surveyDate(dto.getSurveyDate())
                .surveyNotes(trimOrNull(dto.getSurveyNotes()))
                .targetPopId(dto.getTargetPopId())
                .targetOltId(dto.getTargetOltId())
                .defaultBasemap(normalizeEnum(dto.getDefaultBasemap(), VALID_BASEMAPS, "SATELLITE_HYBRID"))
                .odpCoverageRadiusM(clampInt(dto.getOdpCoverageRadiusM(), 50, 500, 150))
                .opticalBudgetClass(normalizeEnum(dto.getOpticalBudgetClass(), VALID_BUDGETS, "CLASS_B_PLUS"))
                .defaultPoleSpacingM(clampInt(dto.getDefaultPoleSpacingM(), 20, 100, 40))
                .draftJson(StringUtils.hasText(dto.getDraftJson()) ? dto.getDraftJson() : "[]")
                .build();

        return toDto(workspaceRepository.save(entity), true);
    }

    private static boolean isLockedStatus(String status) {
        return "COMMITTED".equals(status) || "AS_BUILT".equals(status);
    }

    @AuditRequired(action = "CAD_WORKSPACE_UPDATED", resourceType = "CAD_DESIGN_WORKSPACE", logGroup = "NETWORK", scope = "PROJECT", category = "INFRASTRUCTURE")
    public CadDesignWorkspaceDto updateWorkspace(UUID id, CadDesignWorkspaceDto dto) {
        UUID orgId = requireOrgId();
        CadDesignWorkspace ws = findWorkspaceForOrg(id, orgId);
        resolveAndAuthorizeProject(orgId, ws.getProject().getId(), "network.manage");
        if (isLockedStatus(ws.getStatus())) {
            throw new ResponseStatusException(HttpStatus.CONFLICT,
                    "Workspace is locked (" + ws.getStatus() + "). Sudo Mode verification is required to edit metadata.");
        }
        return applyMetadataUpdate(orgId, ws, dto);
    }

    @AuditRequired(action = "CAD_WORKSPACE_LOCKED_UPDATED", resourceType = "CAD_DESIGN_WORKSPACE", logGroup = "NETWORK", scope = "PROJECT", category = "INFRASTRUCTURE")
    public CadDesignWorkspaceDto updateLockedWorkspace(UUID id, CadDesignWorkspaceDto dto) {
        UUID orgId = requireOrgId();
        CadDesignWorkspace ws = findWorkspaceForOrg(id, orgId);
        resolveAndAuthorizeProject(orgId, ws.getProject().getId(), "network.manage");
        return applyMetadataUpdate(orgId, ws, dto);
    }

    private CadDesignWorkspaceDto applyMetadataUpdate(UUID orgId, CadDesignWorkspace ws, CadDesignWorkspaceDto dto) {
        if (StringUtils.hasText(dto.getName())) ws.setName(dto.getName().trim());
        if (StringUtils.hasText(dto.getDesignStage())) ws.setDesignStage(normalizeEnum(dto.getDesignStage(), VALID_STAGES, ws.getDesignStage()));
        ws.setSurveyorName(trimOrNull(dto.getSurveyorName()));
        ws.setSurveyDate(dto.getSurveyDate());
        ws.setSurveyNotes(trimOrNull(dto.getSurveyNotes()));
        validateHierarchyRefs(orgId, ws.getProject().getId(), dto.getTargetPopId(), dto.getTargetOltId());
        ws.setTargetPopId(dto.getTargetPopId());
        ws.setTargetOltId(dto.getTargetOltId());
        if (StringUtils.hasText(dto.getDefaultBasemap())) ws.setDefaultBasemap(normalizeEnum(dto.getDefaultBasemap(), VALID_BASEMAPS, ws.getDefaultBasemap()));
        if (dto.getOdpCoverageRadiusM() != null) ws.setOdpCoverageRadiusM(clampInt(dto.getOdpCoverageRadiusM(), 50, 500, 150));
        if (StringUtils.hasText(dto.getOpticalBudgetClass())) ws.setOpticalBudgetClass(normalizeEnum(dto.getOpticalBudgetClass(), VALID_BUDGETS, ws.getOpticalBudgetClass()));
        if (dto.getDefaultPoleSpacingM() != null) ws.setDefaultPoleSpacingM(clampInt(dto.getDefaultPoleSpacingM(), 20, 100, 40));

        return toDto(workspaceRepository.save(ws), true);
    }

    public CadDesignWorkspaceDto saveDraft(UUID id, CadCommitRequestDto.CadDraftSaveRequest req) {
        UUID orgId = requireOrgId();
        CadDesignWorkspace ws = findWorkspaceForOrg(id, orgId);
        resolveAndAuthorizeProject(orgId, ws.getProject().getId(), "network.manage");
        if ("ARCHIVED".equals(ws.getStatus())) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "Archived workspace cannot be modified.");
        }
        if (isLockedStatus(ws.getStatus())) {
            throw new ResponseStatusException(HttpStatus.CONFLICT,
                    "Workspace is locked (" + ws.getStatus() + "). Clone as a new revision or unlock via Sudo Mode first.");
        }
        if (req.getExpectedUpdatedAt() != null && ws.getUpdatedAt() != null
                && ws.getUpdatedAt().truncatedTo(java.time.temporal.ChronoUnit.MILLIS)
                        .isAfter(req.getExpectedUpdatedAt().truncatedTo(java.time.temporal.ChronoUnit.MILLIS))) {
            throw new ResponseStatusException(HttpStatus.CONFLICT,
                    "Draft conflict: server draft was updated at " + ws.getUpdatedAt()
                            + ". Please pull the latest draft before pushing.");
        }
        ws.setDraftJson(StringUtils.hasText(req.getDraftJson()) ? req.getDraftJson() : "[]");
        ws.setPlannedNodesCount(req.getPlannedNodesCount() != null ? Math.max(0, req.getPlannedNodesCount()) : 0);
        ws.setPlannedCablesCount(req.getPlannedCablesCount() != null ? Math.max(0, req.getPlannedCablesCount()) : 0);
        ws.setPlannedLengthMeters(req.getPlannedLengthMeters() != null ? req.getPlannedLengthMeters() : BigDecimal.ZERO);
        ws.setEstimatedBoqIdr(req.getEstimatedBoqIdr() != null ? req.getEstimatedBoqIdr() : BigDecimal.ZERO);
        return toDto(workspaceRepository.save(ws), true);
    }

    @AuditRequired(action = "CAD_WORKSPACE_STATUS_CHANGED", resourceType = "CAD_DESIGN_WORKSPACE", logGroup = "NETWORK", scope = "PROJECT", category = "INFRASTRUCTURE")
    public CadDesignWorkspaceDto transitionStatus(UUID id, String nextStatus) {
        UUID orgId = requireOrgId();
        CadDesignWorkspace ws = findWorkspaceForOrg(id, orgId);
        resolveAndAuthorizeProject(orgId, ws.getProject().getId(), "network.manage");
        String target = normalizeEnum(nextStatus, VALID_STATUSES, null);
        if (target == null) {
            throw new IllegalArgumentException("Invalid workspace status: " + nextStatus);
        }
        if (isLockedStatus(ws.getStatus()) && !"ARCHIVED".equals(target)) {
            throw new ResponseStatusException(HttpStatus.CONFLICT,
                    "Locked workspace cannot change status directly. Use Unlock (Sudo Mode) or Archive.");
        }
        if ("ARCHIVED".equals(ws.getStatus()) && ws.getCommittedAt() != null && !"ARCHIVED".equals(target)) {
            throw new ResponseStatusException(HttpStatus.CONFLICT,
                    "Archived committed workspace requires Unlock (Sudo Mode) to reopen.");
        }
        if ("COMMITTED".equals(target) || "AS_BUILT".equals(target)) {
            throw new ResponseStatusException(HttpStatus.CONFLICT,
                    "Status COMMITTED/AS_BUILT can only be set by Atomic Commit.");
        }
        if (("IN_REVIEW".equals(target) || "APPROVED".equals(target)) && validatorService != null) {
            List<String> conflicts = validatorService.findWorkflowBlockingConflicts(ws);
            if (!conflicts.isEmpty()) {
                String sample = String.join(", ", conflicts.subList(0, Math.min(3, conflicts.size())));
                throw new ResponseStatusException(HttpStatus.CONFLICT,
                        "Cannot set status to " + target + ": " + conflicts.size() + " conflict(s) found — "
                                + sample + (conflicts.size() > 3 ? " (and " + (conflicts.size() - 3) + " more)." : "."));
            }
        }
        ws.setStatus(target);
        return toDto(workspaceRepository.save(ws), true);
    }

    @AuditRequired(action = "CAD_WORKSPACE_UNLOCKED", resourceType = "CAD_DESIGN_WORKSPACE", logGroup = "NETWORK", scope = "PROJECT", category = "INFRASTRUCTURE")
    public CadDesignWorkspaceDto unlockWorkspace(UUID id, String reason) {
        UUID orgId = requireOrgId();
        CadDesignWorkspace ws = findWorkspaceForOrg(id, orgId);
        resolveAndAuthorizeProject(orgId, ws.getProject().getId(), "network.manage");
        if (!StringUtils.hasText(reason) || reason.trim().length() < 4) {
            throw new IllegalArgumentException("A brief unlock reason (min 4 characters) is required for audit trail.");
        }
        String actor = resolveActorName();
        String entry = String.format("[%s] UNLOCKED from %s by %s: %s",
                LocalDateTime.now().withNano(0), ws.getStatus(), actor, reason.trim());
        ws.setSurveyNotes(StringUtils.hasText(ws.getSurveyNotes()) ? ws.getSurveyNotes() + "\n" + entry : entry);
        ws.setStatus("DRAFT");
        return toDto(workspaceRepository.save(ws), true);
    }

    @Transactional(readOnly = true)
    public Map<String, Boolean> getCadSudoPolicy() {
        UUID orgId = requireOrgId();
        boolean strictNoGrace = false;
        boolean requireCadLock = true;
        if (tenantSecurityPolicyRepository != null) {
            TenantSecurityPolicy policy = tenantSecurityPolicyRepository.findByOrganizationIdNative(orgId).orElse(null);
            if (policy != null) {
                strictNoGrace = policy.isSudoStrictNoGrace();
                requireCadLock = policy.isSudoRequireCadLock();
            }
        }
        return Map.of("sudoStrictNoGrace", strictNoGrace, "sudoRequireCadLock", requireCadLock);
    }

    @AuditRequired(action = "CAD_WORKSPACE_CLONED", resourceType = "CAD_DESIGN_WORKSPACE", logGroup = "NETWORK", scope = "PROJECT", category = "INFRASTRUCTURE")
    public CadDesignWorkspaceDto cloneWorkspace(UUID id) {
        return cloneWorkspace(id, null);
    }

    @AuditRequired(action = "CAD_WORKSPACE_CLONED", resourceType = "CAD_DESIGN_WORKSPACE", logGroup = "NETWORK", scope = "PROJECT", category = "INFRASTRUCTURE")
    public CadDesignWorkspaceDto cloneWorkspace(UUID id, CadDesignWorkspaceDto overrides) {
        UUID orgId = requireOrgId();
        CadDesignWorkspace src = findWorkspaceForOrg(id, orgId);
        UUID projectId = src.getProject().getId();
        resolveAndAuthorizeProject(orgId, projectId, "network.manage");

        String newCode;
        if (overrides != null && StringUtils.hasText(overrides.getCode())) {
            newCode = overrides.getCode().trim().toUpperCase(Locale.ROOT);
            if (workspaceRepository.existsByOrganizationIdAndProjectIdAndCodeIgnoreCase(orgId, projectId, newCode)) {
                throw new ResponseStatusException(HttpStatus.CONFLICT,
                        "Design workspace code '" + newCode + "' already exists in this project.");
            }
        } else {
            String suffix = String.valueOf(System.currentTimeMillis() % 10000);
            newCode = (src.getCode().length() > 65 ? src.getCode().substring(0, 65) : src.getCode()) + "-C" + suffix;
        }

        UUID targetPopId = overrides != null ? overrides.getTargetPopId() : src.getTargetPopId();
        UUID targetOltId = overrides != null ? overrides.getTargetOltId() : src.getTargetOltId();
        if (overrides != null) {
            validateHierarchyRefs(orgId, projectId, targetPopId, targetOltId);
        }

        boolean clearDraft = isLockedStatus(src.getStatus()) || src.getCommittedAt() != null;
        CadDesignWorkspace copy = CadDesignWorkspace.builder()
                .organization(src.getOrganization())
                .project(src.getProject())
                .code(newCode)
                .name(overrides != null && StringUtils.hasText(overrides.getName()) ? overrides.getName().trim() : src.getName() + " (Copy)")
                .designStage(overrides != null && StringUtils.hasText(overrides.getDesignStage())
                        ? normalizeEnum(overrides.getDesignStage(), VALID_STAGES, src.getDesignStage()) : src.getDesignStage())
                .status("DRAFT")
                .surveyorName(overrides != null ? trimOrNull(overrides.getSurveyorName()) : src.getSurveyorName())
                .surveyDate(overrides != null && overrides.getSurveyDate() != null ? overrides.getSurveyDate() : src.getSurveyDate())
                .surveyNotes(overrides != null ? trimOrNull(overrides.getSurveyNotes()) : src.getSurveyNotes())
                .targetPopId(targetPopId)
                .targetOltId(targetOltId)
                .defaultBasemap(overrides != null && StringUtils.hasText(overrides.getDefaultBasemap())
                        ? normalizeEnum(overrides.getDefaultBasemap(), VALID_BASEMAPS, src.getDefaultBasemap()) : src.getDefaultBasemap())
                .odpCoverageRadiusM(overrides != null && overrides.getOdpCoverageRadiusM() != null
                        ? clampInt(overrides.getOdpCoverageRadiusM(), 50, 500, 150) : src.getOdpCoverageRadiusM())
                .opticalBudgetClass(overrides != null && StringUtils.hasText(overrides.getOpticalBudgetClass())
                        ? normalizeEnum(overrides.getOpticalBudgetClass(), VALID_BUDGETS, src.getOpticalBudgetClass()) : src.getOpticalBudgetClass())
                .defaultPoleSpacingM(overrides != null && overrides.getDefaultPoleSpacingM() != null
                        ? clampInt(overrides.getDefaultPoleSpacingM(), 20, 100, 40) : src.getDefaultPoleSpacingM())
                .draftJson(clearDraft ? "[]" : src.getDraftJson())
                .plannedNodesCount(clearDraft ? 0 : src.getPlannedNodesCount())
                .plannedCablesCount(clearDraft ? 0 : src.getPlannedCablesCount())
                .plannedLengthMeters(clearDraft ? BigDecimal.ZERO : src.getPlannedLengthMeters())
                .estimatedBoqIdr(clearDraft ? BigDecimal.ZERO : src.getEstimatedBoqIdr())
                .build();
        return toDto(workspaceRepository.save(copy), true);
    }

    @AuditRequired(action = "CAD_WORKSPACE_DELETED", resourceType = "CAD_DESIGN_WORKSPACE", logGroup = "NETWORK", scope = "PROJECT", category = "INFRASTRUCTURE")
    public void deleteWorkspace(UUID id) {
        UUID orgId = requireOrgId();
        CadDesignWorkspace ws = findWorkspaceForOrg(id, orgId);
        resolveAndAuthorizeProject(orgId, ws.getProject().getId(), "network.manage");
        if (isLockedStatus(ws.getStatus())) {
            throw new ResponseStatusException(HttpStatus.CONFLICT,
                    "Locked workspace cannot be deleted directly. Use force delete with Sudo Mode verification.");
        }
        workspaceRepository.delete(ws);
    }

    @AuditRequired(action = "CAD_WORKSPACE_FORCE_DELETED", resourceType = "CAD_DESIGN_WORKSPACE", logGroup = "NETWORK", scope = "PROJECT", category = "INFRASTRUCTURE")
    public void forceDeleteWorkspace(UUID id) {
        UUID orgId = requireOrgId();
        CadDesignWorkspace ws = findWorkspaceForOrg(id, orgId);
        resolveAndAuthorizeProject(orgId, ws.getProject().getId(), "network.manage");
        workspaceRepository.delete(ws);
    }

    /**
     * Atomic all-or-nothing commit of CAD draft nodes and cables into live PostGIS tables.
     * Resolves clientTempId -> real PostGIS UUID in topological order:
     * POP -> POLE -> CLOSURE -> ODC -> ODP -> HOMEPASS -> CABLE.
     */
    @AuditRequired(action = "CAD_WORKSPACE_COMMITTED", resourceType = "CAD_DESIGN_WORKSPACE", logGroup = "NETWORK", scope = "PROJECT", category = "INFRASTRUCTURE")
    public CadCommitRequestDto.CadCommitResultDto commitWorkspace(UUID id, CadCommitRequestDto req) {
        UUID orgId = requireOrgId();
        CadDesignWorkspace ws = findWorkspaceForOrg(id, orgId);
        Project project = resolveAndAuthorizeProject(orgId, ws.getProject().getId(), "network.manage");
        if ("ARCHIVED".equals(ws.getStatus()) || isLockedStatus(ws.getStatus())) {
            throw new ResponseStatusException(HttpStatus.CONFLICT,
                    "Workspace is " + ws.getStatus() + " and cannot be committed. Clone or unlock via Sudo Mode first.");
        }

        List<CadCommitRequestDto.CadDraftNodePayload> nodes = req != null && req.getNodes() != null ? req.getNodes() : List.of();
        List<CadCommitRequestDto.CadDraftCablePayload> cables = req != null && req.getCables() != null ? req.getCables() : List.of();
        List<CadCommitRequestDto.CadDraftMovePayload> moves = req != null && req.getMoves() != null ? req.getMoves() : List.of();
        List<CadCommitRequestDto.CadDraftSplitPayload> splits = req != null && req.getSplits() != null ? req.getSplits() : List.of();
        List<CadCommitRequestDto.CadDraftZonePayload> zones = req != null && req.getZones() != null ? req.getZones() : List.of();
        List<CadCommitRequestDto.CadDraftAnnotationPayload> annotations = req != null && req.getAnnotations() != null ? req.getAnnotations() : List.of();
        if (nodes.isEmpty() && cables.isEmpty() && moves.isEmpty() && splits.isEmpty() && zones.isEmpty() && annotations.isEmpty()) {
            throw new IllegalArgumentException("At least one draft node, cable, zone, annotation, relocation, or cable split is required to commit.");
        }

        Map<String, UUID> idMap = new LinkedHashMap<>();
        Map<UUID, String> createdKindMap = new HashMap<>();
        Map<String, Integer> createdByType = new LinkedHashMap<>();
        int totalCreated = 0;

        List<String> order = List.of("POP", "POLE", "CLOSURE", "ODC", "ODP", "HOMEPASS");
        for (String kind : order) {
            for (CadCommitRequestDto.CadDraftNodePayload node : nodes) {
                if (!kind.equalsIgnoreCase(node.getKind())) continue;
                UUID createdId = createSingleNode(project.getId(), ws, node, idMap, createdKindMap);
                if (StringUtils.hasText(node.getClientTempId())) {
                    idMap.put(node.getClientTempId(), createdId);
                }
                createdKindMap.put(createdId, kind);
                createdByType.merge(kind, 1, Integer::sum);
                totalCreated++;
            }
        }

        for (CadCommitRequestDto.CadDraftCablePayload cable : cables) {
            UUID createdId = createSingleCable(project.getId(), ws, cable);
            if (StringUtils.hasText(cable.getClientTempId())) {
                idMap.put(cable.getClientTempId(), createdId);
            }
            createdByType.merge("CABLE", 1, Integer::sum);
            totalCreated++;
        }

        for (CadCommitRequestDto.CadDraftMovePayload move : moves) {
            CadSpatialAutomationDto.RedlineGeometryResponse moved = spatialAutomationService.updateAssetGeometry(
                    CadSpatialAutomationDto.RedlineGeometryRequest.builder()
                            .projectId(project.getId())
                            .assetType(move.getAssetType())
                            .assetId(move.getAssetId())
                            .lng(move.getLng())
                            .lat(move.getLat())
                            .coordinates(move.getCoordinates())
                            .build());
            if (StringUtils.hasText(move.getClientTempId()) && moved != null && moved.getAssetId() != null) {
                idMap.put(move.getClientTempId(), moved.getAssetId());
            }
            createdByType.merge("MOVE", 1, Integer::sum);
            totalCreated++;
        }

        for (CadCommitRequestDto.CadDraftSplitPayload split : splits) {
            CadSpatialAutomationDto.SplitCableResponse splitRes = spatialAutomationService.splitCableAtClosure(
                    CadSpatialAutomationDto.SplitCableRequest.builder()
                            .projectId(project.getId())
                            .cableId(split.getCableId())
                            .splitLng(split.getSplitLng())
                            .splitLat(split.getSplitLat())
                            .closureCode(split.getClosureCode())
                            .closureType(split.getClosureType())
                            .build());
            if (StringUtils.hasText(split.getClientTempId()) && splitRes != null && splitRes.getClosureId() != null) {
                idMap.put(split.getClientTempId(), splitRes.getClosureId());
            }
            createdByType.merge("SPLIT", 1, Integer::sum);
            totalCreated++;
        }

        for (CadCommitRequestDto.CadDraftZonePayload zone : zones) {
            CadZoneDto createdZone = cadZoneService.createZone(CadZoneDto.builder()
                    .projectId(project.getId())
                    .code(zone.getCode())
                    .name(zone.getName())
                    .zoneType(zone.getZoneType())
                    .fillColor(zone.getFillColor())
                    .areaSqm(zone.getAreaSqm())
                    .perimeterM(zone.getPerimeterM())
                    .coordinates(zone.getCoordinates())
                    .notes(zone.getNotes())
                    .build());
            if (StringUtils.hasText(zone.getClientTempId()) && createdZone != null && createdZone.getId() != null) {
                idMap.put(zone.getClientTempId(), createdZone.getId());
            }
            createdByType.merge("ZONE", 1, Integer::sum);
            totalCreated++;
        }

        if (cadAnnotationService != null) {
            for (CadCommitRequestDto.CadDraftAnnotationPayload ann : annotations) {
                CadAnnotationDto createdAnn = cadAnnotationService.create(CadAnnotationDto.builder()
                        .projectId(project.getId())
                        .workspaceId(ws.getId())
                        .code(ann.getCode())
                        .title(ann.getTitle())
                        .body(ann.getBody())
                        .category(ann.getCategory())
                        .photoObjectKey(ann.getPhotoObjectKey())
                        .lng(ann.getLng())
                        .lat(ann.getLat())
                        .build());
                if (StringUtils.hasText(ann.getClientTempId()) && createdAnn != null && createdAnn.getId() != null) {
                    idMap.put(ann.getClientTempId(), createdAnn.getId());
                }
                createdByType.merge("ANNOTATION", 1, Integer::sum);
                totalCreated++;
            }
        }

        ws.setStatus("AS_BUILT".equals(ws.getDesignStage()) ? "AS_BUILT" : "COMMITTED");
        ws.setCommittedAssetsCount((ws.getCommittedAssetsCount() != null ? ws.getCommittedAssetsCount() : 0) + totalCreated);
        ws.setCommittedAt(LocalDateTime.now());
        ws.setCommittedBy(resolveActorName());
        ws.setDraftJson("[]");
        ws.setPlannedNodesCount(0);
        ws.setPlannedCablesCount(0);
        ws.setPlannedLengthMeters(BigDecimal.ZERO);
        ws.setEstimatedBoqIdr(BigDecimal.ZERO);
        CadDesignWorkspace saved = workspaceRepository.save(ws);
        // Re-stamp AuditContext after nested @AuditRequired asset mutations (e.g. POLE_CREATED) cleared ThreadLocal
        com.company.ftthgis.config.tenant.AuditContext.setProject(project.getName(), project.getId());
        com.company.ftthgis.config.tenant.AuditContext.setResource(saved.getCode(), saved.getId().toString());

        return CadCommitRequestDto.CadCommitResultDto.builder()
                .committedCount(totalCreated)
                .idMap(idMap)
                .createdByType(createdByType)
                .workspace(toDto(saved, true))
                .build();
    }

    private UUID createSingleNode(
            UUID projectId,
            CadDesignWorkspace ws,
            CadCommitRequestDto.CadDraftNodePayload n,
            Map<String, UUID> idMap,
            Map<UUID, String> createdKindMap) {
        if (n.getLng() == null || n.getLat() == null || !StringUtils.hasText(n.getCode())) {
            throw new IllegalArgumentException("Every CAD node must have code, lng, and lat.");
        }
        String kind = n.getKind().trim().toUpperCase(Locale.ROOT);
        String code = n.getCode().trim();
        String name = StringUtils.hasText(n.getName()) ? n.getName().trim() : code;
        String status = StringUtils.hasText(n.getStatus()) ? n.getStatus().trim().toUpperCase(Locale.ROOT) : "ACTIVE";
        UUID rawParentId = resolveRefUuid(n.getParentRefId(), idMap);
        UUID resolvedParentId = resolveValidatedParentId(projectId, kind, code, rawParentId, createdKindMap);
        String note = buildCommitNote(ws.getCode(), n.getNotes(), n.getParentRefCode());

        return switch (kind) {
            case "POP" -> networkPopService.createPop(NetworkPopDto.builder()
                    .projectId(projectId)
                    .code(code)
                    .name(name)
                    .siteType(StringUtils.hasText(n.getSiteType()) ? n.getSiteType() : "POP")
                    .address(trimOrNull(n.getAddress()))
                    .rackCount(n.getRackCount() != null ? n.getRackCount() : 2)
                    .odfPortCapacity(n.getOdfPortCapacity() != null ? n.getOdfPortCapacity() : 144)
                    .status(status)
                    .lng(n.getLng())
                    .lat(n.getLat())
                    .notes(note)
                    .build()).getId();
            case "POLE" -> networkPoleService.createPole(NetworkPoleDto.builder()
                    .projectId(projectId)
                    .code(code)
                    .name(name)
                    .ownershipType(StringUtils.hasText(n.getOwnershipType()) ? n.getOwnershipType() : "OWN")
                    .structureType(StringUtils.hasText(n.getStructureType()) ? n.getStructureType() : "STEEL_POLE")
                    .heightMeters(n.getHeightMeters() != null ? n.getHeightMeters() : 7.0)
                    .address(trimOrNull(n.getAddress()))
                    .status(status)
                    .lng(n.getLng())
                    .lat(n.getLat())
                    .notes(note)
                    .build()).getId();
            case "CLOSURE" -> jointClosureService.createClosure(JointClosureDto.builder()
                    .projectId(projectId)
                    .poleId(resolvedParentId)
                    .code(code)
                    .name(name)
                    .closureType(StringUtils.hasText(n.getClosureType()) ? n.getClosureType() : "DOME")
                    .coreCapacity(n.getCoreCapacity() != null ? n.getCoreCapacity() : 48)
                    .status(status)
                    .lng(n.getLng())
                    .lat(n.getLat())
                    .notes(note)
                    .build()).getId();
            case "ODC" -> {
                ODCDto odc = new ODCDto();
                odc.setProjectId(projectId);
                odc.setOltId(resolvedParentId != null ? resolvedParentId : ws.getTargetOltId());
                odc.setCode(code);
                odc.setName(name);
                odc.setCapacity(n.getCapacity() != null ? n.getCapacity() : 48);
                odc.setUsedCapacity(0);
                odc.setStatus(status);
                odc.setAddress(trimOrNull(n.getAddress()));
                odc.setLng(n.getLng());
                odc.setLat(n.getLat());
                odc.setLastNote(note);
                yield odcService.createOdc(odc).getId();
            }
            case "ODP" -> {
                ODPDto odp = new ODPDto();
                odp.setProjectId(projectId);
                odp.setOdcId(resolvedParentId);
                odp.setCode(code);
                odp.setTotalPort(n.getTotalPort() != null ? n.getTotalPort() : 16);
                odp.setUsedPort(0);
                odp.setStatus(status);
                odp.setAddress(trimOrNull(n.getAddress()));
                odp.setLng(n.getLng());
                odp.setLat(n.getLat());
                odp.setLastNote(note);
                yield odpService.createOdp(odp).getId();
            }
            case "HOMEPASS" -> homepassFeasibilityService.createHomepass(HomepassDto.builder()
                    .projectId(projectId)
                    .nearestOdpId(resolvedParentId)
                    .code(code)
                    .name(name)
                    .buildingType(StringUtils.hasText(n.getBuildingType()) ? n.getBuildingType() : "RESIDENTIAL")
                    .address(StringUtils.hasText(n.getAddress())
                            ? n.getAddress().trim()
                            : String.format(Locale.US, "CAD Plot (%.5f, %.5f)", n.getLat(), n.getLng()))
                    .status("UNCOVERED".equals(status) ? status : "READY_FOR_SALE")
                    .lng(n.getLng())
                    .lat(n.getLat())
                    .notes(note)
                    .build()).getId();
            default -> throw new IllegalArgumentException("Unsupported CAD node kind: " + kind);
        };
    }

    private UUID resolveValidatedParentId(
            UUID projectId,
            String childKind,
            String childCode,
            UUID candidateId,
            Map<UUID, String> createdKindMap) {
        if (candidateId == null) return null;
        String expected = expectedParentKind(childKind);
        if (expected == null) return null;
        if (createdKindMap.containsKey(candidateId)) {
            if (expected.equals(createdKindMap.get(candidateId))) return candidateId;
            log.warn("Ignoring incompatible batch parentRefId {} (kind {}) for {} {} (expected {})",
                    candidateId, createdKindMap.get(candidateId), childKind, childCode, expected);
            return null;
        }
        if (jdbcTemplate == null) return candidateId;
        String sql = "POLE".equals(expected)
                ? "SELECT COUNT(*) FROM network_poles WHERE id = ? AND project_id = ? AND deleted_at IS NULL"
                : "SELECT COUNT(*) FROM network_nodes WHERE id = ? AND project_id = ? AND node_type = ? AND deleted_at IS NULL";
        try {
            Integer cnt = "POLE".equals(expected)
                    ? jdbcTemplate.queryForObject(sql, Integer.class, candidateId, projectId)
                    : jdbcTemplate.queryForObject(sql, Integer.class, candidateId, projectId, expected);
            if (cnt != null && cnt > 0) return candidateId;
        } catch (Exception ignored) {
            return null;
        }
        log.warn("Ignoring incompatible/missing live parentRefId {} for {} {} (expected {})",
                candidateId, childKind, childCode, expected);
        return null;
    }

    static String expectedParentKind(String childKind) {
        return switch (childKind) {
            case "CLOSURE" -> "POLE";
            case "ODC" -> "OLT";
            case "ODP" -> "ODC";
            case "HOMEPASS" -> "ODP";
            default -> null;
        };
    }

    private UUID createSingleCable(
            UUID projectId,
            CadDesignWorkspace ws,
            CadCommitRequestDto.CadDraftCablePayload c) {
        if (!StringUtils.hasText(c.getCode()) || c.getCoordinates() == null || c.getCoordinates().size() < 2) {
            throw new IllegalArgumentException("Every CAD cable must have code and at least 2 coordinates.");
        }
        String type = StringUtils.hasText(c.getCableType()) ? c.getCableType().trim().toUpperCase(Locale.ROOT) : "DISTRIBUTION";
        int fibers = c.getFiberCount() != null && c.getFiberCount() > 0 ? c.getFiberCount() : 24;
        String routeDesc = (StringUtils.hasText(c.getFromRefCode()) || StringUtils.hasText(c.getToRefCode()))
                ? String.format("[%s -> %s]",
                StringUtils.hasText(c.getFromRefCode()) ? c.getFromRefCode() : "?",
                StringUtils.hasText(c.getToRefCode()) ? c.getToRefCode() : "?")
                : "";
        String note = ("CAD " + ws.getCode() + " " + routeDesc + (StringUtils.hasText(c.getNotes()) ? " · " + c.getNotes().trim() : "")).trim();

        FiberCableDto cableDto = new FiberCableDto();
        cableDto.setProjectId(projectId);
        cableDto.setCode(c.getCode().trim());
        cableDto.setCableType(type);
        cableDto.setFiberCount(fibers);
        cableDto.setLengthMeters(c.getLengthMeters());
        cableDto.setStatus(StringUtils.hasText(c.getStatus()) ? c.getStatus().trim().toUpperCase(Locale.ROOT) : "ACTIVE");
        cableDto.setCoordinates(c.getCoordinates());
        cableDto.setLastNote(note);
        return fiberCableService.createCable(cableDto).getId();
    }

    private void validateHierarchyRefs(UUID orgId, UUID projectId, UUID targetPopId, UUID targetOltId) {
        if (targetPopId != null) {
            NetworkPop pop = popRepository.findById(targetPopId)
                    .orElseThrow(() -> new EntityNotFoundException("Target POP not found: " + targetPopId));
            if (!orgId.equals(pop.getOrganization().getId()) || !projectId.equals(pop.getProject().getId())) {
                throw new AccessDeniedException("Target POP does not belong to this project.");
            }
        }
        if (targetOltId != null) {
            OLT olt = oltRepository.findById(targetOltId)
                    .orElseThrow(() -> new EntityNotFoundException("Target OLT not found: " + targetOltId));
            if (olt.getOrganization() == null || !orgId.equals(olt.getOrganization().getId())
                    || olt.getProject() == null || !projectId.equals(olt.getProject().getId())) {
                throw new AccessDeniedException("Target OLT does not belong to this project.");
            }
        }
    }

    private CadDesignWorkspaceDto toDto(CadDesignWorkspace w, boolean includeDraft) {
        String popCode = w.getTargetPopId() != null
                ? popRepository.findById(w.getTargetPopId()).map(NetworkPop::getCode).orElse(null)
                : null;
        String oltCode = w.getTargetOltId() != null
                ? oltRepository.findById(w.getTargetOltId()).map(OLT::getCode).orElse(null)
                : null;

        return CadDesignWorkspaceDto.builder()
                .id(w.getId())
                .projectId(w.getProject().getId())
                .code(w.getCode())
                .name(w.getName())
                .designStage(w.getDesignStage())
                .status(w.getStatus())
                .surveyorName(w.getSurveyorName())
                .surveyDate(w.getSurveyDate())
                .surveyNotes(w.getSurveyNotes())
                .targetPopId(w.getTargetPopId())
                .targetPopCode(popCode)
                .targetOltId(w.getTargetOltId())
                .targetOltCode(oltCode)
                .defaultBasemap(w.getDefaultBasemap())
                .odpCoverageRadiusM(w.getOdpCoverageRadiusM())
                .opticalBudgetClass(w.getOpticalBudgetClass())
                .defaultPoleSpacingM(w.getDefaultPoleSpacingM())
                .draftJson(includeDraft ? w.getDraftJson() : null)
                .plannedNodesCount(w.getPlannedNodesCount())
                .plannedCablesCount(w.getPlannedCablesCount())
                .plannedLengthMeters(w.getPlannedLengthMeters())
                .estimatedBoqIdr(w.getEstimatedBoqIdr())
                .committedAssetsCount(w.getCommittedAssetsCount())
                .committedAt(w.getCommittedAt())
                .committedBy(w.getCommittedBy())
                .createdAt(w.getCreatedAt())
                .updatedAt(w.getUpdatedAt())
                .createdBy(w.getCreatedBy())
                .build();
    }

    private UUID resolveRefUuid(String ref, Map<String, UUID> idMap) {
        if (!StringUtils.hasText(ref)) return null;
        if (idMap.containsKey(ref)) return idMap.get(ref);
        try {
            return UUID.fromString(ref.trim());
        } catch (IllegalArgumentException ignored) {
            return null;
        }
    }

    private String buildCommitNote(String wsCode, String userNote, String parentCode) {
        StringBuilder sb = new StringBuilder("CAD ").append(wsCode);
        if (StringUtils.hasText(parentCode)) sb.append(" · Parent: ").append(parentCode.trim());
        if (StringUtils.hasText(userNote)) sb.append(" · ").append(userNote.trim());
        return sb.toString();
    }

    private CadDesignWorkspace findWorkspaceForOrg(UUID id, UUID orgId) {
        return workspaceRepository.findByIdAndOrganizationId(id, orgId)
                .orElseThrow(() -> new EntityNotFoundException("CAD design workspace not found: " + id));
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
        com.company.ftthgis.config.tenant.AuditContext.setProject(project.getName(), project.getId());
        return project;
    }

    private UUID requireOrgId() {
        UUID orgId = OrganizationContext.getOrganizationId();
        if (orgId == null) throw new AccessDeniedException("Organization context is required.");
        return orgId;
    }

    private String resolveActorName() {
        Authentication auth = SecurityContextHolder.getContext().getAuthentication();
        return auth != null && StringUtils.hasText(auth.getName()) ? auth.getName() : "system";
    }

    private static String normalizeEnum(String val, Set<String> allowed, String fallback) {
        if (!StringUtils.hasText(val)) return fallback;
        String u = val.trim().toUpperCase(Locale.ROOT);
        return allowed.contains(u) ? u : fallback;
    }

    private static int clampInt(Integer val, int min, int max, int fallback) {
        if (val == null) return fallback;
        return Math.max(min, Math.min(max, val));
    }

    private static String trimOrNull(String v) {
        return StringUtils.hasText(v) ? v.trim() : null;
    }
}
