package com.company.ftthgis.service;

import com.company.ftthgis.api.user.dto.UserDto;
import com.company.ftthgis.config.logging.AuditRequired;
import com.company.ftthgis.config.tenant.AuditContext;
import lombok.extern.slf4j.Slf4j;
import com.company.ftthgis.api.user.dto.UserStatsDto;
import com.company.ftthgis.domain.user.entity.User;
import com.company.ftthgis.domain.user.entity.Role;
import com.company.ftthgis.domain.user.repository.UserRepository;
import com.company.ftthgis.domain.user.repository.RoleRepository;
import com.company.ftthgis.domain.user.entity.UserAuditLog;
import com.company.ftthgis.domain.user.repository.UserAuditLogRepository;
import com.company.ftthgis.api.user.dto.UserInviteRequest;
import com.company.ftthgis.domain.tenant.entity.Organization;
import com.company.ftthgis.domain.tenant.entity.OrganizationMember;
import com.company.ftthgis.domain.tenant.entity.Project;
import com.company.ftthgis.domain.tenant.entity.ProjectMember;
import com.company.ftthgis.domain.tenant.repository.OrganizationMemberRepository;
import com.company.ftthgis.domain.tenant.repository.OrganizationRepository;
import com.company.ftthgis.domain.tenant.repository.ProjectMemberRepository;
import com.company.ftthgis.domain.tenant.repository.ProjectRepository;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.domain.Specification;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import jakarta.persistence.criteria.Predicate;
import java.util.ArrayList;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Set;
import java.util.UUID;
import java.util.stream.Collectors;

@Service
@Transactional(readOnly = true)
@Slf4j
public class ConfigurableUserService {

    private final RoleRepository roleRepository;
    private final KeycloakAdminService keycloakAdminService;
    private final UserRepository userRepository;
    private final ProjectRepository projectRepository;
    private final ProjectMemberRepository projectMemberRepository;
    private final OrganizationRepository organizationRepository;
    private final OrganizationMemberRepository organizationMemberRepository;
    private final UserAuditLogRepository userAuditLogRepository;
    private final com.fasterxml.jackson.databind.ObjectMapper objectMapper;
    private final com.company.ftthgis.config.tenant.KeycloakService keycloakService;
    private final PasswordValidationService passwordValidationService;

    @org.springframework.beans.factory.annotation.Value("${keycloak.internal-url:http://localhost:8081}")
    private String keycloakInternalUrl;

    @org.springframework.beans.factory.annotation.Value("${app.security.keycloak.provision-client-id:ftth-gis-frontend}")
    private String clientId;

    @org.springframework.beans.factory.annotation.Value("${app.security.keycloak.provision-client-secret:}")
    private String clientSecret;

    /**
     * Helper to resolve the correct Keycloak Realm based on architectural rules.
     * System staff (ex-cloud-org or null org) reside in 'ftth-realm'.
     * Tenant staff reside in their respective organization slug realm.
     */
    /**
     * Resolves the canonical Keycloak realm for a given organization in the 2-Realm Architecture:
     * - System staff (null org or system/ex-cloud-org) reside in 'ftth-realm' (Platform Realm).
     * - Tenant staff reside in 'k2net-tenants' (Consolidated Multi-Tenant Realm).
     */
    private String resolveKeycloakRealm(Organization org) {
        if (org == null) {
            return "ftth-realm";
        }
        String slug = org.getSlug();
        if ("ex-cloud-org".equals(slug) || "system".equals(slug)) {
            return "ftth-realm";
        }
        return "k2net-tenants";
    }

    private final jakarta.persistence.EntityManager entityManager;

    @org.springframework.beans.factory.annotation.Autowired(required = false)
    private EmailService emailService;

    public ConfigurableUserService(
            RoleRepository roleRepository,
            KeycloakAdminService keycloakAdminService,
            UserRepository userRepository,
            ProjectRepository projectRepository,
            ProjectMemberRepository projectMemberRepository,
            OrganizationRepository organizationRepository,
            OrganizationMemberRepository organizationMemberRepository,
            UserAuditLogRepository userAuditLogRepository,
            com.fasterxml.jackson.databind.ObjectMapper objectMapper,
            com.company.ftthgis.config.tenant.KeycloakService keycloakService,
            PasswordValidationService passwordValidationService,
            jakarta.persistence.EntityManager entityManager) {
        this.roleRepository = roleRepository;
        this.keycloakAdminService = keycloakAdminService;
        this.userRepository = userRepository;
        this.projectRepository = projectRepository;
        this.projectMemberRepository = projectMemberRepository;
        this.organizationRepository = organizationRepository;
        this.organizationMemberRepository = organizationMemberRepository;
        this.userAuditLogRepository = userAuditLogRepository;
        this.objectMapper = objectMapper;
        this.keycloakService = keycloakService;
        this.passwordValidationService = passwordValidationService;
        this.entityManager = entityManager;
    }

    public UserDto getCurrentUser(String keycloakSubject) {
        UUID userId = UUID.fromString(keycloakSubject);

        if (com.company.ftthgis.config.tenant.AuditContext.isImpersonating()) {
            org.hibernate.Session session = entityManager.unwrap(org.hibernate.Session.class);
            boolean wasFilterEnabled = session.getEnabledFilter("organizationFilter") != null;
            if (wasFilterEnabled) {
                session.disableFilter("organizationFilter");
            }
            try {
                User user = userRepository.findById(userId).orElse(null);
                if (user != null) {
                    UserDto dto = mapToDto(user);
                    AuditContext.ImpersonationInfo info = AuditContext.getImpersonation();
                    if (info != null && info.getTargetTenantId() != null) {
                        dto.setOrganizationId(info.getTargetTenantId());
                        dto.setOrganizationSlug(info.getTargetTenantSlug());
                        organizationRepository.findById(info.getTargetTenantId())
                                .ifPresent(org -> dto.setOrganizationName(org.getName()));
                    }
                    return dto;
                }
            } finally {
                if (wasFilterEnabled && com.company.ftthgis.config.tenant.OrganizationContext.getOrganizationId() != null) {
                    session.enableFilter("organizationFilter")
                            .setParameter("organizationId", com.company.ftthgis.config.tenant.OrganizationContext.getOrganizationId().toString());
                }
            }
        }

        return userRepository.findById(userId)
                .map(this::mapToDto)
                .orElseThrow(() -> new RuntimeException("User not found in local database: " + keycloakSubject));
    }

