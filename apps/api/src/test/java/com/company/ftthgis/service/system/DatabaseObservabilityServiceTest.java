package com.company.ftthgis.service.system;

import com.company.ftthgis.api.system.dto.DbObservabilityDto.*;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.RowMapper;

import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

@ExtendWith(MockitoExtension.class)
class DatabaseObservabilityServiceTest {

    @Mock
    private JdbcTemplate jdbcTemplate;

    @InjectMocks
    private DatabaseObservabilityService databaseObservabilityService;

    @Test
    @DisplayName("getSlowQueries returns empty list (no simulated mock data) when pg_stat_statements is missing")
    void testGetSlowQueriesWhenExtensionMissing() {
        when(jdbcTemplate.query(contains("pg_extension"), any(RowMapper.class))).thenReturn(List.of());

        List<Map<String, Object>> queries = databaseObservabilityService.getSlowQueries(10, 0, "", "total_time", "", null);
        assertNotNull(queries);
        assertTrue(queries.isEmpty());
    }

    @Test
    @DisplayName("getDbStats returns honest zeroed stats with extensionAvailable=false when extension missing")
    void testGetDbStatsWhenExtensionMissing() {
        when(jdbcTemplate.query(contains("pg_extension"), any(RowMapper.class))).thenReturn(List.of());

        Map<String, Object> stats = databaseObservabilityService.getDbStats();
        assertNotNull(stats);
        assertEquals(0, stats.get("slowQueriesCount"));
        assertEquals(0, stats.get("totalStatements"));
        assertEquals(100.0, stats.get("cacheHitRate"));
        assertEquals(0.0, stats.get("avgRowsPerCall"));
        assertEquals(false, stats.get("extensionAvailable"));
        assertEquals(List.of(), stats.get("availableRoles"));
    }

    @Test
    @DisplayName("resetStats handles missing extension gracefully")
    void testResetStatsExtensionNotInstalled() {
        when(jdbcTemplate.query(contains("pg_extension"), any(RowMapper.class))).thenReturn(List.of());

        Map<String, Object> result = databaseObservabilityService.resetStats();
        assertNotNull(result);
        assertEquals(false, result.get("success"));
        assertTrue(result.get("message").toString().contains("not installed"));
    }

    @Test
    @DisplayName("getSpatialIndexes queries pg_index catalog safely and returns real rows without mock fallback")
    void testGetSpatialIndexesQueriesCatalog() {
        List<Map<String, Object>> mockCatalogRows = List.of(
                Map.of(
                        "tableName", "network_nodes",
                        "indexName", "idx_network_nodes_geom_gist",
                        "method", "GIST",
                        "indexDef", "CREATE INDEX idx_network_nodes_geom_gist ON public.network_nodes USING gist (geom)",
                        "scans", 4L,
                        "tuplesRead", 75L,
                        "sizeBytes", 8192L,
                        "size", "8192 bytes",
                        "status", "ACTIVE"
                )
        );
        when(jdbcTemplate.query(contains("FROM pg_index ix"), any(RowMapper.class))).thenReturn(mockCatalogRows);

        List<Map<String, Object>> indexes = databaseObservabilityService.getSpatialIndexes();
        assertNotNull(indexes);
        assertEquals(1, indexes.size());
        assertEquals("network_nodes", indexes.get(0).get("tableName"));
        assertEquals("GIST", indexes.get(0).get("method"));
        assertEquals("ACTIVE", indexes.get(0).get("status"));
    }

    @Test
    @DisplayName("getSpatialIndexes returns empty list on empty catalog (never fake map_tiles)")
    void testGetSpatialIndexesNoMockFallback() {
        when(jdbcTemplate.query(contains("FROM pg_index ix"), any(RowMapper.class))).thenReturn(List.of());

        List<Map<String, Object>> indexes = databaseObservabilityService.getSpatialIndexes();
        assertNotNull(indexes);
        assertTrue(indexes.isEmpty());
    }

    @Test
    @DisplayName("getDbObservability builds complete DTO response")
    void testGetDbObservability() {
        when(jdbcTemplate.queryForObject(contains("pg_database_size('ftth_gis')"), eq(Long.class))).thenReturn(50_000_000L);
        when(jdbcTemplate.queryForObject(contains("pg_database_size('keycloak_db')"), eq(Long.class))).thenReturn(15_000_000L);
        when(jdbcTemplate.queryForObject(contains("pg_ls_waldir"), eq(Long.class))).thenReturn(32_000_000L);
        when(jdbcTemplate.queryForObject(contains("pg_statio_user_tables"), eq(Double.class))).thenReturn(99.45);
        when(jdbcTemplate.queryForList(contains("pg_stat_activity"))).thenReturn(List.of(
                Map.of("state", "active", "count", 3),
                Map.of("state", "idle", "count", 8)
        ));
        when(jdbcTemplate.queryForList(contains("pg_stat_user_tables"))).thenReturn(List.of(
                Map.of("name", "public.network_nodes", "size", 10_000_000L, "type", "TABLE")
        ));

        DbObservabilityResponse response = databaseObservabilityService.getDbObservability();
        assertNotNull(response);
        assertEquals(50_000_000L, response.dbSizes().ftthGisBytes());
        assertEquals(15_000_000L, response.dbSizes().keycloakBytes());
        assertEquals(32_000_000L, response.dbSizes().walBytes());
        assertEquals(97_000_000L, response.dbSizes().totalBytes());
        assertEquals(99.45, response.pgCacheHitRate());
        assertEquals(3, response.pgConnectionsByState().get("active"));
        assertEquals(8, response.pgConnectionsByState().get("idle"));
        assertEquals(1, response.largeObjects().size());
        assertEquals("public.network_nodes", response.largeObjects().get(0).name());
    }
}
