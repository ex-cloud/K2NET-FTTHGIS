package com.company.ftthgis.service.tenant;

import com.company.ftthgis.api.tenant.dto.TenantAuditEventDto;
import com.company.ftthgis.api.tenant.dto.TenantAuditQueryCriteria;
import com.company.ftthgis.api.tenant.dto.TenantAuditStatsDto;
import com.company.ftthgis.domain.tenant.entity.Organization;
import com.company.ftthgis.domain.tenant.entity.Project;
import com.company.ftthgis.domain.tenant.repository.OrganizationRepository;
import com.company.ftthgis.domain.tenant.repository.ProjectRepository;
import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.persistence.EntityNotFoundException;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageImpl;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Pageable;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.io.ByteArrayOutputStream;
import java.io.PrintWriter;
import java.nio.charset.StandardCharsets;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Timestamp;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.*;

/**
 * High-performance service for querying, aggregating, and exporting tenant audit logs
 * across Organization Scope (Layer 1) and Project Scope (Layer 2).
 */
@Service
@RequiredArgsConstructor
@Transactional(readOnly = true)
@Slf4j
public class TenantAuditService {

    private final JdbcTemplate jdbcTemplate;
    private final OrganizationRepository organizationRepository;
    private final ProjectRepository projectRepository;
    private final ObjectMapper objectMapper;

    /**
     * Canonical severity normalization (aligns legacy WARNING -> WARN, HIGH -> ERROR, EMERGENCY -> CRITICAL).
     */
    static final String NORMALIZED_SEVERITY_SQL =
            "CASE UPPER(COALESCE(metadata->>'severity', 'INFO')) " +
            "  WHEN 'CRITICAL' THEN 'CRITICAL' " +
            "  WHEN 'EMERGENCY' THEN 'CRITICAL' " +
            "  WHEN 'ERROR' THEN 'ERROR' " +
            "  WHEN 'HIGH' THEN 'ERROR' " +
            "  WHEN 'WARNING' THEN 'WARN' " +
            "  WHEN 'WARN' THEN 'WARN' " +
            "  ELSE 'INFO' " +
            "END";

