package com.company.ftthgis.config.security;

import com.company.ftthgis.api.exception.SudoRequiredException;
import com.company.ftthgis.domain.tenant.entity.Organization;
import com.company.ftthgis.domain.tenant.entity.OrganizationMember;
import com.company.ftthgis.domain.tenant.entity.TenantApiKey;
import com.company.ftthgis.domain.tenant.entity.TenantApiToken;
import com.company.ftthgis.domain.tenant.repository.OrganizationMemberRepository;
import com.company.ftthgis.domain.tenant.repository.TenantApiKeyRepository;
import com.company.ftthgis.domain.tenant.repository.TenantApiTokenRepository;
import com.company.ftthgis.domain.user.entity.Permission;
import com.company.ftthgis.domain.user.entity.Role;
import com.company.ftthgis.domain.user.entity.User;
import com.company.ftthgis.domain.user.repository.UserRepository;
import com.company.ftthgis.service.AuditLoggingService;
import com.company.ftthgis.util.SecretEncryptionUtil;
import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.servlet.FilterChain;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.mockito.junit.jupiter.MockitoSettings;
import org.mockito.quality.Strictness;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.GrantedAuthority;
import org.springframework.security.core.context.SecurityContextHolder;

import java.io.PrintWriter;
import java.io.StringWriter;
import java.time.LocalDateTime;
import java.util.List;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.*;

@ExtendWith(MockitoExtension.class)
@MockitoSettings(strictness = Strictness.LENIENT)
class ScopedTokenAuthenticationFilterTest {

    @Mock
    private TenantApiTokenRepository tokenRepository;
    @Mock
    private TenantApiKeyRepository apiKeyRepository;
    @Mock
    private SecretEncryptionUtil encryptionUtil;
    @Mock
    private UserRepository userRepository;
    @Mock
    private OrganizationMemberRepository organizationMemberRepository;
    @Mock
    private AuditLoggingService auditLoggingService;
    @Mock
    private StringRedisTemplate redisTemplate;

    private ObjectMapper objectMapper;
    private ScopedTokenAuthenticationFilter filter;

    @Mock
    private HttpServletRequest request;
    @Mock
    private HttpServletResponse response;
    @Mock
    private FilterChain filterChain;

    @BeforeEach
    void setUp() {
        objectMapper = new ObjectMapper();
        filter = new ScopedTokenAuthenticationFilter(
                tokenRepository,
                apiKeyRepository,
                encryptionUtil,
                objectMapper,
                userRepository,
                organizationMemberRepository,
                auditLoggingService,
                redisTemplate
        );
        SecurityContextHolder.clearContext();
        lenient().when(request.getRequestURI()).thenReturn("/api/v1/projects");
        lenient().when(request.getRemoteAddr()).thenReturn("203.0.113.10");
    }

    @AfterEach
    void tearDown() {
        SecurityContextHolder.clearContext();
    }

    private StringWriter stubJsonResponseWriter() throws Exception {
        StringWriter sw = new StringWriter();
        lenient().when(response.getWriter()).thenReturn(new PrintWriter(sw));
        return sw;
    }

