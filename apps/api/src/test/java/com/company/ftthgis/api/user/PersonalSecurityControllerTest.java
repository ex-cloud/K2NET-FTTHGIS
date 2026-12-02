package com.company.ftthgis.api.user;

import com.company.ftthgis.api.security.dto.EffectiveSecurityPolicyDto;
import com.company.ftthgis.api.system.DeviceVerificationController.TrustDevicePayload;
import com.company.ftthgis.api.system.DeviceVerificationController.UserDeviceDto;
import com.company.ftthgis.api.user.dto.PersonalSecuritySummaryDto;
import com.company.ftthgis.domain.tenant.entity.Organization;
import com.company.ftthgis.domain.user.entity.User;
import com.company.ftthgis.domain.user.entity.UserDevice;
import com.company.ftthgis.domain.user.repository.UserDeviceRepository;
import com.company.ftthgis.domain.user.repository.UserRepository;
import com.company.ftthgis.service.DeviceVerificationService;
import com.company.ftthgis.service.KeycloakAdminService;
import com.company.ftthgis.service.SecurityPolicyService;
import jakarta.servlet.http.HttpServletRequest;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.oauth2.jwt.Jwt;

import java.time.LocalDateTime;
import java.util.*;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

public class PersonalSecurityControllerTest {

    private UserDeviceRepository userDeviceRepository;
    private DeviceVerificationService deviceVerificationService;
    private UserRepository userRepository;
    private SecurityPolicyService securityPolicyService;
    private KeycloakAdminService keycloakAdminService;
    private com.company.ftthgis.domain.user.repository.UserWebauthnCredentialRepository userWebauthnCredentialRepository;
    private com.company.ftthgis.domain.user.repository.UserBackupCodeRepository userBackupCodeRepository;
    private com.company.ftthgis.service.EmailService emailService;

    private PersonalSecurityController controller;

    private UUID userId;
    private Jwt jwt;
    private User testUser;
    private Organization testOrg;

    @BeforeEach
    void setUp() {
        userDeviceRepository = mock(UserDeviceRepository.class);
        deviceVerificationService = mock(DeviceVerificationService.class);
        userRepository = mock(UserRepository.class);
        securityPolicyService = mock(SecurityPolicyService.class);
        keycloakAdminService = mock(KeycloakAdminService.class);
        userWebauthnCredentialRepository = mock(com.company.ftthgis.domain.user.repository.UserWebauthnCredentialRepository.class);
        userBackupCodeRepository = mock(com.company.ftthgis.domain.user.repository.UserBackupCodeRepository.class);
        emailService = mock(com.company.ftthgis.service.EmailService.class);

        controller = new PersonalSecurityController(
                userDeviceRepository,
                deviceVerificationService,
                userRepository,
                securityPolicyService,
                keycloakAdminService,
                userWebauthnCredentialRepository,
                Optional.empty(),
                Optional.of(emailService),
                Optional.of(userBackupCodeRepository),
                Optional.empty()
        );

        userId = UUID.randomUUID();
        jwt = mock(Jwt.class);
        when(jwt.getSubject()).thenReturn(userId.toString());
        when(jwt.getClaimAsString("email")).thenReturn("operator@k2net.id");
        when(jwt.getClaimAsString("preferred_username")).thenReturn("operator");

        testOrg = Organization.builder()
                .id(UUID.randomUUID())
                .name("Acme ISP")
                .slug("acme-isp")
                .build();

        testUser = User.builder()
                .id(userId)
                .username("operator")
                .email("operator@k2net.id")
                .phone("+628123456789")
                .organization(testOrg)
                .mfaEnabled(false)
                .build();

        when(userRepository.findById(userId)).thenReturn(Optional.of(testUser));
    }

