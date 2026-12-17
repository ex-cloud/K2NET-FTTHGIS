package com.company.ftthgis.domain.cad.service;

import com.company.ftthgis.config.logging.AuditRequired;
import com.company.ftthgis.config.security.SpatialSecurityEvaluator;
import com.company.ftthgis.config.tenant.OrganizationContext;
import com.company.ftthgis.domain.cad.dto.CadZoneDto;
import com.company.ftthgis.domain.cad.entity.CadZone;
import com.company.ftthgis.domain.cad.repository.CadZoneRepository;
import com.company.ftthgis.domain.tenant.entity.Project;
import com.company.ftthgis.domain.tenant.repository.ProjectRepository;
import jakarta.persistence.EntityNotFoundException;
import lombok.RequiredArgsConstructor;
import org.locationtech.jts.geom.*;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.util.StringUtils;
import org.springframework.web.server.ResponseStatusException;

import java.util.*;

@Service
@RequiredArgsConstructor
@Transactional
public class CadZoneService {

    private static final GeometryFactory GF = new GeometryFactory(new PrecisionModel(), 4326);
    private static final Set<String> VALID_TYPES = Set.of(
            "CLUSTER_BOUNDARY", "FDH_AREA", "FAT_AREA", "RESTRICTED_ROW", "SURVEY_AREA"
    );

    private final CadZoneRepository zoneRepository;
    private final ProjectRepository projectRepository;

    @Autowired(required = false)
    private SpatialSecurityEvaluator spatialSecurityEvaluator;

    @Autowired(required = false)
    private JdbcTemplate jdbcTemplate;

    @Transactional(readOnly = true)
    public List<CadZoneDto> listByProject(UUID projectId) {
        UUID orgId = requireOrgId();
        resolveAndAuthorizeProject(orgId, projectId, "network.view");
        List<CadZone> zones = zoneRepository.findByOrganizationIdAndProjectIdOrderByCreatedAtDesc(orgId, projectId);
        List<CadZoneDto> out = new ArrayList<>(zones.size());
        for (CadZone z : zones) {
            out.add(toDto(z, countHomepassesInside(z)));
        }
        return out;
    }

