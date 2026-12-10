package com.company.ftthgis.domain.network.service;

import com.company.ftthgis.config.logging.AuditRequired;
import com.company.ftthgis.domain.network.dto.FiberCableDto;
import com.company.ftthgis.domain.network.entity.FiberCable;
import com.company.ftthgis.domain.network.repository.FiberCableRepository;
import com.company.ftthgis.domain.network.mapper.NetworkMapper;
import jakarta.persistence.EntityNotFoundException;
import lombok.RequiredArgsConstructor;
import org.locationtech.jts.geom.Coordinate;
import org.locationtech.jts.geom.GeometryFactory;
import org.locationtech.jts.geom.LineString;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.domain.Specification;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.util.StringUtils;
import java.util.UUID;

@Service
@RequiredArgsConstructor
@Transactional
public class FiberCableService {

    private final FiberCableRepository fiberCableRepository;
    private final NetworkMapper networkMapper;
    private final com.company.ftthgis.domain.tenant.repository.ProjectRepository projectRepository;

    @Transactional(readOnly = true)
    public Page<FiberCableDto> getCables(Pageable pageable) {
        return getCables(null, null, null, pageable);
    }

    @Transactional(readOnly = true)
    public Page<FiberCableDto> getCables(String search, String status, UUID projectId, Pageable pageable) {
        Specification<FiberCable> spec = (root, query, cb) -> {
            var predicates = cb.conjunction();

            if (projectId != null) {
                predicates = cb.and(predicates, cb.equal(root.get("project").get("id"), projectId));
            }
            if (StringUtils.hasText(search)) {
                String likePattern = "%" + search.toLowerCase() + "%";
                predicates = cb.and(predicates, cb.or(
                        cb.like(cb.lower(root.get("code")), likePattern),
                        cb.like(cb.lower(root.get("lastNote")), likePattern)
                ));
            }
            if (StringUtils.hasText(status)) {
                String likePattern = "%" + status.toUpperCase() + "%";
                predicates = cb.and(predicates, cb.like(cb.upper(root.get("status")), likePattern));
            }

            return predicates;
        };
        return fiberCableRepository.findAll(spec, pageable).map(networkMapper::toFiberCableDto);
    }

    @Transactional(readOnly = true)
    public FiberCableDto getCableByCode(String code) {
        return fiberCableRepository.findByCode(code)
                .map(networkMapper::toFiberCableDto)
                .orElseThrow(() -> new EntityNotFoundException("Cable not found: " + code));
    }

    @AuditRequired(
        action = "CABLE_CREATED",
        resourceType = "CABLE",
        logGroup = "NETWORK",
        scope = "PROJECT",
        category = "FIBER",
        projectIdExpression = "#dto.projectId?.toString()",
        resourceIdExpression = "#dto.code"
    )
    public FiberCableDto createCable(FiberCableDto dto) {
        UUID orgId = com.company.ftthgis.config.tenant.OrganizationContext.getOrganizationId();
        UUID projectId = dto.getProjectId();
        if (projectId == null) {
            String tid = com.company.ftthgis.config.tenant.TenantContext.getTenantId();
            if (tid != null) {
                try {
                    projectId = UUID.fromString(tid);
                } catch (IllegalArgumentException ignored) {}
            }
        }
        boolean codeExists = (orgId != null && projectId != null)
                ? fiberCableRepository.existsByOrganizationIdAndProjectIdAndCode(orgId, projectId, dto.getCode())
                : fiberCableRepository.existsByCode(dto.getCode());
        if (codeExists) {
            throw new IllegalArgumentException("Cable Code already exists in this project: " + dto.getCode());
        }

        FiberCable cable = new FiberCable();
        updateEntityFromDto(cable, dto);
        cable = fiberCableRepository.save(cable);
        return networkMapper.toFiberCableDto(cable);
    }

    @AuditRequired(
        action = "CABLE_UPDATED",
        resourceType = "CABLE",
        logGroup = "NETWORK",
        scope = "PROJECT",
        category = "FIBER",
        projectIdExpression = "#dto.projectId?.toString()",
        resourceIdExpression = "#id.toString()"
    )
    public FiberCableDto updateCable(UUID id, FiberCableDto dto) {
        FiberCable cable = fiberCableRepository.findById(id)
                .orElseThrow(() -> new EntityNotFoundException("Cable not found with ID: " + id));

        updateEntityFromDto(cable, dto);
        cable = fiberCableRepository.save(cable);
        return networkMapper.toFiberCableDto(cable);
    }