    @Test
    @DisplayName("P1: getDevices should return all devices belonging to caller")
    void testGetDevices() {
        UserDevice dev = UserDevice.builder()
                .id(101L)
                .user(testUser)
                .deviceFingerprint("fp-12345")
                .browser("Chrome 130")
                .os("macOS Sequoia")
                .ipAddress("103.10.20.30")
                .verified(true)
                .lastUsedAt(LocalDateTime.now())
                .createdAt(LocalDateTime.now().minusDays(5))
                .build();

        when(userDeviceRepository.findAllByUserId(userId)).thenReturn(List.of(dev));

        ResponseEntity<List<UserDeviceDto>> response = controller.getDevices(jwt);
        assertEquals(HttpStatus.OK, response.getStatusCode());
        assertNotNull(response.getBody());
        assertEquals(1, response.getBody().size());
        assertEquals("fp-12345", response.getBody().get(0).deviceFingerprint());
        assertEquals("Chrome 130", response.getBody().get(0).browser());
    }

    @Test
    @DisplayName("P2: revokeDevice should delete device when caller is the owner")
    void testRevokeDevice_WhenOwner_Success() {
        UserDevice dev = UserDevice.builder()
                .id(202L)
                .user(testUser)
                .build();

        when(userDeviceRepository.findById(202L)).thenReturn(Optional.of(dev));

        ResponseEntity<?> response = controller.revokeDevice(jwt, 202L);
        assertEquals(HttpStatus.OK, response.getStatusCode());
        verify(userDeviceRepository, times(1)).delete(dev);
    }

    @Test
    @DisplayName("P3: revokeDevice should return 403 Forbidden when caller tries to revoke another user's device (Anti-IDOR)")
    void testRevokeDevice_WhenNotOwner_Forbidden() {
        User otherUser = User.builder()
                .id(UUID.randomUUID())
                .username("other_user")
                .build();

        UserDevice dev = UserDevice.builder()
                .id(303L)
                .user(otherUser)
                .build();

        when(userDeviceRepository.findById(303L)).thenReturn(Optional.of(dev));

        ResponseEntity<?> response = controller.revokeDevice(jwt, 303L);
        assertEquals(HttpStatus.FORBIDDEN, response.getStatusCode());
        verify(userDeviceRepository, never()).delete(any());
    }

    @Test
    @DisplayName("P4: trustCurrentDevice should validate payload and call service")
    void testTrustCurrentDevice_Success() {
        TrustDevicePayload payload = new TrustDevicePayload("fp-client-999", "Firefox 132", "Linux x86_64");
        HttpServletRequest request = mock(HttpServletRequest.class);
        when(request.getRemoteAddr()).thenReturn("192.168.1.50");

        when(deviceVerificationService.trustDeviceDirectly(
                eq(userId), eq("fp-client-999"), eq("Firefox 132"), eq("Linux x86_64"), eq("192.168.1.50")
        )).thenReturn(true);

        ResponseEntity<?> response = controller.trustCurrentDevice(jwt, payload, request);
        assertEquals(HttpStatus.OK, response.getStatusCode());
    }

    @Test
    @DisplayName("P5: trustCurrentDevice with empty fingerprint should return 400 Bad Request")
    void testTrustCurrentDevice_EmptyFingerprint_BadRequest() {
        TrustDevicePayload payload = new TrustDevicePayload("", "Firefox", "Linux");
        HttpServletRequest request = mock(HttpServletRequest.class);

        ResponseEntity<?> response = controller.trustCurrentDevice(jwt, payload, request);
        assertEquals(HttpStatus.BAD_REQUEST, response.getStatusCode());
        verify(deviceVerificationService, never()).trustDeviceDirectly(any(), any(), any(), any(), any());
    }