    @Test
    void testValidScopedTokenAuthenticaton() throws Exception {
        String rawToken = "k2_tok_1234567890abcdef";
        String tokenHash = "hashed_value";

        when(request.getHeader("Authorization")).thenReturn("Bearer " + rawToken);
        when(encryptionUtil.sha256Hex(rawToken)).thenReturn(tokenHash);

        Organization org = new Organization();
        org.setId(UUID.randomUUID());
        org.setSlug("garut");

        TenantApiToken apiToken = TenantApiToken.builder()
                .id(UUID.randomUUID())
                .name("Integration Token")
                .organization(org)
                .scopes("[\"coverage:read\", \"network:read\"]")
                .isRevoked(false)
                .expiresAt(LocalDateTime.now().plusDays(10))
                .build();

        when(tokenRepository.findByTokenHash(tokenHash)).thenReturn(Optional.of(apiToken));

        filter.doFilterInternal(request, response, filterChain);

        verify(filterChain).doFilter(request, response);
        Authentication auth = SecurityContextHolder.getContext().getAuthentication();
        assertNotNull(auth);
        assertInstanceOf(ApiTokenPrincipal.class, auth.getPrincipal());
        ApiTokenPrincipal principal = (ApiTokenPrincipal) auth.getPrincipal();
        assertEquals("garut", principal.organizationSlug());
        assertEquals("SCOPED_LEGACY", principal.tokenType());
        assertTrue(auth.getAuthorities().stream().anyMatch(a -> a.getAuthority().equals("ROLE_SCOPED_CLIENT")));
        assertTrue(auth.getAuthorities().stream().anyMatch(a -> a.getAuthority().equals("network.view")));
        assertTrue(auth.getAuthorities().stream().anyMatch(a -> a.getAuthority().equals("map.view")));
        assertTrue(auth.getAuthorities().stream().anyMatch(a -> a.getAuthority().equals("coverage.view")));
    }

    @Test
    void testFilterCatalogForUserPermissionsMatchesLiveTenantRoles() {
        Set<String> adminPerms = Set.of(
                "network.view", "network.manage", "map.view", "map.edit",
                "network.monitor", "customer.view", "customer.manage",
                "projects.view", "projects.create", "projects.edit",
                "coverage.view", "organizations.view"
        );
        List<ApiTokenScopeCatalog.ScopeDefinition> adminScopes =
                ApiTokenScopeCatalog.filterCatalogForUserPermissions(adminPerms);
        assertEquals(9, adminScopes.size());

        Set<String> viewerPerms = Set.of("coverage.view", "map.view", "network.view", "projects.view");
        List<String> viewerScopeIds = ApiTokenScopeCatalog.filterCatalogForUserPermissions(viewerPerms).stream()
                .map(ApiTokenScopeCatalog.ScopeDefinition::id)
                .toList();
        assertEquals(List.of("network:read", "projects:read", "coverage:read"), viewerScopeIds);
    }

    @Test
    void testInvalidBearerTokenIgnoredIfNotApiTokenPrefix() throws Exception {
        when(request.getHeader("Authorization")).thenReturn("Bearer eyJhbGciOiJSUzI1NiIs.jwt.token");

        filter.doFilterInternal(request, response, filterChain);

        verify(filterChain).doFilter(request, response);
        assertNull(SecurityContextHolder.getContext().getAuthentication());
    }

    @Test
    void testUnknownApiKeyFailsClosedWith401Json() throws Exception {
        StringWriter body = stubJsonResponseWriter();
        String rawKey = "k2_live_ops_unknown_secret";
        when(request.getHeader("X-API-Key")).thenReturn(rawKey);
        when(encryptionUtil.sha256Hex(rawKey)).thenReturn("missing_hash");
        when(apiKeyRepository.findByKeyHashWithOrganization("missing_hash")).thenReturn(Optional.empty());
        when(apiKeyRepository.findByKeyHash("missing_hash")).thenReturn(Optional.empty());

        filter.doFilterInternal(request, response, filterChain);

        verify(filterChain, never()).doFilter(any(), any());
        verify(response).setStatus(HttpServletResponse.SC_UNAUTHORIZED);
        assertTrue(body.toString().contains("INVALID_API_TOKEN"));
        assertNull(SecurityContextHolder.getContext().getAuthentication());
    }

    @Test
    void testSystemScopeInjectionBlockedByAllowlistCatalog() {
        assertThrows(IllegalArgumentException.class, () ->
                ApiTokenScopeCatalog.normalizeAndValidateScopes(List.of("system:organizations:delete")));
        assertThrows(IllegalArgumentException.class, () ->
                ApiTokenScopeCatalog.normalizeAndValidateScopes(List.of("billing:read")));
        assertThrows(IllegalArgumentException.class, () ->
                ApiTokenScopeCatalog.normalizeAndValidateScopes(List.of("arbitrary.unknown.perm")));

        // Direct tampered DB value verification: resolveAuthorities drops non-catalog & SYSTEM strings
        List<GrantedAuthority> granted = ApiTokenScopeCatalog.resolveAuthoritiesForServiceAccount(
                List.of("system:organizations:delete", "platform.admin", "projects:read")
        );
        assertTrue(granted.stream().anyMatch(a -> a.getAuthority().equals("projects.view")));
        assertFalse(granted.stream().anyMatch(a -> a.getAuthority().contains("system")));
        assertFalse(granted.stream().anyMatch(a -> a.getAuthority().contains("platform")));
    }

