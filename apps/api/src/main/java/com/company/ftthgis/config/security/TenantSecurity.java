package com.company.ftthgis.config.security;

import com.company.ftthgis.domain.user.repository.UserRepository;
import com.company.ftthgis.domain.tenant.entity.Organization;
import com.company.ftthgis.domain.tenant.repository.ProjectMemberRepository;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.stereotype.Component;

import java.util.List;
import java.util.UUID;

@Component("tenantSecurity")
@RequiredArgsConstructor
@Slf4j
public class TenantSecurity {

    private final UserRepository userRepository;
    private final ProjectMemberRepository projectMemberRepository;
    private final com.company.ftthgis.domain.tenant.repository.ProjectRepository projectRepository;
    @org.springframework.context.annotation.Lazy
    private final com.company.ftthgis.service.TenantPackageSubscriptionService packageSubscriptionService;
    private final PlatformRealmValidator platformRealmValidator;

    @org.springframework.beans.factory.annotation.Autowired(required = false)
    private com.company.ftthgis.domain.tenant.repository.OrganizationMemberRepository organizationMemberRepository;

    @org.springframework.beans.factory.annotation.Autowired(required = false)
    @org.springframework.context.annotation.Lazy
    private com.company.ftthgis.domain.tenant.repository.PlatformModuleRepository platformModuleRepository;

    /**
     * Checks if the currently authenticated user belongs to the specified organization slug,
     * or if the user is a super_admin from the global system realm.
     *
     * @param orgSlug The slug of the organization to check against
     * @return true if authorized, false otherwise
     */
    public boolean isOwner(String orgSlug) {
        if (orgSlug == null || orgSlug.trim().isEmpty()) {
            return false;
        }

        Authentication auth = SecurityContextHolder.getContext().getAuthentication();
        if (auth == null) {
            log.warn("🛡️ TenantSecurity: No valid authentication found.");
            return false;
        }
        if (auth.getPrincipal() instanceof ApiTokenPrincipal tokenPrincipal) {
            return tokenPrincipal.organizationSlug() != null
                    && tokenPrincipal.organizationSlug().equalsIgnoreCase(orgSlug.trim());
        }
        if (!(auth.getPrincipal() instanceof Jwt)) {
            log.warn("🛡️ TenantSecurity: No valid JWT or API token authentication found.");
            return false;
        }

        Jwt jwt = (Jwt) auth.getPrincipal();
        String issuer = jwt.getIssuer() != null ? jwt.getIssuer().toString() : "";

        // 1. VIP Bypass for System Superadmin
        var realmAccess = jwt.getClaimAsMap("realm_access");
        if (realmAccess != null && realmAccess.containsKey("roles")) {
            @SuppressWarnings("unchecked")
            List<String> roles = (List<String>) realmAccess.get("roles");
            boolean isSuperAdmin = roles.stream().anyMatch(r -> r.equalsIgnoreCase("super_admin"));
            // Global realm check (strictly validating 'ftth-realm' is the system realm)
            boolean isFromSystemRealm = platformRealmValidator.isPlatformRealm(issuer);

            if (isSuperAdmin && isFromSystemRealm) {
                log.debug("🛡️ TenantSecurity: Access granted to SUPER_ADMIN from system realm.");
                return true;
            }
        }

        // 2. Normal Tenant Isolation Check
        try {
            String subject = jwt.getSubject();
            if (subject == null) return false;

            var userOpt = userRepository.findByIdWithOrganization(UUID.fromString(subject));
            if (userOpt.isPresent()) {
                var user = userOpt.get();
                Organization org = user.getOrganization();
                
                if (org != null) {
                    // Force initialization if it's a proxy to avoid "no Session" error
                    String userOrgSlug = org.getSlug(); 
                    if (userOrgSlug != null && userOrgSlug.equalsIgnoreCase(orgSlug.trim())) {
                        log.debug("🛡️ TenantSecurity: Access granted. User belongs to organization slug: {}", orgSlug);
                        return true;
                    }
                }
                if (organizationMemberRepository != null
                        && organizationMemberRepository.existsByUserIdAndOrganizationSlugAndStatus(
                                user.getId(), orgSlug.trim().toLowerCase(), "ACTIVE")) {
                    log.debug("🛡️ TenantSecurity: Access granted via active organization membership for slug: {}", orgSlug);
                    return true;
                }
                log.warn("🛡️ TenantSecurity: Access DENIED. User's org slug mismatch for user: {}", subject);
            } else {
                log.warn("🛡️ TenantSecurity: User {} not found in local database.", subject);
            }
        } catch (Exception e) {
            log.error("🛡️ TenantSecurity: Error verifying tenant ownership: {}", e.getMessage(), e);
        }

        return false;
    }

