package com.company.ftthgis.api.tenant;

import com.company.ftthgis.api.tenant.dto.CreateApiKeyRequest;
import com.company.ftthgis.config.security.ApiTokenScopeCatalog;
import com.company.ftthgis.config.security.RequireSudoMode;
import com.company.ftthgis.config.tenant.LicenseCheck;
import com.company.ftthgis.service.tenantapi.TenantApiKeyService;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.*;

import java.util.List;
import java.util.Map;
import java.util.UUID;

@RestController
@RequestMapping("/api/v1/organizations/{idOrSlug}/developer/api-keys")
@LicenseCheck(feature = "api")
@RequiredArgsConstructor
@Slf4j
public class TenantApiKeyController {

    private final TenantApiKeyService apiKeyService;

    @GetMapping
    @PreAuthorize("!hasAuthority('ROLE_API_CLIENT') and !hasAuthority('ROLE_PAT_CLIENT') and !hasAuthority('ROLE_SCOPED_CLIENT') and (hasAuthority('system.organizations.webhooks.manage') or (@tenantSecurity.isOwner(#idOrSlug) and (hasAuthority('feature.integration.open_api') or hasAuthority('organizations.webhooks.manage') or hasAuthority('organizations.view'))))")
    public ResponseEntity<?> listApiKeys(@PathVariable String idOrSlug) {
        return ResponseEntity.ok(apiKeyService.listApiKeys(idOrSlug));
    }

    @GetMapping("/scopes")
    @PreAuthorize("!hasAuthority('ROLE_API_CLIENT') and !hasAuthority('ROLE_PAT_CLIENT') and !hasAuthority('ROLE_SCOPED_CLIENT') and (hasAuthority('system.organizations.webhooks.manage') or (@tenantSecurity.isOwner(#idOrSlug) and (hasAuthority('feature.integration.open_api') or hasAuthority('organizations.webhooks.manage') or hasAuthority('organizations.view'))))")
    public ResponseEntity<List<ApiTokenScopeCatalog.ScopeDefinition>> listScopes(@PathVariable String idOrSlug) {
        return ResponseEntity.ok(ApiTokenScopeCatalog.getCatalogMetadata());
    }

    @PostMapping
    @PreAuthorize("!hasAuthority('ROLE_API_CLIENT') and !hasAuthority('ROLE_PAT_CLIENT') and !hasAuthority('ROLE_SCOPED_CLIENT') and (hasAuthority('system.organizations.webhooks.manage') or (@tenantSecurity.isOwner(#idOrSlug) and (hasAuthority('feature.integration.open_api') or hasAuthority('organizations.webhooks.manage'))))")
    @RequireSudoMode(action = "tenant.api_key.create")
    public ResponseEntity<?> createApiKey(
            @PathVariable String idOrSlug,
            @Valid @RequestBody CreateApiKeyRequest request,
            @AuthenticationPrincipal Jwt jwt) {
        try {
            return ResponseEntity.status(HttpStatus.CREATED)
                    .body(apiKeyService.createApiKey(idOrSlug, request, resolveActor(jwt)));
        } catch (IllegalArgumentException e) {
            return ResponseEntity.badRequest().body(Map.of("success", false, "message", e.getMessage()));
        }
    }

    @PostMapping("/{keyId}/rotate")
    @PreAuthorize("!hasAuthority('ROLE_API_CLIENT') and !hasAuthority('ROLE_PAT_CLIENT') and !hasAuthority('ROLE_SCOPED_CLIENT') and (hasAuthority('system.organizations.webhooks.manage') or (@tenantSecurity.isOwner(#idOrSlug) and (hasAuthority('feature.integration.open_api') or hasAuthority('organizations.webhooks.manage'))))")
    @RequireSudoMode(action = "tenant.api_key.rotate")
    public ResponseEntity<?> rotateApiKey(
            @PathVariable String idOrSlug,
            @PathVariable UUID keyId,
            @AuthenticationPrincipal Jwt jwt) {
        try {
            return ResponseEntity.ok(apiKeyService.rotateApiKey(idOrSlug, keyId, resolveActor(jwt)));
        } catch (IllegalArgumentException e) {
            return ResponseEntity.badRequest().body(Map.of("success", false, "message", e.getMessage()));
        }
    }

    @PostMapping("/{keyId}/revoke")
    @PreAuthorize("!hasAuthority('ROLE_API_CLIENT') and !hasAuthority('ROLE_PAT_CLIENT') and !hasAuthority('ROLE_SCOPED_CLIENT') and (hasAuthority('system.organizations.webhooks.manage') or (@tenantSecurity.isOwner(#idOrSlug) and (hasAuthority('feature.integration.open_api') or hasAuthority('organizations.webhooks.manage'))))")
    @RequireSudoMode(action = "tenant.api_key.revoke")
    public ResponseEntity<?> revokeApiKey(
            @PathVariable String idOrSlug,
            @PathVariable UUID keyId,
            @AuthenticationPrincipal Jwt jwt) {
        try {
            apiKeyService.revokeApiKey(idOrSlug, keyId, resolveActor(jwt));
            return ResponseEntity.noContent().build();
        } catch (IllegalArgumentException e) {
            return ResponseEntity.badRequest().body(Map.of("success", false, "message", e.getMessage()));
        }
    }

    @DeleteMapping("/{keyId}")
    @PreAuthorize("!hasAuthority('ROLE_API_CLIENT') and !hasAuthority('ROLE_PAT_CLIENT') and !hasAuthority('ROLE_SCOPED_CLIENT') and (hasAuthority('system.organizations.webhooks.manage') or (@tenantSecurity.isOwner(#idOrSlug) and (hasAuthority('feature.integration.open_api') or hasAuthority('organizations.webhooks.manage'))))")
    @RequireSudoMode(action = "tenant.api_key.delete")
    public ResponseEntity<?> deleteApiKey(
            @PathVariable String idOrSlug,
            @PathVariable UUID keyId,
            @AuthenticationPrincipal Jwt jwt) {
        try {
            apiKeyService.deleteApiKey(idOrSlug, keyId, resolveActor(jwt));
            return ResponseEntity.noContent().build();
        } catch (IllegalArgumentException e) {
            return ResponseEntity.badRequest().body(Map.of("success", false, "message", e.getMessage()));
        }
    }

    private String resolveActor(Jwt jwt) {
        if (jwt == null) {
            return "admin";
        }
        String email = jwt.getClaimAsString("email");
        return (email != null && !email.isBlank()) ? email : jwt.getSubject();
    }
}
