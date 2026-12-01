package com.company.ftthgis.api.system;

import com.company.ftthgis.api.security.dto.SystemApiTokenOverviewDto;
import com.company.ftthgis.api.tenant.dto.ApiKeyResponseDto;
import com.company.ftthgis.config.security.RequireSudoMode;
import com.company.ftthgis.service.tenantapi.TenantApiKeyService;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.*;

import java.util.List;
import java.util.Map;
import java.util.UUID;

/**
 * Control Plane governance for tenant Service Account API Keys & Personal Access Tokens (ADR-0033).
 * Provides read-only platform visibility and Sudo-protected Emergency Revoke (kill-switch).
 * Token creation/rotation remains strictly self-service in the Tenant Plane.
 */
@RestController
@RequestMapping("/api/v1/system/security/api-tokens")
@RequiredArgsConstructor
public class SystemApiTokenOverviewController {

    private final TenantApiKeyService apiKeyService;

    public record EmergencyRevokeRequest(String reason) {}

    @GetMapping("/overview")
    @PreAuthorize("hasAuthority('system.security.manage') or hasAuthority('system.security.policy.view') or hasAuthority('system.audit.view')")
    public ResponseEntity<List<SystemApiTokenOverviewDto>> getOverview() {
        return ResponseEntity.ok(apiKeyService.getSystemApiTokenOverview());
    }

    @GetMapping("/organizations/{idOrSlug}")
    @PreAuthorize("hasAuthority('system.security.manage') or hasAuthority('system.security.policy.view') or hasAuthority('system.organizations.view') or hasAuthority('system.audit.view')")
    public ResponseEntity<List<ApiKeyResponseDto>> listOrganizationTokens(@PathVariable String idOrSlug) {
        return ResponseEntity.ok(apiKeyService.listOrganizationTokensForSystem(idOrSlug));
    }

    @PostMapping("/organizations/{idOrSlug}/{tokenId}/emergency-revoke")
    @PreAuthorize("hasAuthority('system.security.manage') or hasAuthority('system.organizations.webhooks.manage')")
    @RequireSudoMode(action = "system.api_tokens.emergency_revoke")
    public ResponseEntity<?> emergencyRevokeOrganizationToken(
            @PathVariable String idOrSlug,
            @PathVariable UUID tokenId,
            @RequestBody(required = false) EmergencyRevokeRequest request,
            @AuthenticationPrincipal Jwt jwt) {
        String actor = (jwt != null && jwt.getClaimAsString("email") != null && !jwt.getClaimAsString("email").isBlank())
                ? jwt.getClaimAsString("email")
                : (jwt != null ? jwt.getSubject() : "platform-security");
        String reason = request != null ? request.reason() : null;
        try {
            ApiKeyResponseDto updated = apiKeyService.emergencyRevokeTokenForSystem(idOrSlug, tokenId, reason, actor);
            return ResponseEntity.ok(Map.of(
                    "success", true,
                    "message", "Token telah dicabut secara darurat oleh Platform Security.",
                    "token", updated
            ));
        } catch (IllegalStateException e) {
            return ResponseEntity.status(HttpStatus.CONFLICT).body(Map.of(
                    "success", false,
                    "message", e.getMessage()
            ));
        } catch (IllegalArgumentException e) {
            return ResponseEntity.badRequest().body(Map.of(
                    "success", false,
                    "message", e.getMessage()
            ));
        }
    }
}
