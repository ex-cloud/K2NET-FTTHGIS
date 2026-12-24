package com.company.ftthgis.security;

import com.company.ftthgis.api.analytics.BOQController;
import com.company.ftthgis.api.file.FileController;
import com.company.ftthgis.api.network.*;
import com.company.ftthgis.api.system.DeviceVerificationController;
import com.company.ftthgis.api.tenant.*;
import com.company.ftthgis.api.user.UserController;
import com.company.ftthgis.api.user.UserWorkspaceController;
import com.company.ftthgis.config.security.ApiTokenPrincipal;
import com.company.ftthgis.config.security.SpatialSecurityEvaluator;
import com.company.ftthgis.config.security.TenantSecurity;
import com.company.ftthgis.config.tenant.ImpersonationContextFilter;
import com.company.ftthgis.config.tenant.OrganizationContext;
import com.company.ftthgis.config.tenant.TenantContext;
import com.company.ftthgis.controller.auth.AuthController;
import com.company.ftthgis.domain.analytics.controller.AnalyticsController;
import com.company.ftthgis.domain.network.dto.FiberCoreDto;
import com.company.ftthgis.domain.network.entity.FiberCable;
import com.company.ftthgis.domain.network.entity.FiberCore;
import com.company.ftthgis.domain.network.entity.SplitterPort;
import com.company.ftthgis.domain.network.repository.*;
import com.company.ftthgis.domain.network.service.FiberCoreService;
import com.company.ftthgis.domain.network.service.NetworkAssetService;
import com.company.ftthgis.domain.network.service.OltTelemetryService;
import com.company.ftthgis.domain.network.service.SplitterPortService;
import com.company.ftthgis.domain.task.entity.Task;
import com.company.ftthgis.domain.task.entity.TaskScope;
import com.company.ftthgis.domain.task.repository.TaskRepository;
import com.company.ftthgis.domain.task.service.TaskService;
import com.company.ftthgis.domain.tenant.dto.ImpersonationSessionCache;
import com.company.ftthgis.domain.tenant.entity.Organization;
import com.company.ftthgis.domain.tenant.entity.Project;
import com.company.ftthgis.domain.tenant.entity.SubscriptionPlan;
import com.company.ftthgis.domain.tenant.repository.*;
import com.company.ftthgis.domain.tenant.service.ImpersonationService;
import com.company.ftthgis.domain.user.entity.Permission;
import com.company.ftthgis.domain.user.entity.Role;
import com.company.ftthgis.domain.user.entity.User;
import com.company.ftthgis.domain.user.repository.PermissionRepository;
import com.company.ftthgis.domain.user.repository.RoleRepository;
import com.company.ftthgis.domain.user.repository.UserRepository;
import com.company.ftthgis.service.ConfigurableUserService;
import com.company.ftthgis.service.ProjectZoneService;
import com.company.ftthgis.service.RolePermissionService;
import com.company.ftthgis.service.TenantBrandingService;
import com.company.ftthgis.service.organization.OrganizationDirectoryService;
import com.company.ftthgis.util.RandomSlugGenerator;
import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.persistence.EntityNotFoundException;
import jakarta.servlet.FilterChain;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.data.redis.core.RedisTemplate;
import org.springframework.data.redis.core.ValueOperations;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.security.oauth2.server.resource.authentication.JwtAuthenticationToken;
import org.springframework.test.util.ReflectionTestUtils;

import java.lang.reflect.Method;
import java.time.Instant;
import java.util.*;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.*;

/**
 * Fase 4 Cybersecurity Regression Suite (Agent Editor 1 — BUG-SEC-F4-01..12).
 * Verifies Multi-Tenant Isolation (BOLA/IDOR), BFLA, Mass Assignment, Scope Air-Gap,
 * PAT/Scoped Token boundaries, and Impersonation Relay Cryptographic Binding.
 */
class Fase4MultiTenantIsolationSecurityTest {