    /**
     * Canonical Organization & Team category taxonomy (deterministic SQL CASE covering both legacy NULL and enriched rows).
     */
    static final String ORG_CATEGORY_SQL =
            "CASE " +
            "  WHEN UPPER(COALESCE(metadata->>'category', '')) IN ('IAM', 'SECURITY', 'IMPERSONATION', 'API_INTEGRATION', 'BILLING', 'PROJECT_GOVERNANCE') " +
            "    THEN UPPER(metadata->>'category') " +
            "  WHEN UPPER(COALESCE(action, '')) LIKE 'IMPERSONATION%' OR UPPER(COALESCE(resource_type, '')) LIKE '%IMPERSONATION%' THEN 'IMPERSONATION' " +
            "  WHEN UPPER(COALESCE(action, '')) LIKE 'USER_%' OR UPPER(COALESCE(action, '')) LIKE 'MEMBER_%' " +
            "    OR UPPER(COALESCE(action, '')) LIKE 'ROLE_%' OR UPPER(COALESCE(action, '')) LIKE 'PERMISSION_%' " +
            "    OR UPPER(COALESCE(action, '')) LIKE 'INVIT%' OR UPPER(COALESCE(action, '')) LIKE 'SCIM_%' THEN 'IAM' " +
            "  WHEN UPPER(COALESCE(action, '')) LIKE 'API_TOKEN_%' OR UPPER(COALESCE(action, '')) LIKE 'API_KEY_%' " +
            "    OR UPPER(COALESCE(action, '')) LIKE 'WEBHOOK_%' OR UPPER(COALESCE(action, '')) LIKE 'SECURITY_SIEM_%' " +
            "    OR UPPER(COALESCE(action, '')) LIKE 'SIEM_%' OR UPPER(COALESCE(action, '')) LIKE 'TR069_%' " +
            "    OR UPPER(COALESCE(action, '')) LIKE 'OGC_%' OR UPPER(COALESCE(action, '')) LIKE 'QGIS_%' THEN 'API_INTEGRATION' " +
            "  WHEN UPPER(COALESCE(action, '')) LIKE 'AUTH_%' OR UPPER(COALESCE(action, '')) LIKE 'MFA_%' " +
            "    OR UPPER(COALESCE(action, '')) LIKE 'PASSKEY_%' OR UPPER(COALESCE(action, '')) LIKE 'SSO_%' " +
            "    OR UPPER(COALESCE(action, '')) LIKE 'SECURITY_%' OR UPPER(COALESCE(action, '')) LIKE 'TENANT_SECURITY_%' " +
            "    OR UPPER(COALESCE(action, '')) LIKE 'SUDO_%' THEN 'SECURITY' " +
            "  WHEN UPPER(COALESCE(action, '')) LIKE 'BILLING_%' OR UPPER(COALESCE(action, '')) LIKE 'INVOICE_%' " +
            "    OR UPPER(COALESCE(action, '')) LIKE 'SUBSCRIBER_%' OR UPPER(COALESCE(action, '')) LIKE 'PLAN_%' " +
            "    OR UPPER(COALESCE(action, '')) LIKE 'PACKAGE_%' OR UPPER(COALESCE(action, '')) LIKE 'ISP_SERVICE_PLAN_%' THEN 'BILLING' " +
            "  WHEN UPPER(COALESCE(action, '')) LIKE 'PROJECT_%' OR UPPER(COALESCE(action, '')) LIKE 'CAD_%' " +
            "    OR UPPER(COALESCE(action, '')) LIKE 'POLE_%' OR UPPER(COALESCE(action, '')) LIKE 'ODP_%' " +
            "    OR UPPER(COALESCE(action, '')) LIKE 'ODC_%' OR UPPER(COALESCE(action, '')) LIKE 'CABLE_%' " +
            "    OR UPPER(COALESCE(action, '')) LIKE 'POP_%' OR UPPER(COALESCE(action, '')) LIKE 'OLT_%' " +
            "    OR UPPER(COALESCE(action, '')) LIKE 'HOMEPASS_%' " +
            "    OR UPPER(COALESCE(metadata->>'category', '')) IN ('NETWORK_ASSET', 'FIBER', 'INFRASTRUCTURE', 'COVERAGE_DEMAND') THEN 'PROJECT_GOVERNANCE' " +
            "  ELSE 'GENERAL' " +
            "END";

    /**
     * Canonical Project category taxonomy (100% aligned with Project Audit Trail sidebar facets).
     */
    static final String PROJECT_CATEGORY_SQL =
            "CASE " +
            "  WHEN UPPER(COALESCE(metadata->>'category', '')) IN ('GIS_NODE', 'GIS_CABLE', 'FIBER_SPLICING', 'CUSTOMER_HOMEPASS', 'FIELD_TASK', 'SPATIAL_IO', 'PROJECT_ACCESS') " +
            "    THEN UPPER(metadata->>'category') " +
            "  WHEN UPPER(COALESCE(action, '')) LIKE 'SPLICE_%' OR UPPER(COALESCE(action, '')) LIKE 'OTDR_%' THEN 'FIBER_SPLICING' " +
            "  WHEN UPPER(COALESCE(action, '')) LIKE 'CABLE_%' OR UPPER(COALESCE(metadata->>'category', '')) = 'FIBER' THEN 'GIS_CABLE' " +
            "  WHEN UPPER(COALESCE(action, '')) LIKE 'HOMEPASS_%' OR UPPER(COALESCE(action, '')) LIKE 'SUBSCRIBER_%' " +
            "    OR UPPER(COALESCE(action, '')) LIKE 'CUSTOMER_%' OR UPPER(COALESCE(metadata->>'category', '')) = 'COVERAGE_DEMAND' THEN 'CUSTOMER_HOMEPASS' " +
            "  WHEN UPPER(COALESCE(action, '')) LIKE 'TICKET_%' OR UPPER(COALESCE(action, '')) LIKE 'TASK_%' " +
            "    OR UPPER(COALESCE(action, '')) LIKE 'DISPATCH_%' OR UPPER(COALESCE(action, '')) LIKE 'WORK_ORDER_%' THEN 'FIELD_TASK' " +
            "  WHEN UPPER(COALESCE(action, '')) LIKE '%IMPORT%' OR UPPER(COALESCE(action, '')) LIKE '%EXPORT%' " +
            "    OR UPPER(COALESCE(action, '')) LIKE 'KML_%' OR UPPER(COALESCE(action, '')) LIKE 'GPKG_%' THEN 'SPATIAL_IO' " +
            "  WHEN UPPER(COALESCE(action, '')) LIKE 'PROJECT_MEMBER_%' OR UPPER(COALESCE(action, '')) LIKE 'PROJECT_ROLE_%' THEN 'PROJECT_ACCESS' " +
            "  ELSE 'GIS_NODE' " +
            "END";