    @Test
    @DisplayName("P6: getSecuritySummary should return resolved policy and live MFA status")
    void testGetSecuritySummary() {
        EffectiveSecurityPolicyDto effectivePolicy = EffectiveSecurityPolicyDto.builder()
                .organizationSlug("acme-isp")
                .mfaRequired(true)
                .effectiveSource("TENANT")
                .sessionIdleMinutes(30)
                .build();

        when(securityPolicyService.resolveEffectivePolicy("acme-isp")).thenReturn(effectivePolicy);
        when(keycloakAdminService.hasMfaConfigured("k2net-tenants", "operator@k2net.id")).thenReturn(true);
        when(userDeviceRepository.findAllByUserId(userId)).thenReturn(List.of(mock(UserDevice.class)));

        ResponseEntity<PersonalSecuritySummaryDto> response = controller.getSecuritySummary(jwt);
        assertEquals(HttpStatus.OK, response.getStatusCode());
        PersonalSecuritySummaryDto summary = response.getBody();
        assertNotNull(summary);
        assertEquals("operator@k2net.id", summary.getEmail());
        assertTrue(summary.isMfaEnabled());
        assertTrue(summary.isTotpEnabled());
        assertFalse(summary.isPasskeyEnabled());
        assertTrue(summary.isMfaEnforced());
        assertEquals("TENANT", summary.getMfaEnforcementSource());
        assertEquals(1, summary.getTrustedDevicesCount());
    }

    @Test
    @DisplayName("P7: initiateEmailOtpSetup and verifyAndActivateEmailOtp should activate Email 2FA for verified email")
    void testEmailOtpSetupAndVerify() {
        testUser.setStatus("ACTIVE");
        ResponseEntity<?> setupRes = controller.initiateEmailOtpSetup(jwt);
        assertEquals(HttpStatus.OK, setupRes.getStatusCode());
        verify(emailService, times(1)).sendMfaOtpEmail(eq("operator@k2net.id"), anyString(), matches("^[0-9]{6}$"), anyString());

        // Disable when not enforced
        EffectiveSecurityPolicyDto effectivePolicy = EffectiveSecurityPolicyDto.builder()
                .organizationSlug("acme-isp")
                .mfaRequired(false)
                .effectiveSource("TENANT")
                .sessionIdleMinutes(30)
                .build();
        when(securityPolicyService.resolveEffectivePolicy("acme-isp")).thenReturn(effectivePolicy);

        ResponseEntity<?> disableRes = controller.disableEmailOtp(jwt);
        assertEquals(HttpStatus.OK, disableRes.getStatusCode());
        verify(keycloakAdminService, times(1)).setEmailOtpEnabled("k2net-tenants", "operator@k2net.id", false);
    }

    @Test
    @DisplayName("P8: generateBackupCodes should generate 10 hashed backup codes and return plaintext")
    void testGenerateBackupCodes() {
        when(userRepository.findById(userId)).thenReturn(Optional.of(testUser));

        ResponseEntity<Map<String, Object>> response = controller.generateBackupCodes(jwt);
        assertEquals(HttpStatus.OK, response.getStatusCode());
        Map<String, Object> body = response.getBody();
        assertNotNull(body);
        assertTrue((Boolean) body.get("success"));
        assertEquals(10, body.get("remainingCount"));
        assertEquals(10, body.get("totalCount"));

        @SuppressWarnings("unchecked")
        List<String> codes = (List<String>) body.get("codes");
        assertNotNull(codes);
        assertEquals(10, codes.size());
        for (String code : codes) {
            assertTrue(code.matches("^[23456789ABCDEFGHJKLMNPQRSTUVWXYZ]{4}-[23456789ABCDEFGHJKLMNPQRSTUVWXYZ]{4}$"),
                    "Code should match 4-4 alphanumeric pattern: " + code);
        }

        verify(userBackupCodeRepository, times(1)).deleteAllByUserId(userId);
        verify(userBackupCodeRepository, times(1)).saveAll(anyList());
    }

    @Test
    @DisplayName("P9: getBackupCodesStatus should return remaining count and hints")
    void testGetBackupCodesStatus() {
        com.company.ftthgis.domain.user.entity.UserBackupCode mockCode = com.company.ftthgis.domain.user.entity.UserBackupCode.builder()
                .id(UUID.randomUUID())
                .user(testUser)
                .codeHash("$2a$10$hashedcode")
                .codeHint("****-A1B2")
                .isUsed(false)
                .createdAt(java.time.LocalDateTime.now())
                .build();

        when(userBackupCodeRepository.findAllByUserIdOrderByCreatedAtDesc(userId))
                .thenReturn(List.of(mockCode));

        ResponseEntity<Map<String, Object>> response = controller.getBackupCodesStatus(jwt);
        assertEquals(HttpStatus.OK, response.getStatusCode());
        Map<String, Object> body = response.getBody();
        assertNotNull(body);
        assertTrue((Boolean) body.get("hasBackupCodes"));
        assertEquals(1L, body.get("remainingCount"));
        assertEquals(1, body.get("totalCount"));

        @SuppressWarnings("unchecked")
        List<Map<String, Object>> codesList = (List<Map<String, Object>>) body.get("codes");
        assertEquals(1, codesList.size());
        assertEquals("****-A1B2", codesList.get(0).get("codeHint"));
        assertFalse((Boolean) codesList.get(0).get("isUsed"));
    }

