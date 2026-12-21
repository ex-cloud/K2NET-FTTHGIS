package com.company.ftthgis.domain.network.service;

import com.company.ftthgis.config.logging.AuditRequired;
import com.company.ftthgis.config.security.SpatialSecurityEvaluator;
import com.company.ftthgis.config.tenant.OrganizationContext;
import com.company.ftthgis.domain.network.dto.NetworkPoleDto;
import com.company.ftthgis.domain.network.dto.UtilityPolePermitDto;
import com.company.ftthgis.domain.network.entity.NetworkPole;
import com.company.ftthgis.domain.network.entity.UtilityPolePermit;
import com.company.ftthgis.domain.network.repository.JointClosureRepository;
import com.company.ftthgis.domain.network.repository.NetworkPoleRepository;
import com.company.ftthgis.domain.network.repository.UtilityPolePermitRepository;
import com.company.ftthgis.domain.tenant.entity.Organization;
import com.company.ftthgis.domain.tenant.entity.Project;
import com.company.ftthgis.domain.tenant.repository.ProjectRepository;
import com.company.ftthgis.service.TenantPackageSubscriptionService;
import jakarta.persistence.EntityNotFoundException;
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

import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.temporal.ChronoUnit;
import java.util.*;

@Service
@RequiredArgsConstructor
@Transactional
@Slf4j
public class NetworkPoleService {

    public static final String ROW_PERMIT_FEATURE_KEY = "feature.compliance.pole_permits";

    private final NetworkPoleRepository poleRepository;
    private final UtilityPolePermitRepository permitRepository;
    private final JointClosureRepository jointClosureRepository;
    private final ProjectRepository projectRepository;
    private final TenantPackageSubscriptionService subscriptionService;
    private final SpatialSecurityEvaluator spatialSecurityEvaluator;

    private final GeometryFactory geometryFactory = new GeometryFactory(new PrecisionModel(), 4326);