    private static final UUID ORG_A_ID = UUID.fromString("11111111-1111-1111-1111-111111111111");
    private static final UUID ORG_B_ID = UUID.fromString("22222222-2222-2222-2222-222222222222");
    private static final UUID USER_A_ID = UUID.fromString("aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa");
    private static final UUID USER_B_ID = UUID.fromString("bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb");
    private static final UUID SUPER_ADMIN_ID = UUID.fromString("99999999-9999-9999-9999-999999999999");

    @AfterEach
    void tearDown() {
        SecurityContextHolder.clearContext();
        OrganizationContext.clear();
        TenantContext.clear();
    }

    private void authenticateTenantUser(UUID userId, UUID orgId, String slug, String... authorities) {
        Jwt jwt = Jwt.withTokenValue("mock-tenant-jwt")
                .header("alg", "RS256")
                .issuer("https://auth-gis.kdua.net/realms/k2net-tenants")
                .subject(userId.toString())
                .claim("organization_id", orgId.toString())
                .claim("tenant_slug", slug)
                .issuedAt(Instant.now())
                .expiresAt(Instant.now().plusSeconds(300))
                .build();
        List<SimpleGrantedAuthority> auths = Arrays.stream(authorities).map(SimpleGrantedAuthority::new).toList();
        SecurityContextHolder.getContext().setAuthentication(new JwtAuthenticationToken(jwt, auths, userId.toString()));
        OrganizationContext.setOrganizationId(orgId);
    }

    // ─── BUG-SEC-F4-01: Cross-Tenant User Takeover & Role Escalation ─────────

    @Test
    @DisplayName("BUG-SEC-F4-01: Tenant admin cannot reset password of another tenant's user or platform super_admin")
    void tenantAdminCannotResetCrossTenantOrPlatformUserPassword() {
        UserRepository userRepo = mock(UserRepository.class);
        OrganizationMemberRepository memberRepo = mock(OrganizationMemberRepository.class);
        ConfigurableUserService svc = new ConfigurableUserService(
                mock(RoleRepository.class), null, userRepo, null, null, null, memberRepo, null, null, null, null, null);

        Organization orgB = Organization.builder().id(ORG_B_ID).slug("pentest-b").build();
        User victimTenantB = User.builder().id(USER_B_ID).email("admin@pentest-b.test").organization(orgB).build();
        Role sysRole = Role.builder().id(1L).name("super_admin").scope("SYSTEM").build();
        User superAdmin = User.builder().id(SUPER_ADMIN_ID).email("superadmin@example.com").organization(null).role(sysRole).build();

        when(userRepo.findById(USER_B_ID)).thenReturn(Optional.of(victimTenantB));
        when(userRepo.findById(SUPER_ADMIN_ID)).thenReturn(Optional.of(superAdmin));
        when(memberRepo.findByUserIdAndOrganizationId(any(), eq(ORG_A_ID))).thenReturn(Optional.empty());

        authenticateTenantUser(USER_A_ID, ORG_A_ID, "pentest-a", "ROLE_admin", "users.manage");

        assertThatThrownBy(() -> svc.resetPassword(USER_B_ID, "StrongPass!123", false, USER_A_ID.toString()))
                .isInstanceOf(AccessDeniedException.class);
        assertThatThrownBy(() -> svc.resetPassword(SUPER_ADMIN_ID, "StrongPass!123", false, USER_A_ID.toString()))
                .isInstanceOf(AccessDeniedException.class);
    }

