package com.company.ftthgis.api.tenant;

import com.company.ftthgis.api.tenant.dto.TenantBrandingDto;
import com.company.ftthgis.api.tenant.dto.UpdateTenantBrandingRequest;
import com.company.ftthgis.api.tenant.dto.VerifyDnsResponse;
import com.company.ftthgis.config.tenant.OrganizationContext;
import com.company.ftthgis.domain.tenant.entity.Organization;
import com.company.ftthgis.domain.tenant.repository.OrganizationRepository;
import com.company.ftthgis.domain.user.repository.UserRepository;
import com.company.ftthgis.service.TenantBrandingService;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

import java.util.Optional;
import java.util.UUID;

@RestController
@RequiredArgsConstructor
@Slf4j
public class TenantBrandingController {

    private final TenantBrandingService tenantBrandingService;
    private final OrganizationRepository organizationRepository;
    private final UserRepository userRepository;

    @org.springframework.beans.factory.annotation.Autowired(required = false)
    private com.company.ftthgis.config.security.TenantSecurity tenantSecurity;

    /**
     * Mengambil konfigurasi branding dan domain kustom untuk organisasi saat ini.
     */
    @GetMapping("/api/v1/tenant/branding")
    @PreAuthorize("@tenantSecurity.hasEffectivePermission('feature.branding.whitelabel') or @tenantSecurity.hasEffectiveFeature('feature.branding.whitelabel') or hasAuthority('feature.branding.whitelabel') or hasAuthority('system.organizations.manage') or hasAuthority('organizations.view')")
    public ResponseEntity<TenantBrandingDto> getTenantBranding(
            @RequestParam(value = "slug", required = false) String slugParam
    ) {
        UUID orgId = resolveOrganizationId(slugParam);
        return ResponseEntity.ok(tenantBrandingService.getBranding(orgId));
    }

    /**
     * Memperbarui logo, nama aplikasi, warna tema, dan domain kustom.
     */
    @PutMapping("/api/v1/tenant/branding")
    @PreAuthorize("@tenantSecurity.hasEffectivePermission('feature.branding.whitelabel') or @tenantSecurity.hasEffectiveFeature('feature.branding.whitelabel') or hasAuthority('feature.branding.whitelabel') or hasAuthority('system.organizations.manage')")
    public ResponseEntity<TenantBrandingDto> updateTenantBranding(
            @RequestParam(value = "slug", required = false) String slugParam,
            @Valid @RequestBody UpdateTenantBrandingRequest request
    ) {
        UUID orgId = resolveOrganizationId(slugParam);
        String currentUser = resolveCurrentUserIdentifier();
        return ResponseEntity.ok(tenantBrandingService.updateBranding(orgId, request, currentUser));
    }

    /**
     * Memvalidasi CNAME DNS record domain kustom tenant.
     */
    @PostMapping("/api/v1/tenant/branding/verify-dns")
    @PreAuthorize("@tenantSecurity.hasEffectivePermission('feature.branding.whitelabel') or @tenantSecurity.hasEffectiveFeature('feature.branding.whitelabel') or hasAuthority('feature.branding.whitelabel') or hasAuthority('system.organizations.manage')")
    public ResponseEntity<VerifyDnsResponse> verifyCustomDomainDns(
            @RequestParam(value = "slug", required = false) String slugParam
    ) {
        UUID orgId = resolveOrganizationId(slugParam);
        return ResponseEntity.ok(tenantBrandingService.verifyDns(orgId));
    }

    /**
     * Endpoint publik untuk memuat identitas branding portal berdasarkan Host domain (misal gis.myisp.net).
     */
    @GetMapping("/api/v1/public/organizations/branding/resolve")
    @PreAuthorize("permitAll()")
    public ResponseEntity<TenantBrandingDto> resolveBrandingPublic(
            @RequestParam("domain") String domain
    ) {
        return tenantBrandingService.resolveBrandingByDomain(domain)
                .map(ResponseEntity::ok)
                .orElseGet(() -> ResponseEntity.notFound().build());
    }

