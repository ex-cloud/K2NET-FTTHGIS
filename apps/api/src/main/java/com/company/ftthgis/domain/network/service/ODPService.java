package com.company.ftthgis.domain.network.service;

import com.company.ftthgis.config.logging.AuditRequired;
import org.locationtech.jts.geom.Coordinate;
import org.locationtech.jts.geom.GeometryFactory;
import org.locationtech.jts.geom.Point;
import java.util.UUID;

import com.company.ftthgis.config.tenant.OrganizationContext;
import com.company.ftthgis.config.tenant.TenantContext;
import com.company.ftthgis.domain.network.dto.ODPDto;
import com.company.ftthgis.domain.network.entity.ODC;
import com.company.ftthgis.domain.network.entity.ODP;
import com.company.ftthgis.domain.network.repository.NetworkNodeRepository;
import com.company.ftthgis.domain.network.repository.ODCRepository;
import com.company.ftthgis.domain.network.repository.ODPRepository;
import com.company.ftthgis.domain.tenant.entity.SubscriptionPlan;
import com.company.ftthgis.domain.tenant.repository.OrganizationRepository;
import com.company.ftthgis.domain.tenant.repository.ProjectRepository;
import jakarta.persistence.EntityNotFoundException;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.domain.Specification;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.util.StringUtils;

@Service
@RequiredArgsConstructor
@Transactional
@Slf4j
public class ODPService {

    private final ODPRepository odpRepository;
    private final ODCRepository odcRepository;
    private final StatusPropagationService statusPropagationService;
    private final NetworkNodeRepository networkNodeRepository;
    private final ProjectRepository projectRepository;
    private final OrganizationRepository organizationRepository;
    private final com.company.ftthgis.service.ProjectQuotaService projectQuotaService;

    @Transactional(readOnly = true)
    public Page<ODPDto> getOdps(String search, String status, String name, String code, String odcCode, Pageable pageable) {
        return getOdps(search, status, name, code, odcCode, null, pageable);
    }

    @Transactional(readOnly = true)
    public Page<ODPDto> getOdps(String search, String status, String name, String code, String odcCode, UUID projectId, Pageable pageable) {
        Specification<ODP> spec = (root, query, cb) -> {
            var predicates = cb.conjunction();

            if (projectId != null) {
                predicates = cb.and(predicates, cb.equal(root.get("project").get("id"), projectId));
            }
            
            if (StringUtils.hasText(search)) {
                String likePattern = "%" + search.toLowerCase() + "%";
                predicates = cb.and(predicates, cb.or(
                        cb.like(cb.lower(root.get("code")), likePattern),
                        cb.like(cb.lower(root.get("status")), likePattern)
                ));
            }
            
            if (StringUtils.hasText(status)) {
                String likePattern = "%" + status.toUpperCase() + "%";
                predicates = cb.and(predicates, cb.like(cb.upper(root.get("status")), likePattern));
            }
            
            if (StringUtils.hasText(code)) {
                String likePattern = "%" + code.toLowerCase() + "%";
                predicates = cb.and(predicates, cb.like(cb.lower(root.get("code")), likePattern));
            }

            if (StringUtils.hasText(odcCode)) {
                String likePattern = "%" + odcCode.toLowerCase() + "%";
                predicates = cb.and(predicates, cb.or(
                        cb.like(cb.lower(root.get("odc").get("code")), likePattern),
                        cb.like(cb.lower(root.get("odc").get("name")), likePattern)
                ));
            }

            if (StringUtils.hasText(name)) {
                String likePattern = "%" + name.toLowerCase() + "%";
                // Assuming ODP might have a name field or use code as name for now
                predicates = cb.and(predicates, cb.like(cb.lower(root.get("code")), likePattern));
            }
            
            return predicates;
        };

        return odpRepository.findAll(spec, pageable).map(this::toDto);
    }

    @Transactional(readOnly = true)
    public ODPDto getOdpByCode(String code) {
        return odpRepository.findByCode(code)
                .map(this::toDto)
                .orElseThrow(() -> new EntityNotFoundException("ODP not found: " + code));
    }