    @Transactional(readOnly = true)
    public Page<NetworkPoleDto> getPoles(
            UUID projectId, String search, String status, String ownershipType, Pageable pageable) {
        UUID orgId = OrganizationContext.getOrganizationId();
        Specification<NetworkPole> spec = (root, query, cb) -> {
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
                        cb.like(cb.lower(root.get("address")), pattern)
                ));
            }
            if (StringUtils.hasText(status) && !"ALL".equalsIgnoreCase(status)) {
                predicates = cb.and(predicates, cb.equal(cb.upper(root.get("status")), status.trim().toUpperCase(Locale.ROOT)));
            }
            if (StringUtils.hasText(ownershipType) && !"ALL".equalsIgnoreCase(ownershipType)) {
                predicates = cb.and(predicates, cb.equal(cb.upper(root.get("ownershipType")), ownershipType.trim().toUpperCase(Locale.ROOT)));
            }
            return predicates;
        };
        return poleRepository.findAll(spec, pageable).map(this::toPoleDto);
    }

    @Transactional(readOnly = true)
    public Map<String, Object> getPoleSummary(UUID projectId) {
        Project project = projectRepository.findById(projectId)
                .orElseThrow(() -> new EntityNotFoundException("Project not found: " + projectId));
        UUID orgId = project.getOrganization() != null ? project.getOrganization().getId() : OrganizationContext.getOrganizationId();
        boolean hasRowPermitFeature = spatialSecurityEvaluator.isCurrentUserPlatformAdmin()
                || (orgId != null && subscriptionService.hasActiveFeature(orgId, ROW_PERMIT_FEATURE_KEY));

        long totalPoles = poleRepository.countByProjectId(projectId);
        long ownPoles = poleRepository.countByProjectIdAndOwnershipType(projectId, "OWN");
        long plnRent = poleRepository.countByProjectIdAndOwnershipType(projectId, "PLN_RENT");
        long telkomRent = poleRepository.countByProjectIdAndOwnershipType(projectId, "TELKOM_RENT");
        long jointPoles = poleRepository.countByProjectIdAndOwnershipType(projectId, "JOINT");
        BigDecimal totalMonthlyRowFee = poleRepository.sumMonthlyRowFeeByProjectId(projectId);

        List<UtilityPolePermit> permits = permitRepository.findByProjectIdOrderByExpiryDateAsc(projectId);
        LocalDate today = LocalDate.now();
        long expiringSoon = permits.stream()
                .filter(p -> p.getExpiryDate() != null && !p.getExpiryDate().isBefore(today) && !p.getExpiryDate().isAfter(today.plusDays(30)))
                .count();
        long expired = permits.stream()
                .filter(p -> p.getExpiryDate() != null && p.getExpiryDate().isBefore(today))
                .count();

        Map<String, Object> result = new LinkedHashMap<>();
        result.put("projectId", projectId);
        result.put("totalPoles", totalPoles);
        result.put("ownPoles", ownPoles);
        result.put("rentedPoles", Math.max(0, totalPoles - ownPoles));
        result.put("plnRentPoles", plnRent);
        result.put("telkomRentPoles", telkomRent);
        result.put("jointPoles", jointPoles);
        result.put("totalMonthlyRowFee", totalMonthlyRowFee != null ? totalMonthlyRowFee : BigDecimal.ZERO);
        result.put("totalPermits", permits.size());
        result.put("expiringSoonPermits", expiringSoon);
        result.put("expiredPermits", expired);
        result.put("hasRowPermitFeature", hasRowPermitFeature);
        return result;
    }

    @AuditRequired(
            action = "POLE_CREATED",
            resourceType = "NETWORK_POLE",
            logGroup = "NETWORK",
            scope = "PROJECT",
            category = "NETWORK_ASSET",
            resourceIdExpression = "#dto.code",
            projectIdExpression = "#dto.projectId != null ? #dto.projectId.toString() : ''"
    )
    public NetworkPoleDto createPole(NetworkPoleDto dto) {
        if (dto == null || dto.getProjectId() == null) {
            throw new IllegalArgumentException("Project ID is required for pole creation");
        }
        if (!StringUtils.hasText(dto.getCode()) || !StringUtils.hasText(dto.getName())) {
            throw new IllegalArgumentException("Pole code and name are required");
        }
        Project project = projectRepository.findById(dto.getProjectId())
                .orElseThrow(() -> new EntityNotFoundException("Project not found: " + dto.getProjectId()));
        Organization org = project.getOrganization();
        UUID orgId = org != null ? org.getId() : OrganizationContext.getOrganizationId();

        String normalizedCode = dto.getCode().trim().toUpperCase(Locale.ROOT);
        if (orgId != null && poleRepository.existsByOrganizationIdAndProjectIdAndCode(orgId, project.getId(), normalizedCode)) {
            throw new IllegalArgumentException("Pole with code '" + normalizedCode + "' already exists in this project");
        }

        NetworkPole pole = new NetworkPole();
        pole.setProject(project);
        if (org != null) pole.setOrganization(org);
        applyPoleFields(pole, dto, normalizedCode);
        pole = poleRepository.save(pole);
        return toPoleDto(pole);
    }

    @AuditRequired(
            action = "POLE_UPDATED",
            resourceType = "NETWORK_POLE",
            logGroup = "NETWORK",
            scope = "PROJECT",
            category = "NETWORK_ASSET",
            resourceIdExpression = "#id.toString()"
    )
    public NetworkPoleDto updatePole(UUID id, NetworkPoleDto dto) {
        NetworkPole pole = poleRepository.findById(id)
                .orElseThrow(() -> new EntityNotFoundException("Pole not found: " + id));
        String normalizedCode = StringUtils.hasText(dto.getCode())
                ? dto.getCode().trim().toUpperCase(Locale.ROOT)
                : pole.getCode();
        if (!normalizedCode.equalsIgnoreCase(pole.getCode())
                && pole.getOrganization() != null
                && pole.getProject() != null
                && poleRepository.existsByOrganizationIdAndProjectIdAndCode(
                        pole.getOrganization().getId(), pole.getProject().getId(), normalizedCode)) {
            throw new IllegalArgumentException("Pole with code '" + normalizedCode + "' already exists in this project");
        }
        applyPoleFields(pole, dto, normalizedCode);
        pole = poleRepository.save(pole);
        return toPoleDto(pole);
    }

    @AuditRequired(
            action = "POLE_DELETED",
            resourceType = "NETWORK_POLE",
            logGroup = "NETWORK",
            scope = "PROJECT",
            category = "NETWORK_ASSET",
            severity = "WARN",
            resourceIdExpression = "#id.toString()"
    )
    public void deletePole(UUID id) {
        NetworkPole pole = poleRepository.findById(id)
                .orElseThrow(() -> new EntityNotFoundException("Pole not found: " + id));
        poleRepository.delete(pole);
    }

    @Transactional(readOnly = true)
    public List<UtilityPolePermitDto> getPermits(UUID projectId, UUID poleId) {
        assertPermitFeatureUnlocked(projectId);
        List<UtilityPolePermit> list = poleId != null
                ? permitRepository.findByPoleIdOrderByExpiryDateAsc(poleId)
                : permitRepository.findByProjectIdOrderByExpiryDateAsc(projectId);
        return list.stream().map(this::toPermitDto).toList();
    }

    @AuditRequired(
            action = "ROW_PERMIT_CREATED",
            resourceType = "UTILITY_POLE_PERMIT",
            logGroup = "COMPLIANCE",
            scope = "PROJECT",
            category = "ROW_PERMIT",
            resourceIdExpression = "#dto.permitNumber",
            projectIdExpression = "#dto.projectId != null ? #dto.projectId.toString() : ''"
    )
    public UtilityPolePermitDto createPermit(UtilityPolePermitDto dto) {
        if (dto == null || dto.getProjectId() == null) {
            throw new IllegalArgumentException("Project ID is required");
        }
        assertPermitFeatureUnlocked(dto.getProjectId());

        if (!StringUtils.hasText(dto.getPermitNumber()) || dto.getExpiryDate() == null) {
            throw new IllegalArgumentException("Permit number and expiry date are required");
        }
        Project project = projectRepository.findById(dto.getProjectId())
                .orElseThrow(() -> new EntityNotFoundException("Project not found: " + dto.getProjectId()));
        Organization org = project.getOrganization();
        UUID orgId = org != null ? org.getId() : OrganizationContext.getOrganizationId();

        String normalizedNum = dto.getPermitNumber().trim().toUpperCase(Locale.ROOT);
        if (orgId != null && permitRepository.existsByOrganizationIdAndPermitNumber(orgId, normalizedNum)) {
            throw new IllegalArgumentException("Permit number '" + normalizedNum + "' already registered in organization");
        }

        UtilityPolePermit permit = new UtilityPolePermit();
        permit.setProject(project);
        if (org != null) permit.setOrganization(org);
        applyPermitFields(permit, dto, project.getId(), normalizedNum);
        permit = permitRepository.save(permit);
        return toPermitDto(permit);
    }

    @AuditRequired(
            action = "ROW_PERMIT_UPDATED",
            resourceType = "UTILITY_POLE_PERMIT",
            logGroup = "COMPLIANCE",
            scope = "PROJECT",
            category = "ROW_PERMIT",
            resourceIdExpression = "#id.toString()"
    )
    public UtilityPolePermitDto updatePermit(UUID id, UtilityPolePermitDto dto) {
        UtilityPolePermit permit = permitRepository.findById(id)
                .orElseThrow(() -> new EntityNotFoundException("Permit not found: " + id));
        UUID projectId = permit.getProject() != null ? permit.getProject().getId() : dto.getProjectId();
        assertPermitFeatureUnlocked(projectId);

        String normalizedNum = StringUtils.hasText(dto.getPermitNumber())
                ? dto.getPermitNumber().trim().toUpperCase(Locale.ROOT)
                : permit.getPermitNumber();
        applyPermitFields(permit, dto, projectId, normalizedNum);
        permit = permitRepository.save(permit);
        return toPermitDto(permit);
    }

    @AuditRequired(
            action = "ROW_PERMIT_DELETED",
            resourceType = "UTILITY_POLE_PERMIT",
            logGroup = "COMPLIANCE",
            scope = "PROJECT",
            category = "ROW_PERMIT",
            severity = "WARN",
            resourceIdExpression = "#id.toString()"
    )
    public void deletePermit(UUID id) {
        UtilityPolePermit permit = permitRepository.findById(id)
                .orElseThrow(() -> new EntityNotFoundException("Permit not found: " + id));
        UUID projectId = permit.getProject() != null ? permit.getProject().getId() : null;
        if (projectId != null) {
            assertPermitFeatureUnlocked(projectId);
        }
        permitRepository.delete(permit);
    }

    private void assertPermitFeatureUnlocked(UUID projectId) {
        if (spatialSecurityEvaluator.isCurrentUserPlatformAdmin()) return;
        UUID orgId = null;
        if (projectId != null) {
            orgId = projectRepository.findById(projectId)
                    .map(p -> p.getOrganization() != null ? p.getOrganization().getId() : null)
                    .orElse(null);
        }
        if (orgId == null) orgId = OrganizationContext.getOrganizationId();
        if (orgId == null || !subscriptionService.hasActiveFeature(orgId, ROW_PERMIT_FEATURE_KEY)) {
            throw new AccessDeniedException(
                    "Utility Pole & RoW Permit Management requires PKG_PLN_ROW_PERMIT add-on or ENTERPRISE plan.");
        }
    }

    private void applyPoleFields(NetworkPole pole, NetworkPoleDto dto, String normalizedCode) {
        pole.setCode(normalizedCode);
        if (StringUtils.hasText(dto.getName())) pole.setName(dto.getName().trim());
        pole.setOwnershipType(StringUtils.hasText(dto.getOwnershipType()) ? dto.getOwnershipType().trim().toUpperCase(Locale.ROOT) : "OWN");
        pole.setStructureType(StringUtils.hasText(dto.getStructureType()) ? dto.getStructureType().trim().toUpperCase(Locale.ROOT) : "STEEL_POLE");
        pole.setHeightMeters(dto.getHeightMeters() != null && dto.getHeightMeters() > 0 ? dto.getHeightMeters() : 7.0);
        pole.setMonthlyRowFee(dto.getMonthlyRowFee() != null ? dto.getMonthlyRowFee() : BigDecimal.ZERO);
        pole.setAddress(dto.getAddress());
        pole.setStatus(StringUtils.hasText(dto.getStatus()) ? dto.getStatus().trim().toUpperCase(Locale.ROOT) : "ACTIVE");
        pole.setNotes(dto.getNotes());
        if (dto.getLat() != null && dto.getLng() != null) {
            Point pt = geometryFactory.createPoint(new Coordinate(dto.getLng(), dto.getLat()));
            pt.setSRID(4326);
            pole.setGeom(pt);
        } else if (pole.getGeom() == null) {
            throw new IllegalArgumentException("Valid latitude & longitude coordinates are required for pole placement");
        }
    }

    private void applyPermitFields(UtilityPolePermit permit, UtilityPolePermitDto dto, UUID projectId, String normalizedNum) {
        permit.setPermitNumber(normalizedNum);
        permit.setUtilityProvider(StringUtils.hasText(dto.getUtilityProvider()) ? dto.getUtilityProvider().trim().toUpperCase(Locale.ROOT) : "PLN");
        permit.setPoleCount(dto.getPoleCount() != null && dto.getPoleCount() > 0 ? dto.getPoleCount() : 1);
        permit.setMonthlyFee(dto.getMonthlyFee() != null ? dto.getMonthlyFee() : BigDecimal.ZERO);
        permit.setIssuedDate(dto.getIssuedDate());
        if (dto.getExpiryDate() != null) permit.setExpiryDate(dto.getExpiryDate());
        permit.setDocumentUrl(dto.getDocumentUrl());
        permit.setNotes(dto.getNotes());
        if (dto.getPoleId() != null) {
            NetworkPole pole = poleRepository.findById(dto.getPoleId())
                    .orElseThrow(() -> new EntityNotFoundException("Linked pole not found: " + dto.getPoleId()));
            if (pole.getProject() == null || !pole.getProject().getId().equals(projectId)) {
                throw new AccessDeniedException("Cross-project pole linking rejected for RoW permit");
            }
            permit.setPole(pole);
        } else {
            permit.setPole(null);
        }
        permit.setStatus(computePermitStatus(permit.getExpiryDate(), dto.getStatus()));
    }

    private String computePermitStatus(LocalDate expiryDate, String requestedStatus) {
        if ("REVOKED".equalsIgnoreCase(requestedStatus)) return "REVOKED";
        if (expiryDate == null) return StringUtils.hasText(requestedStatus) ? requestedStatus.toUpperCase(Locale.ROOT) : "ACTIVE";
        LocalDate today = LocalDate.now();
        if (expiryDate.isBefore(today)) return "EXPIRED";
        if (!expiryDate.isAfter(today.plusDays(30))) return "EXPIRING_SOON";
        return "ACTIVE";
    }

    private NetworkPoleDto toPoleDto(NetworkPole p) {
        long closureCount = jointClosureRepository.count((root, q, cb) -> cb.equal(root.get("pole").get("id"), p.getId()));
        long permitCount = permitRepository.findByPoleIdOrderByExpiryDateAsc(p.getId()).size();
        return NetworkPoleDto.builder()
                .id(p.getId())
                .organizationId(p.getOrganizationIdValue())
                .projectId(p.getProjectIdValue())
                .code(p.getCode())
                .name(p.getName())
                .ownershipType(p.getOwnershipType())
                .structureType(p.getStructureType())
                .heightMeters(p.getHeightMeters())
                .monthlyRowFee(p.getMonthlyRowFee())
                .address(p.getAddress())
                .status(p.getStatus())
                .lat(p.getGeom() != null ? p.getGeom().getY() : null)
                .lng(p.getGeom() != null ? p.getGeom().getX() : null)
                .notes(p.getNotes())
                .permitCount(permitCount)
                .closureCount(closureCount)
                .createdAt(p.getCreatedAt())
                .updatedAt(p.getUpdatedAt())
                .build();
    }

    private UtilityPolePermitDto toPermitDto(UtilityPolePermit p) {
        long daysUntil = p.getExpiryDate() != null ? ChronoUnit.DAYS.between(LocalDate.now(), p.getExpiryDate()) : 0L;
        String poleCode = com.company.ftthgis.domain.common.JpaProxyUtils.safeGet(
                () -> p.getPole() != null ? p.getPole().getCode() : null);
        UUID poleId = poleCode != null ? p.getPole().getId() : null;
        return UtilityPolePermitDto.builder()
                .id(p.getId())
                .organizationId(p.getOrganizationIdValue())
                .projectId(p.getProjectIdValue())
                .poleId(poleId)
                .poleCode(poleCode)
                .permitNumber(p.getPermitNumber())
                .utilityProvider(p.getUtilityProvider())
                .poleCount(p.getPoleCount())
                .monthlyFee(p.getMonthlyFee())
                .issuedDate(p.getIssuedDate())
                .expiryDate(p.getExpiryDate())
                .status(computePermitStatus(p.getExpiryDate(), p.getStatus()))
                .daysUntilExpiry(daysUntil)
                .documentUrl(p.getDocumentUrl())
                .notes(p.getNotes())
                .build();
    }
}
