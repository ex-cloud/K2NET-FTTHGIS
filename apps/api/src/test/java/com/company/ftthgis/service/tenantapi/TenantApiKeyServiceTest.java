package com.company.ftthgis.service.tenantapi;

import com.company.ftthgis.api.tenant.dto.ApiKeyResponseDto;
import com.company.ftthgis.api.tenant.dto.CreateApiKeyRequest;
import com.company.ftthgis.domain.tenant.entity.Organization;
import com.company.ftthgis.domain.tenant.entity.OrganizationMember;
import com.company.ftthgis.domain.tenant.entity.TenantApiKey;
import com.company.ftthgis.domain.tenant.repository.OrganizationMemberRepository;
import com.company.ftthgis.domain.tenant.repository.OrganizationRepository;
import com.company.ftthgis.domain.tenant.repository.OrganizationSlugAliasRepository;
import com.company.ftthgis.domain.tenant.repository.TenantApiKeyRepository;
import com.company.ftthgis.domain.user.entity.Permission;
import com.company.ftthgis.domain.user.entity.Role;
import com.company.ftthgis.domain.user.entity.User;
import com.company.ftthgis.domain.user.repository.UserRepository;
import com.company.ftthgis.util.SecretEncryptionUtil;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.test.util.ReflectionTestUtils;

import java.time.LocalDateTime;
import java.util.List;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.*;

@ExtendWith(MockitoExtension.class)
class TenantApiKeyServiceTest {

    @Mock
    private OrganizationRepository organizationRepository;
    @Mock
    private OrganizationSlugAliasRepository slugAliasRepository;
    @Mock
    private TenantApiKeyRepository apiKeyRepository;
    @Mock
    private SecretEncryptionUtil encryptionUtil;
    @Mock
    private UserRepository userRepository;
    @Mock
    private OrganizationMemberRepository organizationMemberRepository;

    private TenantApiKeyService service;
    private Organization testOrg;
    private UUID testOrgId;

    @BeforeEach
    void setUp() {
        testOrgId = UUID.randomUUID();
        testOrg = new Organization();
        testOrg.setId(testOrgId);
        testOrg.setSlug("acme-fiber");
        testOrg.setName("Acme Fiber");

        service = new TenantApiKeyService(
                organizationRepository,
                slugAliasRepository,
                apiKeyRepository,
                encryptionUtil
        );
        ReflectionTestUtils.setField(service, "userRepository", userRepository);
        ReflectionTestUtils.setField(service, "organizationMemberRepository", organizationMemberRepository);
    }

    @Test
    void testCreateApiKeySuccess() {
        when(organizationRepository.findBySlug("acme-fiber")).thenReturn(Optional.of(testOrg));
        when(encryptionUtil.generateSecureToken(24)).thenReturn("random1234567890abcdefab");
        when(encryptionUtil.sha256Hex(anyString())).thenReturn("hashed_key_hex");
        when(apiKeyRepository.save(any(TenantApiKey.class))).thenAnswer(inv -> {
            TenantApiKey saved = inv.getArgument(0);
            saved.setId(UUID.randomUUID());
            saved.setCreatedAt(LocalDateTime.now());
            return saved;
        });

        CreateApiKeyRequest req = CreateApiKeyRequest.builder()
                .name("Billing Gateway")
                .scopes(List.of("network:read", "customer:read"))
                .expirationDays(90)
                .allowedCidrs("203.0.113.0/24")
                .build();

        ApiKeyResponseDto result = service.createApiKey("acme-fiber", req, "admin@acme.net");

        assertNotNull(result);
        assertEquals("Billing Gateway", result.getName());
        assertEquals("SERVICE_ACCOUNT", result.getTokenType());
        assertEquals("k2_live_acme", result.getKeyPrefix());
        assertEquals("efab", result.getTokenLast4());
        assertEquals("203.0.113.0/24", result.getAllowedCidrs());
        assertTrue(result.getPlainTextKey().startsWith("k2_live_acme_"));
        assertTrue(result.isActive());
        assertNotNull(result.getExpiresAt());
    }

    @Test
    void testCreateApiKeyRejectsNoExpirationAndOverMaxDays() {
        when(organizationRepository.findBySlug("acme-fiber")).thenReturn(Optional.of(testOrg));

        CreateApiKeyRequest zeroDays = CreateApiKeyRequest.builder()
                .name("Never Expiring Key")
                .scopes(List.of("network:read"))
                .expirationDays(0)
                .build();
        assertThrows(IllegalArgumentException.class, () -> service.createApiKey("acme-fiber", zeroDays));

        CreateApiKeyRequest tooLong = CreateApiKeyRequest.builder()
                .name("Two Year Key")
                .scopes(List.of("network:read"))
                .expirationDays(400)
                .build();
        assertThrows(IllegalArgumentException.class, () -> service.createApiKey("acme-fiber", tooLong));
    }

