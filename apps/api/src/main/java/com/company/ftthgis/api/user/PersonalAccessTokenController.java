package com.company.ftthgis.api.user;

import com.company.ftthgis.api.tenant.dto.ApiKeyResponseDto;
import com.company.ftthgis.api.tenant.dto.CreateApiKeyRequest;
import com.company.ftthgis.config.security.ApiTokenScopeCatalog;
import com.company.ftthgis.config.security.RequireSudoMode;
import com.company.ftthgis.config.tenant.OrganizationContext;
import com.company.ftthgis.domain.user.entity.User;
import com.company.ftthgis.domain.user.repository.UserRepository;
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

/**
 * Caller Self-Service Personal Access Token (PAT) Controller (/api/v1/me/tokens).
 * Strictly scoped to authenticated human JWT callers (machine tokens are blocked).
 */
@RestController
@RequestMapping("/api/v1/me/tokens")
@RequiredArgsConstructor
@Slf4j
public class PersonalAccessTokenController {

    private final TenantApiKeyService apiKeyService;
    private final UserRepository userRepository;

    @GetMapping
    @PreAuthorize("isAuthenticated() and !hasAuthority('ROLE_API_CLIENT') and !hasAuthority('ROLE_PAT_CLIENT') and !hasAuthority('ROLE_SCOPED_CLIENT')")
    public ResponseEntity<List<ApiKeyResponseDto>> listMyTokens(@AuthenticationPrincipal Jwt jwt) {
        if (jwt == null) {
            return ResponseEntity.status(HttpStatus.FORBIDDEN).build();
        }
        return ResponseEntity.ok(apiKeyService.listPersonalTokens(UUID.fromString(jwt.getSubject())));
    }

    @GetMapping("/scopes")
    @PreAuthorize("isAuthenticated() and !hasAuthority('ROLE_API_CLIENT') and !hasAuthority('ROLE_PAT_CLIENT') and !hasAuthority('ROLE_SCOPED_CLIENT')")
    public ResponseEntity<List<ApiTokenScopeCatalog.ScopeDefinition>> listAvailableScopes(@AuthenticationPrincipal Jwt jwt) {
        if (jwt == null) {
            return ResponseEntity.status(HttpStatus.FORBIDDEN).build();
        }
        UUID userId = UUID.fromString(jwt.getSubject());
        UUID orgId = resolveCallerOrgId(jwt, userId);
        return ResponseEntity.ok(apiKeyService.listAvailablePatScopes(userId, orgId));
    }

    @PostMapping
    @PreAuthorize("isAuthenticated() and !hasAuthority('ROLE_API_CLIENT') and !hasAuthority('ROLE_PAT_CLIENT') and !hasAuthority('ROLE_SCOPED_CLIENT')")
    @RequireSudoMode(action = "user.pat.create")
    public ResponseEntity<?> createMyToken(
            @AuthenticationPrincipal Jwt jwt,
            @Valid @RequestBody CreateApiKeyRequest request) {
        if (jwt == null) {
            return ResponseEntity.status(HttpStatus.FORBIDDEN).build();
        }
        try {
            UUID userId = UUID.fromString(jwt.getSubject());
            UUID orgId = resolveCallerOrgId(jwt, userId);
            String actor = jwt.getClaimAsString("email") != null ? jwt.getClaimAsString("email") : jwt.getSubject();
            return ResponseEntity.status(HttpStatus.CREATED)
                    .body(apiKeyService.createPersonalToken(userId, orgId, request, actor));
        } catch (IllegalArgumentException e) {
            return ResponseEntity.badRequest().body(Map.of("success", false, "message", e.getMessage()));
        }
    }

    @PostMapping("/{tokenId}/rotate")
    @PreAuthorize("isAuthenticated() and !hasAuthority('ROLE_API_CLIENT') and !hasAuthority('ROLE_PAT_CLIENT') and !hasAuthority('ROLE_SCOPED_CLIENT')")
    @RequireSudoMode(action = "user.pat.rotate")
    public ResponseEntity<?> rotateMyToken(
            @AuthenticationPrincipal Jwt jwt,
            @PathVariable UUID tokenId) {
        if (jwt == null) {
            return ResponseEntity.status(HttpStatus.FORBIDDEN).build();
        }
        try {
            UUID userId = UUID.fromString(jwt.getSubject());
            String actor = jwt.getClaimAsString("email") != null ? jwt.getClaimAsString("email") : jwt.getSubject();
            return ResponseEntity.ok(apiKeyService.rotatePersonalToken(userId, tokenId, actor));
        } catch (IllegalArgumentException e) {
            return ResponseEntity.badRequest().body(Map.of("success", false, "message", e.getMessage()));
        }
    }

    @PostMapping("/{tokenId}/revoke")
    @PreAuthorize("isAuthenticated() and !hasAuthority('ROLE_API_CLIENT') and !hasAuthority('ROLE_PAT_CLIENT') and !hasAuthority('ROLE_SCOPED_CLIENT')")
    @RequireSudoMode(action = "user.pat.revoke")
    public ResponseEntity<?> revokeMyToken(
            @AuthenticationPrincipal Jwt jwt,
            @PathVariable UUID tokenId) {
        if (jwt == null) {
            return ResponseEntity.status(HttpStatus.FORBIDDEN).build();
        }
        try {
            UUID userId = UUID.fromString(jwt.getSubject());
            String actor = jwt.getClaimAsString("email") != null ? jwt.getClaimAsString("email") : jwt.getSubject();
            apiKeyService.revokePersonalToken(userId, tokenId, actor);
            return ResponseEntity.noContent().build();
        } catch (IllegalArgumentException e) {
            return ResponseEntity.badRequest().body(Map.of("success", false, "message", e.getMessage()));
        }
    }

    private UUID resolveCallerOrgId(Jwt jwt, UUID userId) {
        UUID ctxOrgId = OrganizationContext.getOrganizationId();
        if (ctxOrgId != null) {
            return ctxOrgId;
        }
        String claim = jwt.getClaimAsString("organization_id");
        if (claim == null || claim.isBlank()) {
            claim = jwt.getClaimAsString("tenant_id");
        }
        if (claim != null && !claim.isBlank() && !"00000000-0000-0000-0000-000000000000".equals(claim.trim())) {
            try {
                return UUID.fromString(claim.trim());
            } catch (IllegalArgumentException ignored) {}
        }
        User user = userRepository.findByIdWithOrganization(userId).orElse(null);
        if (user != null) {
            if (user.getLastActiveOrganization() != null) {
                return user.getLastActiveOrganization().getId();
            }
            if (user.getOrganization() != null) {
                return user.getOrganization().getId();
            }
        }
        return null;
    }
}