    /**
     * Checks if the currently authenticated user belongs to the specified organization ID.
     */
    public boolean isOwnerById(String orgIdStr) {
        if (orgIdStr == null || orgIdStr.trim().isEmpty()) {
            return false;
        }

        try {
            UUID orgId = UUID.fromString(orgIdStr);
            Authentication auth = SecurityContextHolder.getContext().getAuthentication();
            if (auth == null) {
                return false;
            }
            if (auth.getPrincipal() instanceof ApiTokenPrincipal tokenPrincipal) {
                return tokenPrincipal.organizationId() != null && tokenPrincipal.organizationId().equals(orgId);
            }
            if (!(auth.getPrincipal() instanceof Jwt)) {
                return false;
            }

            Jwt jwt = (Jwt) auth.getPrincipal();
            String issuer = jwt.getIssuer() != null ? jwt.getIssuer().toString() : "";

            // 1. VIP Bypass
            var realmAccess = jwt.getClaimAsMap("realm_access");
            if (realmAccess != null && realmAccess.containsKey("roles")) {
                @SuppressWarnings("unchecked")
                List<String> roles = (List<String>) realmAccess.get("roles");
                boolean isSuperAdmin = roles.stream().anyMatch(r -> r.equalsIgnoreCase("super_admin"));
                boolean isFromSystemRealm = platformRealmValidator.isPlatformRealm(issuer);

                if (isSuperAdmin && isFromSystemRealm) {
                    return true;
                }
            }

            // 2. DB Check
            String subject = jwt.getSubject();
            if (subject == null) return false;

            var userOpt = userRepository.findByIdWithOrganization(UUID.fromString(subject));
            if (userOpt.isPresent()) {
                var user = userOpt.get();
                Organization org = user.getOrganization();
                if (org != null && org.getId().equals(orgId)) {
                    return true;
                }
                if (organizationMemberRepository != null
                        && organizationMemberRepository.existsByUserIdAndOrganizationIdAndStatus(
                                user.getId(), orgId, "ACTIVE")) {
                    return true;
                }
            }
        } catch (Exception e) {
            log.error("🛡️ TenantSecurity: Error verifying tenant ownership by ID: {}", e.getMessage(), e);
        }

        return false;
    }