    @Test
    void testCreateApiKeyRejectsSystemScopesAndInvalidCidrs() {
        when(organizationRepository.findBySlug("acme-fiber")).thenReturn(Optional.of(testOrg));

        CreateApiKeyRequest badScope = CreateApiKeyRequest.builder()
                .name("Priv Esc Key")
                .scopes(List.of("system:organizations:delete"))
                .expirationDays(30)
                .build();
        assertThrows(IllegalArgumentException.class, () -> service.createApiKey("acme-fiber", badScope));

        CreateApiKeyRequest badCidr = CreateApiKeyRequest.builder()
                .name("Bad CIDR Key")
                .scopes(List.of("network:read"))
                .expirationDays(30)
                .allowedCidrs("999.999.999.999/32")
                .build();
        assertThrows(IllegalArgumentException.class, () -> service.createApiKey("acme-fiber", badCidr));
    }

    @Test
    void testCreatePersonalTokenEnforcesRoleIntersection() {
        UUID userId = UUID.randomUUID();
        Permission projectsView = Permission.builder().code("projects.view").scope("TENANT").build();
        Role viewerRole = Role.builder().name("viewer").permissions(Set.of(projectsView)).build();
        User staff = User.builder().id(userId).email("viewer@acme.net").status("ACTIVE").build();
        OrganizationMember member = OrganizationMember.builder()
                .user(staff)
                .organization(testOrg)
                .role(viewerRole)
                .status("ACTIVE")
                .build();

        when(organizationRepository.findById(testOrgId)).thenReturn(Optional.of(testOrg));
        when(organizationMemberRepository.findByUserIdAndOrganizationId(userId, testOrgId))
                .thenReturn(Optional.of(member));
        when(encryptionUtil.generateSecureToken(24)).thenReturn("pat_secret_entropy_9999");
        when(encryptionUtil.sha256Hex(anyString())).thenReturn("pat_hash_hex");
        when(apiKeyRepository.save(any(TenantApiKey.class))).thenAnswer(inv -> {
            TenantApiKey saved = inv.getArgument(0);
            saved.setId(UUID.randomUUID());
            saved.setCreatedAt(LocalDateTime.now());
            return saved;
        });

        // Allowed scope passes
        CreateApiKeyRequest allowedReq = CreateApiKeyRequest.builder()
                .name("Viewer CLI PAT")
                .scopes(List.of("projects:read"))
                .expirationDays(30)
                .build();
        ApiKeyResponseDto pat = service.createPersonalToken(userId, testOrgId, allowedReq, "viewer@acme.net");
        assertEquals("PAT", pat.getTokenType());
        assertTrue(pat.getPlainTextKey().startsWith("k2net_pat_acme_"));

        // Elevated scope fails intersection check
        CreateApiKeyRequest elevatedReq = CreateApiKeyRequest.builder()
                .name("Attempt Escalation")
                .scopes(List.of("network:write"))
                .expirationDays(30)
                .build();
        assertThrows(IllegalArgumentException.class,
                () -> service.createPersonalToken(userId, testOrgId, elevatedReq, "viewer@acme.net"));
    }

    @Test
    void testRevokeApiKeyUsesEnversManagedSave() {
        UUID keyId = UUID.randomUUID();
        TenantApiKey existing = TenantApiKey.builder()
                .id(keyId)
                .organization(testOrg)
                .name("Legacy Mikrotik")
                .keyPrefix("k2_live_acme")
                .tokenType("SERVICE_ACCOUNT")
                .isActive(true)
                .build();

        when(organizationRepository.findBySlug("acme-fiber")).thenReturn(Optional.of(testOrg));
        when(apiKeyRepository.findByIdAndOrganizationIdNative(testOrgId, keyId)).thenReturn(Optional.of(existing));

        service.revokeApiKey("acme-fiber", keyId, "admin@acme.net");

        ArgumentCaptor<TenantApiKey> captor = ArgumentCaptor.forClass(TenantApiKey.class);
        verify(apiKeyRepository).save(captor.capture());
        assertFalse(captor.getValue().isActive());
        assertNotNull(captor.getValue().getRevokedAt());
        assertEquals("admin@acme.net", captor.getValue().getRevokedBy());
        assertEquals("MANUAL_REVOKED", captor.getValue().getRevokeReason());
    }

