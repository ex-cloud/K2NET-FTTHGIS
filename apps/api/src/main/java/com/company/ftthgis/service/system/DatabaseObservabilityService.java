package com.company.ftthgis.service.system;

import com.company.ftthgis.api.system.dto.DbObservabilityDto.*;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;

import java.io.File;
import java.util.*;

/**
 * Encapsulates PostgreSQL database performance monitoring, pg_stat_statements query analysis,
 * spatial index inspection, database file sizing, and connection state statistics.
 *
 * Strictly returns live PostgreSQL telemetry with zero simulated/mock fallback data.
 */
@Service
@RequiredArgsConstructor
@Slf4j
public class DatabaseObservabilityService {

    private static final String SYSTEM_QUERY_EXCLUSION_SQL =
            "AND q.query NOT ILIKE '%pg_stat_statements%' " +
            "AND q.query NOT ILIKE '%pg_stat_user_indexes%' " +
            "AND q.query NOT ILIKE '%pg_stat_user_tables%' " +
            "AND q.query NOT ILIKE '%pg_statio_user_tables%' " +
            "AND q.query NOT ILIKE '%pg_stat_activity%' " +
            "AND q.query NOT ILIKE '%pg_index%' " +
            "AND q.query NOT ILIKE '%pg_timezone_names%' " +
            "AND q.query NOT ILIKE '%pg_database_size%' " +
            "AND q.query NOT ILIKE '%pg_ls_waldir%' " +
            "AND q.query NOT ILIKE '%pg_extension%' " +
            "AND q.query NOT ILIKE '%information_schema%' " +
            "AND LOWER(TRIM(q.query)) NOT IN ('begin', 'commit', 'rollback', 'select 1', 'discard all', 'deallocate all') ";

    private static final String SYSTEM_ONLY_FILTER_SQL =
            "AND (q.query ILIKE '%pg_stat%' " +
            "OR q.query ILIKE '%pg_catalog%' " +
            "OR q.query ILIKE '%pg_index%' " +
            "OR q.query ILIKE '%pg_class%' " +
            "OR q.query ILIKE '%pg_roles%' " +
            "OR q.query ILIKE '%information_schema%' " +
            "OR LOWER(TRIM(q.query)) IN ('begin', 'commit', 'rollback', 'select 1', 'discard all', 'deallocate all')) ";

    private final JdbcTemplate jdbcTemplate;

    /**
     * Backwards-compatible overload preserving existing signature.
     */
    public List<Map<String, Object>> getSlowQueries(
            int limit,
            int offset,
            String search,
            String sort,
            String role,
            Double minTotalTime
    ) {
        return getSlowQueries(limit, offset, search, sort, role, minTotalTime, null, null, false, "");
    }