    /**
     * Checks if the currently authenticated user can access the specified project.
     * 1. VIP bypass for System Superadmin
     * 2. Tenant Admin bypass (if project belongs to user's org)
     * 3. Membership check in project_members
     */
    public boolean canAccessProject(UUID projectId) {
        if (projectId == null) {
            return false;
        }

        Authentication auth = SecurityContextHolder.getContext().getAuthentication();
        if (auth == null) {
            log.warn("🛡️ TenantSecurity: No valid authentication found for project access check.");
            return false;
        }
        if (auth.getPrincipal() instanceof ApiTokenPrincipal tokenPrincipal) {
            if (tokenPrincipal.organizationId() == null) {
                return false;
            }
            var projOpt = projectRepository.findById(projectId);
            return projOpt.isPresent()
                    && projOpt.get().getOrganization() != null
                    && tokenPrincipal.organizationId().equals(projOpt.get().getOrganization().getId());
        }
        if (!(auth.getPrincipal() instanceof Jwt)) {
            log.warn("🛡️ TenantSecurity: No valid JWT authentication found for project access check.");
            return false;
        }

        Jwt jwt = (Jwt) auth.getPrincipal();
        String issuer = jwt.getIssuer() != null ? jwt.getIssuer().toString() : "";

        // 1. VIP Bypass for System Superadmin
        var realmAccess = jwt.getClaimAsMap("realm_access");
        if (realmAccess != null && realmAccess.containsKey("roles")) {
            @SuppressWarnings("unchecked")
            List<String> roles = (List<String>) realmAccess.get("roles");
            boolean isSuperAdmin = roles.stream().anyMatch(r -> r.equalsIgnoreCase("super_admin"));
            boolean isFromSystemRealm = platformRealmValidator.isPlatformRealm(issuer);

            if (isSuperAdmin && isFromSystemRealm) {
                log.debug("🛡️ TenantSecurity: Access granted to SUPER_ADMIN for project: {}", projectId);
                return true;
            }
        }

        // 2. Normal Tenant/Project ACL checks
        try {
            String subject = jwt.getSubject();
            if (subject == null) return false;

            var userOpt = userRepository.findByIdWithOrganization(UUID.fromString(subject));
            if (userOpt.isPresent()) {
                var user = userOpt.get();
                
                // Tenant administrator gets access to all projects in their organization
                if (user.getRole() != null && 
                    ("TENT-01".equals(user.getRole().getCode()) || "admin".equalsIgnoreCase(user.getRole().getName()))) {
                    var projOpt = projectRepository.findById(projectId);
                    if (projOpt.isPresent() && user.getOrganization() != null &&
                        projOpt.get().getOrganization() != null &&
                        projOpt.get().getOrganization().getId().equals(user.getOrganization().getId())) {
                        log.debug("🛡️ TenantSecurity: Access granted to Tenant Admin for project in own org: {}", projectId);
                        return true;
                    }
                    log.warn("🛡️ TenantSecurity: Access DENIED. Tenant Admin attempted cross-tenant access to project: {}", projectId);
                    return false;
                }

                // Check project membership (and ensure project belongs to user's organization)
                boolean isMember = projectMemberRepository.existsByUserIdAndProjectId(user.getId(), projectId);
                if (isMember) {
                    var projOpt = projectRepository.findById(projectId);
                    if (projOpt.isPresent() && user.getOrganization() != null &&
                        projOpt.get().getOrganization() != null &&
                        projOpt.get().getOrganization().getId().equals(user.getOrganization().getId())) {
                        log.debug("🛡️ TenantSecurity: Access granted. User is a member of project: {}", projectId);
                        return true;
                    }
                }

                // Allow organization-wide access if user has 0 restricted project_members rows ("All Projects" scope)
                // and holds projects.view within the same organization
                List<?> restrictedMemberships = projectMemberRepository.findByUserId(user.getId());
                if ((restrictedMemberships == null || restrictedMemberships.isEmpty()) && hasEffectivePermission("projects.view")) {
                    var projOpt = projectRepository.findById(projectId);
                    if (projOpt.isPresent() && projOpt.get().getOrganization() != null) {
                        UUID projOrgId = projOpt.get().getOrganization().getId();
                        boolean sameOrg = (user.getOrganization() != null && projOrgId.equals(user.getOrganization().getId()))
                                || (organizationMemberRepository != null
                                    && organizationMemberRepository.existsByUserIdAndOrganizationIdAndStatus(user.getId(), projOrgId, "ACTIVE"));
                        if (sameOrg) {
                            log.debug("🛡️ TenantSecurity: Access granted via org-wide 'All Projects' scope for project: {}", projectId);
                            return true;
                        }
                    }
                }
                log.warn("🛡️ TenantSecurity: Access DENIED. User {} is not an authorized member of project: {}", subject, projectId);
            }
        } catch (Exception e) {
            log.error("🛡️ TenantSecurity: Error verifying project access: {}", e.getMessage(), e);
        }

        return false;
    }

    /**
     * Checks if the current authenticated caller has an effective permission.
     * Evaluates direct authorities/permissions first, then checks if caller is in an
     * active, authorized impersonation session.
     *
     * @param permission The required permission code (e.g., 'network.manage', 'network.view')
     * @return true if authorized, false otherwise
     */
    public boolean hasEffectivePermission(String permission) {
        if (permission == null || permission.isBlank()) {
            return false;
        }

        Authentication auth = SecurityContextHolder.getContext().getAuthentication();
        if (auth == null) {
            return false;
        }

        // 1. Direct GrantedAuthority check
        boolean hasDirect = auth.getAuthorities().stream()
                .anyMatch(a -> a.getAuthority().equalsIgnoreCase(permission));
        if (hasDirect) {
            checkModuleAvailability(permission, auth);
            return true;
        }

        // 2. Active Impersonation check: Valid session with authorized actor
        if (com.company.ftthgis.config.tenant.AuditContext.isImpersonating()) {
            boolean isAuthorizedImpersonator = auth.getAuthorities().stream()
                    .anyMatch(a -> a.getAuthority().equalsIgnoreCase("system.support.impersonate")
                            || a.getAuthority().toLowerCase().replaceFirst("^role_", "").equals("super_admin"));
            if (isAuthorizedImpersonator) {
                log.debug("🛡️ TenantSecurity: Effective permission '{}' granted via active impersonation session.", permission);
                return true;
            }
        }

        return false;
    }

    /**
     * Checks if the currently authenticated tenant organization has an active add-on package.
     * Evaluates against the tenant's active packages using Redis caching.
     *
     * @param packageCode The package code to check (e.g., 'PKG_OLT_POLLER', 'PKG_AI_OTDR')
     * @return true if the tenant currently has this active package subscription, false otherwise
     */
    public boolean hasActivePackage(String packageCode) {
        if (packageCode == null || packageCode.isBlank()) {
            return false;
        }

        UUID orgId = com.company.ftthgis.config.tenant.OrganizationContext.getOrganizationId();
        if (orgId == null) {
            Authentication auth = SecurityContextHolder.getContext().getAuthentication();
            if (auth != null && auth.getPrincipal() instanceof Jwt jwt) {
                String orgClaim = jwt.getClaimAsString("organization_id");
                if (orgClaim == null) orgClaim = jwt.getClaimAsString("tenant_id");
                if (orgClaim != null) {
                    try {
                        orgId = UUID.fromString(orgClaim);
                    } catch (IllegalArgumentException ignored) {}
                }
            }
        }

        if (orgId == null) {
            return false;
        }

        return packageSubscriptionService.hasActivePackage(orgId, packageCode);
    }