    private UUID resolveOrganizationId(String slugParam) {
        // 1. Explicit slug parameter MUST be authorized (Platform Admin OR verified tenant owner — BUG-SEC-F4-04)
        if (slugParam != null && !slugParam.isBlank()) {
            String trimmedSlug = slugParam.trim();
            Authentication auth = SecurityContextHolder.getContext().getAuthentication();
            boolean isPlatformAdmin = isPlatformOrganizationAdmin(auth);
            boolean isOwner = tenantSecurity != null && tenantSecurity.isOwner(trimmedSlug);
            if (!isPlatformAdmin && !isOwner) {
                log.warn("🚫 Cross-tenant branding access blocked for slug='{}'", trimmedSlug);
                throw new org.springframework.security.access.AccessDeniedException(
                        "You do not have permission to access or modify branding for organization: " + trimmedSlug);
            }
            Optional<Organization> bySlug = organizationRepository.findBySlug(trimmedSlug);
            if (bySlug.isPresent()) {
                OrganizationContext.setOrganizationId(bySlug.get().getId());
                return bySlug.get().getId();
            }
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Organisasi tidak ditemukan: " + trimmedSlug);
        }

        // 2. ThreadLocal OrganizationContext
        UUID contextId = OrganizationContext.getOrganizationId();
        if (contextId != null && !"00000000-0000-0000-0000-000000000000".equals(contextId.toString())) {
            return contextId;
        }

        // 3. JWT Claims
        Authentication auth = SecurityContextHolder.getContext().getAuthentication();
        if (auth != null && auth.getPrincipal() instanceof Jwt jwt) {
            String orgClaim = jwt.getClaimAsString("organization_id");
            if (orgClaim == null) orgClaim = jwt.getClaimAsString("tenant_id");
            if (orgClaim != null && !orgClaim.isBlank() && !"00000000-0000-0000-0000-000000000000".equals(orgClaim)) {
                try {
                    UUID resolved = UUID.fromString(orgClaim);
                    OrganizationContext.setOrganizationId(resolved);
                    return resolved;
                } catch (IllegalArgumentException ignored) {}
            }

            String tenantSlugClaim = jwt.getClaimAsString("tenant_slug");
            if (tenantSlugClaim != null && !tenantSlugClaim.isBlank()) {
                var orgByClaimSlug = organizationRepository.findBySlug(tenantSlugClaim.trim().toLowerCase());
                if (orgByClaimSlug.isPresent()) {
                    UUID id = orgByClaimSlug.get().getId();
                    OrganizationContext.setOrganizationId(id);
                    return id;
                }
            }

            // Keycloak realm slug fallback (only for legacy non-shared realm)
            String issuer = jwt.getIssuer() != null ? jwt.getIssuer().toString() : "";
            if (issuer.contains("/realms/")) {
                String[] parts = issuer.split("/");
                String realmSlug = parts[parts.length - 1];
                if (!"ftth-realm".equals(realmSlug)
                        && !"master".equals(realmSlug)
                        && !com.company.ftthgis.config.tenant.KeycloakService.TENANT_SHARED_REALM.equalsIgnoreCase(realmSlug)) {
                    var orgOpt = organizationRepository.findBySlug(realmSlug)
                            .or(() -> organizationRepository.findFirstByRealmKey(realmSlug));
                    if (orgOpt.isPresent()) {
                        UUID id = orgOpt.get().getId();
                        OrganizationContext.setOrganizationId(id);
                        return id;
                    }
                }
            }

            // Email user lookup fallback
            String email = jwt.getClaimAsString("email");
            if (email != null && !email.isBlank()) {
                var userOpt = userRepository.findByEmail(email.trim().toLowerCase(java.util.Locale.ROOT));
                if (userOpt.isPresent() && userOpt.get().getOrganization() != null) {
                    UUID id = userOpt.get().getOrganization().getId();
                    OrganizationContext.setOrganizationId(id);
                    return id;
                }
            }

            // Subject user lookup
            String subject = jwt.getSubject();
            if (subject != null) {
                try {
                    UUID userOrgId = userRepository.findByIdWithOrganization(UUID.fromString(subject))
                            .map(u -> u.getOrganization() != null ? u.getOrganization().getId() : null)
                            .orElse(null);
                    if (userOrgId != null) {
                        OrganizationContext.setOrganizationId(userOrgId);
                        return userOrgId;
                    }
                } catch (IllegalArgumentException ignored) {}
            }
        }

        throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Organisasi tenant tidak ditemukan pada konteks otentikasi.");
    }

    private boolean isPlatformOrganizationAdmin(Authentication auth) {
        if (auth == null || !(auth.getPrincipal() instanceof Jwt jwt)) {
            return false;
        }
        String issuer = jwt.getIssuer() != null ? jwt.getIssuer().toString() : "";
        if (!issuer.endsWith("/realms/ftth-realm") && !issuer.endsWith("/realms/master")) {
            return false;
        }
        return auth.getAuthorities() != null && auth.getAuthorities().stream()
                .map(org.springframework.security.core.GrantedAuthority::getAuthority)
                .anyMatch(a -> "system.organizations.manage".equalsIgnoreCase(a)
                        || "system.organizations.view".equalsIgnoreCase(a)
                        || "ROLE_super_admin".equalsIgnoreCase(a));
    }

    private String resolveCurrentUserIdentifier() {
        Authentication auth = SecurityContextHolder.getContext().getAuthentication();
        if (auth != null && auth.getPrincipal() instanceof Jwt jwt) {
            String email = jwt.getClaimAsString("email");
            if (email != null && !email.isBlank()) return email;
            String user = jwt.getClaimAsString("preferred_username");
            if (user != null && !user.isBlank()) return user;
            String sub = jwt.getSubject();
            if (sub != null && !sub.isBlank()) return sub;
        }
        if (auth != null && auth.getName() != null && !auth.getName().isBlank()) {
            return auth.getName();
        }
        return "TENANT_ADMIN";
    }
}