    @Test
    void testRevokeAllUserPatsForOrganizationOnOffboarding() {
        UUID userId = UUID.randomUUID();
        TenantApiKey pat1 = TenantApiKey.builder()
                .id(UUID.randomUUID())
                .organization(testOrg)
                .tokenType("PAT")
                .ownerUserId(userId)
                .isActive(true)
                .build();
        TenantApiKey pat2 = TenantApiKey.builder()
                .id(UUID.randomUUID())
                .organization(testOrg)
                .tokenType("PAT")
                .ownerUserId(userId)
                .isActive(true)
                .build();

        when(apiKeyRepository.findAllActiveByOwnerUserIdAndOrganizationId(userId, testOrgId))
                .thenReturn(List.of(pat1, pat2));

        int revoked = service.revokeAllUserPatsForOrganization(userId, testOrgId, "scim-sync", "SCIM_OFFBOARDED");

        assertEquals(2, revoked);
        assertFalse(pat1.isActive());
        assertFalse(pat2.isActive());
        assertEquals("SCIM_OFFBOARDED", pat1.getRevokeReason());
        verify(apiKeyRepository, times(2)).save(any(TenantApiKey.class));
    }

    @Test
    void testListOrganizationTokensForSystemResolvesOwnerEmailsAndNeverLeaksSecrets() {
        UUID ownerId = UUID.randomUUID();
        User owner = new User();
        owner.setId(ownerId);
        owner.setEmail("noc@acme.net");

        TenantApiKey pat = TenantApiKey.builder()
                .id(UUID.randomUUID())
                .organization(testOrg)
                .name("NOC Script PAT")
                .tokenType("PAT")
                .ownerUserId(ownerId)
                .keyPrefix("k2net_pat_acme")
                .tokenLast4("abcd")
                .keyHash("secret-sha256-hash")
                .scopes("projects:read,network:read")
                .isActive(true)
                .expiresAt(LocalDateTime.now().plusDays(30))
                .build();

        TenantApiKey svc = TenantApiKey.builder()
                .id(UUID.randomUUID())
                .organization(testOrg)
                .name("Billing Service")
                .tokenType("SERVICE_ACCOUNT")
                .keyPrefix("k2_live_acme")
                .tokenLast4("9999")
                .keyHash("another-secret-hash")
                .scopes("customer:read")
                .isActive(true)
                .expiresAt(LocalDateTime.now().plusDays(90))
                .build();

        when(organizationRepository.findBySlug("acme-fiber")).thenReturn(Optional.of(testOrg));
        when(apiKeyRepository.findByOrganizationIdNative(testOrgId)).thenReturn(List.of(pat, svc));
        when(userRepository.findAllById(Set.of(ownerId))).thenReturn(List.of(owner));

        List<ApiKeyResponseDto> results = service.listOrganizationTokensForSystem("acme-fiber");
        assertEquals(2, results.size());
        assertEquals("noc@acme.net", results.get(0).getOwnerEmail());
        assertNull(results.get(0).getPlainTextKey());
        assertNull(results.get(1).getOwnerEmail());
        assertNull(results.get(1).getPlainTextKey());
    }

    @Test
    void testEmergencyRevokeTokenForSystemValidatesReasonPersistsEnversAndNotifies() {
        UUID ownerId = UUID.randomUUID();
        UUID tokenId = UUID.randomUUID();
        User owner = new User();
        owner.setId(ownerId);
        owner.setEmail("dev@acme.net");

        com.company.ftthgis.service.EmailService emailService = mock(com.company.ftthgis.service.EmailService.class);
        ReflectionTestUtils.setField(service, "emailService", emailService);

        TenantApiKey pat = TenantApiKey.builder()
                .id(tokenId)
                .organization(testOrg)
                .name("Leaked <script>PAT")
                .tokenType("PAT")
                .ownerUserId(ownerId)
                .keyPrefix("k2net_pat_acme")
                .tokenLast4("54c4")
                .isActive(true)
                .expiresAt(LocalDateTime.now().plusDays(30))
                .build();

        when(organizationRepository.findBySlug("acme-fiber")).thenReturn(Optional.of(testOrg));
        when(apiKeyRepository.findByIdAndOrganizationIdNative(testOrgId, tokenId)).thenReturn(Optional.of(pat));
        when(userRepository.findById(ownerId)).thenReturn(Optional.of(owner));
        when(apiKeyRepository.save(any(TenantApiKey.class))).thenAnswer(inv -> inv.getArgument(0));

        assertThrows(IllegalArgumentException.class,
                () -> service.emergencyRevokeTokenForSystem("acme-fiber", tokenId, "abc", "secops@kdua.net"));

        ApiKeyResponseDto revoked = service.emergencyRevokeTokenForSystem(
                "acme-fiber", tokenId, "Token leaked in public GitHub repository", "secops@kdua.net");

        assertFalse(revoked.isActive());
        assertEquals("secops@kdua.net", revoked.getRevokedBy());
        assertEquals("PLATFORM_EMERGENCY_REVOKE: Token leaked in public GitHub repository", revoked.getRevokeReason());
        verify(apiKeyRepository).save(pat);
        verify(emailService).sendEmail(eq("dev@acme.net"), contains("Emergency Revocation"), argThat(html -> !html.contains("<script>")));
    }
}