    /**
     * Retrieves paginated audit logs for the entire organization.
     */
    public Page<TenantAuditEventDto> getOrganizationAuditEvents(String tenantSlug, TenantAuditQueryCriteria criteria) {
        Organization org = resolveOrganization(tenantSlug);
        return queryAuditEvents(org.getSlug(), criteria, false);
    }

    /**
     * Retrieves paginated audit logs scoped strictly to a specific project.
     */
    public Page<TenantAuditEventDto> getProjectAuditEvents(String tenantSlug, UUID projectId, TenantAuditQueryCriteria criteria) {
        Organization org = resolveOrganization(tenantSlug);
        Project project = validateProjectOwnership(org, projectId);

        criteria.setProjectId(project.getId().toString());
        return queryAuditEvents(org.getSlug(), criteria, true);
    }

    /**
     * Aggregates activity statistics (24h/7d) for an organization.
     */
    public TenantAuditStatsDto getOrganizationAuditStats(String tenantSlug) {
        return getOrganizationAuditStats(tenantSlug, null, null, null);
    }

    public TenantAuditStatsDto getOrganizationAuditStats(
            String tenantSlug, String scope, OffsetDateTime startDate, OffsetDateTime endDate) {
        Organization org = resolveOrganization(tenantSlug);
        return computeAuditStats(org.getSlug(), null, scope, startDate, endDate);
    }

    public TenantAuditStatsDto getProjectAuditStats(String tenantSlug, UUID projectId) {
        return getProjectAuditStats(tenantSlug, projectId, null, null);
    }

    public TenantAuditStatsDto getProjectAuditStats(
            String tenantSlug, UUID projectId, OffsetDateTime startDate, OffsetDateTime endDate) {
        Organization org = resolveOrganization(tenantSlug);
        Project project = validateProjectOwnership(org, projectId);
        return computeAuditStats(org.getSlug(), project.getId().toString(), "PROJECT", startDate, endDate);
    }

    /**
     * Exports organization audit events as RFC-4180 compliant CSV stream.
     */
    public byte[] exportOrganizationAuditCsv(String tenantSlug, TenantAuditQueryCriteria criteria) {
        Organization org = resolveOrganization(tenantSlug);
        criteria.setPage(0);
        criteria.setSize(5000); // Export ceiling to prevent OOM
        Page<TenantAuditEventDto> page = queryAuditEvents(org.getSlug(), criteria, false);
        return generateCsv(page.getContent(), "Organization: " + org.getName());
    }

