package com.company.ftthgis.domain.network.service;

import com.company.ftthgis.config.logging.AuditRequired;
import com.company.ftthgis.config.tenant.OrganizationContext;
import com.company.ftthgis.domain.network.dto.NetworkPopDto;
import com.company.ftthgis.domain.network.entity.NetworkPop;
import com.company.ftthgis.domain.network.repository.NetworkPopRepository;
import com.company.ftthgis.domain.network.repository.OLTRepository;
import com.company.ftthgis.domain.tenant.entity.Organization;
import com.company.ftthgis.domain.tenant.entity.Project;
import com.company.ftthgis.domain.tenant.repository.OrganizationRepository;
import com.company.ftthgis.domain.tenant.repository.ProjectRepository;
import com.company.ftthgis.service.ProjectQuotaService;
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
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.util.StringUtils;

import java.util.Optional;
import java.util.UUID;

@Service
@RequiredArgsConstructor
@Transactional
@Slf4j
public class NetworkPopService {

    private final NetworkPopRepository popRepository;
    private final ProjectRepository projectRepository;
    private final OrganizationRepository organizationRepository;
    private final ProjectQuotaService projectQuotaService;
    private final OLTRepository oltRepository;

    private final GeometryFactory geometryFactory = new GeometryFactory(new PrecisionModel(), 4326);

    @Transactional(readOnly = true)
    public Page<NetworkPopDto> getPops(UUID projectId, String search, String status, String siteType, Pageable pageable) {
        UUID orgId = OrganizationContext.getOrganizationId();
        Specification<NetworkPop> spec = (root, query, cb) -> {
            var predicates = cb.conjunction();
            if (orgId != null) {
                predicates = cb.and(predicates, cb.equal(root.get("organization").get("id"), orgId));
            }
            if (projectId != null) {
                predicates = cb.and(predicates, cb.equal(root.get("project").get("id"), projectId));
            }
            if (StringUtils.hasText(search)) {
                String pattern = "%" + search.trim().toLowerCase() + "%";
                predicates = cb.and(predicates, cb.or(
                        cb.like(cb.lower(root.get("code")), pattern),
                        cb.like(cb.lower(root.get("name")), pattern),
                        cb.like(cb.lower(root.get("address")), pattern)
                ));
            }
            if (StringUtils.hasText(status) && !"ALL".equalsIgnoreCase(status)) {
                predicates = cb.and(predicates, cb.equal(cb.upper(root.get("status")), status.trim().toUpperCase()));
            }
            if (StringUtils.hasText(siteType) && !"ALL".equalsIgnoreCase(siteType)) {
                predicates = cb.and(predicates, cb.equal(cb.upper(root.get("siteType")), siteType.trim().toUpperCase()));
            }
            return predicates;
        };
        return popRepository.findAll(spec, pageable).map(this::toDto);
    }

    @AuditRequired(
        action = "POP_CREATED",
        resourceType = "POP",
        logGroup = "NETWORK",
        scope = "PROJECT",
        category = "NETWORK_ASSET",
        resourceIdExpression = "#dto.code",
        projectIdExpression = "#dto.projectId != null ? #dto.projectId.toString() : ''"
    )
    public NetworkPopDto createPop(NetworkPopDto dto) {
        if (dto == null || dto.getProjectId() == null) {
            throw new IllegalArgumentException("Project ID is required for POP creation");
        }
        if (!StringUtils.hasText(dto.getCode()) || !StringUtils.hasText(dto.getName())) {
            throw new IllegalArgumentException("POP code and name are required");
        }

        Project project = projectRepository.findById(dto.getProjectId())
                .orElseThrow(() -> new EntityNotFoundException("Project not found: " + dto.getProjectId()));
        Organization org = project.getOrganization();
        UUID orgId = org != null ? org.getId() : OrganizationContext.getOrganizationId();

        String normalizedCode = dto.getCode().trim().toUpperCase();
        if (orgId != null && popRepository.existsByOrganizationIdAndProjectIdAndCode(orgId, project.getId(), normalizedCode)) {
            throw new IllegalArgumentException("POP with code '" + normalizedCode + "' already exists in this project");
        }

        if (org != null && projectQuotaService != null) {
            organizationRepository.findByIdForUpdate(org.getId())
                    .or(() -> Optional.of(org))
                    .ifPresent(projectQuotaService::assertCanCreatePop);
        }

        NetworkPop pop = new NetworkPop();
        pop.setProject(project);
        if (org != null) pop.setOrganization(org);
        applyFields(pop, dto, normalizedCode);
        pop = popRepository.save(pop);
        return toDto(pop);
    }