    @Transactional
    @AuditRequired(action = "USER_INVITED", resourceType = "USER", tenantSlugExpression = "#orgIdOrSlug", scope = "ORGANIZATION", category = "IAM")
    public UserDto inviteUser(String orgIdOrSlug, UserInviteRequest request) {
        // 1. Get Organization (null if creating a platform staff user via "system" or "platform")
        Organization organization = null;
        UUID finalOrgId = null;
        boolean isPlatformStaff = orgIdOrSlug == null || "system".equalsIgnoreCase(orgIdOrSlug) || "platform".equalsIgnoreCase(orgIdOrSlug);
        if (!isPlatformStaff) {
            try {
                UUID orgId = UUID.fromString(orgIdOrSlug);
                organization = organizationRepository.findById(orgId)
                        .orElseThrow(() -> new RuntimeException("Organization not found: " + orgId));
            } catch (IllegalArgumentException e) {
                organization = organizationRepository.findBySlug(orgIdOrSlug)
                        .orElseThrow(() -> new RuntimeException("Organization not found: " + orgIdOrSlug));
            }
            finalOrgId = organization.getId();
        }

        // 2. Get Global Role (with strict Scope Air-Gap enforcement — BUG-SEC-F4-01)
        Role globalRole = roleRepository.findById(request.getGlobalRoleId())
                .orElseThrow(() -> {
                    log.error("❌ Global Role ID {} not found in database", request.getGlobalRoleId());
                    return new RuntimeException("Global Role not found: " + request.getGlobalRoleId());
                });
        if (!isPlatformStaff) {
            if ("SYSTEM".equalsIgnoreCase(globalRole.getScope())) {
                throw new org.springframework.security.access.AccessDeniedException("Cannot assign SYSTEM scope role to a tenant user.");
            }
            if (globalRole.getOrganization() != null && finalOrgId != null && !finalOrgId.equals(globalRole.getOrganization().getId())) {
                throw new org.springframework.security.access.AccessDeniedException("Cannot assign a custom role from another organization.");
            }
        }

        // 3. Create User in Keycloak with password based on creation mode in the ORGANIZATION'S REALM
        String customPassword = request.getCustomPassword();
        if ("DIRECT".equalsIgnoreCase(request.getCreationMode()) && customPassword != null && !customPassword.isEmpty()) {
            passwordValidationService.validatePassword(customPassword);
        }
        
        String defaultPassword = "DIRECT".equalsIgnoreCase(request.getCreationMode()) && customPassword != null && !customPassword.isEmpty()
                ? customPassword
                : "Password@123456"; 
        String targetRealm = resolveKeycloakRealm(organization);
        log.info("🔑 Creating user in Keycloak realm: {} (Mode: {})", targetRealm, request.getCreationMode());
        String keycloakIdStr = keycloakAdminService.inviteUserInRealm(
                targetRealm,
                request.getEmail(),
                request.getEmail(),
                request.getFullName(),
                "",
                defaultPassword
        );

        if (keycloakIdStr == null) {
            log.error("❌ Keycloak invitation failed for {}", request.getEmail());
            throw new RuntimeException("Keycloak invitation failed");
        }
        
        UUID keycloakId = UUID.fromString(keycloakIdStr);

        try {
            boolean isDirectCreation = "DIRECT".equalsIgnoreCase(request.getCreationMode());
            String initialStatus = isDirectCreation ? "ACTIVE" : "INVITED";

            // 4. Create Local User Record
            User user = userRepository.findByEmailGlobal(request.getEmail().trim().toLowerCase(java.util.Locale.ROOT)).orElse(null);
            if (user == null) {
                user = new User();
                user.setId(keycloakId);
            }
            user.setEmail(request.getEmail().trim().toLowerCase(java.util.Locale.ROOT));
            user.setUsername(request.getEmail().trim().toLowerCase(java.util.Locale.ROOT));
            user.setFullName(request.getFullName());
            if (request.getPhone() != null && !request.getPhone().isBlank()) {
                user.setPhone(request.getPhone().trim());
            }
            if (request.getJobTitle() != null && !request.getJobTitle().isBlank()) {
                user.setJobTitle(request.getJobTitle().trim());
            }
            user.setRole(globalRole);
            user.setOrganization(organization);
            user.setStatus(initialStatus);
            
            user = userRepository.save(user);
            log.info("✅ Successfully invited and saved local user record for: {} (status={})", request.getEmail(), initialStatus);

            if (organization != null) {
                OrganizationMember orgMember = organizationMemberRepository
                        .findByUserIdAndOrganizationId(user.getId(), organization.getId())
                        .orElseGet(OrganizationMember::new);
                orgMember.setUser(user);
                orgMember.setOrganization(organization);
                orgMember.setRole(globalRole);
                orgMember.setRoleName(globalRole.getName());
                orgMember.setStatus(initialStatus);
                orgMember.setDefault(true);
                if (isDirectCreation) {
                    orgMember.setJoinedAt(java.time.LocalDateTime.now());
                    orgMember.setInvitationToken(null);
                    orgMember.setInvitationExpiresAt(null);
                } else {
                    String inviteToken = UUID.randomUUID().toString().replace("-", "");
                    orgMember.setInvitationToken(inviteToken);
                    orgMember.setInvitationExpiresAt(java.time.LocalDateTime.now().plusHours(48));
                    dispatchWorkspaceVerificationEmail(organization, user.getEmail(), inviteToken);
                }
                organizationMemberRepository.save(orgMember);
            } else if (!isDirectCreation) {
                dispatchPlatformVerificationEmail(user.getEmail(), user.getFullName(), globalRole.getDisplayName());
            }

            // Sync role to Keycloak specifically in the user's organization realm
            log.info("🛡️ Syncing role '{}' to Keycloak for {}", globalRole.getName(), request.getEmail());
            keycloakAdminService.updateUserRoleInRealm(targetRealm, request.getEmail(), globalRole.getName());

            // 5. Create Project Role Assignments (only for tenant users with an active organization)
            if (organization != null && request.getProjectRoles() != null && !request.getProjectRoles().isEmpty()) {
                final UUID orgIdForProjects = finalOrgId;
                for (UserInviteRequest.ProjectRoleAssignment assignment : request.getProjectRoles()) {
                    Project project = projectRepository.findById(assignment.getProjectId())
                            .orElseThrow(() -> new RuntimeException("Project not found: " + assignment.getProjectId()));
                    
                    // Ensure project belongs to the same organization
                    if (!project.getOrganization().getId().equals(orgIdForProjects)) {
                        throw new RuntimeException("Cannot assign user to a project in a different organization");
                    }

                    Role projectRole = roleRepository.findById(assignment.getRoleId())
                            .orElseThrow(() -> new RuntimeException("Project Role not found: " + assignment.getRoleId()));

                    ProjectMember member = new ProjectMember();
                    member.setUser(user);
                    member.setProject(project);
                    member.setRole(projectRole);
                    member.setOrganization(organization); // 🔥 Fix: Set organization to avoid null constraint error
                    projectMemberRepository.save(member);
                }
            }

            return mapToDto(user);
        } catch (RuntimeException ex) {
            log.warn("🔄 Compensating rollback Keycloak user '{}' in realm '{}' due to PostgreSQL failure: {}",
                    keycloakIdStr, targetRealm, ex.getMessage());
            try {
                keycloakAdminService.deleteUser(targetRealm, keycloakIdStr);
            } catch (Exception rollbackEx) {
                log.error("⚠️ Failed compensating Keycloak rollback for user '{}' in realm '{}': {}",
                        keycloakIdStr, targetRealm, rollbackEx.getMessage());
            }
            throw ex;
        }
    }