    /**
     * Retrieves live query execution metrics from pg_stat_statements.
     * Excludes profiler self-polling queries by default unless includeSystem=true.
     */
    public List<Map<String, Object>> getSlowQueries(
            int limit,
            int offset,
            String search,
            String sort,
            String role,
            Double minTotalTime,
            Double minMeanTime,
            Double maxCacheHitRate,
            boolean includeSystem,
            String source
    ) {
        int safeLimit = Math.max(1, Math.min(limit, 200));
        int safeOffset = Math.max(0, offset);
        List<Map<String, Object>> slowQueries = new ArrayList<>();

        try {
            if (!isPgStatStatementsInstalled()) {
                log.warn("pg_stat_statements extension is not installed; returning empty query telemetry.");
                return slowQueries;
            }

            QueryFilterClause filterClause = buildQueryFilterClause(
                    search, role, minTotalTime, minMeanTime, maxCacheHitRate, includeSystem, source
            );

            Double totalGlobalTimeVal = jdbcTemplate.queryForObject(
                    "SELECT COALESCE(SUM(q.total_exec_time), 0.0) FROM pg_stat_statements q " + filterClause.baseScopeWhere(),
                    Double.class
            );
            final double totalGlobalTime = (totalGlobalTimeVal == null || totalGlobalTimeVal <= 0.0) ? 1.0 : totalGlobalTimeVal;

            List<Object> params = new ArrayList<>(filterClause.params());
            StringBuilder sql = new StringBuilder(
                    "SELECT q.query, q.calls, q.total_exec_time AS total_time, " +
                    "q.mean_exec_time AS mean_time, q.min_exec_time AS min_time, q.max_exec_time AS max_time, " +
                    "q.rows, COALESCE(r.rolname, 'postgres') AS role, " +
                    "CASE WHEN (q.shared_blks_hit + q.shared_blks_read) > 0 " +
                    "THEN ROUND(100.0 * q.shared_blks_hit / (q.shared_blks_hit + q.shared_blks_read), 2) " +
                    "ELSE 100.0 END AS cache_hit_rate " +
                    "FROM pg_stat_statements q " +
                    "LEFT JOIN pg_roles r ON q.userid = r.oid "
            ).append(filterClause.whereSql());

            String sortColumn = resolveSortColumn(sort);
            String sortDirection = "cache_hit_rate".equalsIgnoreCase(sort) ? "ASC" : "DESC";
            sql.append("ORDER BY ").append(sortColumn).append(" ").append(sortDirection).append(" ");
            sql.append("LIMIT ? OFFSET ?");
            params.add(safeLimit);
            params.add(safeOffset);

            slowQueries = jdbcTemplate.query(sql.toString(), params.toArray(), (rs, rowNum) -> {
                String queryText = rs.getString("query");
                Map<String, Object> map = new HashMap<>();
                map.put("query", queryText);
                map.put("calls", rs.getLong("calls"));
                double totalTime = rs.getDouble("total_time");
                map.put("totalTimeMs", totalTime);
                map.put("meanTimeMs", rs.getDouble("mean_time"));
                map.put("minTimeMs", rs.getDouble("min_time"));
                map.put("maxTimeMs", rs.getDouble("max_time"));
                map.put("rows", rs.getLong("rows"));
                map.put("role", rs.getString("role"));
                map.put("cacheHitRate", rs.getDouble("cache_hit_rate"));
                map.put("category", classifyQueryCategory(queryText));

                double percent = Math.min(100.0, (totalTime / totalGlobalTime) * 100.0);
                map.put("totalTimePercent", Math.round(percent * 100.0) / 100.0);
                return map;
            });
        } catch (Exception e) {
            log.warn("Failed to fetch live slow queries from pg_stat_statements: {}", e.getMessage());
        }
        return slowQueries;
    }

    /**
     * Backwards-compatible overload returning unfiltered aggregate stats.
     */
    public Map<String, Object> getDbStats() {
        return getDbStats("", "", null, null, null, false, "");
    }

    /**
     * Returns live aggregate database performance statistics scoped to the active query filters,
     * while keeping availableRoles globally populated from pg_stat_statements.
     */
    public Map<String, Object> getDbStats(
            String search,
            String role,
            Double minTotalTime,
            Double minMeanTime,
            Double maxCacheHitRate,
            boolean includeSystem,
            String source
    ) {
        Map<String, Object> stats = new HashMap<>();
        stats.put("slowQueriesCount", 0);
        stats.put("totalStatements", 0);
        stats.put("cacheHitRate", 100.0);
        stats.put("avgRowsPerCall", 0.0);
        stats.put("availableRoles", List.of());
        stats.put("extensionAvailable", false);

        try {
            if (!isPgStatStatementsInstalled()) {
                return stats;
            }
            stats.put("extensionAvailable", true);

            QueryFilterClause filterClause = buildQueryFilterClause(
                    search, role, minTotalTime, minMeanTime, maxCacheHitRate, includeSystem, source
            );

            String aggregateSql =
                    "SELECT " +
                    "  COUNT(*) FILTER (WHERE q.mean_exec_time > 50)::int AS slow_queries_count, " +
                    "  COUNT(*)::int AS total_statements, " +
                    "  CASE WHEN COALESCE(SUM(q.shared_blks_hit + q.shared_blks_read), 0) > 0 " +
                    "    THEN ROUND(100.0 * SUM(q.shared_blks_hit) / SUM(q.shared_blks_hit + q.shared_blks_read), 2) " +
                    "    ELSE 100.0 END AS cache_hit_rate, " +
                    "  CASE WHEN COALESCE(SUM(q.calls), 0) > 0 " +
                    "    THEN ROUND(SUM(q.rows)::numeric / SUM(q.calls), 1) " +
                    "    ELSE 0.0 END AS avg_rows_per_call " +
                    "FROM pg_stat_statements q " +
                    "LEFT JOIN pg_roles r ON q.userid = r.oid " +
                    filterClause.whereSql();

            List<Map<String, Object>> aggregateRows = jdbcTemplate.query(
                    aggregateSql,
                    filterClause.params().toArray(),
                    (rs, rowNum) -> {
                        Map<String, Object> row = new HashMap<>();
                        row.put("slowQueriesCount", rs.getInt("slow_queries_count"));
                        row.put("totalStatements", rs.getInt("total_statements"));
                        row.put("cacheHitRate", rs.getDouble("cache_hit_rate"));
                        row.put("avgRowsPerCall", rs.getDouble("avg_rows_per_call"));
                        return row;
                    }
            );
            if (!aggregateRows.isEmpty()) {
                stats.putAll(aggregateRows.get(0));
            }

            List<String> roles = jdbcTemplate.query(
                    "SELECT DISTINCT COALESCE(r.rolname, 'postgres') AS rolname " +
                    "FROM pg_stat_statements q LEFT JOIN pg_roles r ON q.userid = r.oid ORDER BY 1",
                    (rs, rowNum) -> rs.getString("rolname")
            );
            stats.put("availableRoles", roles);
        } catch (Exception e) {
            log.warn("Failed to query live pg_stat_statements stats: {}", e.getMessage());
        }
        return stats;
    }