    /**
     * Exports project audit events as RFC-4180 compliant CSV stream.
     */
    public byte[] exportProjectAuditCsv(String tenantSlug, UUID projectId, TenantAuditQueryCriteria criteria) {
        Organization org = resolveOrganization(tenantSlug);
        Project project = validateProjectOwnership(org, projectId);
        criteria.setProjectId(project.getId().toString());
        criteria.setPage(0);
        criteria.setSize(5000);
        Page<TenantAuditEventDto> page = queryAuditEvents(org.getSlug(), criteria, true);
        return generateCsv(page.getContent(), "Project: " + project.getName() + " (" + org.getName() + ")");
    }

    // ─────────────────────────────────────────────────────────────────────────────
    // Query Execution & Filtering
    // ─────────────────────────────────────────────────────────────────────────────

    private Page<TenantAuditEventDto> queryAuditEvents(String tenantSlug, TenantAuditQueryCriteria criteria, boolean projectScopedOnly) {
        String categoryExpr = projectScopedOnly ? PROJECT_CATEGORY_SQL : ORG_CATEGORY_SQL;
        StringBuilder whereClause = new StringBuilder("WHERE tenant_slug = ? ");
        List<Object> params = new ArrayList<>();
        params.add(tenantSlug);

        if (criteria.getProjectId() != null && !criteria.getProjectId().isBlank()) {
            whereClause.append("AND (metadata->>'projectId') = ? ");
            params.add(criteria.getProjectId().trim());
        }

        // Strict domain isolation: TEAM scope is hard-locked to IAM + SECURITY (Auth/MFA/Passkey) + IMPERSONATION
        boolean isTeamScope = !projectScopedOnly && "TEAM".equalsIgnoreCase(criteria.getScope());
        if (isTeamScope) {
            whereClause.append("AND (").append(ORG_CATEGORY_SQL).append(") IN ('IAM', 'SECURITY', 'IMPERSONATION') ");
        } else if (!projectScopedOnly && criteria.getScope() != null && !criteria.getScope().isBlank()
                && !"ORGANIZATION".equalsIgnoreCase(criteria.getScope())) {
            whereClause.append("AND (metadata->>'scope') = ? ");
            params.add(criteria.getScope().trim().toUpperCase(Locale.ROOT));
        }

        List<String> categories = parseCsvTokens(criteria.getCategory());
        if (!categories.isEmpty()) {
            whereClause.append("AND (").append(categoryExpr).append(") IN (")
                    .append(String.join(",", Collections.nCopies(categories.size(), "?"))).append(") ");
            params.addAll(categories);
        }

        List<String> severities = parseCsvTokens(criteria.getSeverity()).stream()
                .map(s -> "WARNING".equals(s) ? "WARN" : s)
                .distinct()
                .toList();
        if (!severities.isEmpty()) {
            whereClause.append("AND (").append(NORMALIZED_SEVERITY_SQL).append(") IN (")
                    .append(String.join(",", Collections.nCopies(severities.size(), "?"))).append(") ");
            params.addAll(severities);
        }

        if (criteria.getAction() != null && !criteria.getAction().isBlank()) {
            whereClause.append("AND action = ? ");
            params.add(criteria.getAction().trim());
        }

        if (criteria.getResourceType() != null && !criteria.getResourceType().isBlank()) {
            whereClause.append("AND resource_type = ? ");
            params.add(criteria.getResourceType().trim());
        }

        if (criteria.getActorId() != null && !criteria.getActorId().isBlank()) {
            String actorPattern = "%" + criteria.getActorId().trim().toLowerCase(Locale.ROOT) + "%";
            whereClause.append("AND (LOWER(actor_id) LIKE ? OR LOWER(COALESCE(metadata->>'actorEmail', '')) LIKE ? OR LOWER(COALESCE(actor_ip, '')) LIKE ?) ");
            params.add(actorPattern);
            params.add(actorPattern);
            params.add(actorPattern);
        }

        if (criteria.getStartDate() != null) {
            whereClause.append("AND occurred_at >= ? ");
            params.add(Timestamp.from(criteria.getStartDate().toInstant()));
        }

        if (criteria.getEndDate() != null) {
            whereClause.append("AND occurred_at <= ? ");
            params.add(Timestamp.from(criteria.getEndDate().toInstant()));
        }

        if (criteria.getSearch() != null && !criteria.getSearch().trim().isEmpty()) {
            String pattern = "%" + criteria.getSearch().trim().toLowerCase(Locale.ROOT) + "%";
            whereClause.append("AND (LOWER(action) LIKE ? OR LOWER(resource_type) LIKE ? OR LOWER(COALESCE(resource_id, '')) LIKE ? OR LOWER(actor_id) LIKE ? OR LOWER(COALESCE(actor_ip, '')) LIKE ? OR LOWER(COALESCE(metadata->>'actorEmail', '')) LIKE ? OR metadata::text ILIKE ?) ");
            params.add(pattern);
            params.add(pattern);
            params.add(pattern);
            params.add(pattern);
            params.add(pattern);
            params.add(pattern);
            params.add(pattern);
        }

        // 1. Total Count Query
        String countSql = "SELECT COUNT(*) FROM audit_events " + whereClause;
        Long totalElements = jdbcTemplate.queryForObject(countSql, Long.class, params.toArray());
        long total = totalElements != null ? totalElements : 0L;

        // 2. Paginated Data Query (capped size to prevent unbounded allocation — BUG-SEC-F5-09)
        int page = Math.max(0, criteria.getPage());
        int size = criteria.getSize() > 0 ? Math.min(criteria.getSize(), 500) : 50;
        int offset = page * size;
        String sortDir = "ASC".equalsIgnoreCase(criteria.getSortDirection()) ? "ASC" : "DESC";

        String dataSql = "SELECT id, tenant_slug, actor_id, actor_role, actor_ip, action, resource_type, resource_id, " +
                "       old_value::text as old_value_json, new_value::text as new_value_json, metadata::text as metadata_json, occurred_at, " +
                "       (" + categoryExpr + ") as resolved_category, (" + NORMALIZED_SEVERITY_SQL + ") as resolved_severity " +
                "FROM audit_events " +
                whereClause +
                "ORDER BY occurred_at " + sortDir + ", id " + sortDir + " " +
                "LIMIT ? OFFSET ?";

        List<Object> dataParams = new ArrayList<>(params);
        dataParams.add(size);
        dataParams.add(offset);

        List<TenantAuditEventDto> events = jdbcTemplate.query(dataSql, (rs, rowNum) -> mapRowToDto(rs), dataParams.toArray());

        Pageable pageable = PageRequest.of(page, size);
        return new PageImpl<>(events, pageable, total);
    }