    public UserStatsDto getUserStats() {
        UUID activeOrgId = com.company.ftthgis.config.tenant.OrganizationContext.getOrganizationId();
        if (activeOrgId != null && !isPlatformControlPlaneCaller()) {
            return UserStatsDto.builder()
                    .totalUsers(userRepository.countByOrganizationId(activeOrgId))
                    .activeUsers(userRepository.findByOrganizationId(activeOrgId).stream()
                            .filter(u -> "ACTIVE".equalsIgnoreCase(u.getStatus()))
                            .count())
                    .pendingRequests(0)
                    .build();
        }
        return UserStatsDto.builder()
                .totalUsers(userRepository.countByOrganizationIsNull())
                .activeUsers(userRepository.countByOrganizationIsNullAndStatus("ACTIVE"))
                .pendingRequests(userRepository.countByOrganizationIsNullAndStatus("PENDING_ACTIVATION"))
                .build();
    }

    private boolean isPlatformControlPlaneCaller() {
        if (AuditContext.isImpersonating()) {
            return false;
        }
        org.springframework.security.core.Authentication auth =
                org.springframework.security.core.context.SecurityContextHolder.getContext().getAuthentication();
        if (auth == null) {
            return false;
        }
        if (auth.getPrincipal() instanceof org.springframework.security.oauth2.jwt.Jwt jwt) {
            String issuer = jwt.getIssuer() != null ? jwt.getIssuer().toString() : "";
            boolean isPlatformRealm = issuer.endsWith("/realms/ftth-realm") || issuer.endsWith("/realms/master");
            if (!isPlatformRealm) {
                return false;
            }
            return auth.getAuthorities() != null && auth.getAuthorities().stream()
                    .map(org.springframework.security.core.GrantedAuthority::getAuthority)
                    .anyMatch(a -> "ROLE_super_admin".equalsIgnoreCase(a)
                            || "system.users.manage".equalsIgnoreCase(a)
                            || "system.security.manage".equalsIgnoreCase(a)
                            || "system.organizations.manage".equalsIgnoreCase(a));
        }
        return false;
    }

    private UUID resolveCallerOrganizationId() {
        UUID contextOrgId = com.company.ftthgis.config.tenant.OrganizationContext.getOrganizationId();
        if (contextOrgId != null) {
            return contextOrgId;
        }
        org.springframework.security.core.Authentication auth =
                org.springframework.security.core.context.SecurityContextHolder.getContext().getAuthentication();
        if (auth != null && auth.getPrincipal() instanceof org.springframework.security.oauth2.jwt.Jwt jwt) {
            String orgClaim = jwt.getClaimAsString("organization_id");
            if (orgClaim == null) orgClaim = jwt.getClaimAsString("tenant_id");
            if (orgClaim != null && !orgClaim.isBlank()) {
                try {
                    return UUID.fromString(orgClaim);
                } catch (IllegalArgumentException ignored) {}
            }
            if (jwt.getSubject() != null) {
                try {
                    return userRepository.findById(UUID.fromString(jwt.getSubject()))
                            .map(u -> u.getOrganization() != null ? u.getOrganization().getId() : null)
                            .orElse(null);
                } catch (IllegalArgumentException ignored) {}
            }
        }
        return null;
    }

    /**
     * Multi-Tenant & Scope Air-Gap guard for administrative user actions (BUG-SEC-F4-01).
     * Ensures tenant administrators can ONLY manage users within their active organization
     * and can NEVER mutate or reset passwords of platform SYSTEM operators.
     */
    private UUID assertCallerCanManageTargetUser(User target) {
        if (isPlatformControlPlaneCaller()) {
            return null;
        }
        UUID callerOrgId = resolveCallerOrganizationId();
        if (callerOrgId == null) {
            throw new org.springframework.security.access.AccessDeniedException("Tenant organization context is required to manage users.");
        }
        if (target.getOrganization() == null) {
            throw new org.springframework.security.access.AccessDeniedException("Cannot manage platform operator accounts from tenant context.");
        }
        if (target.getRole() != null && "SYSTEM".equalsIgnoreCase(target.getRole().getScope())) {
            throw new org.springframework.security.access.AccessDeniedException("Cannot manage SYSTEM scope accounts from tenant context.");
        }
        boolean samePrimaryOrg = callerOrgId.equals(target.getOrganization().getId());
        boolean sameMembership = organizationMemberRepository != null
                && organizationMemberRepository.findByUserIdAndOrganizationId(target.getId(), callerOrgId).isPresent();
        if (!samePrimaryOrg && !sameMembership) {
            log.warn("🚫 Cross-tenant user management blocked: targetUser={} outside callerOrg={}", target.getId(), callerOrgId);
            throw new org.springframework.security.access.AccessDeniedException("Cannot manage a user outside your organization.");
        }
        return callerOrgId;
    }

    @Transactional
    @AuditRequired(action = "USER_UPDATED", resourceType = "USER", resourceIdExpression = "#id.toString()", scope = "ORGANIZATION", category = "IAM")
    public UserDto updateUser(UUID id, String roleName, String status, String reason, String modifiedBySubject) {
        return updateUser(id, null, roleName, status, reason, null, null, modifiedBySubject);
    }

    @Transactional
    @AuditRequired(action = "USER_UPDATED", resourceType = "USER", resourceIdExpression = "#id.toString()", scope = "ORGANIZATION", category = "IAM")
    public UserDto updateUser(UUID id, String roleName, String status, String reason, String jobTitle, String phone, String modifiedBySubject) {
        return updateUser(id, null, roleName, status, reason, jobTitle, phone, modifiedBySubject);
    }