    @AuditRequired(
        action = "CABLE_DELETED",
        resourceType = "CABLE",
        logGroup = "NETWORK",
        scope = "PROJECT",
        category = "FIBER",
        severity = "WARN",
        resourceIdExpression = "#id.toString()"
    )
    public String deleteCable(UUID id) {
        FiberCable cable = fiberCableRepository.findById(id)
                .orElseThrow(() -> new EntityNotFoundException("Cable not found"));
        String code = cable.getCode();
        fiberCableRepository.delete(cable);
        return code;
    }

    private void updateEntityFromDto(FiberCable cable, FiberCableDto dto) {
        cable.setCode(dto.getCode());
        cable.setFiberCount(dto.getFiberCount() != null ? dto.getFiberCount() : 24);
        if (StringUtils.hasText(dto.getStatus())) {
            cable.setStatus(dto.getStatus());
        } else if (cable.getId() == null) {
            cable.setStatus("ACTIVE");
        }
        cable.setLengthMeters(dto.getLengthMeters() != null ? dto.getLengthMeters() : 0.0);
        if (StringUtils.hasText(dto.getCableType())) {
            cable.setRoadType(dto.getCableType().trim().toUpperCase());
        } else if (cable.getRoadType() == null && StringUtils.hasText(dto.getCode())) {
            String up = dto.getCode().trim().toUpperCase();
            if (up.contains("FDR") || up.contains("FEEDER")) cable.setRoadType("FEEDER");
            else if (up.contains("DRP") || up.contains("DROP")) cable.setRoadType("DROP");
            else cable.setRoadType("DISTRIBUTION");
        }

        if (dto.getGeom() != null) {
            cable.setGeometry(dto.getGeom());
        } else if (dto.getCoordinates() != null && dto.getCoordinates().size() >= 2) {
            Coordinate[] coords = dto.getCoordinates().stream()
                    .filter(pair -> pair != null && pair.length >= 2)
                    .map(pair -> new Coordinate(pair[0], pair[1]))
                    .toArray(Coordinate[]::new);
            if (coords.length >= 2) {
                GeometryFactory gf = new GeometryFactory();
                LineString line = gf.createLineString(coords);
                line.setSRID(4326);
                cable.setGeometry(line);
                if (dto.getLengthMeters() == null || dto.getLengthMeters() <= 0) {
                    cable.setLengthMeters(computeHaversineLengthMeters(coords));
                }
            }
        } else if (cable.getGeometry() == null) {
            double lng = dto.getLng() != null ? dto.getLng() : 107.6191;
            double lat = dto.getLat() != null ? dto.getLat() : -6.9175;
            double offset = Math.max(0.0005, (cable.getLengthMeters() != null ? cable.getLengthMeters() : 100.0) / 111320.0);
            GeometryFactory gf = new GeometryFactory();
            LineString line = gf.createLineString(new Coordinate[]{
                    new Coordinate(lng, lat),
                    new Coordinate(lng + offset, lat)
            });
            line.setSRID(4326);
            cable.setGeometry(line);
        }

        if (dto.getProjectId() != null) {
            projectRepository.findById(dto.getProjectId()).ifPresent(cable::setProject);
        }

        if (dto.getLastNote() != null && !dto.getLastNote().isBlank()) {
            cable.setLastNote(dto.getLastNote());
        }
    }

    private double computeHaversineLengthMeters(Coordinate[] coords) {
        double total = 0.0;
        for (int i = 1; i < coords.length; i++) {
            double r = 6371000.0;
            double dLat = Math.toRadians(coords[i].y - coords[i - 1].y);
            double dLon = Math.toRadians(coords[i].x - coords[i - 1].x);
            double a = Math.sin(dLat / 2) * Math.sin(dLat / 2)
                    + Math.cos(Math.toRadians(coords[i - 1].y)) * Math.cos(Math.toRadians(coords[i].y))
                    * Math.sin(dLon / 2) * Math.sin(dLon / 2);
            total += r * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
        }
        return Math.round(total * 100.0) / 100.0;
    }
}
