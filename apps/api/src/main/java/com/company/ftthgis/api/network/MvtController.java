package com.company.ftthgis.api.network;

import com.company.ftthgis.config.security.SpatialSecurityEvaluator;
import com.company.ftthgis.config.tenant.OrganizationContext;
import com.company.ftthgis.config.tenant.TenantContext;
import jakarta.persistence.EntityManager;
import jakarta.persistence.PersistenceContext;
import jakarta.persistence.Query;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.util.UUID;

@RestController
@RequestMapping("/api/v1/network/mvt")
public class MvtController {

    @PersistenceContext
    private EntityManager entityManager;

    @Autowired(required = false)
    private SpatialSecurityEvaluator spatialSecurityEvaluator;

    @GetMapping(value = "/{z}/{x}/{y}", produces = "application/x-protobuf")
    @PreAuthorize("hasAuthority('map.view') or hasAuthority('network.view')")
    public ResponseEntity<byte[]> getMvt(@PathVariable int z, @PathVariable int x, @PathVariable int y) {
        String projectId = TenantContext.getTenantId();
        UUID organizationId = OrganizationContext.getOrganizationId();
        boolean isPlatformAdmin = spatialSecurityEvaluator != null && spatialSecurityEvaluator.isCurrentUserPlatformAdmin();

        boolean hasProject = projectId != null && !projectId.isBlank();
        boolean hasOrg = organizationId != null;

        // Fail-close Multi-Tenant Isolation (BUG-SEC-F4-06): never return global vector tiles to tenant callers
        if (!hasProject && !hasOrg && !isPlatformAdmin) {
            return ResponseEntity.status(HttpStatus.FORBIDDEN).build();
        }

        String scopeClause;
        if (hasProject) {
            scopeClause = "      AND m.project_id = ?4\n";
        } else if (hasOrg) {
            scopeClause = "      AND m.project_id IN (SELECT id::text FROM projects WHERE organization_id = ?4 AND deleted_at IS NULL)\n";
        } else {
            scopeClause = "";
        }

        StringBuilder sqlBuilder = new StringBuilder();
        sqlBuilder.append("WITH bounds AS (\n");
        sqlBuilder.append("    SELECT ST_TileEnvelope(?1, ?2, ?3) AS tile_geom,\n");
        sqlBuilder.append("           ST_Transform(ST_TileEnvelope(?1, ?2, ?3), 4326) AS bbox_geom\n");
        sqlBuilder.append("),\n");
        sqlBuilder.append("mvt_nodes AS (\n");
        sqlBuilder.append("    SELECT ST_AsMvtGeom(ST_Transform(m.geom, 3857), bounds.tile_geom) AS geom,\n");
        sqlBuilder.append("           m.feature_id AS id, m.node_type, m.status, m.health_status, m.code\n");
        sqlBuilder.append("    FROM map_features_cache m, bounds\n");
        sqlBuilder.append("    WHERE m.feature_type = 'NODE'\n");
        sqlBuilder.append(scopeClause);
        sqlBuilder.append("      AND m.geom && bounds.bbox_geom\n");
        sqlBuilder.append("      AND ST_Intersects(m.geom, bounds.bbox_geom)\n");
        sqlBuilder.append("),\n");
        sqlBuilder.append("mvt_edges AS (\n");
        sqlBuilder.append("    SELECT ST_AsMvtGeom(ST_Transform(m.geom, 3857), bounds.tile_geom) AS geom,\n");
        sqlBuilder.append("           m.feature_id AS id, m.status, m.code,\n");
        sqlBuilder.append("           CASE\n");
        sqlBuilder.append("               WHEN m.code LIKE 'FEEDER%' THEN 'FEEDER'\n");
        sqlBuilder.append("               WHEN m.code LIKE 'DIST%' THEN 'DISTRIBUTION'\n");
        sqlBuilder.append("               WHEN m.code LIKE 'DROP%' THEN 'DROP'\n");
        sqlBuilder.append("               ELSE 'OTHER'\n");
        sqlBuilder.append("           END AS cable_type\n");
        sqlBuilder.append("    FROM map_features_cache m, bounds\n");
        sqlBuilder.append("    WHERE m.feature_type = 'EDGE'\n");
        sqlBuilder.append(scopeClause);
        sqlBuilder.append("      AND m.geom && bounds.bbox_geom\n");
        sqlBuilder.append("      AND ST_Intersects(m.geom, bounds.bbox_geom)\n");
        sqlBuilder.append(")\n");
        sqlBuilder.append("SELECT (SELECT ST_AsMvt(mvt_nodes.*, 'nodes') FROM mvt_nodes) ||\n");
        sqlBuilder.append("       (SELECT ST_AsMvt(mvt_edges.*, 'edges') FROM mvt_edges) AS mvt");

        Query query = entityManager.createNativeQuery(sqlBuilder.toString());
        query.setParameter(1, z);
        query.setParameter(2, x);
        query.setParameter(3, y);
        if (hasProject) {
            query.setParameter(4, projectId.trim());
        } else if (hasOrg) {
            query.setParameter(4, organizationId);
        }

        byte[] tile = (byte[]) query.getSingleResult();

        if (tile == null) {
            return ResponseEntity.noContent().build();
        }

        return ResponseEntity.ok()
                .contentType(MediaType.parseMediaType("application/x-protobuf"))
                .header("Cache-Control", "private, max-age=60")
                .header("ETag", "\"" + z + "-" + x + "-" + y + "-" + tile.hashCode() + "\"")
                .body(tile);
    }
}