    @Transactional
    @AuditRequired(action = "USER_UPDATED", resourceType = "USER", resourceIdExpression = "#id.toString()", scope = "ORGANIZATION", category = "IAM")
    public UserDto updateUser(UUID id, String fullName, String roleName, String status, String reason, String jobTitle, String phone, String modifiedBySubject) {
        User user = userRepository.findById(id)
                .orElseThrow(() -> new RuntimeException("User not found"));

        final boolean platformCaller = isPlatformControlPlaneCaller();
        final UUID callerOrgId = assertCallerCanManageTargetUser(user);

        String oldRole = user.getRole() != null ? user.getRole().getName() : null;
        String oldStatus = user.getStatus();

        if (fullName != null && !fullName.trim().isEmpty()) {
            user.setFullName(fullName.trim());
        }

        if (roleName != null && !roleName.isEmpty() && !roleName.equals(oldRole)) {
            UUID orgId = callerOrgId != null ? callerOrgId : (user.getOrganization() != null ? user.getOrganization().getId() : null);
            Role role = roleRepository.findByNameAndOrganizationId(roleName, orgId)
                    .or(() -> roleRepository.findByName(roleName))
                    .orElseGet(() -> roleRepository.findByNameAndIsSystemRoleTrue(roleName)
                            .orElseThrow(() -> new RuntimeException("Role not found: " + roleName)));

            // Strict Scope Air-Gap & Cross-Tenant Role Isolation (BUG-SEC-F4-01)
            if (!platformCaller) {
                if ("SYSTEM".equalsIgnoreCase(role.getScope())) {
                    log.warn("🚫 Scope Air-Gap violation blocked: tenant caller attempted to assign SYSTEM role '{}' to user {}", role.getName(), id);
                    throw new org.springframework.security.access.AccessDeniedException("Cannot assign SYSTEM scope role from tenant context.");
                }
                if (role.getOrganization() != null && !callerOrgId.equals(role.getOrganization().getId())) {
                    log.warn("🚫 Cross-tenant role assignment blocked: role '{}' belongs to another org", role.getName());
                    throw new org.springframework.security.access.AccessDeniedException("Cannot assign a role belonging to another organization.");
                }
            } else if (user.getOrganization() != null && "SYSTEM".equalsIgnoreCase(role.getScope())) {
                throw new org.springframework.security.access.AccessDeniedException("Cannot assign SYSTEM scope role to a tenant-scoped user.");
            }

            user.setRole(role);

            if (organizationMemberRepository != null && orgId != null) {
                organizationMemberRepository.findByUserIdAndOrganizationId(user.getId(), orgId)
                        .ifPresent(om -> {
                            om.setRole(role);
                            om.setRoleName(role.getName());
                            organizationMemberRepository.save(om);
                        });
            }

            // Sync to Keycloak (non-fatal if custom role or user not yet in realm; never cross into ftth-realm for tenant callers)
            String targetRealm = platformCaller ? resolveKeycloakRealm(user.getOrganization()) : "k2net-tenants";
            try {
                keycloakAdminService.updateUserRoleInRealm(targetRealm, user.getEmail(), role.getName());
            } catch (Exception e) {
                if (platformCaller && e.getMessage() != null && e.getMessage().contains("404")) {
                    String fallbackRealm = "ftth-realm".equals(targetRealm) ? "k2net-tenants" : "ftth-realm";
                    log.warn("User {} not found in realm {}, falling back to {}", user.getEmail(), targetRealm, fallbackRealm);
                    try {
                        keycloakAdminService.updateUserRoleInRealm(fallbackRealm, user.getEmail(), role.getName());
                    } catch (Exception ex) {
                        log.warn("Keycloak role sync skipped for {}: {}", user.getEmail(), ex.getMessage());
                    }
                } else {
                    log.warn("Keycloak role sync non-fatal warning for {}: {}", user.getEmail(), e.getMessage());
                }
            }

            UserAuditLog auditLog = UserAuditLog.builder()
                    .targetUserId(user.getId())
                    .targetUserEmail(user.getEmail())
                    .action("UPDATE_ROLE")
                    .previousValue(oldRole)
                    .newValue(role.getName())
                    .reason(reason != null && !reason.isEmpty() ? reason : "No reason provided")
                    .organization(user.getOrganization())
                    .build();
            auditLog.setCreatedBy(modifiedBySubject);
            userAuditLogRepository.save(auditLog);
        }

        if (status != null && !status.isEmpty() && !status.equals(oldStatus)) {
            user.setStatus(status);

            if (organizationMemberRepository != null && user.getOrganization() != null) {
                organizationMemberRepository.findByUserIdAndOrganizationId(user.getId(), user.getOrganization().getId())
                        .ifPresent(om -> {
                            om.setStatus(status);
                            organizationMemberRepository.save(om);
                        });
            }

            UserAuditLog auditLog = UserAuditLog.builder()
                    .targetUserId(user.getId())
                    .targetUserEmail(user.getEmail())
                    .action("UPDATE_STATUS")
                    .previousValue(oldStatus)
                    .newValue(status)
                    .reason(reason != null && !reason.isEmpty() ? reason : "No reason provided")
                    .organization(user.getOrganization())
                    .build();
            auditLog.setCreatedBy(modifiedBySubject);
            userAuditLogRepository.save(auditLog);
        }

        if (jobTitle != null) {
            user.setJobTitle(jobTitle.trim());
        }
        if (phone != null) {
            user.setPhone(phone.trim());
        }

        return mapToDto(userRepository.save(user));
    }

    @Transactional
    @AuditRequired(action = "USER_PASSWORD_RESET", resourceType = "USER", resourceIdExpression = "#userId.toString()", scope = "ORGANIZATION", category = "IAM")
    public void resetPassword(UUID userId, String newPassword, boolean temporary, String modifiedBySubject) {
        User user = userRepository.findById(userId)
                .orElseThrow(() -> new RuntimeException("User not found"));

        final boolean platformCaller = isPlatformControlPlaneCaller();
        assertCallerCanManageTargetUser(user);

        passwordValidationService.validatePassword(newPassword);

        String realm = platformCaller ? resolveKeycloakRealm(user.getOrganization()) : "k2net-tenants";
        
        // Ensure Keycloak ID format (UUID to String)
        String keycloakId = user.getId().toString();
        
        // Reset password in Keycloak (multi-realm fallback restricted exclusively to Platform Control Plane callers)
        try {
            keycloakAdminService.resetUserPasswordInRealm(realm, keycloakId, newPassword, temporary);
        } catch (Exception e) {
            if (platformCaller && e.getMessage() != null && e.getMessage().contains("404")) {
                String fallbackRealm = "ftth-realm".equals(realm) ? "k2net-tenants" : "ftth-realm";
                log.warn("User {} not found in realm {}, falling back to {}", keycloakId, realm, fallbackRealm);
                try {
                    keycloakAdminService.resetUserPasswordInRealm(fallbackRealm, keycloakId, newPassword, temporary);
                } catch (Exception ex) {
                    log.error("Failed to reset password for user {} in both realms ({} and {}): {}", keycloakId, realm, fallbackRealm, ex.getMessage());
                    throw ex;
                }
            } else {
                throw e;
            }
        }

        // Audit Logging
        UserAuditLog auditLog = UserAuditLog.builder()
                .targetUserId(user.getId())
                .targetUserEmail(user.getEmail())
                .action("RESET_PASSWORD")
                .previousValue("HIDDEN")
                .newValue(temporary ? "TEMPORARY" : "PERMANENT")
                .reason("Admin initiated password reset")
                .organization(user.getOrganization())
                .build();
        auditLog.setCreatedBy(modifiedBySubject);
        userAuditLogRepository.save(auditLog);
    }

    @Transactional
    public void changePassword(UUID userId, String currentPassword, String newPassword) {
        User user = userRepository.findById(userId)
                .orElseThrow(() -> new RuntimeException("User not found"));

        passwordValidationService.validatePassword(newPassword);

        String realm = resolveKeycloakRealm(user.getOrganization());
        
        boolean isCurrentPasswordValid = keycloakService.verifyUserPassword(user.getUsername(), currentPassword, realm);
        if (!isCurrentPasswordValid) {
            throw new RuntimeException("Password lama salah. Silakan coba lagi.");
        }

        String keycloakId = user.getId().toString();
        try {
            keycloakAdminService.resetUserPasswordInRealm(realm, keycloakId, newPassword, false);
        } catch (Exception e) {
            if (e.getMessage() != null && e.getMessage().contains("404")) {
                String fallbackRealm = "ftth-realm".equals(realm) ? "k2net-tenants" : "ftth-realm";
                log.warn("User {} not found in realm {}, falling back to {}", keycloakId, realm, fallbackRealm);
                try {
                    keycloakAdminService.resetUserPasswordInRealm(fallbackRealm, keycloakId, newPassword, false);
                } catch (Exception ex) {
                    log.error("Failed to change password for user {} in both realms ({} and {}): {}", keycloakId, realm, fallbackRealm, ex.getMessage());
                    throw ex;
                }
            } else {
                throw e;
            }
        }

        UserAuditLog auditLog = UserAuditLog.builder()
                .targetUserId(user.getId())
                .targetUserEmail(user.getEmail())
                .action("CHANGE_PASSWORD")
                .previousValue("HIDDEN")
                .newValue("PERMANENT")
                .reason("User self-initiated password change")
                .organization(user.getOrganization())
                .build();
        auditLog.setCreatedBy(userId.toString());
        userAuditLogRepository.save(auditLog);
    }

