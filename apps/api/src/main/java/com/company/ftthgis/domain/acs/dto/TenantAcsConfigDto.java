package com.company.ftthgis.domain.acs.dto;

import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.time.LocalDateTime;
import java.util.UUID;

@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class TenantAcsConfigDto {
    private UUID id;
    private boolean hasTr069Entitlement;
    private String acsProvider;
    private String nbiBaseUrl;
    private String cwmpAcsUrl;
    /** Write-only on save; never returned in responses. */
    private String apiKey;
    private boolean hasApiKey;
    private String connReqUsername;
    /** Write-only on save; never returned in responses. */
    private String connReqPassword;
    private boolean hasConnReqPassword;
    private Boolean enabled;
    private LocalDateTime lastTestedAt;
    private String lastTestStatus;
    private String lastTestMessage;
    private LocalDateTime updatedAt;
}