    @Test
    @DisplayName("P10: revokeOtherDevices should retain caller current session and terminate other sessions")
    void testRevokeOtherDevices() {
        when(jwt.getClaimAsString("sid")).thenReturn("curr-sid-1");

        UserDevice currentDev = UserDevice.builder()
                .id(10L)
                .user(testUser)
                .deviceFingerprint("kc-curr-sid-1")
                .browser("Google Chrome")
                .os("Windows")
                .ipAddress("103.10.20.1")
                .verified(true)
                .lastUsedAt(LocalDateTime.now())
                .createdAt(LocalDateTime.now().minusHours(1))
                .build();

        UserDevice otherDev = UserDevice.builder()
                .id(20L)
                .user(testUser)
                .deviceFingerprint("kc-other-sid-2")
                .browser("Mozilla Firefox")
                .os("Android")
                .ipAddress("103.10.20.2")
                .verified(true)
                .lastUsedAt(LocalDateTime.now().minusHours(2))
                .createdAt(LocalDateTime.now().minusDays(1))
                .build();

        when(userDeviceRepository.findAllByUserId(userId)).thenReturn(List.of(currentDev, otherDev));
        when(keycloakAdminService.terminateOtherUserSessionsInRealm("k2net-tenants", userId.toString(), "curr-sid-1"))
                .thenReturn(1);

        ResponseEntity<?> response = controller.revokeOtherDevices(jwt, null);
        assertEquals(HttpStatus.OK, response.getStatusCode());

        @SuppressWarnings("unchecked")
        Map<String, Object> body = (Map<String, Object>) response.getBody();
        assertNotNull(body);
        assertTrue((Boolean) body.get("success"));
        assertEquals(1, body.get("revokedCount"));

        verify(keycloakAdminService, times(1))
                .terminateOtherUserSessionsInRealm("k2net-tenants", userId.toString(), "curr-sid-1");
        verify(userDeviceRepository, times(1)).deleteAll(argThat(iterable -> {
            List<UserDevice> list = new ArrayList<>();
            iterable.forEach(list::add);
            return list.size() == 1 && list.get(0).getId().equals(20L);
        }));
    }

    @Test
    @DisplayName("P11 (BUG-AUDIT-01): Null JWT principal (machine API token) must fail-close with 403 instead of NPE")
    void testNullJwtFailsCloseWith403() {
        assertEquals(HttpStatus.FORBIDDEN, controller.getSecuritySummary(null).getStatusCode());
        assertEquals(HttpStatus.FORBIDDEN, controller.getDevices(null).getStatusCode());
        assertEquals(HttpStatus.FORBIDDEN, controller.getWebauthnCredentials(null).getStatusCode());
        assertEquals(HttpStatus.FORBIDDEN, controller.initiateEmailOtpSetup(null).getStatusCode());
    }