    private record QueryFilterClause(String baseScopeWhere, String whereSql, List<Object> params) {}

    private QueryFilterClause buildQueryFilterClause(
            String search,
            String role,
            Double minTotalTime,
            Double minMeanTime,
            Double maxCacheHitRate,
            boolean includeSystem,
            String source
    ) {
        boolean filterSystemOut = !includeSystem
                && !"nondashboard".equalsIgnoreCase(source)
                && !"system".equalsIgnoreCase(source);
        String baseScopeWhere = filterSystemOut ? "WHERE 1=1 " + SYSTEM_QUERY_EXCLUSION_SQL : "WHERE 1=1 ";

        StringBuilder where = new StringBuilder(baseScopeWhere);
        List<Object> params = new ArrayList<>();

        if ("nondashboard".equalsIgnoreCase(source) || "system".equalsIgnoreCase(source)) {
            where.append(SYSTEM_ONLY_FILTER_SQL);
        } else if (("dashboard".equalsIgnoreCase(source) || "application".equalsIgnoreCase(source)) && !filterSystemOut) {
            where.append(SYSTEM_QUERY_EXCLUSION_SQL);
        }

        if (search != null && !search.trim().isEmpty()) {
            where.append("AND q.query ILIKE ? ");
            params.add("%" + search.trim() + "%");
        }
        if (role != null && !role.trim().isEmpty()) {
            List<String> roleList = Arrays.stream(role.split(","))
                    .map(String::trim)
                    .filter(s -> !s.isEmpty())
                    .toList();
            if (roleList.size() == 1) {
                where.append("AND COALESCE(r.rolname, 'postgres') = ? ");
                params.add(roleList.get(0));
            } else if (roleList.size() > 1) {
                String placeholders = String.join(",", Collections.nCopies(roleList.size(), "?"));
                where.append("AND COALESCE(r.rolname, 'postgres') IN (").append(placeholders).append(") ");
                params.addAll(roleList);
            }
        }
        if (minTotalTime != null && minTotalTime > 0) {
            where.append("AND q.total_exec_time >= ? ");
            params.add(minTotalTime);
        }
        if (minMeanTime != null && minMeanTime > 0) {
            where.append("AND q.mean_exec_time >= ? ");
            params.add(minMeanTime);
        }
        if (maxCacheHitRate != null && maxCacheHitRate > 0 && maxCacheHitRate < 100) {
            where.append("AND (q.shared_blks_hit + q.shared_blks_read) > 0 ");
            where.append("AND (100.0 * q.shared_blks_hit / (q.shared_blks_hit + q.shared_blks_read)) <= ? ");
            params.add(maxCacheHitRate);
        }

        return new QueryFilterClause(baseScopeWhere, where.toString(), params);
    }

    /**
     * Resets statistics in pg_stat_statements.
     */
    public Map<String, Object> resetStats() {
        Map<String, Object> response = new HashMap<>();
        try {
            if (isPgStatStatementsInstalled()) {
                jdbcTemplate.execute("SELECT pg_stat_statements_reset();");
                response.put("success", true);
                response.put("message", "Statistics reset successfully");
            } else {
                response.put("success", false);
                response.put("message", "pg_stat_statements extension not installed");
            }
        } catch (Exception e) {
            log.error("Failed to reset pg_stat_statements: {}", e.getMessage());
            response.put("success", false);
            response.put("message", e.getMessage());
        }
        return response;
    }

