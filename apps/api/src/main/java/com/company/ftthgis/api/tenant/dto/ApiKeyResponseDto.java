package com.company.ftthgis.api.tenant.dto;

import com.fasterxml.jackson.annotation.JsonInclude;
import com.fasterxml.jackson.annotation.JsonProperty;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.time.LocalDateTime;
import java.util.List;
import java.util.UUID;

@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
@JsonInclude(JsonInclude.Include.NON_NULL)
public class ApiKeyResponseDto {
    private UUID id;
    private String name;
    private String tokenType;
    private UUID ownerUserId;
    private String ownerEmail;
    private String organizationSlug;
    private String keyPrefix;
    private String tokenLast4;
    private String maskedKey;
    private String plainTextKey; // Only returned once upon creation or rotation
    private List<String> scopes;
    private String allowedCidrs;

    @JsonProperty("isActive")
    private boolean isActive;

    private LocalDateTime lastUsedAt;
    private String lastUsedIp;
    private LocalDateTime expiresAt;
    private LocalDateTime revokedAt;
    private String revokedBy;
    private String revokeReason;
    private LocalDateTime createdAt;
    private boolean expiringSoon;
    private Long daysUntilExpiry;
}