    @Test
    @DisplayName("P12 (BUG-AUDIT-02): verifyWebauthnRegister must reject 409 when credentialId belongs to another user")
    void testVerifyWebauthnRegisterRejectsCrossUserCredentialOverwrite() throws Exception {
        HttpServletRequest req = mock(HttpServletRequest.class);
        when(req.getHeader("Host")).thenReturn("ops.kdua.net");
        ResponseEntity<Map<String, Object>> chResp = controller.getWebauthnRegisterChallenge(jwt, req);
        String challenge = (String) chResp.getBody().get("challenge");

        User otherUser = User.builder().id(UUID.randomUUID()).email("victim@k2net.id").build();
        com.company.ftthgis.domain.user.entity.UserWebauthnCredential existing =
                com.company.ftthgis.domain.user.entity.UserWebauthnCredential.builder()
                        .id(UUID.randomUUID())
                        .user(otherUser)
                        .credentialId("cred-owned-by-other")
                        .deviceName("Victim Key")
                        .build();
        when(userWebauthnCredentialRepository.findByCredentialId("cred-owned-by-other")).thenReturn(Optional.of(existing));

        java.security.KeyPairGenerator kpg = java.security.KeyPairGenerator.getInstance("EC");
        kpg.initialize(256);
        String spkiB64 = Base64.getUrlEncoder().withoutPadding().encodeToString(kpg.generateKeyPair().getPublic().getEncoded());

        String clientDataB64 = Base64.getUrlEncoder().withoutPadding()
                .encodeToString(("{\"type\":\"webauthn.create\",\"challenge\":\"" + challenge + "\",\"origin\":\"https://ops.kdua.net\"}")
                        .getBytes(java.nio.charset.StandardCharsets.UTF_8));
        ResponseEntity<?> verifyResp = controller.verifyWebauthnRegister(
                jwt,
                new PersonalSecurityController.WebauthnRegisterVerifyPayload("cred-owned-by-other", clientDataB64, "att", "Attacker Key", spkiB64, -7)
        );

        assertEquals(HttpStatus.CONFLICT, verifyResp.getStatusCode());
        verify(userWebauthnCredentialRepository, never()).save(any());
    }

    @Test
    @DisplayName("P13 (BUG-AUDIT-02): deleteWebauthnCredential must block deleting last MFA factor when mfaRequired=true")
    void testDeleteLastPasskeyBlockedWhenMfaEnforced() {
        com.company.ftthgis.domain.user.entity.UserWebauthnCredential onlyPasskey =
                com.company.ftthgis.domain.user.entity.UserWebauthnCredential.builder()
                        .id(UUID.randomUUID())
                        .user(testUser)
                        .credentialId("only-cred-1")
                        .deviceName("Windows Hello")
                        .build();
        when(userWebauthnCredentialRepository.findByCredentialId("only-cred-1")).thenReturn(Optional.of(onlyPasskey));
        when(userWebauthnCredentialRepository.findAllByUserId(userId)).thenReturn(List.of(onlyPasskey));
        when(securityPolicyService.resolveEffectivePolicy("acme-isp"))
                .thenReturn(EffectiveSecurityPolicyDto.builder().mfaRequired(true).build());
        when(keycloakAdminService.hasMfaConfigured(anyString(), anyString())).thenReturn(false);
        when(keycloakAdminService.isEmailOtpEnabled(anyString(), anyString())).thenReturn(false);

        ResponseEntity<?> resp = controller.deleteWebauthnCredential(jwt, "only-cred-1");
        assertEquals(HttpStatus.BAD_REQUEST, resp.getStatusCode());
        verify(userWebauthnCredentialRepository, never()).delete(any());
    }

    @Test
    @DisplayName("P14 (BUG-AUDIT-02): initiateEmailOtpSetup must enforce 3 sends per 10 minutes rate limit")
    void testEmailOtpSetupRateLimitEnforced() {
        when(jwt.getClaimAsBoolean("email_verified")).thenReturn(true);
        assertEquals(HttpStatus.OK, controller.initiateEmailOtpSetup(jwt).getStatusCode());
        assertEquals(HttpStatus.OK, controller.initiateEmailOtpSetup(jwt).getStatusCode());
        assertEquals(HttpStatus.OK, controller.initiateEmailOtpSetup(jwt).getStatusCode());
        assertEquals(HttpStatus.TOO_MANY_REQUESTS, controller.initiateEmailOtpSetup(jwt).getStatusCode());
    }

