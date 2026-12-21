package com.company.ftthgis.domain.network.service;

import com.company.ftthgis.config.logging.AuditRequired;
import com.company.ftthgis.config.tenant.OrganizationContext;
import com.company.ftthgis.domain.network.dto.JointClosureDto;
import com.company.ftthgis.domain.network.entity.JointClosure;
import com.company.ftthgis.domain.network.entity.NetworkPole;
import com.company.ftthgis.domain.network.repository.FiberSpliceRepository;
import com.company.ftthgis.domain.network.repository.JointClosureRepository;
import com.company.ftthgis.domain.network.repository.NetworkPoleRepository;
import com.company.ftthgis.domain.tenant.entity.Organization;
import com.company.ftthgis.domain.tenant.entity.Project;
import com.company.ftthgis.domain.tenant.repository.ProjectRepository;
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

import java.util.Locale;
import java.util.UUID;

@Service
@RequiredArgsConstructor
@Transactional
@Slf4j
public class JointClosureService {

    private final JointClosureRepository closureRepository;
    private final NetworkPoleRepository poleRepository;
    private final FiberSpliceRepository spliceRepository;
    private final ProjectRepository projectRepository;

    private final GeometryFactory geometryFactory = new GeometryFactory(new PrecisionModel(), 4326);

    @Transactional(readOnly = true)
    public Page<JointClosureDto> getClosures(
            UUID projectId, String search, String status, String closureType, Pageable pageable) {
        UUID orgId = OrganizationContext.getOrganizationId();
        Specification<JointClosure> spec = (root, query, cb) -> {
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
                        cb.like(cb.lower(root.get("name")), pattern)
                ));
            }
            if (StringUtils.hasText(status) && !"ALL".equalsIgnoreCase(status)) {
                predicates = cb.and(predicates, cb.equal(cb.upper(root.get("status")), status.trim().toUpperCase(Locale.ROOT)));
            }
            if (StringUtils.hasText(closureType) && !"ALL".equalsIgnoreCase(closureType)) {
                predicates = cb.and(predicates, cb.equal(cb.upper(root.get("closureType")), closureType.trim().toUpperCase(Locale.ROOT)));
            }
            return predicates;
        };
        return closureRepository.findAll(spec, pageable).map(this::toDto);
    }

    @AuditRequired(
            action = "JOINT_CLOSURE_CREATED",
            resourceType = "JOINT_CLOSURE",
            logGroup = "NETWORK",
            scope = "PROJECT",
            category = "NETWORK_ASSET",
            resourceIdExpression = "#dto.code",
            projectIdExpression = "#dto.projectId != null ? #dto.projectId.toString() : ''"
    )
    public JointClosureDto createClosure(JointClosureDto dto) {
        if (dto == null || dto.getProjectId() == null) {
            throw new IllegalArgumentException("Project ID is required for Joint Closure");
        }
        if (!StringUtils.hasText(dto.getCode()) || !StringUtils.hasText(dto.getName())) {
            throw new IllegalArgumentException("Joint Closure code and name are required");
        }
        Project project = projectRepository.findById(dto.getProjectId())
                .orElseThrow(() -> new EntityNotFoundException("Project not found: " + dto.getProjectId()));
        Organization org = project.getOrganization();
        UUID orgId = org != null ? org.getId() : OrganizationContext.getOrganizationId();

        String normalizedCode = dto.getCode().trim().toUpperCase(Locale.ROOT);
        if (orgId != null && closureRepository.existsByOrganizationIdAndProjectIdAndCode(orgId, project.getId(), normalizedCode)) {
            throw new IllegalArgumentException("Joint Closure with code '" + normalizedCode + "' already exists in this project");
        }

        JointClosure closure = new JointClosure();
        closure.setProject(project);
        if (org != null) closure.setOrganization(org);
        applyFields(closure, dto, project.getId(), normalizedCode);
        closure = closureRepository.save(closure);
        return toDto(closure);
    }

    @AuditRequired(
            action = "JOINT_CLOSURE_UPDATED",
            resourceType = "JOINT_CLOSURE",
            logGroup = "NETWORK",
            scope = "PROJECT",
            category = "NETWORK_ASSET",
            resourceIdExpression = "#id.toString()"
    )
    public JointClosureDto updateClosure(UUID id, JointClosureDto dto) {
        JointClosure closure = closureRepository.findById(id)
                .orElseThrow(() -> new EntityNotFoundException("Joint Closure not found: " + id));
        UUID projectId = closure.getProject() != null ? closure.getProject().getId() : dto.getProjectId();
        String normalizedCode = StringUtils.hasText(dto.getCode())
                ? dto.getCode().trim().toUpperCase(Locale.ROOT)
                : closure.getCode();
        if (!normalizedCode.equalsIgnoreCase(closure.getCode())
                && closure.getOrganization() != null
                && closure.getProject() != null
                && closureRepository.existsByOrganizationIdAndProjectIdAndCode(
                        closure.getOrganization().getId(), closure.getProject().getId(), normalizedCode)) {
            throw new IllegalArgumentException("Joint Closure with code '" + normalizedCode + "' already exists in this project");
        }
        applyFields(closure, dto, projectId, normalizedCode);
        closure = closureRepository.save(closure);
        return toDto(closure);
    }

    @AuditRequired(
            action = "JOINT_CLOSURE_DELETED",
            resourceType = "JOINT_CLOSURE",
            logGroup = "NETWORK",
            scope = "PROJECT",
            category = "NETWORK_ASSET",
            severity = "WARN",
            resourceIdExpression = "#id.toString()"
    )
    public void deleteClosure(UUID id) {
        JointClosure closure = closureRepository.findById(id)
                .orElseThrow(() -> new EntityNotFoundException("Joint Closure not found: " + id));
        closureRepository.delete(closure);
    }

    private void applyFields(JointClosure closure, JointClosureDto dto, UUID projectId, String normalizedCode) {
        closure.setCode(normalizedCode);
        if (StringUtils.hasText(dto.getName())) closure.setName(dto.getName().trim());
        closure.setClosureType(StringUtils.hasText(dto.getClosureType()) ? dto.getClosureType().trim().toUpperCase(Locale.ROOT) : "DOME");
        closure.setTrayCapacity(dto.getTrayCapacity() != null && dto.getTrayCapacity() > 0 ? dto.getTrayCapacity() : 4);
        closure.setCoreCapacity(dto.getCoreCapacity() != null && dto.getCoreCapacity() > 0 ? dto.getCoreCapacity() : 96);
        closure.setStatus(StringUtils.hasText(dto.getStatus()) ? dto.getStatus().trim().toUpperCase(Locale.ROOT) : "ACTIVE");
        closure.setNotes(dto.getNotes());

        if (dto.getPoleId() != null) {
            NetworkPole pole = poleRepository.findById(dto.getPoleId())
                    .orElseThrow(() -> new EntityNotFoundException("Linked pole not found: " + dto.getPoleId()));
            if (pole.getProject() == null || !pole.getProject().getId().equals(projectId)) {
                throw new AccessDeniedException("Cross-project pole linking rejected for Joint Closure");
            }
            closure.setPole(pole);
        } else {
            closure.setPole(null);
        }

        if (dto.getLat() != null && dto.getLng() != null) {
            Point pt = geometryFactory.createPoint(new Coordinate(dto.getLng(), dto.getLat()));
            pt.setSRID(4326);
            closure.setGeom(pt);
        } else if (closure.getGeom() == null) {
            throw new IllegalArgumentException("Valid latitude & longitude coordinates are required for Joint Closure");
        }
    }

    private JointClosureDto toDto(JointClosure jc) {
        long spliceCount = spliceRepository.countByJointClosureId(jc.getId());
        String poleCode = com.company.ftthgis.domain.common.JpaProxyUtils.safeGet(
                () -> jc.getPole() != null ? jc.getPole().getCode() : null);
        UUID poleId = poleCode != null ? jc.getPole().getId() : null;
        return JointClosureDto.builder()
                .id(jc.getId())
                .organizationId(jc.getOrganizationIdValue())
                .projectId(jc.getProjectIdValue())
                .poleId(poleId)
                .poleCode(poleCode)
                .code(jc.getCode())
                .name(jc.getName())
                .closureType(jc.getClosureType())
                .trayCapacity(jc.getTrayCapacity())
                .coreCapacity(jc.getCoreCapacity())
                .status(jc.getStatus())
                .lat(jc.getGeom() != null ? jc.getGeom().getY() : null)
                .lng(jc.getGeom() != null ? jc.getGeom().getX() : null)
                .notes(jc.getNotes())
                .spliceCount(spliceCount)
                .createdAt(jc.getCreatedAt())
                .updatedAt(jc.getUpdatedAt())
                .build();
    }
}