    @AuditRequired(action = "CAD_ZONE_CREATED", resourceType = "CAD_ZONE", logGroup = "NETWORK", scope = "PROJECT", category = "INFRASTRUCTURE")
    public CadZoneDto createZone(CadZoneDto dto) {
        UUID orgId = requireOrgId();
        if (dto == null || dto.getProjectId() == null || !StringUtils.hasText(dto.getCode())) {
            throw new IllegalArgumentException("projectId and zone code are required.");
        }
        Project project = resolveAndAuthorizeProject(orgId, dto.getProjectId(), "network.manage");
        String code = dto.getCode().trim();
        if (zoneRepository.existsByOrganizationIdAndProjectIdAndCodeIgnoreCase(orgId, project.getId(), code)) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "Zone with code '" + code + "' already exists in this project.");
        }
        Polygon polygon = toClosedPolygon(dto.getCoordinates());
        String zoneType = StringUtils.hasText(dto.getZoneType()) ? dto.getZoneType().trim().toUpperCase(Locale.ROOT) : "CLUSTER_BOUNDARY";
        if (!VALID_TYPES.contains(zoneType)) {
            zoneType = "CLUSTER_BOUNDARY";
        }
        String fillColor = StringUtils.hasText(dto.getFillColor()) && dto.getFillColor().trim().matches("^#[0-9a-fA-F]{3,8}$")
                ? dto.getFillColor().trim()
                : "#38bdf8";

        CadZone entity = CadZone.builder()
                .organization(project.getOrganization())
                .project(project)
                .code(code)
                .name(StringUtils.hasText(dto.getName()) ? dto.getName().trim() : code)
                .zoneType(zoneType)
                .fillColor(fillColor)
                .areaSqm(dto.getAreaSqm() != null && dto.getAreaSqm() >= 0 ? dto.getAreaSqm() : approximateAreaSqm(polygon))
                .perimeterM(dto.getPerimeterM() != null && dto.getPerimeterM() >= 0 ? dto.getPerimeterM() : approximatePerimeterM(polygon))
                .geom(polygon)
                .notes(StringUtils.hasText(dto.getNotes()) ? dto.getNotes().trim() : null)
                .build();
        CadZone saved = zoneRepository.save(entity);
        return toDto(saved, countHomepassesInside(saved));
    }

    @AuditRequired(action = "CAD_ZONE_UPDATED", resourceType = "CAD_ZONE", logGroup = "NETWORK", scope = "PROJECT", category = "INFRASTRUCTURE")
    public CadZoneDto updateZone(UUID zoneId, CadZoneDto dto) {
        UUID orgId = requireOrgId();
        CadZone zone = zoneRepository.findByIdAndOrganizationId(zoneId, orgId)
                .orElseThrow(() -> new EntityNotFoundException("Zone not found: " + zoneId));
        resolveAndAuthorizeProject(orgId, zone.getProject().getId(), "network.manage");
        if (dto != null) {
            if (StringUtils.hasText(dto.getName())) {
                zone.setName(dto.getName().trim());
            }
            if (StringUtils.hasText(dto.getZoneType())) {
                String zt = dto.getZoneType().trim().toUpperCase(Locale.ROOT);
                if (VALID_TYPES.contains(zt)) {
                    zone.setZoneType(zt);
                }
            }
            if (StringUtils.hasText(dto.getFillColor()) && dto.getFillColor().trim().matches("^#[0-9a-fA-F]{3,8}$")) {
                zone.setFillColor(dto.getFillColor().trim());
            }
            if (dto.getNotes() != null) {
                zone.setNotes(StringUtils.hasText(dto.getNotes()) ? dto.getNotes().trim() : null);
            }
        }
        CadZone saved = zoneRepository.save(zone);
        return toDto(saved, countHomepassesInside(saved));
    }

    @AuditRequired(action = "CAD_ZONE_APPLIED_AS_BOUNDARY", resourceType = "PROJECT", logGroup = "NETWORK", scope = "PROJECT", category = "INFRASTRUCTURE")
    public CadZoneDto applyAsProjectBoundary(UUID zoneId) {
        UUID orgId = requireOrgId();
        CadZone zone = zoneRepository.findByIdAndOrganizationId(zoneId, orgId)
                .orElseThrow(() -> new EntityNotFoundException("Zone not found: " + zoneId));
        Project project = resolveAndAuthorizeProject(orgId, zone.getProject().getId(), "network.manage");
        project.setBoundaryGeom(zone.getGeom());
        projectRepository.save(project);
        return toDto(zone, countHomepassesInside(zone));
    }

    @AuditRequired(action = "CAD_ZONE_DELETED", resourceType = "CAD_ZONE", logGroup = "NETWORK", scope = "PROJECT", category = "INFRASTRUCTURE")
    public void deleteZone(UUID zoneId) {
        UUID orgId = requireOrgId();
        CadZone zone = zoneRepository.findByIdAndOrganizationId(zoneId, orgId)
                .orElseThrow(() -> new EntityNotFoundException("Zone not found: " + zoneId));
        resolveAndAuthorizeProject(orgId, zone.getProject().getId(), "network.manage");
        zoneRepository.delete(zone);
    }

    private long countHomepassesInside(CadZone zone) {
        if (jdbcTemplate == null || zone.getId() == null) return 0L;
        try {
            Long cnt = jdbcTemplate.queryForObject(
                    "SELECT COUNT(*) FROM homepasses hp JOIN cad_zones z ON z.id = ? " +
                            "WHERE hp.deleted_at IS NULL AND hp.project_id = z.project_id AND hp.geom IS NOT NULL AND ST_Contains(z.geom, hp.geom)",
                    Long.class,
                    zone.getId()
            );
            return cnt != null ? cnt : 0L;
        } catch (Exception ignored) {
            return 0L;
        }
    }

    private static Polygon toClosedPolygon(List<double[]> raw) {
        if (raw == null || raw.size() < 3) {
            throw new IllegalArgumentException("Polygon zone requires at least 3 vertices.");
        }
        List<Coordinate> ring = new ArrayList<>(raw.size() + 1);
        for (double[] pt : raw) {
            if (pt == null || pt.length < 2 || Double.isNaN(pt[0]) || Double.isNaN(pt[1])
                    || pt[0] < -180 || pt[0] > 180 || pt[1] < -90 || pt[1] > 90) {
                throw new IllegalArgumentException("Invalid WGS84 coordinate in polygon.");
            }
            ring.add(new Coordinate(pt[0], pt[1]));
        }
        Coordinate first = ring.get(0);
        Coordinate last = ring.get(ring.size() - 1);
        if (Math.abs(first.x - last.x) > 1e-7 || Math.abs(first.y - last.y) > 1e-7) {
            ring.add(new Coordinate(first.x, first.y));
        }
        if (ring.size() < 4) {
            throw new IllegalArgumentException("Polygon ring requires at least 3 distinct vertices.");
        }
        LinearRing shell = GF.createLinearRing(ring.toArray(new Coordinate[0]));
        Polygon poly = GF.createPolygon(shell);
        poly.setSRID(4326);
        return poly;
    }

    private static double approximateAreaSqm(Polygon polygon) {
        Coordinate[] c = polygon.getExteriorRing().getCoordinates();
        if (c.length < 4) return 0.0;
        double sum = 0.0;
        final double R = 6371000.0;
        for (int i = 0; i < c.length - 1; i++) {
            double lon1 = Math.toRadians(c[i].x);
            double lat1 = Math.toRadians(c[i].y);
            double lon2 = Math.toRadians(c[i + 1].x);
            double lat2 = Math.toRadians(c[i + 1].y);
            sum += (lon2 - lon1) * (2 + Math.sin(lat1) + Math.sin(lat2));
        }
        return Math.round(Math.abs(sum * R * R / 2.0) * 10.0) / 10.0;
    }

    private static double approximatePerimeterM(Polygon polygon) {
        Coordinate[] c = polygon.getExteriorRing().getCoordinates();
        double total = 0.0;
        for (int i = 1; i < c.length; i++) {
            double dLat = Math.toRadians(c[i].y - c[i - 1].y);
            double dLon = Math.toRadians(c[i].x - c[i - 1].x);
            double a = Math.sin(dLat / 2) * Math.sin(dLat / 2)
                    + Math.cos(Math.toRadians(c[i - 1].y)) * Math.cos(Math.toRadians(c[i].y))
                    * Math.sin(dLon / 2) * Math.sin(dLon / 2);
            total += 2 * 6371000.0 * Math.asin(Math.min(1.0, Math.sqrt(a)));
        }
        return Math.round(total * 10.0) / 10.0;
    }

    private static CadZoneDto toDto(CadZone z, long hpCount) {
        List<double[]> coords = new ArrayList<>();
        if (z.getGeom() != null) {
            for (Coordinate c : z.getGeom().getExteriorRing().getCoordinates()) {
                coords.add(new double[]{c.x, c.y});
            }
        }
        return CadZoneDto.builder()
                .id(z.getId())
                .projectId(z.getProject() != null ? z.getProject().getId() : null)
                .code(z.getCode())
                .name(z.getName())
                .zoneType(z.getZoneType())
                .fillColor(z.getFillColor())
                .areaSqm(z.getAreaSqm())
                .perimeterM(z.getPerimeterM())
                .coordinates(coords)
                .notes(z.getNotes())
                .homepassCount(hpCount)
                .createdAt(z.getCreatedAt())
                .updatedAt(z.getUpdatedAt())
                .build();
    }

    private UUID requireOrgId() {
        UUID orgId = OrganizationContext.getOrganizationId();
        if (orgId == null) {
            throw new AccessDeniedException("Organization context is required.");
        }
        return orgId;
    }

    private Project resolveAndAuthorizeProject(UUID orgId, UUID projectId, String permission) {
        Project project = projectRepository.findById(projectId)
                .orElseThrow(() -> new EntityNotFoundException("Project not found: " + projectId));
        if (project.getOrganization() == null || !Objects.equals(orgId, project.getOrganization().getId())) {
            throw new AccessDeniedException("Cross-tenant project access denied.");
        }
        if (spatialSecurityEvaluator != null
                && !spatialSecurityEvaluator.isCurrentUserPlatformAdmin()
                && !spatialSecurityEvaluator.hasProjectPermission(projectId, permission)) {
            throw new AccessDeniedException("Missing project permission: " + permission);
        }
        return project;
    }
}