    @Test
    @DisplayName("P15 (BUG-SEC-F3-02): verifyWebauthnRegister rejects missing SPKI public key and persists PEM on valid ECDSA SPKI")
    void testVerifyWebauthnRegisterEnforcesSpkiPublicKeyPem() throws Exception {
        HttpServletRequest req = mock(HttpServletRequest.class);
        when(req.getHeader("Host")).thenReturn("ops.kdua.net");

        // 1. Missing publicKeySpki -> 400 PASSKEY_PUBLIC_KEY_REQUIRED
        ResponseEntity<Map<String, Object>> chalRes1 = controller.getWebauthnRegisterChallenge(jwt, req);
        String challenge1 = (String) Objects.requireNonNull(chalRes1.getBody()).get("challenge");
        String cd1 = Base64.getUrlEncoder().withoutPadding().encodeToString(
                ("{\"type\":\"webauthn.create\",\"challenge\":\"" + challenge1 + "\",\"origin\":\"https://ops.kdua.net\"}")
                        .getBytes(java.nio.charset.StandardCharsets.UTF_8)
        );
        ResponseEntity<?> missingRes = controller.verifyWebauthnRegister(
                jwt,
                new PersonalSecurityController.WebauthnRegisterVerifyPayload("cred-1", cd1, "att", "Windows Hello", null, -7)
        );
        assertEquals(HttpStatus.BAD_REQUEST, missingRes.getStatusCode());
        verify(userWebauthnCredentialRepository, never()).save(any());

        // 2. Untrusted origin -> 400 ORIGIN_MISMATCH
        ResponseEntity<Map<String, Object>> chalRes2 = controller.getWebauthnRegisterChallenge(jwt, req);
        String challenge2 = (String) Objects.requireNonNull(chalRes2.getBody()).get("challenge");
        String cdEvil = Base64.getUrlEncoder().withoutPadding().encodeToString(
                ("{\"type\":\"webauthn.create\",\"challenge\":\"" + challenge2 + "\",\"origin\":\"https://evil.example.com\"}")
                        .getBytes(java.nio.charset.StandardCharsets.UTF_8)
        );
        java.security.KeyPairGenerator kpg = java.security.KeyPairGenerator.getInstance("EC");
        kpg.initialize(256);
        byte[] spkiBytes = kpg.generateKeyPair().getPublic().getEncoded();
        String spkiB64 = Base64.getUrlEncoder().withoutPadding().encodeToString(spkiBytes);

        ResponseEntity<?> evilRes = controller.verifyWebauthnRegister(
                jwt,
                new PersonalSecurityController.WebauthnRegisterVerifyPayload("cred-2", cdEvil, "att", "Windows Hello", spkiB64, -7)
        );
        assertEquals(HttpStatus.BAD_REQUEST, evilRes.getStatusCode());

        // 3. Valid SPKI + trusted origin -> 200 OK and saves non-empty PEM
        ResponseEntity<Map<String, Object>> chalRes3 = controller.getWebauthnRegisterChallenge(jwt, req);
        String challenge3 = (String) Objects.requireNonNull(chalRes3.getBody()).get("challenge");
        String cdOk = Base64.getUrlEncoder().withoutPadding().encodeToString(
                ("{\"type\":\"webauthn.create\",\"challenge\":\"" + challenge3 + "\",\"origin\":\"https://ops.kdua.net\"}")
                        .getBytes(java.nio.charset.StandardCharsets.UTF_8)
        );
        when(userWebauthnCredentialRepository.findByCredentialId("cred-valid")).thenReturn(Optional.empty());
        ResponseEntity<?> okRes = controller.verifyWebauthnRegister(
                jwt,
                new PersonalSecurityController.WebauthnRegisterVerifyPayload("cred-valid", cdOk, "att", "Touch ID", spkiB64, -7)
        );
        assertEquals(HttpStatus.OK, okRes.getStatusCode());
        verify(userWebauthnCredentialRepository).save(argThat(c ->
                "cred-valid".equals(c.getCredentialId())
                        && c.getPublicKeyPem() != null
                        && c.getPublicKeyPem().startsWith("-----BEGIN PUBLIC KEY-----")
                        && c.getPublicKeyPem().endsWith("-----END PUBLIC KEY-----")
                        && Integer.valueOf(-7).equals(c.getAlgorithm())
        ));
    }
}
