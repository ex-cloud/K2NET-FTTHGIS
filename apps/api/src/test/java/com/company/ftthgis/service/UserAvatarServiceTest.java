package com.company.ftthgis.service;

import com.company.ftthgis.config.tenant.OrganizationContext;
import com.company.ftthgis.domain.tenant.entity.Organization;
import com.company.ftthgis.domain.tenant.entity.OrganizationMember;
import com.company.ftthgis.domain.tenant.repository.OrganizationMemberRepository;
import com.company.ftthgis.domain.tenant.repository.OrganizationRepository;
import com.company.ftthgis.domain.user.entity.User;
import com.company.ftthgis.domain.user.repository.UserRepository;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.http.HttpEntity;
import org.springframework.http.HttpMethod;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.test.util.ReflectionTestUtils;
import org.springframework.web.client.RestTemplate;
import org.springframework.web.server.ResponseStatusException;

import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
class UserAvatarServiceTest {

    @Mock
    private UserRepository userRepository;
    @Mock
    private OrganizationRepository organizationRepository;
    @Mock
    private OrganizationMemberRepository organizationMemberRepository;
    @Mock
    private RestTemplate restTemplate;

    private UserAvatarService service;

    @BeforeEach
    void setUp() {
        service = new UserAvatarService(
                userRepository,
                organizationRepository,
                organizationMemberRepository,
                restTemplate
        );
        ReflectionTestUtils.setField(service, "storageGatewayUrl", "http://ftth-storage-gateway:5004");
        ReflectionTestUtils.setField(service, "gatewayToken", "test-gateway-token");
    }

    @AfterEach
    void tearDown() {
        OrganizationContext.clear();
    }

    private static byte[] samplePngBytes() {
        return new byte[]{
                (byte) 0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A,
                0x00, 0x00, 0x00, 0x0D, 0x49, 0x48, 0x44, 0x52
        };
    }

    private static byte[] sampleWebpBytes() {
        return new byte[]{
                'R', 'I', 'F', 'F', 0x24, 0x00, 0x00, 0x00,
                'W', 'E', 'B', 'P', 'V', 'P', '8', ' '
        };
    }

    @Test
    void detectAllowedRasterMime_acceptsOnlySafeRasterFormatsAndRejectsSvgOrHtml() {
        assertThat(UserAvatarService.detectAllowedRasterMime(samplePngBytes())).isEqualTo("image/png");
        assertThat(UserAvatarService.detectAllowedRasterMime(sampleWebpBytes())).isEqualTo("image/webp");
        assertThat(UserAvatarService.detectAllowedRasterMime(
                new byte[]{(byte) 0xFF, (byte) 0xD8, (byte) 0xFF, (byte) 0xE0, 0, 16, 'J', 'F', 'I', 'F', 0, 1}
        )).isEqualTo("image/jpeg");

        // Reject SVG XSS, HTML, GIF, and short payloads
        assertThat(UserAvatarService.detectAllowedRasterMime(
                "<svg onload=alert(1)></svg>".getBytes(StandardCharsets.UTF_8)
        )).isNull();
        assertThat(UserAvatarService.detectAllowedRasterMime(
                "GIF89a0000000000".getBytes(StandardCharsets.UTF_8)
        )).isNull();
        assertThat(UserAvatarService.detectAllowedRasterMime(new byte[]{1, 2, 3})).isNull();
    }

    @Test
    void parseVaultAvatarRef_rejectsTraversalAndExtractsSafeRef() {
        UUID uid = UUID.randomUUID();
        var valid = UserAvatarService.parseVaultAvatarRef(
                "/api/v1/users/" + uid + "/avatar?v=1735790000&obj=ops/abc123def456.webp"
        );
        assertThat(valid).isPresent();
        assertThat(valid.get().storageSlug()).isEqualTo("ops");
        assertThat(valid.get().fileName()).isEqualTo("abc123def456.webp");
        assertThat(valid.get().toObjectKey(uid)).isEqualTo("tenants/ops/avatars/" + uid + "/abc123def456.webp");

        assertThat(UserAvatarService.parseVaultAvatarRef(
                "/api/v1/users/" + uid + "/avatar?obj=ops/../../etc/passwd"
        )).isEmpty();
    }