    // ─────────────────────────────────────────────────────────────────────────────
    // Statistics Aggregation
    // ─────────────────────────────────────────────────────────────────────────────

    private TenantAuditStatsDto computeAuditStats(
            String tenantSlug, String projectId, String scope, OffsetDateTime startDate, OffsetDateTime endDate) {
        boolean projectScoped = projectId != null && !projectId.isBlank();
        boolean teamScoped = !projectScoped && "TEAM".equalsIgnoreCase(scope);
        String categoryExpr = projectScoped ? PROJECT_CATEGORY_SQL : ORG_CATEGORY_SQL;

        StringBuilder filterBuilder = new StringBuilder("WHERE tenant_slug = ? ");
        List<Object> baseParams = new ArrayList<>();
        baseParams.add(tenantSlug);

        if (projectScoped) {
            filterBuilder.append("AND (metadata->>'projectId') = ? ");
            baseParams.add(projectId);
        }
        if (teamScoped) {
            filterBuilder.append("AND (").append(ORG_CATEGORY_SQL).append(") IN ('IAM', 'SECURITY', 'IMPERSONATION') ");
        }

        String baseFilter = filterBuilder.toString();

        // Active time-window clause for facet breakdowns (defaults to last 24h when startDate is omitted)
        StringBuilder windowFilter = new StringBuilder(baseFilter);
        List<Object> windowParams = new ArrayList<>(baseParams);
        if (startDate != null) {
            windowFilter.append("AND occurred_at >= ? ");
            windowParams.add(Timestamp.from(startDate.toInstant()));
        } else {
            windowFilter.append("AND occurred_at >= NOW() - INTERVAL '24 hours' ");
        }
        if (endDate != null) {
            windowFilter.append("AND occurred_at <= ? ");
            windowParams.add(Timestamp.from(endDate.toInstant()));
        }
        String activeWindowSql = windowFilter.toString();

        // 1. Total Events 24h
        String total24hSql = "SELECT COUNT(*) FROM audit_events " + baseFilter + " AND occurred_at >= NOW() - INTERVAL '24 hours'";
        Long total24h = jdbcTemplate.queryForObject(total24hSql, Long.class, baseParams.toArray());

        // 2. Total Events 7d
        String total7dSql = "SELECT COUNT(*) FROM audit_events " + baseFilter + " AND occurred_at >= NOW() - INTERVAL '7 days'";
        Long total7d = jdbcTemplate.queryForObject(total7dSql, Long.class, baseParams.toArray());

        // 3. Warn/Errors (24h, normalized)
        String warnErrorsSql = "SELECT COUNT(*) FROM audit_events " + baseFilter +
                " AND occurred_at >= NOW() - INTERVAL '24 hours' AND (" + NORMALIZED_SEVERITY_SQL + ") IN ('WARN', 'ERROR', 'CRITICAL')";
        Long totalWarnErrors = jdbcTemplate.queryForObject(warnErrorsSql, Long.class, baseParams.toArray());

        // 4. Breakdown by Canonical Category (follows active time window)
        String categorySql = "SELECT (" + categoryExpr + ") as cat, COUNT(*) as cnt " +
                "FROM audit_events " + activeWindowSql +
                "GROUP BY cat ORDER BY cnt DESC";
        Map<String, Long> categoryMap = new LinkedHashMap<>();
        jdbcTemplate.query(categorySql, rs -> {
            categoryMap.put(rs.getString("cat"), rs.getLong("cnt"));
        }, windowParams.toArray());

        // 5. Breakdown by Action (follows active time window)
        String actionSql = "SELECT action, COUNT(*) as cnt " +
                "FROM audit_events " + activeWindowSql +
                "GROUP BY action ORDER BY cnt DESC LIMIT 10";
        Map<String, Long> actionMap = new LinkedHashMap<>();
        jdbcTemplate.query(actionSql, rs -> {
            actionMap.put(rs.getString("action"), rs.getLong("cnt"));
        }, windowParams.toArray());

        // 6. Breakdown by Normalized Severity (follows active time window)
        String severitySql = "SELECT (" + NORMALIZED_SEVERITY_SQL + ") as sev, COUNT(*) as cnt " +
                "FROM audit_events " + activeWindowSql +
                "GROUP BY sev";
        Map<String, Long> severityMap = new LinkedHashMap<>();
        jdbcTemplate.query(severitySql, rs -> {
            severityMap.put(rs.getString("sev"), rs.getLong("cnt"));
        }, windowParams.toArray());

        // 7. Top 5 Active Actors (follows active time window)
        String topActorsSql = "SELECT actor_id, COALESCE(metadata->>'actorEmail', actor_id) as email, COUNT(*) as cnt " +
                "FROM audit_events " + activeWindowSql +
                "GROUP BY actor_id, email ORDER BY cnt DESC LIMIT 5";
        List<TenantAuditStatsDto.ActorActivityDto> topActors = jdbcTemplate.query(
                topActorsSql,
                (rs, rowNum) -> TenantAuditStatsDto.ActorActivityDto.builder()
                        .actorId(rs.getString("actor_id"))
                        .actorEmail(rs.getString("email"))
                        .eventCount(rs.getLong("cnt"))
                        .build(),
                windowParams.toArray()
        );

        // 8. Daily Trend (7 Days)
        String trendSql = "SELECT TO_CHAR(occurred_at, 'YYYY-MM-DD') as day, COUNT(*) as cnt " +
                "FROM audit_events " + baseFilter + " AND occurred_at >= NOW() - INTERVAL '7 days' " +
                "GROUP BY day ORDER BY day ASC";
        List<TenantAuditStatsDto.DailyActivityTrendDto> dailyTrend = jdbcTemplate.query(
                trendSql,
                (rs, rowNum) -> TenantAuditStatsDto.DailyActivityTrendDto.builder()
                        .date(rs.getString("day"))
                        .count(rs.getLong("cnt"))
                        .build(),
                baseParams.toArray()
        );

        return TenantAuditStatsDto.builder()
                .totalEvents24h(total24h != null ? total24h : 0L)
                .totalEvents7d(total7d != null ? total7d : 0L)
                .totalWarnErrors24h(totalWarnErrors != null ? totalWarnErrors : 0L)
                .eventsByCategory(categoryMap)
                .eventsByAction(actionMap)
                .eventsBySeverity(severityMap)
                .topActors(topActors)
                .dailyTrend(dailyTrend)
                .build();
    }