    public Page<UserDto> findAll(String search, String role, String status, String org, Pageable pageable) {
        return findAll(search, role, status, org, null, pageable);
    }

    public Page<UserDto> findAll(String search, String role, String status, String org, String scope, Pageable pageable) {
        final boolean platformCaller = isPlatformControlPlaneCaller();
        final UUID contextOrgId = resolveCallerOrganizationId();

        if (!platformCaller && contextOrgId == null) {
            return Page.empty(pageable);
        }

        Specification<User> spec = (root, query, cb) -> {
            List<Predicate> predicates = new ArrayList<>();

            if (!platformCaller) {
                // Strict Tenant Boundary: lock query to the caller's active organization (primary org or organization_members)
                var subquery = query.subquery(UUID.class);
                var omRoot = subquery.from(OrganizationMember.class);
                subquery.select(omRoot.get("user").get("id"))
                        .where(
                                cb.equal(omRoot.get("user"), root),
                                cb.equal(omRoot.get("organization").get("id"), contextOrgId)
                        );
                predicates.add(cb.or(
                        cb.equal(root.get("organization").get("id"), contextOrgId),
                        cb.exists(subquery)
                ));
            } else {
                boolean hasExplicitTenantOrgFilter = org != null && !org.isEmpty()
                        && !"all".equalsIgnoreCase(org)
                        && !"system".equalsIgnoreCase(org)
                        && !"platform".equalsIgnoreCase(org);

                if (hasExplicitTenantOrgFilter) {
                    String likeOrg = "%" + org.toLowerCase() + "%";
                    var orgJoin = root.join("organization", jakarta.persistence.criteria.JoinType.LEFT);
                    var subquery = query.subquery(UUID.class);
                    var omRoot = subquery.from(OrganizationMember.class);
                    var omOrgJoin = omRoot.join("organization", jakarta.persistence.criteria.JoinType.INNER);
                    subquery.select(omRoot.get("user").get("id"))
                            .where(
                                    cb.equal(omRoot.get("user"), root),
                                    cb.or(
                                            cb.like(cb.lower(omOrgJoin.get("name")), likeOrg),
                                            cb.like(cb.lower(omOrgJoin.get("slug")), likeOrg)
                                    )
                            );
                    predicates.add(cb.or(
                            cb.like(cb.lower(orgJoin.get("name")), likeOrg),
                            cb.like(cb.lower(orgJoin.get("slug")), likeOrg),
                            cb.exists(subquery)
                    ));
                } else if ("system".equalsIgnoreCase(scope) || "platform".equalsIgnoreCase(scope)
                        || "system".equalsIgnoreCase(org) || "platform".equalsIgnoreCase(org)) {
                    predicates.add(cb.isNull(root.get("organization")));
                } else if ("tenant".equalsIgnoreCase(scope)) {
                    predicates.add(cb.isNotNull(root.get("organization")));
                }
            }

            if (search != null && !search.isEmpty()) {
                String likePattern = "%" + search.toLowerCase() + "%";
                predicates.add(cb.or(
                        cb.like(cb.lower(root.get("email")), likePattern),
                        cb.like(cb.lower(root.get("username")), likePattern),
                        cb.like(cb.lower(root.get("fullName")), likePattern)));
            }

            if (role != null && !role.isEmpty() && !role.equals("all")) {
                predicates.add(cb.equal(root.get("role").get("name"), role));
            }

            if (status != null && !status.isEmpty() && !status.equals("all")) {
                predicates.add(cb.equal(root.get("status"), status));
            }

            return cb.and(predicates.toArray(new Predicate[0]));
        };

        return userRepository.findAll(spec, pageable).map(this::mapToDto);
    }

    public Page<UserDto> findAllByOrganization(String orgIdOrSlug, String search, String role, String status, Pageable pageable) {
        Organization organization;
        try {
            UUID orgId = UUID.fromString(orgIdOrSlug);
            organization = organizationRepository.findById(orgId)
                    .orElseThrow(() -> new RuntimeException("Organization not found: " + orgId));
        } catch (IllegalArgumentException e) {
            organization = organizationRepository.findBySlug(orgIdOrSlug)
                    .orElseThrow(() -> new RuntimeException("Organization not found: " + orgIdOrSlug));
        }

        final UUID finalOrgId = organization.getId();
        Specification<User> spec = (root, query, cb) -> {
            List<Predicate> predicates = new ArrayList<>();
            
            var subquery = query.subquery(UUID.class);
            var omRoot = subquery.from(OrganizationMember.class);
            subquery.select(omRoot.get("user").get("id"))
                    .where(
                            cb.equal(omRoot.get("user"), root),
                            cb.equal(omRoot.get("organization").get("id"), finalOrgId)
                    );
            predicates.add(cb.or(
                    cb.equal(root.get("organization").get("id"), finalOrgId),
                    cb.exists(subquery)
            ));

            if (search != null && !search.isEmpty()) {
                String likePattern = "%" + search.toLowerCase() + "%";
                predicates.add(cb.or(
                        cb.like(cb.lower(root.get("email")), likePattern),
                        cb.like(cb.lower(root.get("username")), likePattern),
                        cb.like(cb.lower(root.get("fullName")), likePattern)));
            }

            if (role != null && !role.isEmpty() && !role.equals("all")) {
                predicates.add(cb.equal(root.get("role").get("name"), role));
            }

            if (status != null && !status.isEmpty() && !status.equals("all")) {
                predicates.add(cb.equal(root.get("status"), status));
            }

            return cb.and(predicates.toArray(new Predicate[0]));
        };

        return userRepository.findAll(spec, pageable).map(u -> mapToDto(u, finalOrgId));
    }

    @Transactional
    public UserDto updateProfile(UUID id, String fullName, String email, String avatarUrl) {
        return updateProfile(id, fullName, email, avatarUrl, null);
    }