    @Test
    void testPatIntersectionRuleAndOffboardedUserFailClosed() throws Exception {
        String rawPat = "k2net_pat_ops_abcdef123456";
        String patHash = "pat_hash_123";
        UUID orgId = UUID.randomUUID();
        UUID ownerId = UUID.randomUUID();

        Organization org = new Organization();
        org.setId(orgId);
        org.setSlug("ops");

        TenantApiKey pat = TenantApiKey.builder()
                .id(UUID.randomUUID())
                .name("CLI Automation PAT")
                .organization(org)
                .tokenType("PAT")
                .ownerUserId(ownerId)
                .scopes("projects:read,network:write")
                .isActive(true)
                .expiresAt(LocalDateTime.now().plusDays(7))
                .build();

        Permission projectsView = Permission.builder().code("projects.view").scope("TENANT").build();
        Role viewerRole = Role.builder().name("viewer").permissions(Set.of(projectsView)).build();
        User owner = User.builder().id(ownerId).email("staff@ops.kdua.net").status("ACTIVE").build();
        OrganizationMember activeMember = OrganizationMember.builder()
                .user(owner)
                .organization(org)
                .role(viewerRole)
                .status("ACTIVE")
                .build();

        when(request.getHeader("Authorization")).thenReturn("Bearer " + rawPat);
        when(encryptionUtil.sha256Hex(rawPat)).thenReturn(patHash);
        when(apiKeyRepository.findByKeyHashWithOrganization(patHash)).thenReturn(Optional.of(pat));
        when(userRepository.findById(ownerId)).thenReturn(Optional.of(owner));
        when(organizationMemberRepository.findByUserIdAndOrganizationId(ownerId, orgId))
                .thenReturn(Optional.of(activeMember));

        filter.doFilterInternal(request, response, filterChain);

        verify(filterChain).doFilter(request, response);
        Authentication auth = SecurityContextHolder.getContext().getAuthentication();
        assertNotNull(auth);
        assertTrue(auth.getAuthorities().stream().anyMatch(a -> a.getAuthority().equals("ROLE_PAT_CLIENT")));
        assertTrue(auth.getAuthorities().stream().anyMatch(a -> a.getAuthority().equals("projects.view")));
        // network:write requested in PAT MUST be stripped because user's viewer role only grants projects.view
        assertFalse(auth.getAuthorities().stream().anyMatch(a -> a.getAuthority().equals("network.manage")));
    }

    @Test
    void testPerTokenCidrAllowlistRejectsUnauthorizedIpWith403() throws Exception {
        StringWriter body = stubJsonResponseWriter();
        String rawKey = "k2_live_ops_cidr_secret";
        String keyHash = "cidr_hash";
        Organization org = new Organization();
        org.setId(UUID.randomUUID());
        org.setSlug("ops");

        TenantApiKey apiKey = TenantApiKey.builder()
                .id(UUID.randomUUID())
                .name("Office Only Key")
                .organization(org)
                .tokenType("SERVICE_ACCOUNT")
                .allowedCidrs("10.50.0.0/24")
                .scopes("projects:read")
                .isActive(true)
                .expiresAt(LocalDateTime.now().plusDays(30))
                .build();

        when(request.getHeader("Authorization")).thenReturn("Bearer " + rawKey);
        when(request.getHeader("CF-Connecting-IP")).thenReturn("198.51.100.77");
        when(encryptionUtil.sha256Hex(rawKey)).thenReturn(keyHash);
        when(apiKeyRepository.findByKeyHashWithOrganization(keyHash)).thenReturn(Optional.of(apiKey));

        filter.doFilterInternal(request, response, filterChain);

        verify(filterChain, never()).doFilter(any(), any());
        verify(response).setStatus(HttpServletResponse.SC_FORBIDDEN);
        assertTrue(body.toString().contains("TOKEN_IP_NOT_ALLOWED"));
    }