    /**
     * Checks if the currently authenticated tenant organization has an active add-on feature.
     * Evaluates against the tenant's active feature keys using Redis caching.
     * Also supports Super Admin impersonation bypass.
     *
     * @param featureKey The feature key to check (e.g., 'feature.telemetry.olt_poller', 'feature.notification.wa_blast')
     * @return true if the tenant currently has this active feature entitlement, false otherwise
     */
    public boolean hasEffectiveFeature(String featureKey) {
        if (featureKey == null || featureKey.isBlank()) {
            return false;
        }

        UUID orgId = com.company.ftthgis.config.tenant.OrganizationContext.getOrganizationId();
        if (orgId == null) {
            Authentication auth = SecurityContextHolder.getContext().getAuthentication();
            if (auth != null && auth.getPrincipal() instanceof Jwt jwt) {
                String orgClaim = jwt.getClaimAsString("organization_id");
                if (orgClaim == null) orgClaim = jwt.getClaimAsString("tenant_id");
                if (orgClaim != null) {
                    try {
                        orgId = UUID.fromString(orgClaim);
                    } catch (IllegalArgumentException ignored) {}
                }
            }
        }

        if (orgId == null) {
            return false;
        }

        // Active Impersonation check: Valid session with authorized actor
        if (com.company.ftthgis.config.tenant.AuditContext.isImpersonating()) {
            Authentication auth = SecurityContextHolder.getContext().getAuthentication();
            if (auth != null) {
                boolean isSuperAdmin = auth.getAuthorities().stream()
                        .anyMatch(a -> a.getAuthority().toLowerCase().replaceFirst("^role_", "").equals("super_admin"));
                if (isSuperAdmin) {
                    log.debug("🛡️ TenantSecurity: Feature '{}' granted via active impersonation session.", featureKey);
                    return true;
                }
            }
        }

        return packageSubscriptionService.hasActiveFeature(orgId, featureKey);
    }

    private void checkModuleAvailability(String permission, Authentication auth) {
        if (platformModuleRepository == null) {
            return;
        }
        // VIP / Impersonation bypass: super_admin or support can always operate
        boolean isSuperAdmin = auth.getAuthorities().stream()
                .anyMatch(a -> a.getAuthority().toLowerCase().replaceFirst("^role_", "").equals("super_admin")
                        || a.getAuthority().equalsIgnoreCase("system.support.impersonate"));
        if (isSuperAdmin) {
            return;
        }

        try {
            String moduleKey = permission.contains(".")
                    ? permission.substring(0, permission.indexOf('.')).toLowerCase()
                    : permission.toLowerCase();

            // Core safety bypass for authentication, security settings, profile, and dashboard
            if ("security".equals(moduleKey) || "system".equals(moduleKey)
                    || "organization".equals(moduleKey) || "dashboard".equals(moduleKey)) {
                return;
            }

            var modOpt = platformModuleRepository.findByModuleKey(moduleKey);
            if (modOpt.isPresent()) {
                var mod = modOpt.get();
                if ("MAINTENANCE".equalsIgnoreCase(mod.getStatus())) {
                    log.warn("🛡️ TenantSecurity: Module '{}' is under MAINTENANCE. Blocking tenant access.", moduleKey);
                    throw new org.springframework.web.server.ResponseStatusException(
                            org.springframework.http.HttpStatus.SERVICE_UNAVAILABLE,
                            "Module '" + mod.getName() + "' is currently undergoing scheduled maintenance.");
                }
                if ("DISABLED".equalsIgnoreCase(mod.getStatus()) || !mod.isEnabled()) {
                    log.warn("🛡️ TenantSecurity: Module '{}' is DISABLED. Blocking tenant access.", moduleKey);
                    throw new org.springframework.web.server.ResponseStatusException(
                            org.springframework.http.HttpStatus.FORBIDDEN,
                            "Module '" + mod.getName() + "' is disabled.");
                }
            }
        } catch (org.springframework.web.server.ResponseStatusException rse) {
            throw rse;
        } catch (Exception e) {
            log.debug("🛡️ TenantSecurity: Could not verify module status: {}", e.getMessage());
        }
    }
}

