package com.company.ftthgis.api.tenant.dto;

import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.time.OffsetDateTime;
import java.util.Map;

/**
 * Data Transfer Object for Tenant-scoped Audit Events (Organization, Team & Project Scope).
 */
@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class TenantAuditEventDto {
    private String id;
    private String tenantSlug;
    private String actorId;
    private String actorEmail;
    private String actorRole;
    private String actorIp;
    private String action;
    private String resourceType;
    private String resourceId;
    private String scope;        // "ORGANIZATION", "TEAM", "PROJECT", "SYSTEM"
    private String category;     // Canonical Org or Project taxonomy category
    private String severity;     // "INFO", "WARN", "ERROR", "CRITICAL"
    private String projectId;
    private String projectName;
    private Map<String, Object> oldValue;
    private Map<String, Object> newValue;
    private Map<String, Object> metadata;
    private OffsetDateTime occurredAt;
}