    @Test
    @DisplayName("BUG-SEC-F4-01: Tenant admin cannot escalate own user to SYSTEM role super_admin via updateUser")
    void tenantAdminCannotEscalateToSystemRole() {
        UserRepository userRepo = mock(UserRepository.class);
        RoleRepository roleRepo = mock(RoleRepository.class);
        OrganizationMemberRepository memberRepo = mock(OrganizationMemberRepository.class);
        ConfigurableUserService svc = new ConfigurableUserService(
                roleRepo, null, userRepo, null, null, null, memberRepo, null, null, null, null, null);

        Organization orgA = Organization.builder().id(ORG_A_ID).slug("pentest-a").build();
        Role viewerRole = Role.builder().id(4L).name("viewer").scope("TENANT").build();
        Role superAdminRole = Role.builder().id(1L).name("super_admin").scope("SYSTEM").isSystemRole(true).build();
        User targetInOrgA = User.builder().id(USER_A_ID).email("u@pentest-a.test").organization(orgA).role(viewerRole).status("ACTIVE").build();

        when(userRepo.findById(USER_A_ID)).thenReturn(Optional.of(targetInOrgA));
        when(roleRepo.findByNameAndOrganizationId("super_admin", ORG_A_ID)).thenReturn(Optional.empty());
        when(roleRepo.findByName("super_admin")).thenReturn(Optional.of(superAdminRole));

        authenticateTenantUser(USER_A_ID, ORG_A_ID, "pentest-a", "ROLE_admin", "users.manage");

        assertThatThrownBy(() -> svc.updateUser(USER_A_ID, "Hacker", "super_admin", "ACTIVE", "esc", null, null, USER_A_ID.toString()))
                .isInstanceOf(AccessDeniedException.class)
                .hasMessageContaining("SYSTEM");
    }

    @Test
    @DisplayName("BUG-SEC-F4-01: UserController.resetPassword does not rely on bare hasRole('admin')")
    void userControllerResetPasswordUsesExplicitPermission() throws NoSuchMethodException {
        Method m = UserController.class.getMethod("resetPassword", UUID.class, UserController.ResetPasswordRequest.class, Jwt.class);
        PreAuthorize ann = m.getAnnotation(PreAuthorize.class);
        assertThat(ann).isNotNull();
        assertThat(ann.value()).doesNotContain("hasRole('admin')");
        assertThat(ann.value()).contains("users.manage");
    }

    // ─── BUG-SEC-F4-02: Org Invitations & Backup Export BFLA ─────────────────

    @Test
    @DisplayName("BUG-SEC-F4-02: OrganizationController invitations & exports enforce isOwner AND permission")
    void organizationControllerEnforcesOwnershipAndPermission() throws Exception {
        Method invite = Arrays.stream(OrganizationController.class.getDeclaredMethods())
                .filter(m -> m.getName().equals("inviteMemberAlias")).findFirst().orElseThrow();
        String inviteExpr = invite.getAnnotation(PreAuthorize.class).value();
        assertThat(inviteExpr).contains("@tenantSecurity.isOwner(#slug) and @tenantSecurity.hasEffectivePermission('members.invite')");

        for (String name : List.of("exportBackup", "exportSpatial", "getSnapshots")) {
            Method m = Arrays.stream(OrganizationController.class.getDeclaredMethods())
                    .filter(method -> method.getName().equals(name)).findFirst().orElseThrow();
            String expr = m.getAnnotation(PreAuthorize.class).value();
            assertThat(expr).contains("@tenantSecurity.isOwner(#idOrSlug) and");
        }
    }

    // ─── BUG-SEC-F4-03: Mass Assignment Self-Upgrade Plan & Reserved Slug ────