    @AuditRequired(
        action = "ODP_CREATED",
        resourceType = "ODP",
        logGroup = "NETWORK",
        scope = "PROJECT",
        category = "NETWORK_ASSET",
        resourceIdExpression = "#dto.code"
    )
    public ODPDto createOdp(ODPDto dto) {
        UUID orgId = OrganizationContext.getOrganizationId();
        UUID projectId = resolveProjectUuid(dto.getProjectId());

        boolean codeExists = (orgId != null && projectId != null)
                ? odpRepository.existsByOrganizationIdAndProjectIdAndCode(orgId, projectId, dto.getCode())
                : odpRepository.existsByCode(dto.getCode());
        if (codeExists) {
            throw new IllegalArgumentException("ODP Code already exists in this project");
        }

        // --- Hardware ODP Capacity Enforcement (Pessimistic Lock Anti-TOCTOU — BUG-SEC-F6-08) ---
        if (orgId != null && projectQuotaService != null && organizationRepository != null) {
            organizationRepository.findByIdForUpdate(orgId)
                    .or(() -> organizationRepository.findById(orgId))
                    .ifPresent(org -> projectQuotaService.assertCanAllocateOdps(org, 1));
        }

        // --- ABAC: Geofencing Check ---
        UUID geofenceProjectId = projectId;
        if (geofenceProjectId != null && dto.getLng() != null && dto.getLat() != null) {
            projectRepository.findById(geofenceProjectId).ifPresent(project -> {
                if (project.getBoundaryGeom() != null) {
                    GeometryFactory gf = new GeometryFactory();
                    Point point = gf.createPoint(new Coordinate(dto.getLng(), dto.getLat()));
                    point.setSRID(4326);
                    if (!project.getBoundaryGeom().contains(point)) {
                        throw new RuntimeException(
                                "Geofencing violation: ODP coordinates are outside the project's boundary area.");
                    }
                    log.debug("✅ ODP geofencing OK for project: {}", geofenceProjectId);
                }
            });
        }

        ODP odp = new ODP();
        updateEntityFromDto(odp, dto);
        odp = odpRepository.save(odp);
        if (odp.getProject() != null) {
            com.company.ftthgis.config.tenant.AuditContext.setProject(odp.getProject().getName(), odp.getProject().getId());
        }
        return toDto(odp);
    }

    @AuditRequired(
        action = "ODP_UPDATED",
        resourceType = "ODP",
        logGroup = "NETWORK",
        scope = "PROJECT",
        category = "NETWORK_ASSET",
        resourceIdExpression = "#id.toString()"
    )
    public ODPDto updateOdp(UUID id, ODPDto dto) {
        ODP odp = odpRepository.findById(id)
                .orElseThrow(() -> new EntityNotFoundException("ODP not found with ID: " + id));

        String oldStatus = odp.getStatus();
        String newStatus = dto.getStatus();

        updateEntityFromDto(odp, dto);
        odp = odpRepository.save(odp);

        if (newStatus != null && !newStatus.equals(oldStatus)) {
            statusPropagationService.handleOdpStatusChange(odp.getCode(), newStatus, dto.getLastNote());
        }

        return toDto(odp);
    }

    @AuditRequired(
        action = "ODP_DELETED",
        resourceType = "ODP",
        logGroup = "NETWORK",
        scope = "PROJECT",
        category = "NETWORK_ASSET",
        severity = "WARN",
        resourceIdExpression = "#id.toString()"
    )
    public String deleteOdp(UUID id) {
        ODP odp = odpRepository.findById(id)
                .orElseThrow(() -> new EntityNotFoundException("ODP not found"));
        ODC parentOdc = odp.getOdc();
        if (parentOdc != null) {
            int used = parentOdc.getUsedCapacity() != null ? parentOdc.getUsedCapacity() : 0;
            parentOdc.setUsedCapacity(Math.max(0, used - 1));
            odcRepository.save(parentOdc);
        }
        String code = odp.getCode();
        odpRepository.delete(odp);
        return code;
    }

    private ODPDto toDto(ODP odp) {
        ODPDto dto = new ODPDto();
        dto.setId(odp.getId());
        dto.setNodeType("ODP");
        dto.setCode(odp.getCode());
        dto.setTotalPort(odp.getTotalPort());
        dto.setUsedPort(odp.getUsedPort());
        dto.setStatus(odp.getStatus());
        dto.setHealthStatus(odp.getHealthStatus());
        dto.setGeom(odp.getGeom());
        if (odp.getOdc() != null) {
            String odcCode = com.company.ftthgis.domain.common.JpaProxyUtils.safeGet(() -> odp.getOdc().getCode());
            if (odcCode != null) {
                dto.setOdcId(odp.getOdc().getId());
                dto.setOdcName(com.company.ftthgis.domain.common.JpaProxyUtils.safeGet(() -> odp.getOdc().getName()));
                dto.setOdcCode(odcCode);
            }
        }
        dto.setLastNote(odp.getLastNote());
        dto.setAddress(odp.getAddress());
        if (odp.getGeom() != null) {
            dto.setLng(odp.getGeom().getX());
            dto.setLat(odp.getGeom().getY());
        }
        if (odp.getProject() != null) {
            dto.setProjectId(odp.getProject().getId());
        }
        return dto;
    }