    // ─────────────────────────────────────────────────────────────────────────────
    // CSV Export Generator
    // ─────────────────────────────────────────────────────────────────────────────

    private byte[] generateCsv(List<TenantAuditEventDto> events, String scopeTitle) {
        ByteArrayOutputStream baos = new ByteArrayOutputStream();
        try (PrintWriter writer = new PrintWriter(baos, true, StandardCharsets.UTF_8)) {
            // Write UTF-8 BOM for Excel compatibility
            baos.write(new byte[]{(byte) 0xEF, (byte) 0xBB, (byte) 0xBF});

            // Header line
            writer.println("Occurred At,Event ID,Actor ID,Actor Email,Role,IP Address,Action,Resource Type,Resource ID,Scope,Category,Severity,Project ID,Project Name,Metadata Summary");

            for (TenantAuditEventDto ev : events) {
                writer.println(String.format(
                        "\"%s\",\"%s\",\"%s\",\"%s\",\"%s\",\"%s\",\"%s\",\"%s\",\"%s\",\"%s\",\"%s\",\"%s\",\"%s\",\"%s\",\"%s\"",
                        ev.getOccurredAt() != null ? ev.getOccurredAt().toString() : "",
                        escapeCsv(ev.getId()),
                        escapeCsv(ev.getActorId()),
                        escapeCsv(ev.getActorEmail()),
                        escapeCsv(ev.getActorRole()),
                        escapeCsv(ev.getActorIp()),
                        escapeCsv(ev.getAction()),
                        escapeCsv(ev.getResourceType()),
                        escapeCsv(ev.getResourceId()),
                        escapeCsv(ev.getScope()),
                        escapeCsv(ev.getCategory()),
                        escapeCsv(ev.getSeverity()),
                        escapeCsv(ev.getProjectId()),
                        escapeCsv(ev.getProjectName()),
                        escapeCsv(ev.getMetadata() != null ? ev.getMetadata().toString() : "")
                ));
            }
            writer.flush();
        } catch (Exception e) {
            log.error("Failed to generate audit CSV export for {}: {}", scopeTitle, e.getMessage(), e);
            throw new RuntimeException("Failed to generate audit CSV export", e);
        }
        return baos.toByteArray();
    }