    @Test
    @DisplayName("BUG-SEC-F4-03: Tenant admin cannot self-upgrade to ENTERPRISE or unsuspend via updateOrganization")
    void tenantAdminCannotSelfUpgradeSubscriptionPlanOrStatus() {
        OrganizationRepository orgRepo = mock(OrganizationRepository.class);
        TenantSecurity tenantSecurity = mock(TenantSecurity.class);
        RandomSlugGenerator slugGen = new RandomSlugGenerator();
        OrganizationDirectoryService svc = new OrganizationDirectoryService(
                orgRepo, mock(UserRepository.class), mock(OrganizationSlugAliasRepository.class),
                slugGen, tenantSecurity, null, mock(SubscriptionPlanRepository.class),
                null, null, null, null, null);

        SubscriptionPlan freePlan = new SubscriptionPlan();
        freePlan.setName("FREE");
        Organization orgA = Organization.builder().id(ORG_A_ID).slug("pentest-a").name("Pentest A")
                .status(Organization.OrganizationStatus.SUSPENDED).subscriptionPlan(freePlan).build();

        when(tenantSecurity.isOwner("pentest-a")).thenReturn(true);
        when(orgRepo.findBySlug("pentest-a")).thenReturn(Optional.of(orgA));

        authenticateTenantUser(USER_A_ID, ORG_A_ID, "pentest-a", "ROLE_admin", "organizations.update");

        SubscriptionPlan enterpriseReq = new SubscriptionPlan();
        enterpriseReq.setName("ENTERPRISE");
        Organization payloadPlan = Organization.builder().subscriptionPlan(enterpriseReq).build();
        assertThatThrownBy(() -> svc.updateOrganization("pentest-a", payloadPlan))
                .isInstanceOf(AccessDeniedException.class);

        Organization payloadStatus = Organization.builder().status(Organization.OrganizationStatus.ACTIVE).build();
        assertThatThrownBy(() -> svc.updateOrganization("pentest-a", payloadStatus))
                .isInstanceOf(AccessDeniedException.class);

        Organization payloadReservedSlug = Organization.builder().slug("admin").build();
        assertThatThrownBy(() -> svc.updateOrganization("pentest-a", payloadReservedSlug))
                .isInstanceOf(IllegalArgumentException.class);
    }

    // ─── BUG-SEC-F4-04: Cross-Tenant Branding Takeover ───────────────────────

    @Test
    @DisplayName("BUG-SEC-F4-04: Tenant user cannot read or overwrite another tenant's branding via ?slug=")
    void tenantCannotHijackOtherTenantBrandingViaSlugParam() {
        TenantBrandingController controller = new TenantBrandingController(
                mock(TenantBrandingService.class), mock(OrganizationRepository.class), mock(UserRepository.class));
        TenantSecurity tenantSecurity = mock(TenantSecurity.class);
        when(tenantSecurity.isOwner("ops")).thenReturn(false);
        ReflectionTestUtils.setField(controller, "tenantSecurity", tenantSecurity);

        authenticateTenantUser(USER_A_ID, ORG_A_ID, "pentest-a", "ROLE_admin", "feature.branding.whitelabel", "organizations.view");

        assertThatThrownBy(() -> controller.getTenantBranding("ops"))
                .isInstanceOf(AccessDeniedException.class);
        assertThatThrownBy(() -> controller.verifyCustomDomainDns("ops"))
                .isInstanceOf(AccessDeniedException.class);
    }

    // ─── BUG-SEC-F4-05: Audit Trail & Org Analytics SpEL AND Precedence ──────

    @Test
    @DisplayName("BUG-SEC-F4-05: TenantAuditController & OrganizationAnalyticsController enforce AND ownership guards")
    void auditAndAnalyticsControllersEnforceStrictAndGuards() throws Exception {
        for (Method m : TenantAuditController.class.getDeclaredMethods()) {
            PreAuthorize ann = m.getAnnotation(PreAuthorize.class);
            if (ann != null) {
                assertThat(ann.value()).contains("@tenantSecurity.isOwner(#slug) and");
            }
        }
        Method allStats = OrganizationAnalyticsController.class.getMethod("getAllStats");
        assertThat(allStats.getAnnotation(PreAuthorize.class).value()).doesNotContain("hasAuthority('organizations.view')");

        Method devices = OrganizationAnalyticsController.class.getMethod("getDevices", String.class);
        assertThat(devices.getAnnotation(PreAuthorize.class).value())
                .contains("@tenantSecurity.isOwner(#slug) and @tenantSecurity.hasEffectivePermission('network.view')");

        Method auditEvents = OrganizationAnalyticsController.class.getMethod("getAuditEvents", String.class, int.class);
        assertThat(auditEvents.getAnnotation(PreAuthorize.class).value())
                .contains("@tenantSecurity.isOwner(#slug) and (@tenantSecurity.hasEffectivePermission('audit.view')");
    }