    private UUID resolveProjectUuid(UUID dtoProjectId) {
        if (dtoProjectId != null) {
            return dtoProjectId;
        }
        String raw = TenantContext.getTenantId();
        if (!StringUtils.hasText(raw)) {
            return null;
        }
        try {
            return UUID.fromString(raw.trim());
        } catch (IllegalArgumentException ex) {
            return null;
        }
    }

    private void updateEntityFromDto(ODP odp, ODPDto dto) {
        odp.setCode(dto.getCode());
        odp.setTotalPort(dto.getTotalPort() != null ? dto.getTotalPort() : 16);
        if (dto.getUsedPort() != null) {
            odp.setUsedPort(dto.getUsedPort());
        } else if (odp.getId() == null) {
            odp.setUsedPort(0);
        }

        if (dto.getStatus() != null) {
            odp.setStatus(dto.getStatus());
        } else if (odp.getId() == null) {
            odp.setStatus("PLANNING");
        }

        if (dto.getHealthStatus() != null) {
            odp.setHealthStatus(dto.getHealthStatus());
        } else if (odp.getId() == null) {
            odp.setHealthStatus("UP");
        }

        if (dto.getLng() != null && dto.getLat() != null) {
            GeometryFactory geometryFactory = new GeometryFactory();
            Point point = geometryFactory.createPoint(new Coordinate(dto.getLng(), dto.getLat()));
            point.setSRID(4326);
            odp.setGeom(point);
        } else if (dto.getGeom() != null) {
            odp.setGeom(dto.getGeom());
        }

        if (dto.getProjectId() != null) {
            projectRepository.findById(dto.getProjectId()).ifPresent(odp::setProject);
        }
        UUID targetProjectId = odp.getProject() != null ? odp.getProject().getId() : dto.getProjectId();
        UUID targetOrgId = odp.getOrganization() != null ? odp.getOrganization().getId() : OrganizationContext.getOrganizationId();

        ODC previousOdc = odp.getOdc();
        UUID prevOdcId = previousOdc != null ? previousOdc.getId() : null;
        if (dto.getOdcId() != null) {
            ODC newOdc = odcRepository.findById(dto.getOdcId())
                    .orElseThrow(() -> new EntityNotFoundException("ODC not found with ID: " + dto.getOdcId()));
            if (targetProjectId != null && newOdc.getProject() != null && !targetProjectId.equals(newOdc.getProject().getId())) {
                throw new IllegalArgumentException("Cross-project linking forbidden: ODC belongs to a different project.");
            }
            if (targetOrgId != null && newOdc.getOrganization() != null && !targetOrgId.equals(newOdc.getOrganization().getId())) {
                throw new IllegalArgumentException("Cross-tenant linking forbidden: ODC belongs to a different organization.");
            }
            if (!newOdc.getId().equals(prevOdcId)) {
                if (previousOdc != null) {
                    int prevUsed = previousOdc.getUsedCapacity() != null ? previousOdc.getUsedCapacity() : 0;
                    previousOdc.setUsedCapacity(Math.max(0, prevUsed - 1));
                    odcRepository.save(previousOdc);
                }
                int newUsed = newOdc.getUsedCapacity() != null ? newOdc.getUsedCapacity() : 0;
                newOdc.setUsedCapacity(newUsed + 1);
                odcRepository.save(newOdc);
            }
            odp.setOdc(newOdc);
        } else {
            if (previousOdc != null) {
                int prevUsed = previousOdc.getUsedCapacity() != null ? previousOdc.getUsedCapacity() : 0;
                previousOdc.setUsedCapacity(Math.max(0, prevUsed - 1));
                odcRepository.save(previousOdc);
            }
            odp.setOdc(null);
        }

        if (StringUtils.hasText(dto.getLastNote())) {
            odp.setLastNote(dto.getLastNote());
        }
        if (StringUtils.hasText(dto.getAddress())) {
            odp.setAddress(dto.getAddress());
        }
    }
}