    private String escapeCsv(String input) {
        if (input == null) return "";
        return input.replace("\"", "\"\"").replace("\n", " ").replace("\r", "");
    }

    // ─────────────────────────────────────────────────────────────────────────────
    // Helpers & Row Mapper
    // ─────────────────────────────────────────────────────────────────────────────

    private TenantAuditEventDto mapRowToDto(ResultSet rs) throws SQLException {
        String metadataJson = rs.getString("metadata_json");
        Map<String, Object> metadata = parseJsonMap(metadataJson);

        String oldValueJson = rs.getString("old_value_json");
        Map<String, Object> oldValue = parseJsonMap(oldValueJson);

        String newValueJson = rs.getString("new_value_json");
        Map<String, Object> newValue = parseJsonMap(newValueJson);

        Timestamp occurredAtTs = rs.getTimestamp("occurred_at");
        OffsetDateTime occurredAt = occurredAtTs != null ? occurredAtTs.toInstant().atOffset(ZoneOffset.UTC) : null;

        String actorEmail = null;
        String scope = "ORGANIZATION";
        String category = rs.getString("resolved_category");
        String severity = rs.getString("resolved_severity");
        String projectId = null;
        String projectName = null;

        if (metadata != null) {
            if (metadata.get("actorEmail") != null) {
                actorEmail = String.valueOf(metadata.get("actorEmail"));
            }
            if (metadata.get("scope") != null) {
                scope = String.valueOf(metadata.get("scope"));
            }
            if ((category == null || category.isBlank()) && metadata.get("category") != null) {
                category = String.valueOf(metadata.get("category"));
            }
            if ((severity == null || severity.isBlank()) && metadata.get("severity") != null) {
                severity = String.valueOf(metadata.get("severity"));
            }
            if (metadata.get("projectId") != null) {
                projectId = String.valueOf(metadata.get("projectId"));
            }
            if (metadata.get("projectName") != null) {
                projectName = String.valueOf(metadata.get("projectName"));
            }
        }
        if (category == null || category.isBlank()) {
            category = "GENERAL";
        }
        if (severity == null || severity.isBlank()) {
            severity = "INFO";
        }

        return TenantAuditEventDto.builder()
                .id(rs.getString("id"))
                .tenantSlug(rs.getString("tenant_slug"))
                .actorId(rs.getString("actor_id"))
                .actorEmail(actorEmail != null ? actorEmail : rs.getString("actor_id"))
                .actorRole(rs.getString("actor_role") != null ? rs.getString("actor_role") : "USER")
                .actorIp(rs.getString("actor_ip") != null ? rs.getString("actor_ip") : "127.0.0.1")
                .action(rs.getString("action"))
                .resourceType(rs.getString("resource_type"))
                .resourceId(rs.getString("resource_id"))
                .scope(scope)
                .category(category)
                .severity(severity)
                .projectId(projectId)
                .projectName(projectName)
                .oldValue(oldValue)
                .newValue(newValue)
                .metadata(metadata)
                .occurredAt(occurredAt)
                .build();
    }