    // ─── BUG-SEC-F4-06: NetworkAssetService Batch / Search / MVT Isolation ───

    @Test
    @DisplayName("BUG-SEC-F4-06: Tenant admin with network.manage.all-projects cannot batch-modify another tenant's project")
    void networkAssetBatchAccessBlocksCrossTenantEvenWithAllProjectsPerm() {
        NetworkNodeRepository nodeRepo = mock(NetworkNodeRepository.class);
        FiberCableRepository cableRepo = mock(FiberCableRepository.class);
        TenantSecurity tenantSecurity = mock(TenantSecurity.class);

        NetworkAssetService svc = new NetworkAssetService(
                mock(OLTRepository.class), mock(ODCRepository.class), mock(ODPRepository.class),
                mock(CustomerRepository.class), cableRepo, null, null, nodeRepo, null,
                mock(ProjectMemberRepository.class), null);
        ReflectionTestUtils.setField(svc, "tenantSecurity", tenantSecurity);

        UUID victimAssetId = UUID.randomUUID();
        UUID victimProjectId = UUID.randomUUID();
        when(nodeRepo.findDistinctProjectIdsByIdIn(List.of(victimAssetId))).thenReturn(Set.of(victimProjectId));
        when(cableRepo.findDistinctProjectIdsByIdIn(List.of(victimAssetId))).thenReturn(Set.of());
        when(tenantSecurity.canAccessProject(victimProjectId)).thenReturn(false);

        authenticateTenantUser(USER_A_ID, ORG_A_ID, "pentest-a", "ROLE_admin", "network.manage", "network.manage.all-projects");

        assertThatThrownBy(() -> svc.validateBatchAccess(List.of(victimAssetId)))
                .isInstanceOf(AccessDeniedException.class);

        when(tenantSecurity.isOwner("pentest-b")).thenReturn(false);
        assertThatThrownBy(() -> svc.getAllNodes("pentest-b", null))
                .isInstanceOf(AccessDeniedException.class);
        assertThatThrownBy(() -> svc.search("ODP", ORG_B_ID.toString()))
                .isInstanceOf(AccessDeniedException.class);
    }

    @Test
    @DisplayName("BUG-SEC-F4-06: MvtController fails closed (403) when non-platform caller has no tenant/project context")
    void mvtControllerFailsClosedWithoutTenantContext() {
        MvtController controller = new MvtController();
        OrganizationContext.clear();
        TenantContext.clear();
        ResponseEntity<byte[]> resp = controller.getMvt(12, 100, 200, null, null);
        assertThat(resp.getStatusCode()).isEqualTo(HttpStatus.FORBIDDEN);
    }

    // ─── BUG-SEC-F4-07: Child Resources & Analytics Isolation ────────────────