    @Test
    void testSudoModeAspectBlocksApiTokenPrincipalAndPatAuthorities() {
        SudoModeAspect aspect = new SudoModeAspect(redisTemplate);
        ApiTokenPrincipal principal = new ApiTokenPrincipal(
                UUID.randomUUID(),
                "PAT",
                UUID.randomUUID(),
                "ops",
                UUID.randomUUID(),
                "My PAT",
                Set.of("projects:read"),
                null
        );
        SecurityContextHolder.getContext().setAuthentication(
                new UsernamePasswordAuthenticationToken(
                        principal,
                        null,
                        List.of(() -> "ROLE_PAT_CLIENT", () -> "projects.view")
                )
        );

        RequireSudoMode annotation = mock(RequireSudoMode.class);
        when(annotation.action()).thenReturn("manage_api_keys");

        assertThrows(SudoRequiredException.class, () -> aspect.enforceSudoMode(annotation));
    }

    @Test
    void testRevokedScopedTokenReturns401() throws Exception {
        String rawToken = "k2_tok_revoked";
        String tokenHash = "hashed_revoked";

        when(request.getHeader("Authorization")).thenReturn("Bearer " + rawToken);
        when(encryptionUtil.sha256Hex(rawToken)).thenReturn(tokenHash);

        TenantApiToken apiToken = TenantApiToken.builder()
                .id(UUID.randomUUID())
                .name("Revoked Token")
                .isRevoked(true)
                .build();

        when(tokenRepository.findByTokenHash(tokenHash)).thenReturn(Optional.of(apiToken));

        filter.doFilterInternal(request, response, filterChain);

        verify(filterChain, never()).doFilter(any(), any());
        verify(response).sendError(HttpServletResponse.SC_UNAUTHORIZED, "Scoped token has been revoked.");
    }

    @Test
    void testExpiredScopedTokenReturns401() throws Exception {
        String rawToken = "k2_tok_expired";
        String tokenHash = "hashed_expired";

        when(request.getHeader("Authorization")).thenReturn("Bearer " + rawToken);
        when(encryptionUtil.sha256Hex(rawToken)).thenReturn(tokenHash);

        TenantApiToken apiToken = TenantApiToken.builder()
                .id(UUID.randomUUID())
                .name("Expired Token")
                .isRevoked(false)
                .expiresAt(LocalDateTime.now().minusDays(1))
                .build();

        when(tokenRepository.findByTokenHash(tokenHash)).thenReturn(Optional.of(apiToken));

        filter.doFilterInternal(request, response, filterChain);

        verify(filterChain, never()).doFilter(any(), any());
        verify(response).sendError(HttpServletResponse.SC_UNAUTHORIZED, "Scoped token has expired.");
    }

    @Test
    void testTouchLastUsedRepositoryMethodsAreTransactional() throws Exception {
        var apiKeyMethod = TenantApiKeyRepository.class.getMethod(
                "touchLastUsedNative", UUID.class, LocalDateTime.class, String.class);
        assertNotNull(apiKeyMethod.getAnnotation(org.springframework.transaction.annotation.Transactional.class),
                "TenantApiKeyRepository.touchLastUsedNative MUST be @Transactional (BUG-PAT-12)");

        var scopedTokenMethod = TenantApiTokenRepository.class.getMethod(
                "touchLastUsedNative", UUID.class, LocalDateTime.class);
        assertNotNull(scopedTokenMethod.getAnnotation(org.springframework.transaction.annotation.Transactional.class),
                "TenantApiTokenRepository.touchLastUsedNative MUST be @Transactional (BUG-PAT-12)");
    }
}