    /**
     * Lists live PostGIS GiST, SP-GiST, and GIN indexes directly from pg_index/pg_class/pg_am
     * joined with pg_stat_user_indexes for real scan counts and disk sizes.
     * Avoids scanning pg_indexes globally so unrelated extension indexes cannot abort the query.
     */
    public List<Map<String, Object>> getSpatialIndexes() {
        List<Map<String, Object>> indexes = new ArrayList<>();
        try {
            String sql =
                    "SELECT t.relname AS table_name, " +
                    "       i.relname AS index_name, " +
                    "       UPPER(am.amname) AS method, " +
                    "       pg_get_indexdef(i.oid) AS index_def, " +
                    "       COALESCE(s.idx_scan, 0) AS scans, " +
                    "       COALESCE(s.idx_tup_read, 0) AS tuples_read, " +
                    "       pg_relation_size(i.oid) AS size_bytes, " +
                    "       pg_size_pretty(pg_relation_size(i.oid)) AS size " +
                    "FROM pg_index ix " +
                    "JOIN pg_class t ON t.oid = ix.indrelid " +
                    "JOIN pg_class i ON i.oid = ix.indexrelid " +
                    "JOIN pg_am am ON am.oid = i.relam " +
                    "JOIN pg_namespace n ON n.oid = t.relnamespace " +
                    "LEFT JOIN pg_stat_user_indexes s ON s.indexrelid = i.oid " +
                    "WHERE n.nspname = 'public' " +
                    "  AND am.amname IN ('gist', 'spgist', 'gin') " +
                    "ORDER BY COALESCE(s.idx_scan, 0) DESC, pg_relation_size(i.oid) DESC, t.relname, i.relname";

            indexes = jdbcTemplate.query(sql, (rs, rowNum) -> {
                long scans = rs.getLong("scans");
                Map<String, Object> map = new HashMap<>();
                map.put("tableName", rs.getString("table_name"));
                map.put("indexName", rs.getString("index_name"));
                map.put("method", rs.getString("method"));
                map.put("indexDef", rs.getString("index_def"));
                map.put("scans", scans);
                map.put("tuplesRead", rs.getLong("tuples_read"));
                map.put("sizeBytes", rs.getLong("size_bytes"));
                map.put("size", rs.getString("size"));
                map.put("status", scans > 0 ? "ACTIVE" : "IDLE");
                return map;
            });
        } catch (Exception e) {
            log.warn("Failed to query live spatial indexes from PostgreSQL catalog: {}", e.getMessage());
        }
        return indexes;
    }

    /**
     * Gathers database sizes, WAL size, buffer hit rates, connections by state, and large objects.
     */
    public DbObservabilityResponse getDbObservability() {
        DbSizes dbSizes = getDatabaseSizes();
        DiskInfo diskInfo = getDiskInfo();
        double pgCacheHitRate = getPgCacheHitRate();
        Map<String, Integer> pgConnectionsByState = getConnectionsByState();
        List<LargeObjectInfo> largeObjects = getLargeObjects();

        return new DbObservabilityResponse(
                dbSizes,
                diskInfo,
                pgCacheHitRate,
                pgConnectionsByState,
                largeObjects
        );
    }

    public DbSizes getDatabaseSizes() {
        long ftthGisSize = 0;
        long keycloakSize = 0;

        try {
            Long gis = jdbcTemplate.queryForObject("SELECT pg_database_size('ftth_gis')", Long.class);
            if (gis != null) ftthGisSize = gis;
        } catch (Exception e) {
            log.warn("Failed to get ftth_gis database size: {}", e.getMessage());
        }

        try {
            Long kc = jdbcTemplate.queryForObject("SELECT pg_database_size('keycloak_db')", Long.class);
            if (kc != null) keycloakSize = kc;
        } catch (Exception e) {
            log.warn("Failed to get keycloak_db database size: {}", e.getMessage());
        }

        long walSize = getWalSize();
        long totalSize = ftthGisSize + keycloakSize + walSize;

        return new DbSizes(ftthGisSize, keycloakSize, walSize, totalSize);
    }

    public long getWalSize() {
        try {
            Long size = jdbcTemplate.queryForObject("SELECT sum(size) FROM pg_ls_waldir()", Long.class);
            return size != null ? size : 0L;
        } catch (Exception e) {
            log.debug("Failed to query pg_ls_waldir(), returning 0: {}", e.getMessage());
            return 0L;
        }
    }

    public DiskInfo getDiskInfo() {
        try {
            File file = new File("/");
            long total = file.getTotalSpace();
            long free = file.getFreeSpace();
            long used = total - free;
            return new DiskInfo(total, used, free);
        } catch (Exception e) {
            log.warn("Failed to retrieve disk storage info: {}", e.getMessage());
            return new DiskInfo(0L, 0L, 0L);
        }
    }