    private List<String> parseCsvTokens(String raw) {
        if (raw == null || raw.isBlank() || "ALL".equalsIgnoreCase(raw.trim())) {
            return Collections.emptyList();
        }
        return Arrays.stream(raw.split(","))
                .map(s -> s.trim().toUpperCase(Locale.ROOT))
                .filter(s -> !s.isEmpty() && !"ALL".equals(s))
                .distinct()
                .toList();
    }

    private Map<String, Object> parseJsonMap(String json) {
        if (json == null || json.isBlank() || json.equals("{}")) {
            return Collections.emptyMap();
        }
        try {
            return objectMapper.readValue(json, new TypeReference<Map<String, Object>>() {});
        } catch (Exception e) {
            return Collections.emptyMap();
        }
    }

    private Organization resolveOrganization(String tenantSlug) {
        return organizationRepository.findBySlug(tenantSlug)
                .orElseThrow(() -> new EntityNotFoundException("Organization tidak ditemukan: " + tenantSlug));
    }

    private Project validateProjectOwnership(Organization org, UUID projectId) {
        Project project = projectRepository.findById(projectId)
                .orElseThrow(() -> new EntityNotFoundException("Project tidak ditemukan: " + projectId));

        if (project.getOrganization() == null || !project.getOrganization().getId().equals(org.getId())) {
            throw new AccessDeniedException("Project tidak berada dalam organisasi tenant " + org.getSlug());
        }
        return project;
    }
}