    @AuditRequired(
        action = "POP_UPDATED",
        resourceType = "POP",
        logGroup = "NETWORK",
        scope = "PROJECT",
        category = "NETWORK_ASSET",
        resourceIdExpression = "#id.toString()"
    )
    public NetworkPopDto updatePop(UUID id, NetworkPopDto dto) {
        NetworkPop pop = popRepository.findById(id)
                .orElseThrow(() -> new EntityNotFoundException("POP not found: " + id));
        String normalizedCode = StringUtils.hasText(dto.getCode())
                ? dto.getCode().trim().toUpperCase()
                : pop.getCode();
        if (!normalizedCode.equalsIgnoreCase(pop.getCode())
                && pop.getOrganization() != null
                && pop.getProject() != null
                && popRepository.existsByOrganizationIdAndProjectIdAndCode(
                        pop.getOrganization().getId(), pop.getProject().getId(), normalizedCode)) {
            throw new IllegalArgumentException("POP with code '" + normalizedCode + "' already exists in this project");
        }
        applyFields(pop, dto, normalizedCode);
        pop = popRepository.save(pop);
        return toDto(pop);
    }

    @AuditRequired(
        action = "POP_DELETED",
        resourceType = "POP",
        logGroup = "NETWORK",
        scope = "PROJECT",
        category = "NETWORK_ASSET",
        severity = "WARN",
        resourceIdExpression = "#id.toString()"
    )
    public void deletePop(UUID id) {
        NetworkPop pop = popRepository.findById(id)
                .orElseThrow(() -> new EntityNotFoundException("POP not found: " + id));
        popRepository.delete(pop);
    }

    @Transactional(readOnly = true)
    public UUID resolveProjectIdForPop(UUID popId) {
        return popRepository.findById(popId)
                .map(p -> p.getProject() != null ? p.getProject().getId() : null)
                .orElse(null);
    }

    private void applyFields(NetworkPop pop, NetworkPopDto dto, String normalizedCode) {
        pop.setCode(normalizedCode);
        if (StringUtils.hasText(dto.getName())) {
            pop.setName(dto.getName().trim());
        }
        if (StringUtils.hasText(dto.getSiteType())) {
            pop.setSiteType(dto.getSiteType().trim().toUpperCase());
        }
        if (dto.getAddress() != null) {
            pop.setAddress(dto.getAddress().trim());
        }
        if (dto.getRackCount() != null && dto.getRackCount() > 0) {
            pop.setRackCount(dto.getRackCount());
        }
        if (dto.getOdfPortCapacity() != null && dto.getOdfPortCapacity() > 0) {
            pop.setOdfPortCapacity(dto.getOdfPortCapacity());
        }
        if (StringUtils.hasText(dto.getPowerSource())) {
            pop.setPowerSource(dto.getPowerSource().trim());
        }
        if (StringUtils.hasText(dto.getStatus())) {
            pop.setStatus(dto.getStatus().trim().toUpperCase());
        }
        if (dto.getNotes() != null) {
            pop.setNotes(dto.getNotes().trim());
        }
        if (dto.getLng() != null && dto.getLat() != null) {
            Point pt = geometryFactory.createPoint(new Coordinate(dto.getLng(), dto.getLat()));
            pt.setSRID(4326);
            pop.setGeom(pt);
        }
    }

    private NetworkPopDto toDto(NetworkPop pop) {
        long oltCount = oltRepository != null && pop.getId() != null
                ? oltRepository.countByPopId(pop.getId())
                : 0L;
        return NetworkPopDto.builder()
                .id(pop.getId())
                .code(pop.getCode())
                .name(pop.getName())
                .siteType(pop.getSiteType())
                .address(pop.getAddress())
                .rackCount(pop.getRackCount())
                .odfPortCapacity(pop.getOdfPortCapacity())
                .powerSource(pop.getPowerSource())
                .status(pop.getStatus())
                .lat(pop.getGeom() != null ? pop.getGeom().getY() : null)
                .lng(pop.getGeom() != null ? pop.getGeom().getX() : null)
                .notes(pop.getNotes())
                .oltCount(oltCount)
                .createdAt(pop.getCreatedAt())
                .projectId(pop.getProject() != null ? pop.getProject().getId() : null)
                .build();
    }
}
