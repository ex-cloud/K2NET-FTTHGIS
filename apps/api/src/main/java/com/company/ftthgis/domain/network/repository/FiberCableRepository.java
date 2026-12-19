package com.company.ftthgis.domain.network.repository;

import com.company.ftthgis.domain.network.entity.FiberCable;
import com.company.ftthgis.domain.network.repository.projection.FiberCableProjection;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.JpaSpecificationExecutor;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.stereotype.Repository;

import java.util.List;
import java.util.UUID;

@Repository
public interface FiberCableRepository extends JpaRepository<FiberCable, UUID>, JpaSpecificationExecutor<FiberCable> {
        boolean existsByCode(String code);
        boolean existsByOrganizationIdAndProjectIdAndCode(UUID organizationId, UUID projectId, String code);

        java.util.Optional<FiberCable> findByCode(String code);
        java.util.Optional<FiberCable> findFirstByOrganizationIdAndCode(UUID organizationId, String code);
        java.util.Optional<FiberCable> findFirstByOrganizationIdAndProjectIdAndCode(UUID organizationId, UUID projectId, String code);

        // Tenant-scoped Bounding Box query (BUG-SEC-F5-04: never leak cross-tenant cables via nativeQuery)
        @Query(value = "SELECT id as id, code as code, ST_SetSRID(COALESCE(geometry_simple, geom), 4326) as geometry, status as status "
                        + "FROM network_edges "
                        + "WHERE deleted_at IS NULL "
                        + "AND organization_id = :organizationId "
                        + "AND (:projectId IS NULL OR project_id = :projectId) "
                        + "AND ST_SetSRID(COALESCE(geometry_simple, geom), 4326) && ST_MakeEnvelope(:xmin, :ymin, :xmax, :ymax, 4326) "
                        + "LIMIT 5000", nativeQuery = true)
        List<FiberCableProjection> findByBoundingBoxScoped(
                        @Param("organizationId") UUID organizationId,
                        @Param("projectId") UUID projectId,
                        @Param("xmin") double xmin,
                        @Param("ymin") double ymin,
                        @Param("xmax") double xmax,
                        @Param("ymax") double ymax);

        /**
         * Mengambil jalur terpendek menggunakan algoritma Dijkstra pgRouting (scoped ke organization_id — BUG-SEC-F5-04).
         */
        @Query(value = "SELECT c.id as id, c.code as code, c.geom as geometry, c.status as status " +
                        "FROM pgr_dijkstra(" +
                        "  'SELECT id, source, target, cost FROM network_edges WHERE deleted_at IS NULL AND organization_id = ' || quote_literal(CAST(:organizationId AS text)), " +
                        "  (SELECT v.id FROM network_edges_vertices_pgr v JOIN network_nodes n ON ST_DWithin(n.geom, v.the_geom, 0.00001) WHERE n.id = :startNodeId AND n.organization_id = :organizationId AND n.deleted_at IS NULL LIMIT 1), " +
                        "  (SELECT v.id FROM network_edges_vertices_pgr v JOIN network_nodes n ON ST_DWithin(n.geom, v.the_geom, 0.00001) WHERE n.id = :endNodeId AND n.organization_id = :organizationId AND n.deleted_at IS NULL LIMIT 1), " +
                        "  false" +
                        ") as r " +
                        "JOIN network_edges c ON r.edge = c.id " +
                        "WHERE c.organization_id = :organizationId AND c.deleted_at IS NULL " +
                        "ORDER BY r.seq", nativeQuery = true)
        List<FiberCableProjection> findShortestPathScoped(
                        @Param("organizationId") UUID organizationId,
                        @Param("startNodeId") UUID startNodeId,
                        @Param("endNodeId") UUID endNodeId);

        @Query("SELECT SUM(c.lengthMeters) FROM FiberCable c WHERE c.project.id = :projectId")
        Double sumLengthByProjectId(@Param("projectId") UUID projectId);

        void deleteByOrganizationId(UUID organizationId);
        long countByOrganizationId(UUID organizationId);

        @Query("SELECT c FROM FiberCable c WHERE c.zone.id = :zoneId AND c.deletedAt IS NULL")
        List<FiberCable> findByZoneId(@Param("zoneId") UUID zoneId);

        @Query("SELECT SUM(c.lengthMeters) FROM FiberCable c WHERE c.zone.id = :zoneId AND c.deletedAt IS NULL")
        Double sumLengthByZoneId(@Param("zoneId") UUID zoneId);

        @Query(value = """
            SELECT c.* FROM network_edges c
            JOIN project_zones z ON z.id = :zoneId
            WHERE c.project_id = :projectId
              AND c.deleted_at IS NULL
              AND ST_Intersects(c.geom, z.boundary_geom) = true
        """, nativeQuery = true)
        List<FiberCable> findCablesWithinZoneBoundary(@Param("projectId") UUID projectId, @Param("zoneId") UUID zoneId);

        @Query("SELECT DISTINCT c.project.id FROM FiberCable c WHERE c.id IN :ids AND c.project IS NOT NULL")
        java.util.Set<UUID> findDistinctProjectIdsByIdIn(@Param("ids") java.util.List<UUID> ids);

        @Query("SELECT c FROM FiberCable c WHERE c.organization.id = :orgId AND c.deletedAt IS NULL ORDER BY c.code ASC")
        List<FiberCable> findAllActiveByOrganizationId(@Param("orgId") UUID orgId);

        @Query("SELECT c FROM FiberCable c WHERE c.id = :id AND c.organization.id = :orgId AND c.deletedAt IS NULL")
        java.util.Optional<FiberCable> findActiveByIdAndOrganizationId(@Param("id") UUID id, @Param("orgId") UUID orgId);
}

