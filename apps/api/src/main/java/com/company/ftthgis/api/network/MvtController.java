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
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.util.UUID;

/**
 * PBAC-enforced, tenant- and project-scoped Mapbox Vector Tile (MVT) endpoint.
 * Replaces direct unscoped Martin access (BUG-SEC-F5-04).
 */
@RestController
@RequestMapping("/api/v1/network/mvt")
public class MvtController {

    private static final int MIN_ZOOM = 0;
    private static final int MAX_ZOOM = 22;
    static final int MAX_FEATURES_PER_TILE_LAYER = 5000;
    static final int MVT_QUERY_TIMEOUT_MS = 10000;

    @PersistenceContext
    private EntityManager entityManager;

    @Autowired(required = false)
    private SpatialSecurityEvaluator spatialSecurityEvaluator;

    @GetMapping(value = "/{z}/{x}/{y}", produces = "application/x-protobuf")
    @PreAuthorize("hasAuthority('map.view') or hasAuthority('network.view')")
    public ResponseEntity<byte[]> getMvt(
            @PathVariable int z,
            @PathVariable int x,
            @PathVariable int y,
            @RequestParam(name = "project_id", required = false) UUID projectIdSnake,
            @RequestParam(name = "projectId", required = false) UUID projectIdCamel
    ) {
        if (!isValidTileCoordinate(z, x, y)) {
            return ResponseEntity.badRequest().build();
        }

        UUID requestedProjectId = projectIdSnake != null ? projectIdSnake : projectIdCamel;
        String contextProjectIdStr = TenantContext.getTenantId();
        UUID effectiveProjectId = requestedProjectId;
        if (effectiveProjectId == null && contextProjectIdStr != null && !contextProjectIdStr.isBlank()) {
            try {
                effectiveProjectId = UUID.fromString(contextProjectIdStr.trim());
            } catch (IllegalArgumentException ignored) {
                return ResponseEntity.badRequest().build();
            }
        }

        UUID organizationId = OrganizationContext.getOrganizationId();
        boolean isPlatformAdmin = spatialSecurityEvaluator != null && spatialSecurityEvaluator.isCurrentUserPlatformAdmin();

        // If a specific project_id is requested, verify caller has explicit access to that project
        if (effectiveProjectId != null && !isPlatformAdmin) {
            if (spatialSecurityEvaluator == null
                    || !spatialSecurityEvaluator.hasProjectPermission(effectiveProjectId, "network.view")) {
                return ResponseEntity.status(HttpStatus.FORBIDDEN).build();
            }
        }

        boolean hasProject = effectiveProjectId != null;
        boolean hasOrg = organizationId != null;

        // Fail-close Multi-Tenant Isolation (BUG-SEC-F4-06 & BUG-SEC-F5-04)
        if (!hasProject && !hasOrg && !isPlatformAdmin) {
            return ResponseEntity.status(HttpStatus.FORBIDDEN).build();
        }

        String nodeScopeClause;
        String popScopeClause;
        String poleScopeClause;
        String closureScopeClause;
        String homepassScopeClause;
        String edgeScopeClause;
        String zoneScopeClause;
        String annotationScopeClause;
        if (hasProject && hasOrg) {
            nodeScopeClause       = "      AND n.project_id = ?4 AND n.organization_id = ?5\n";
            popScopeClause        = "      AND p.project_id = ?4 AND p.organization_id = ?5\n";
            poleScopeClause       = "      AND pl.project_id = ?4 AND pl.organization_id = ?5\n";
            closureScopeClause    = "      AND jc.project_id = ?4 AND jc.organization_id = ?5\n";
            homepassScopeClause   = "      AND hp.project_id = ?4 AND hp.organization_id = ?5\n";
            edgeScopeClause       = "      AND e.project_id = ?4 AND e.organization_id = ?5\n";
            zoneScopeClause       = "      AND z.project_id = ?4 AND z.organization_id = ?5\n";
            annotationScopeClause = "      AND a.project_id = ?4 AND a.organization_id = ?5\n";
        } else if (hasProject) {
            nodeScopeClause       = "      AND n.project_id = ?4\n";
            popScopeClause        = "      AND p.project_id = ?4\n";
            poleScopeClause       = "      AND pl.project_id = ?4\n";
            closureScopeClause    = "      AND jc.project_id = ?4\n";
            homepassScopeClause   = "      AND hp.project_id = ?4\n";
            edgeScopeClause       = "      AND e.project_id = ?4\n";
            zoneScopeClause       = "      AND z.project_id = ?4\n";
            annotationScopeClause = "      AND a.project_id = ?4\n";
        } else if (hasOrg) {
            nodeScopeClause       = "      AND n.organization_id = ?4\n";
            popScopeClause        = "      AND p.organization_id = ?4\n";
            poleScopeClause       = "      AND pl.organization_id = ?4\n";
            closureScopeClause    = "      AND jc.organization_id = ?4\n";
            homepassScopeClause   = "      AND hp.organization_id = ?4\n";
            edgeScopeClause       = "      AND e.organization_id = ?4\n";
            zoneScopeClause       = "      AND z.organization_id = ?4\n";
            annotationScopeClause = "      AND a.organization_id = ?4\n";
        } else {
            nodeScopeClause       = "";
            popScopeClause        = "";
            poleScopeClause       = "";
            closureScopeClause    = "";
            homepassScopeClause   = "";
            edgeScopeClause       = "";
            zoneScopeClause       = "";
            annotationScopeClause = "";
        }

        StringBuilder sqlBuilder = new StringBuilder();
        sqlBuilder.append("WITH bounds AS (\n");
        sqlBuilder.append("    SELECT ST_TileEnvelope(?1, ?2, ?3) AS tile_geom,\n");
        sqlBuilder.append("           ST_Transform(ST_TileEnvelope(?1, ?2, ?3), 4326) AS bbox_geom\n");
        sqlBuilder.append("),\n");
        sqlBuilder.append("mvt_nodes AS (\n");
        sqlBuilder.append("    SELECT * FROM (\n");
        sqlBuilder.append("        SELECT ST_AsMvtGeom(ST_Transform(n.geom, 3857), bounds.tile_geom) AS geom,\n");
        sqlBuilder.append("               n.id, n.node_type, n.status, n.health_status, n.signal_db, 1 AS point_count, n.code\n");
        sqlBuilder.append("        FROM network_nodes n, bounds\n");
        sqlBuilder.append("        WHERE n.deleted_at IS NULL\n");
        sqlBuilder.append(nodeScopeClause);
        sqlBuilder.append("          AND n.geom && bounds.bbox_geom\n");
        sqlBuilder.append("          AND ST_Intersects(n.geom, bounds.bbox_geom)\n");
        sqlBuilder.append("        UNION ALL\n");
        sqlBuilder.append("        SELECT ST_AsMvtGeom(ST_Transform(p.geom, 3857), bounds.tile_geom) AS geom,\n");
        sqlBuilder.append("               p.id, 'POP'::varchar AS node_type, p.status, 'UP'::varchar AS health_status, NULL::double precision AS signal_db, 1 AS point_count, p.code\n");
        sqlBuilder.append("        FROM network_pops p, bounds\n");
        sqlBuilder.append("        WHERE p.deleted_at IS NULL\n");
        sqlBuilder.append("          AND p.geom IS NOT NULL\n");
        sqlBuilder.append(popScopeClause);
        sqlBuilder.append("          AND p.geom && bounds.bbox_geom\n");
        sqlBuilder.append("          AND ST_Intersects(p.geom, bounds.bbox_geom)\n");
        sqlBuilder.append("        UNION ALL\n");
        sqlBuilder.append("        SELECT ST_AsMvtGeom(ST_Transform(pl.geom, 3857), bounds.tile_geom) AS geom,\n");
        sqlBuilder.append("               pl.id, 'POLE'::varchar AS node_type, pl.status, 'UP'::varchar AS health_status, NULL::double precision AS signal_db, 1 AS point_count, pl.code\n");
        sqlBuilder.append("        FROM network_poles pl, bounds\n");
        sqlBuilder.append("        WHERE pl.deleted_at IS NULL\n");
        sqlBuilder.append("          AND pl.geom IS NOT NULL\n");
        sqlBuilder.append(poleScopeClause);
        sqlBuilder.append("          AND pl.geom && bounds.bbox_geom\n");
        sqlBuilder.append("          AND ST_Intersects(pl.geom, bounds.bbox_geom)\n");
        sqlBuilder.append("        UNION ALL\n");
        sqlBuilder.append("        SELECT ST_AsMvtGeom(ST_Transform(jc.geom, 3857), bounds.tile_geom) AS geom,\n");
        sqlBuilder.append("               jc.id, 'CLOSURE'::varchar AS node_type, jc.status, 'UP'::varchar AS health_status, NULL::double precision AS signal_db, 1 AS point_count, jc.code\n");
        sqlBuilder.append("        FROM joint_closures jc, bounds\n");
        sqlBuilder.append("        WHERE jc.deleted_at IS NULL\n");
        sqlBuilder.append("          AND jc.geom IS NOT NULL\n");
        sqlBuilder.append(closureScopeClause);
        sqlBuilder.append("          AND jc.geom && bounds.bbox_geom\n");
        sqlBuilder.append("          AND ST_Intersects(jc.geom, bounds.bbox_geom)\n");
        sqlBuilder.append("        UNION ALL\n");
        sqlBuilder.append("        SELECT ST_AsMvtGeom(ST_Transform(hp.geom, 3857), bounds.tile_geom) AS geom,\n");
        sqlBuilder.append("               hp.id, 'HOMEPASS'::varchar AS node_type, hp.status, 'UP'::varchar AS health_status, hp.estimated_rx_dbm AS signal_db, 1 AS point_count, hp.code\n");
        sqlBuilder.append("        FROM homepasses hp, bounds\n");
        sqlBuilder.append("        WHERE hp.deleted_at IS NULL\n");
        sqlBuilder.append("          AND hp.geom IS NOT NULL\n");
        sqlBuilder.append(homepassScopeClause);
        sqlBuilder.append("          AND hp.geom && bounds.bbox_geom\n");
        sqlBuilder.append("          AND ST_Intersects(hp.geom, bounds.bbox_geom)\n");
        sqlBuilder.append("    ) combined_nodes\n");
        sqlBuilder.append("    LIMIT ").append(MAX_FEATURES_PER_TILE_LAYER).append("\n");
        sqlBuilder.append("),\n");
        sqlBuilder.append("mvt_edges AS (\n");
        sqlBuilder.append("    SELECT ST_AsMvtGeom(ST_Transform(COALESCE(e.geometry_simple, e.geom), 3857), bounds.tile_geom) AS geom,\n");
        sqlBuilder.append("           e.id, e.status, e.fiber_count, e.code,\n");
        sqlBuilder.append("           COALESCE(NULLIF(UPPER(e.road_type), ''), CASE\n");
        sqlBuilder.append("               WHEN UPPER(e.code) LIKE 'FEEDER%' OR UPPER(e.code) LIKE '%FDR%' THEN 'FEEDER'\n");
        sqlBuilder.append("               WHEN UPPER(e.code) LIKE 'DIST%' OR UPPER(e.code) LIKE '%DIST%' THEN 'DISTRIBUTION'\n");
        sqlBuilder.append("               WHEN UPPER(e.code) LIKE 'DROP%' OR UPPER(e.code) LIKE '%DRP%' THEN 'DROP'\n");
        sqlBuilder.append("               ELSE 'DISTRIBUTION'\n");
        sqlBuilder.append("           END) AS cable_type\n");
        sqlBuilder.append("    FROM network_edges e, bounds\n");
        sqlBuilder.append("    WHERE e.deleted_at IS NULL\n");
        sqlBuilder.append(edgeScopeClause);
        sqlBuilder.append("      AND e.geom && bounds.bbox_geom\n");
        sqlBuilder.append("      AND ST_Intersects(e.geom, bounds.bbox_geom)\n");
        sqlBuilder.append("    LIMIT ").append(MAX_FEATURES_PER_TILE_LAYER).append("\n");
        sqlBuilder.append("),\n");
        sqlBuilder.append("mvt_zones AS (\n");
        sqlBuilder.append("    SELECT ST_AsMvtGeom(ST_Transform(z.geom, 3857), bounds.tile_geom) AS geom,\n");
        sqlBuilder.append("           z.id, z.code, z.name, z.zone_type, z.fill_color, z.area_sqm\n");
        sqlBuilder.append("    FROM cad_zones z, bounds\n");
        sqlBuilder.append("    WHERE z.deleted_at IS NULL\n");
        sqlBuilder.append(zoneScopeClause);
        sqlBuilder.append("      AND z.geom && bounds.bbox_geom\n");
        sqlBuilder.append("      AND ST_Intersects(z.geom, bounds.bbox_geom)\n");
        sqlBuilder.append("    LIMIT ").append(MAX_FEATURES_PER_TILE_LAYER).append("\n");
        sqlBuilder.append("),\n");
        sqlBuilder.append("mvt_annotations AS (\n");
        sqlBuilder.append("    SELECT ST_AsMvtGeom(ST_Transform(a.geom, 3857), bounds.tile_geom) AS geom,\n");
        sqlBuilder.append("           a.id, a.code, a.title, a.body, a.category, a.photo_object_key\n");
        sqlBuilder.append("    FROM cad_annotations a, bounds\n");
        sqlBuilder.append("    WHERE a.deleted_at IS NULL\n");
        sqlBuilder.append(annotationScopeClause);
        sqlBuilder.append("      AND a.geom && bounds.bbox_geom\n");
        sqlBuilder.append("      AND ST_Intersects(a.geom, bounds.bbox_geom)\n");
        sqlBuilder.append("    LIMIT ").append(MAX_FEATURES_PER_TILE_LAYER).append("\n");
        sqlBuilder.append(")\n");
        sqlBuilder.append("SELECT COALESCE((SELECT ST_AsMvt(mvt_nodes.*, 'nodes') FROM mvt_nodes), ''::bytea) ||\n");
        sqlBuilder.append("       COALESCE((SELECT ST_AsMvt(mvt_edges.*, 'edges') FROM mvt_edges), ''::bytea) ||\n");
        sqlBuilder.append("       COALESCE((SELECT ST_AsMvt(mvt_zones.*, 'zones') FROM mvt_zones), ''::bytea) ||\n");
        sqlBuilder.append("       COALESCE((SELECT ST_AsMvt(mvt_annotations.*, 'annotations') FROM mvt_annotations), ''::bytea) AS mvt");

        Query query = entityManager.createNativeQuery(sqlBuilder.toString());
        query.setHint("jakarta.persistence.query.timeout", MVT_QUERY_TIMEOUT_MS);
        query.setParameter(1, z);
        query.setParameter(2, x);
        query.setParameter(3, y);
        if (hasProject && hasOrg) {
            query.setParameter(4, effectiveProjectId);
            query.setParameter(5, organizationId);
        } else if (hasProject) {
            query.setParameter(4, effectiveProjectId);
        } else if (hasOrg) {
            query.setParameter(4, organizationId);
        }

        byte[] tile = (byte[]) query.getSingleResult();

        if (tile == null || tile.length == 0) {
            return ResponseEntity.noContent().build();
        }

        return ResponseEntity.ok()
                .contentType(MediaType.parseMediaType("application/x-protobuf"))
                .header("Cache-Control", "private, no-store, no-cache, must-revalidate")
                .header("Pragma", "no-cache")
                .body(tile);
    }

    static boolean isValidTileCoordinate(int z, int x, int y) {
        if (z < MIN_ZOOM || z > MAX_ZOOM) {
            return false;
        }
        long maxCoord = 1L << z;
        return x >= 0 && x < maxCoord && y >= 0 && y < maxCoord;
    }
}
