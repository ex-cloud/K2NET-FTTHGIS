package com.company.ftthgis.api.security.dto;

import lombok.Builder;

import java.time.LocalDateTime;
import java.util.UUID;

/**
 * Control Plane read-only summary of API Keys & Personal Access Tokens per tenant organization (ADR-0033).
 */
@Builder
public record SystemApiTokenOverviewDto(
        UUID organizationId,
        String organizationName,
        String organizationSlug,
        long activeServiceAccountKeys,
        long activePersonalTokens,
        long expiringWithin14Days,
        long revokedCount,
        LocalDateTime lastUsedAt
) {}