    @Test
    @DisplayName("BUG-SEC-F4-07: FiberCoreService & SplitterPortService block cross-parent IDOR, BOQ/Analytics require canAccessProject")
    void networkChildResourcesAndAnalyticsEnforceIsolation() throws Exception {
        FiberCoreRepository coreRepo = mock(FiberCoreRepository.class);
        FiberCoreService coreService = new FiberCoreService(coreRepo, mock(FiberCableRepository.class));
        UUID cableA = UUID.randomUUID();
        UUID cableB = UUID.randomUUID();
        UUID coreB = UUID.randomUUID();
        FiberCable cableEntityB = new FiberCable();
        cableEntityB.setId(cableB);
        FiberCore coreEntityB = new FiberCore();
        coreEntityB.setId(coreB);
        coreEntityB.setCable(cableEntityB);
        when(coreRepo.findById(coreB)).thenReturn(Optional.of(coreEntityB));

        assertThatThrownBy(() -> coreService.updateCore(cableA, coreB, new FiberCoreDto()))
                .isInstanceOf(AccessDeniedException.class);

        SplitterPortRepository portRepo = mock(SplitterPortRepository.class);
        SplitterPortService portService = new SplitterPortService(portRepo);
        UUID nodeA = UUID.randomUUID();
        UUID nodeB = UUID.randomUUID();
        UUID portB = UUID.randomUUID();
        SplitterPort portEntityB = new SplitterPort();
        portEntityB.setId(portB);
        portEntityB.setNodeId(nodeB);
        when(portRepo.findById(portB)).thenReturn(Optional.of(portEntityB));

        assertThatThrownBy(() -> portService.deletePort(nodeA, portB))
                .isInstanceOf(AccessDeniedException.class);

        assertThat(BOQController.class.getMethod("getProjectBOQ", UUID.class).getAnnotation(PreAuthorize.class).value())
                .contains("@tenantSecurity.canAccessProject(#projectId)");
        assertThat(AnalyticsController.class.getMethod("getDashboardStats", UUID.class).getAnnotation(PreAuthorize.class).value())
                .contains("@tenantSecurity.canAccessProject(#projectId)");

        NetworkAnalyticsController netAnalytics = new NetworkAnalyticsController(mock(ODCRepository.class), null);
        OrganizationContext.clear();
        TenantContext.clear();
        assertThatThrownBy(() -> netAnalytics.getStats(null)).isInstanceOf(AccessDeniedException.class);

        OltTelemetryService oltService = new OltTelemetryService(mock(OLTRepository.class), null, new ObjectMapper());
        assertThatThrownBy(oltService::getOltTelemetrySummary).isInstanceOf(AccessDeniedException.class);
    }

    // ─── BUG-SEC-F4-08: ProjectZone Cross-Tenant BOLA ────────────────────────

    @Test
    @DisplayName("BUG-SEC-F4-08: ProjectZoneController & ProjectZoneService block cross-tenant project access")
    void projectZoneBlocksCrossTenantProject() {
        for (Method m : ProjectZoneController.class.getDeclaredMethods()) {
            PreAuthorize ann = m.getAnnotation(PreAuthorize.class);
            if (ann != null) {
                assertThat(ann.value()).contains("@tenantSecurity.canAccessProject(#projectId)");
            }
        }

        ProjectRepository projectRepo = mock(ProjectRepository.class);
        ProjectZoneService svc = new ProjectZoneService(
                mock(ProjectZoneRepository.class), projectRepo, null, null, null, null);
        UUID projectBId = UUID.randomUUID();
        Organization orgB = Organization.builder().id(ORG_B_ID).slug("pentest-b").build();
        Project projectB = Project.builder().id(projectBId).name("Proj B").organization(orgB).build();
        when(projectRepo.findById(projectBId)).thenReturn(Optional.of(projectB));

        OrganizationContext.setOrganizationId(ORG_A_ID);
        assertThatThrownBy(() -> svc.getZonesByProject(projectBId))
                .isInstanceOf(AccessDeniedException.class);
    }

    // ─── BUG-SEC-F4-09: RolePermissionService Scope Air-Gap & PAT Fail-Close ─