    @Test
    void uploadMyAvatar_uploadsToTenantVaultCleansUpPreviousAndRejectsSvg() {
        UUID orgId = UUID.randomUUID();
        UUID userId = UUID.randomUUID();
        Organization org = new Organization();
        org.setId(orgId);
        org.setSlug("ops");

        User user = new User();
        user.setId(userId);
        user.setAvatarUrl("/api/v1/users/" + userId + "/avatar?v=100&obj=ops/oldavatar.webp");

        OrganizationContext.setOrganizationId(orgId);

        // SVG upload must be rejected immediately with 400
        MockMultipartFile svgFile = new MockMultipartFile(
                "file", "evil.svg", "image/svg+xml", "<svg><script>alert(1)</script></svg>".getBytes(StandardCharsets.UTF_8)
        );
        assertThatThrownBy(() -> service.uploadMyAvatar(userId, svgFile))
                .isInstanceOf(ResponseStatusException.class)
                .hasMessageContaining("INVALID_AVATAR_IMAGE");

        // Valid PNG upload forwards to storage-gateway, updates avatarUrl, and deletes old object
        when(userRepository.findById(userId)).thenReturn(Optional.of(user));
        when(organizationRepository.findById(orgId)).thenReturn(Optional.of(org));
        when(userRepository.save(any(User.class))).thenAnswer(inv -> inv.getArgument(0));
        when(restTemplate.postForEntity(anyString(), any(HttpEntity.class), eq(Map.class)))
                .thenReturn(ResponseEntity.ok(Map.of(
                        "status", "Success",
                        "key", "tenants/ops/avatars/" + userId + "/deadbeef1234.webp"
                )));
        when(restTemplate.exchange(any(URI.class), eq(HttpMethod.DELETE), any(HttpEntity.class), eq(Map.class)))
                .thenReturn(ResponseEntity.ok(Map.of("status", "Deleted")));

        MockMultipartFile pngFile = new MockMultipartFile("file", "photo.png", "image/png", samplePngBytes());
        UserAvatarService.AvatarUploadResult result = service.uploadMyAvatar(userId, pngFile);

        assertThat(result.avatarUrl()).contains("/api/v1/users/" + userId + "/avatar?v=");
        assertThat(result.avatarUrl()).contains("&obj=ops/deadbeef1234.webp");
        assertThat(result.contentType()).isEqualTo("image/webp");
        verify(restTemplate).exchange(any(URI.class), eq(HttpMethod.DELETE), any(HttpEntity.class), eq(Map.class));
    }

    @Test
    void loadAuthorizedAvatar_blocksCrossTenantAccessAndAllowsSameTenantMember() {
        UUID orgA = UUID.randomUUID();
        UUID callerId = UUID.randomUUID();
        UUID targetId = UUID.randomUUID();
        OrganizationContext.setOrganizationId(orgA);

        // Cross-tenant attempt (target not in caller's org) -> AccessDeniedException
        when(organizationMemberRepository.findByUserIdAndOrganizationId(callerId, orgA))
                .thenReturn(Optional.of(new OrganizationMember()));
        when(organizationMemberRepository.findByUserIdAndOrganizationId(targetId, orgA))
                .thenReturn(Optional.empty());

        assertThatThrownBy(() -> service.loadAuthorizedAvatar(callerId, false, targetId))
                .isInstanceOf(AccessDeniedException.class)
                .hasMessageContaining("Cross-tenant avatar access denied");

        // Same-tenant member -> streams WebP binary from storage-gateway
        User targetUser = new User();
        targetUser.setId(targetId);
        targetUser.setAvatarUrl("/api/v1/users/" + targetId + "/avatar?v=123&obj=ops/newavatar.webp");
        when(organizationMemberRepository.findByUserIdAndOrganizationId(targetId, orgA))
                .thenReturn(Optional.of(new OrganizationMember()));
        when(userRepository.findById(targetId)).thenReturn(Optional.of(targetUser));
        when(restTemplate.exchange(any(URI.class), eq(HttpMethod.GET), any(HttpEntity.class), eq(byte[].class)))
                .thenReturn(new ResponseEntity<>(sampleWebpBytes(), HttpStatus.OK));

        UserAvatarService.AvatarBinary binary = service.loadAuthorizedAvatar(callerId, false, targetId);
        assertThat(binary.contentType()).isEqualTo("image/webp");
        assertThat(binary.bytes()).isEqualTo(sampleWebpBytes());
    }

    @Test
    void deleteMyAvatar_clearsDatabaseUrlAndRemovesVaultObject() {
        UUID userId = UUID.randomUUID();
        User user = new User();
        user.setId(userId);
        user.setAvatarUrl("/api/v1/users/" + userId + "/avatar?v=100&obj=ops/current.webp");

        when(userRepository.findById(userId)).thenReturn(Optional.of(user));
        when(userRepository.save(any(User.class))).thenAnswer(inv -> inv.getArgument(0));
        when(restTemplate.exchange(any(URI.class), eq(HttpMethod.DELETE), any(HttpEntity.class), eq(Map.class)))
                .thenReturn(ResponseEntity.ok(Map.of("status", "Deleted")));

        service.deleteMyAvatar(userId);

        assertThat(user.getAvatarUrl()).isNull();
        verify(restTemplate).exchange(any(URI.class), eq(HttpMethod.DELETE), any(HttpEntity.class), eq(Map.class));
    }
}