    @Transactional
    public UserDto updateProfile(UUID id, String fullName, String email, String avatarUrl, String phone) {
        User user = userRepository.findById(id)
                .orElseThrow(() -> new RuntimeException("User not found"));

        String oldEmail = user.getEmail();

        if (fullName != null && !fullName.trim().isEmpty()) {
            user.setFullName(fullName);
        }
        if (email != null && !email.trim().isEmpty()) {
            String trimmedEmail = email.trim();
            if (!trimmedEmail.equalsIgnoreCase(oldEmail)) {
                // If user changes email back to their secondary email, clear the secondary email
                if (trimmedEmail.equalsIgnoreCase(user.getSecondaryEmail())) {
                    user.setSecondaryEmail(null);
                } else if (user.getSecondaryEmail() == null) {
                    // Only set secondary email if it wasn't already set, to preserve original registration email
                    user.setSecondaryEmail(oldEmail);
                }
                user.setEmail(trimmedEmail);
            }
        }
        if (avatarUrl != null) {
            String trimmedAvatar = avatarUrl.trim();
            if (trimmedAvatar.isEmpty()) {
                user.setAvatarUrl(null);
            } else if (trimmedAvatar.startsWith("/api/v1/users/") || trimmedAvatar.startsWith("https://")) {
                user.setAvatarUrl(trimmedAvatar);
            } else {
                throw new IllegalArgumentException("Avatar URL must use HTTPS or internal authenticated avatar path.");
            }
        }
        if (phone != null) {
            user.setPhone(phone.trim().isEmpty() ? null : phone.trim());
        }

        String firstName = "";
        String lastName = "";
        if (user.getFullName() != null) {
            String[] parts = user.getFullName().split(" ", 2);
            firstName = parts[0];
            lastName = parts.length > 1 ? parts[1] : "";
        }

        // Sync name and primary email changes to Keycloak using the updated email
        String targetRealm = resolveKeycloakRealm(user.getOrganization());
        try {
            keycloakAdminService.updateUserProfileInRealm(targetRealm, user.getId().toString(), user.getEmail(), firstName, lastName);
        } catch (Exception e) {
            log.warn("Failed to sync profile change to Keycloak in realm {}: {}", targetRealm, e.getMessage());
        }

        return mapToDto(userRepository.save(user));
    }

    private UserDto mapToDto(User user) {
        return mapToDto(user, null);
    }

    private UserDto mapToDto(User user, UUID contextOrgId) {
        List<UserDto.ProjectRoleDto> projectRoles = new ArrayList<>();
        
        if (user.getProjectMembers() != null) {
            projectRoles = user.getProjectMembers().stream()
                .filter(pm -> pm.getProject() != null && pm.getRole() != null)
                .map(pm -> UserDto.ProjectRoleDto.builder()
                        .projectId(pm.getProject().getId())
                        .projectName(pm.getProject().getName())
                        .roleName(pm.getRole().getName())
                        .roleDisplayName(pm.getRole().getDisplayName())
                        .build())
                .collect(Collectors.toList());
        }

        // Resolve authoritative role & membership status for the active organization
        UUID activeOrgId = contextOrgId != null ? contextOrgId : com.company.ftthgis.config.tenant.OrganizationContext.getOrganizationId();
        if (activeOrgId == null && user.getOrganization() != null) {
            activeOrgId = user.getOrganization().getId();
        }

        Role effectiveRole = user.getRole();
        String effectiveStatus = user.getStatus() != null ? user.getStatus() : "ACTIVE";
        if (organizationMemberRepository != null && user.getId() != null && activeOrgId != null) {
            try {
                var memberOpt = organizationMemberRepository.findByUserIdAndOrganizationId(user.getId(), activeOrgId);
                if (memberOpt.isPresent()) {
                    var member = memberOpt.get();
                    if (member.getStatus() != null && !member.getStatus().isBlank()) {
                        effectiveStatus = member.getStatus().toUpperCase(java.util.Locale.ROOT);
                    }
                    if (member.getRole() != null) {
                        effectiveRole = member.getRole();
                    } else if (member.getRoleName() != null && !member.getRoleName().isBlank()) {
                        String mRoleName = member.getRoleName();
                        final UUID lookupOrgId = activeOrgId;
                        effectiveRole = roleRepository.findByNameAndOrganizationId(mRoleName, lookupOrgId)
                                .or(() -> roleRepository.findByName(mRoleName))
                                .orElse(effectiveRole);
                    }
                }
            } catch (Exception e) {
                log.debug("Could not resolve effective role from organization_members for user {}: {}", user.getId(), e.getMessage());
            }
        }

        if (effectiveRole != null && (effectiveRole.isSystemRole() || effectiveRole.getOrganization() == null) && activeOrgId != null && roleRepository != null) {
            Role customClone = roleRepository.findByNameAndOrganizationId(effectiveRole.getName(), activeOrgId).orElse(null);
            if (customClone != null) {
                effectiveRole = customClone;
            }
        }

        // Collect permission codes from the user's effective role + all project-specific roles (Union Set)
        Set<String> permissionsSet = new LinkedHashSet<>();

        if (effectiveRole != null && effectiveRole.getPermissions() != null) {
            effectiveRole.getPermissions().forEach(p -> permissionsSet.add(p.getCode()));
        }

        if (user.getProjectMembers() != null) {
            user.getProjectMembers().forEach(pm -> {
                if (pm.getRole() != null && pm.getRole().getPermissions() != null) {
                    pm.getRole().getPermissions().forEach(p -> permissionsSet.add(p.getCode()));
                }
            });
        }

        // Jika request berlangsung dalam sesi impersonasi yang valid (AuditContext.isImpersonating == true),
        // sertakan seluruh GrantedAuthority operasional tenant yang telah di-enrich oleh ImpersonationContextFilter
        if (com.company.ftthgis.config.tenant.AuditContext.isImpersonating()) {
            org.springframework.security.core.Authentication auth = 
                    org.springframework.security.core.context.SecurityContextHolder.getContext().getAuthentication();
            if (auth != null && auth.getAuthorities() != null) {
                auth.getAuthorities().forEach(a -> {
                    String authStr = a.getAuthority();
                    if (!authStr.startsWith("ROLE_") && !authStr.startsWith("system.")) {
                        permissionsSet.add(authStr);
                    }
                });
            }
        }

        List<UserDto.UserMembershipDto> memberships = new ArrayList<>();
        if (organizationMemberRepository != null && user.getId() != null) {
            try {
                memberships = organizationMemberRepository.findAllWorkspacesByUserId(user.getId())
                    .stream()
                    .map(om -> UserDto.UserMembershipDto.builder()
                        .organizationId(om.getOrganization() != null ? om.getOrganization().getId() : null)
                        .organizationName(om.getOrganization() != null ? om.getOrganization().getName() : null)
                        .organizationSlug(om.getOrganization() != null ? om.getOrganization().getSlug() : null)
                        .roleName(om.getRoleName() != null ? om.getRoleName() : (om.getRole() != null ? om.getRole().getName() : "viewer"))
                        .status(om.getStatus())
                        .isDefault(om.isDefault())
                        .joinedAt(om.getJoinedAt())
                        .build())
                    .collect(Collectors.toList());
            } catch (Exception e) {
                log.debug("Could not load organization memberships for user {}: {}", user.getId(), e.getMessage());
            }
        }

        if (memberships.isEmpty() && user.getOrganization() != null) {
            memberships.add(UserDto.UserMembershipDto.builder()
                .organizationId(user.getOrganization().getId())
                .organizationName(user.getOrganization().getName())
                .organizationSlug(user.getOrganization().getSlug())
                .roleName(user.getRole() != null ? user.getRole().getName() : "viewer")
                .status(user.getStatus())
                .isDefault(true)
                .joinedAt(user.getCreatedAt())
                .build());
        }

        boolean isEmailVerified = "ACTIVE".equalsIgnoreCase(effectiveStatus)
                && !"INVITED".equalsIgnoreCase(user.getStatus())
                && !"PENDING".equalsIgnoreCase(user.getStatus());

        return UserDto.builder()
                .id(user.getId())
                .email(user.getEmail())
                .secondaryEmail(user.getSecondaryEmail())
                .username(user.getUsername())
                .fullName(user.getFullName())
                .phone(user.getPhone())
                .jobTitle(user.getJobTitle())
                .lastLoginAt(user.getLastLoginAt())
                .lastLoginIp(user.getLastLoginIp())
                .mfaEnabled(user.isMfaEnabled())
                .timezone(user.getTimezone())
                .locale(user.getLocale())
                .avatarUrl(user.getAvatarUrl())
                .status(effectiveStatus)
                .emailVerified(isEmailVerified)
                .roleId(effectiveRole != null ? effectiveRole.getId() : null)
                .roleName(effectiveRole != null ? effectiveRole.getName() : "USER")
                .roleDisplayName(effectiveRole != null ? effectiveRole.getDisplayName() : "User")
                .roleCode(effectiveRole != null ? effectiveRole.getCode() : null)
                .organizationName(user.getOrganization() != null ? user.getOrganization().getName() : null)
                .organizationId(user.getOrganization() != null ? user.getOrganization().getId() : null)
                .organizationSlug(user.getOrganization() != null ? user.getOrganization().getSlug() : null)
                .createdAt(user.getCreatedAt())
                .updatedAt(user.getUpdatedAt())
                .projectRoles(projectRoles)
                .permissions(new ArrayList<>(permissionsSet))
                .memberships(memberships)
                .build();
    }