    @Test
    @DisplayName("BUG-SEC-F4-09: Tenant cannot leak SYSTEM permissions via ?scope=SYSTEM and PAT cannot mutate roles")
    void rolePermissionServiceEnforcesScopeAirGapAndRejectsPatMutations() {
        RoleRepository roleRepo = mock(RoleRepository.class);
        PermissionRepository permRepo = mock(PermissionRepository.class);
        RolePermissionService svc = new RolePermissionService(
                roleRepo, permRepo, mock(UserRepository.class), mock(OrganizationMemberRepository.class),
                null, null, null);

        Permission sysPerm = Permission.builder().id(1L).code("system.security.manage").scope("SYSTEM").build();
        Permission tenantPerm = Permission.builder().id(2L).code("network.view").scope("TENANT").build();
        when(permRepo.findAll()).thenReturn(List.of(sysPerm, tenantPerm));

        authenticateTenantUser(USER_A_ID, ORG_A_ID, "pentest-a", "ROLE_admin", "roles.view");
        assertThat(svc.getAllPermissions("SYSTEM")).isEmpty();
        assertThat(svc.getAllPermissions(null)).extracting(Permission::getCode).containsExactly("network.view");

        // Authenticate as PAT (ApiTokenPrincipal) — must FAIL-CLOSED on updateRole & deleteRole
        ApiTokenPrincipal pat = new ApiTokenPrincipal(
                UUID.randomUUID(), "PAT", ORG_A_ID, "pentest-a", USER_A_ID, "ci-pat", Set.of("roles.manage"), null);
        SecurityContextHolder.getContext().setAuthentication(
                new UsernamePasswordAuthenticationToken(pat, null, List.of(new SimpleGrantedAuthority("ROLE_PAT_CLIENT"), new SimpleGrantedAuthority("roles.manage"))));

        Role customRole = Role.builder().id(99L).name("custom_b").scope("TENANT").isSystemRole(false).build();
        when(roleRepo.findById(99L)).thenReturn(Optional.of(customRole));

        assertThatThrownBy(() -> svc.deleteRole(99L))
                .isInstanceOf(AccessDeniedException.class);
    }

    // ─── BUG-SEC-F4-10: TaskService Cross-Tenant findById() Guard ────────────

    @Test
    @DisplayName("BUG-SEC-F4-10: TaskService.findById & findSubTasks reject cross-tenant Task UUIDs")
    void taskServiceFindByIdRejectsCrossTenantTask() {
        TaskRepository taskRepo = mock(TaskRepository.class);
        TaskService svc = new TaskService(
                taskRepo, null, null, null, null, null, null);

        UUID taskBId = UUID.randomUUID();
        Organization orgB = Organization.builder().id(ORG_B_ID).slug("pentest-b").build();
        Task taskB = Task.builder().id(taskBId).title("Secret Tenant B Task")
                .scope(TaskScope.TENANT_INTERNAL).organization(orgB).build();
        when(taskRepo.findById(taskBId)).thenReturn(Optional.of(taskB));

        OrganizationContext.setOrganizationId(ORG_A_ID);

        assertThatThrownBy(() -> svc.findById(taskBId))
                .isInstanceOf(EntityNotFoundException.class);
        assertThatThrownBy(() -> svc.findSubTasks(taskBId))
                .isInstanceOf(EntityNotFoundException.class);
    }

    // ─── BUG-SEC-F4-11: Impersonation Relay Secret & ContextFilter Fail-Close ─

    @Test
    @DisplayName("BUG-SEC-F4-11: Impersonation /refresh-token, /status, /exit reject callers lacking valid relaySecret or actor JWT")
    @SuppressWarnings("unchecked")
    void impersonationRelayRejectsUnauthenticatedOrWrongSecretCallers() {
        RedisTemplate<String, Object> redis = mock(RedisTemplate.class);
        ValueOperations<String, Object> valueOps = mock(ValueOperations.class);
        when(redis.opsForValue()).thenReturn(valueOps);

        UUID sessionId = UUID.randomUUID();
        ImpersonationSessionCache cache = ImpersonationSessionCache.builder()
                .sessionId(sessionId)
                .actorId(SUPER_ADMIN_ID)
                .targetTenantId(ORG_B_ID)
                .targetTenantSlug("pentest-b")
                .targetTenantName("Pentest B")
                .refreshToken("secret-kc-refresh-token")
                .relaySecretHash("aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa")
                .expiresAt(Instant.now().plusSeconds(600).toString())
                .build();
        when(valueOps.get("impersonation:session:" + sessionId)).thenReturn(cache);

        ImpersonationService svc = new ImpersonationService(
                mock(ImpersonationSessionRepository.class), mock(UserRepository.class),
                mock(OrganizationRepository.class), redis, null, new ObjectMapper(), null);

        assertThatThrownBy(() -> svc.refreshToken(sessionId, null, null))
                .isInstanceOf(AccessDeniedException.class);
        assertThatThrownBy(() -> svc.refreshToken(sessionId, "forged-relay-secret", null))
                .isInstanceOf(AccessDeniedException.class);
        assertThatThrownBy(() -> svc.getStatus(sessionId, null, null))
                .isInstanceOf(AccessDeniedException.class);
        assertThatThrownBy(() -> svc.getStatus(sessionId, null, USER_A_ID))
                .isInstanceOf(AccessDeniedException.class);
    }