    public double getPgCacheHitRate() {
        try {
            String sql = "SELECT COALESCE(sum(heap_blks_hit) * 100.0 / NULLIF(sum(heap_blks_hit) + sum(heap_blks_read), 0), 100.0) AS hit FROM pg_statio_user_tables";
            Double rate = jdbcTemplate.queryForObject(sql, Double.class);
            if (rate != null) {
                return Math.round(rate * 100.0) / 100.0;
            }
        } catch (Exception e) {
            log.warn("Failed to calculate PG cache hit rate: {}", e.getMessage());
        }
        return 100.0;
    }

    public Map<String, Integer> getConnectionsByState() {
        Map<String, Integer> conns = new HashMap<>();
        conns.put("active", 0);
        conns.put("idle", 0);
        conns.put("idleInTransaction", 0);

        try {
            String sql = "SELECT state, count(*) as count FROM pg_stat_activity WHERE state IS NOT NULL GROUP BY state";
            List<Map<String, Object>> rows = jdbcTemplate.queryForList(sql);
            for (Map<String, Object> row : rows) {
                String state = (String) row.get("state");
                Number count = (Number) row.get("count");
                if (state != null && count != null) {
                    if ("active".equalsIgnoreCase(state)) {
                        conns.put("active", count.intValue());
                    } else if ("idle".equalsIgnoreCase(state)) {
                        conns.put("idle", count.intValue());
                    } else if (state.toLowerCase().contains("idle in transaction")) {
                        conns.put("idleInTransaction", conns.getOrDefault("idleInTransaction", 0) + count.intValue());
                    }
                }
            }
        } catch (Exception e) {
            log.warn("Failed to retrieve connections by state: {}", e.getMessage());
        }
        return conns;
    }

    public List<LargeObjectInfo> getLargeObjects() {
        List<LargeObjectInfo> list = new ArrayList<>();
        try {
            String sql = "SELECT schemaname || '.' || relname AS name, pg_total_relation_size(relid) AS size, 'TABLE' AS type " +
                         "FROM pg_catalog.pg_stat_user_tables " +
                         "UNION ALL " +
                         "SELECT schemaname || '.' || indexrelname AS name, pg_relation_size(indexrelid) AS size, 'INDEX' AS type " +
                         "FROM pg_catalog.pg_stat_user_indexes " +
                         "ORDER BY size DESC " +
                         "LIMIT 10";

            List<Map<String, Object>> rows = jdbcTemplate.queryForList(sql);
            for (Map<String, Object> row : rows) {
                String name = (String) row.get("name");
                Number size = (Number) row.get("size");
                String type = (String) row.get("type");
                if (name != null && size != null) {
                    list.add(new LargeObjectInfo(name, size.longValue(), type != null ? type : "TABLE"));
                }
            }
        } catch (Exception e) {
            log.warn("Failed to retrieve large objects list: {}", e.getMessage());
        }
        return list;
    }

    private boolean isPgStatStatementsInstalled() {
        List<Integer> extensionExists = jdbcTemplate.query(
                "SELECT 1 FROM pg_extension WHERE extname = 'pg_stat_statements'",
                (rs, rowNum) -> rs.getInt(1)
        );
        return !extensionExists.isEmpty();
    }

    private String resolveSortColumn(String sort) {
        if ("calls".equalsIgnoreCase(sort)) return "q.calls";
        if ("mean_time".equalsIgnoreCase(sort)) return "q.mean_exec_time";
        if ("max_time".equalsIgnoreCase(sort)) return "q.max_exec_time";
        if ("min_time".equalsIgnoreCase(sort)) return "q.min_exec_time";
        if ("rows".equalsIgnoreCase(sort)) return "q.rows";
        if ("cache_hit_rate".equalsIgnoreCase(sort)) return "cache_hit_rate";
        return "q.total_exec_time";
    }

    private String classifyQueryCategory(String query) {
        if (query == null) return "CORE_API";
        String q = query.toLowerCase(Locale.ROOT);
        if (q.contains("pg_stat") || q.contains("pg_catalog") || q.contains("pg_index") || q.contains("information_schema")) {
            return "SYSTEM_CATALOG";
        }
        if (q.contains("refresh materialized view") || q.contains("mv_clustered")) {
            return "MATERIALIZED_VIEW";
        }
        if (q.contains("st_") || q.contains("get_mvt") || q.contains("network_nodes") || q.contains("network_edges") || q.contains("boundary_geom")) {
            return "SPATIAL_GIS";
        }
        if (q.contains("users") || q.contains("roles") || q.contains("permission") || q.contains("impersonation") || q.contains("sso")) {
            return "IDENTITY_IAM";
        }
        if (q.contains("subscription") || q.contains("invoice") || q.contains("license") || q.contains("platform_package")) {
            return "BILLING_LICENSE";
        }
        return "CORE_API";
    }
}