    @Transactional
    @AuditRequired(action = "USER_VERIFICATION_RESENT", resourceType = "USER", resourceIdExpression = "#userId.toString()", scope = "ORGANIZATION", category = "IAM")
    public UserDto resendVerification(UUID userId, String actorId) {
        final User user = userRepository.findById(userId)
                .orElseThrow(() -> new java.util.NoSuchElementException("User not found: " + userId));

        assertCallerCanManageTargetUser(user);

        if (user.getEmail() == null || user.getEmail().isBlank()) {
            throw new IllegalStateException("User does not have a valid email address");
        }

        final Organization org = user.getOrganization();
        User updatedUser = user;
        if (org != null && organizationMemberRepository != null) {
            OrganizationMember member = organizationMemberRepository
                    .findByUserIdAndOrganizationId(user.getId(), org.getId())
                    .orElseGet(() -> {
                        Role r = user.getRole();
                        return OrganizationMember.builder()
                                .user(user)
                                .organization(org)
                                .role(r)
                                .roleName(r != null ? r.getName() : "viewer")
                                .status("INVITED")
                                .isDefault(true)
                                .build();
                    });
            String newToken = UUID.randomUUID().toString().replace("-", "");
            if (!"ACTIVE".equalsIgnoreCase(member.getStatus())) {
                member.setStatus("INVITED");
            }
            member.setInvitationToken(newToken);
            member.setInvitationExpiresAt(java.time.LocalDateTime.now().plusHours(48));
            organizationMemberRepository.save(member);

            if (!"ACTIVE".equalsIgnoreCase(user.getStatus())) {
                user.setStatus("INVITED");
                updatedUser = userRepository.save(user);
            }

            dispatchWorkspaceVerificationEmail(org, user.getEmail(), newToken);
            log.info("✉️ Resent workspace verification email to {} in org {} by {}", user.getEmail(), org.getSlug(), actorId);
        } else {
            if (!"ACTIVE".equalsIgnoreCase(user.getStatus())) {
                user.setStatus("INVITED");
                updatedUser = userRepository.save(user);
            }
            String roleDisplay = user.getRole() != null ? user.getRole().getDisplayName() : "Platform Staff";
            dispatchPlatformVerificationEmail(user.getEmail(), user.getFullName(), roleDisplay);
            log.info("✉️ Resent platform verification email to {} by {}", user.getEmail(), actorId);
        }

        return mapToDto(updatedUser);
    }

    private void dispatchWorkspaceVerificationEmail(Organization org, String email, String token) {
        if (emailService == null || org == null || email == null) {
            return;
        }
        try {
            String domain = org.getSlug() + ".kdua.net";
            String inviteUrl = "https://" + domain + "/invite/accept?token=" + token;
            String subject = "[K2NET] Undangan Bergabung ke Workspace ISP: " + org.getName();
            String html = String.format("""
                <div style="font-family: sans-serif; background: #09090b; color: #fafafa; padding: 32px; border-radius: 12px; max-width: 540px; margin: 0 auto;">
                    <div style="font-size: 13px; color: #10b981; font-weight: 700; letter-spacing: 1px; margin-bottom: 16px;">K2NET • FTTH GIS ENTERPRISE</div>
                    <h2 style="font-size: 20px; font-weight: 700; margin-bottom: 12px;">Undangan Kolaborasi Workspace</h2>
                    <p style="font-size: 14px; color: #a1a1aa; line-height: 1.6; margin-bottom: 24px;">
                        Anda telah diundang untuk bergabung mengelola infrastruktur jaringan fiber optik pada workspace <strong>%s</strong> (<code>%s</code>).
                    </p>
                    <div style="text-align: center; margin: 32px 0;">
                        <a href="%s" style="background: #10b981; color: #000000; text-decoration: none; padding: 12px 28px; border-radius: 8px; font-weight: 700; font-size: 14px; display: inline-block;">
                            Terima Undangan &amp; Verifikasi Email
                        </a>
                    </div>
                    <p style="font-size: 12px; color: #71717a; line-height: 1.5;">
                        Tautan ini bersifat rahasia dan berlaku selama 48 jam.
                    </p>
                </div>
                """, org.getName(), domain, inviteUrl);
            emailService.sendEmail(email, subject, html);
        } catch (Exception e) {
            log.warn("Failed to dispatch workspace verification email to {}: {}", email, e.getMessage());
        }
    }

    private void dispatchPlatformVerificationEmail(String email, String fullName, String roleDisplay) {
        if (emailService == null || email == null) {
            return;
        }
        try {
            String consoleUrl = "https://system-gis.kdua.net/auth/console/login";
            String subject = "[K2NET Control Plane] Undangan & Verifikasi Akses Staf Platform";
            String name = (fullName != null && !fullName.isBlank()) ? fullName : email;
            String role = (roleDisplay != null && !roleDisplay.isBlank()) ? roleDisplay : "Platform Staff";
            String html = String.format("""
                <div style="font-family: sans-serif; background: #09090b; color: #fafafa; padding: 32px; border-radius: 12px; max-width: 540px; margin: 0 auto;">
                    <div style="font-size: 13px; color: #fafafa; font-weight: 700; letter-spacing: 1px; margin-bottom: 16px;">K2NET • PLATFORM CONTROL PLANE</div>
                    <h2 style="font-size: 20px; font-weight: 700; margin-bottom: 12px;">Verifikasi Akun Staf Platform</h2>
                    <p style="font-size: 14px; color: #a1a1aa; line-height: 1.6; margin-bottom: 24px;">
                        Halo <strong>%s</strong>, akun staf Control Plane Anda telah didaftarkan dengan peran <strong>%s</strong>. Silakan masuk melalui konsol administrasi resmi K2NET untuk mengaktifkan sesi dan MFA Anda.
                    </p>
                    <div style="text-align: center; margin: 32px 0;">
                        <a href="%s" style="background: #fafafa; color: #09090b; text-decoration: none; padding: 12px 28px; border-radius: 8px; font-weight: 700; font-size: 14px; display: inline-block;">
                            Buka Control Plane Console
                        </a>
                    </div>
                </div>
                """, name, role, consoleUrl);
            emailService.sendEmail(email, subject, html);
        } catch (Exception e) {
            log.warn("Failed to dispatch platform verification email to {}: {}", email, e.getMessage());
        }
    }