    @Test
    @DisplayName("BUG-SEC-F4-11: ImpersonationContextFilter fails closed (401) when PAT sends X-Impersonation-Session-Id")
    @SuppressWarnings("unchecked")
    void impersonationContextFilterRejectsPatPrincipal() throws Exception {
        RedisTemplate<String, Object> redis = mock(RedisTemplate.class);
        ValueOperations<String, Object> valueOps = mock(ValueOperations.class);
        when(redis.opsForValue()).thenReturn(valueOps);

        UUID sessionId = UUID.randomUUID();
        ImpersonationSessionCache cache = ImpersonationSessionCache.builder()
                .sessionId(sessionId).actorId(SUPER_ADMIN_ID).targetTenantId(ORG_B_ID).targetTenantSlug("pentest-b").build();
        when(valueOps.get("impersonation:session:" + sessionId)).thenReturn(cache);

        ImpersonationContextFilter filter = new ImpersonationContextFilter(redis, new ObjectMapper(), mock(PermissionRepository.class));

        ApiTokenPrincipal pat = new ApiTokenPrincipal(
                UUID.randomUUID(), "PAT", ORG_A_ID, "pentest-a", USER_A_ID, "ci-pat", Set.of("network.view"), null);
        SecurityContextHolder.getContext().setAuthentication(
                new UsernamePasswordAuthenticationToken(pat, null, List.of(new SimpleGrantedAuthority("ROLE_PAT_CLIENT"))));

        MockHttpServletRequest req = new MockHttpServletRequest("GET", "/api/v1/projects");
        req.addHeader("X-Impersonation-Session-Id", sessionId.toString());
        MockHttpServletResponse res = new MockHttpServletResponse();
        FilterChain chain = mock(FilterChain.class);

        filter.doFilter(req, res, chain);

        assertThat(res.getStatus()).isEqualTo(401);
        assertThat(OrganizationContext.getOrganizationId()).isNull();
        verify(chain, never()).doFilter(any(), any());
    }

    // ─── BUG-SEC-F4-12: FileController Traversal & Interactive JWT Guards ────

    @Test
    @DisplayName("BUG-SEC-F4-12: FileController blocks path traversal '..' and interactive controllers block PAT/API clients")
    void fileControllerBlocksTraversalAndInteractiveControllersBlockPat() {
        FileController fileController = new FileController(null, null, null, mock(OrganizationRepository.class));
        authenticateTenantUser(USER_A_ID, ORG_A_ID, "pentest-a", "ROLE_admin", "network.manage");

        MockMultipartFile file = new MockMultipartFile("file", "test.txt", "text/plain", "hello".getBytes());
        ResponseEntity<?> resp = fileController.uploadFile(file, "pentest-b", "../pentest-b/secrets");
        assertThat(resp.getStatusCode()).isEqualTo(HttpStatus.BAD_REQUEST);

        for (Class<?> cls : List.of(
                DeviceVerificationController.class,
                EffectiveSecurityPolicyController.class,
                UserWorkspaceController.class,
                AuthController.class)) {
            boolean hasPatExclusion = Arrays.stream(cls.getDeclaredMethods())
                    .map(m -> m.getAnnotation(PreAuthorize.class))
                    .filter(Objects::nonNull)
                    .allMatch(a -> a.value().contains("!hasAuthority('ROLE_PAT_CLIENT')"));
            assertThat(hasPatExclusion)
                    .as("All @PreAuthorize methods in %s must exclude ROLE_PAT_CLIENT", cls.getSimpleName())
                    .isTrue();
        }
    }
}