    public List<String> getUserSocialIdentities(UUID userId) {
        User user = userRepository.findById(userId)
                .orElseThrow(() -> new RuntimeException("User not found: " + userId));
        String realm = resolveKeycloakRealm(user.getOrganization());
        return keycloakAdminService.getUserFederatedIdentities(realm, userId.toString()).stream()
                .map(identity -> identity.getIdentityProvider()) // e.g., "google", "github"
                .collect(Collectors.toList());
    }

    public List<java.util.Map<String, String>> getUserSocialIdentitiesDetailed(UUID userId) {
        User user = userRepository.findById(userId)
                .orElseThrow(() -> new RuntimeException("User not found: " + userId));
        String realm = resolveKeycloakRealm(user.getOrganization());
        return keycloakAdminService.getUserFederatedIdentities(realm, userId.toString()).stream()
                .map(identity -> {
                    java.util.Map<String, String> map = new java.util.HashMap<>();
                    map.put("provider", identity.getIdentityProvider() != null ? identity.getIdentityProvider() : "");
                    map.put("userId", identity.getUserId() != null ? identity.getUserId() : "");
                    map.put("userName", identity.getUserName() != null ? identity.getUserName() : "");
                    return map;
                })
                .collect(Collectors.toList());
    }

    @Transactional
    public void disconnectSocialIdentity(UUID userId, String provider) {
        User user = userRepository.findById(userId)
                .orElseThrow(() -> new RuntimeException("User not found: " + userId));
        String realm = resolveKeycloakRealm(user.getOrganization());
        
        // 1. Remove federated identity from Keycloak
        keycloakAdminService.removeUserFederatedIdentity(realm, userId.toString(), provider);

        // 2. Revert primary email back to secondary email if it exists
        String currentEmail = user.getEmail();
        String backupEmail = user.getSecondaryEmail();
        
        if (backupEmail != null && !backupEmail.isEmpty() && !currentEmail.equalsIgnoreCase(backupEmail)) {
            log.info("Reverting primary email from {} to secondary email {} due to social disconnect of {}", 
                    currentEmail, backupEmail, provider);
            user.setEmail(backupEmail);
            user.setSecondaryEmail(null);
            userRepository.save(user);

            // Sync the reverted email back to Keycloak
            String firstName = "";
            String lastName = "";
            if (user.getFullName() != null) {
                String[] parts = user.getFullName().split(" ", 2);
                firstName = parts[0];
                lastName = parts.length > 1 ? parts[1] : "";
            }
            try {
                keycloakAdminService.updateUserProfileInRealm(realm, user.getId().toString(), backupEmail, firstName, lastName);
                log.info("Successfully updated Keycloak email to {} after social disconnect", backupEmail);
            } catch (Exception e) {
                log.error("Failed to update Keycloak email to {} during social disconnect: {}", backupEmail, e.getMessage());
            }
        }
    }

    @Transactional
    public void linkSocialIdentity(UUID currentUserId, String provider, String code, String redirectUri) {
        User user = userRepository.findById(currentUserId)
                .orElseThrow(() -> new RuntimeException("User not found: " + currentUserId));
        String realm = resolveKeycloakRealm(user.getOrganization());

        try {
            java.net.http.HttpClient client = java.net.http.HttpClient.newHttpClient();
            String requestBody = "grant_type=authorization_code" +
                    "&code=" + java.net.URLEncoder.encode(code, java.nio.charset.StandardCharsets.UTF_8) +
                    "&redirect_uri=" + java.net.URLEncoder.encode(redirectUri, java.nio.charset.StandardCharsets.UTF_8) +
                    "&client_id=" + java.net.URLEncoder.encode(clientId, java.nio.charset.StandardCharsets.UTF_8) +
                    "&client_secret=" + java.net.URLEncoder.encode(clientSecret, java.nio.charset.StandardCharsets.UTF_8);

            java.net.http.HttpRequest request = java.net.http.HttpRequest.newBuilder()
                    .uri(java.net.URI.create(keycloakInternalUrl + "/realms/" + realm + "/protocol/openid-connect/token"))
                    .header("Content-Type", "application/x-www-form-urlencoded")
                    .header("X-Forwarded-Host", "auth-gis.kdua.net")
                    .header("X-Forwarded-Proto", "https")
                    .POST(java.net.http.HttpRequest.BodyPublishers.ofString(requestBody))
                    .build();

            java.net.http.HttpResponse<String> response = client.send(request, java.net.http.HttpResponse.BodyHandlers.ofString());

            if (response.statusCode() != 200) {
                log.error("Keycloak token exchange failed with status {}: {}", response.statusCode(), response.body());
                throw new RuntimeException("Keycloak token exchange failed: " + response.body());
            }

            com.fasterxml.jackson.databind.JsonNode node = objectMapper.readTree(response.body());
            String accessToken = node.get("access_token").asText();

            String[] parts = accessToken.split("\\.");
            if (parts.length < 2) {
                throw new RuntimeException("Invalid token format from Keycloak");
            }
            String payload = new String(java.util.Base64.getUrlDecoder().decode(parts[1]), java.nio.charset.StandardCharsets.UTF_8);
            com.fasterxml.jackson.databind.JsonNode payloadNode = objectMapper.readTree(payload);
            String oauthUserId = payloadNode.get("sub").asText();

            log.info("Token exchange successful. Current user: {}, OAuth user: {}", currentUserId, oauthUserId);

            if (!oauthUserId.equals(currentUserId.toString())) {
                List<org.keycloak.representations.idm.FederatedIdentityRepresentation> federatedIdentities = 
                        keycloakAdminService.getUserFederatedIdentities(realm, oauthUserId);
                
                org.keycloak.representations.idm.FederatedIdentityRepresentation targetIdentity = federatedIdentities.stream()
                        .filter(fi -> provider.equalsIgnoreCase(fi.getIdentityProvider()))
                        .findFirst()
                        .orElse(null);

                if (targetIdentity != null) {
                    keycloakAdminService.addFederatedIdentity(realm, currentUserId.toString(), provider, targetIdentity);
                    keycloakAdminService.deleteUser(realm, oauthUserId);
                    log.info("Successfully linked {} identity and cleaned up duplicate user {}", provider, oauthUserId);
                } else {
                    log.warn("No federated identity found for provider {} on temporary user {}", provider, oauthUserId);
                    throw new RuntimeException("No federated identity found on oauth user");
                }
            } else {
                log.info("Social identity for provider {} was already linked directly", provider);
            }

        } catch (Exception e) {
            log.error("Failed to link social identity: {}", e.getMessage(), e);
            throw new RuntimeException("Failed to link social identity: " + e.getMessage());
        }
    }
}
