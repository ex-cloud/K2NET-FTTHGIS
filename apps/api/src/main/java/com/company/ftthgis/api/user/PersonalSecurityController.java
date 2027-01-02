package com.company.ftthgis.api.user;

import com.company.ftthgis.api.security.dto.EffectiveSecurityPolicyDto;
import com.company.ftthgis.config.security.RequireSudoMode;
import com.company.ftthgis.api.system.DeviceVerificationController.TrustDevicePayload;
import com.company.ftthgis.api.system.DeviceVerificationController.UserDeviceDto;
import com.company.ftthgis.api.user.dto.PersonalSecuritySummaryDto;
import com.company.ftthgis.domain.user.entity.User;
import com.company.ftthgis.domain.user.entity.UserBackupCode;
import com.company.ftthgis.domain.user.entity.UserDevice;
import com.company.ftthgis.domain.user.entity.UserWebauthnCredential;
import com.company.ftthgis.domain.user.repository.UserBackupCodeRepository;
import com.company.ftthgis.domain.user.repository.UserDeviceRepository;
import com.company.ftthgis.domain.user.repository.UserRepository;
import com.company.ftthgis.domain.user.repository.UserWebauthnCredentialRepository;
import com.company.ftthgis.service.DeviceVerificationService;
import com.company.ftthgis.service.EmailService;
import com.company.ftthgis.service.KeycloakAdminService;
import com.company.ftthgis.service.SecurityPolicyService;
import jakarta.servlet.http.HttpServletRequest;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.*;

import java.time.Duration;
import java.time.OffsetDateTime;
import java.util.*;
import java.util.concurrent.ConcurrentHashMap;
import java.util.stream.Collectors;

/**
 * <h1>Personal Caller Self-Service Security Controller</h1>
 * <p>
 * Canonical user-scoped security management under {@code /api/v1/me/...}.
 * Scoped strictly to the caller's JWT subject claim (Anti-IDOR).
 * </p>
 */
@RestController
@RequestMapping("/api/v1/me")
@Slf4j
public class PersonalSecurityController {

    private final UserDeviceRepository userDeviceRepository;
    private final DeviceVerificationService deviceVerificationService;
    private final UserRepository userRepository;
    private final SecurityPolicyService securityPolicyService;
    private final KeycloakAdminService keycloakAdminService;
    private final UserWebauthnCredentialRepository userWebauthnCredentialRepository;
    private final Optional<StringRedisTemplate> redisTemplate;
    private final EmailService emailService;
    private final UserBackupCodeRepository userBackupCodeRepository;
    private final PasswordEncoder passwordEncoder;

    @Autowired
    public PersonalSecurityController(
            UserDeviceRepository userDeviceRepository,
            DeviceVerificationService deviceVerificationService,
            UserRepository userRepository,
            SecurityPolicyService securityPolicyService,
            KeycloakAdminService keycloakAdminService,
            UserWebauthnCredentialRepository userWebauthnCredentialRepository,
            Optional<StringRedisTemplate> redisTemplate,
            Optional<EmailService> emailService,
            Optional<UserBackupCodeRepository> userBackupCodeRepository,
            Optional<PasswordEncoder> passwordEncoder) {
        this.userDeviceRepository = userDeviceRepository;
        this.deviceVerificationService = deviceVerificationService;
        this.userRepository = userRepository;
        this.securityPolicyService = securityPolicyService;
        this.keycloakAdminService = keycloakAdminService;
        this.userWebauthnCredentialRepository = userWebauthnCredentialRepository;
        this.redisTemplate = redisTemplate;
        this.emailService = emailService != null ? emailService.orElse(null) : null;
        this.userBackupCodeRepository = userBackupCodeRepository != null ? userBackupCodeRepository.orElse(null) : null;
        this.passwordEncoder = passwordEncoder != null && passwordEncoder.isPresent()
                ? passwordEncoder.get()
                : new BCryptPasswordEncoder();
    }

    public PersonalSecurityController(
            UserDeviceRepository userDeviceRepository,
            DeviceVerificationService deviceVerificationService,
            UserRepository userRepository,
            SecurityPolicyService securityPolicyService,
            KeycloakAdminService keycloakAdminService,
            UserWebauthnCredentialRepository userWebauthnCredentialRepository,
            Optional<StringRedisTemplate> redisTemplate,
            Optional<EmailService> emailService) {
        this(userDeviceRepository, deviceVerificationService, userRepository,
                securityPolicyService, keycloakAdminService, userWebauthnCredentialRepository,
                redisTemplate, emailService, Optional.empty(), Optional.empty());
    }

    public PersonalSecurityController(
            UserDeviceRepository userDeviceRepository,
            DeviceVerificationService deviceVerificationService,
            UserRepository userRepository,
            SecurityPolicyService securityPolicyService,
            KeycloakAdminService keycloakAdminService,
            UserWebauthnCredentialRepository userWebauthnCredentialRepository,
            Optional<StringRedisTemplate> redisTemplate) {
        this(userDeviceRepository, deviceVerificationService, userRepository,
                securityPolicyService, keycloakAdminService, userWebauthnCredentialRepository,
                redisTemplate, Optional.empty(), Optional.empty(), Optional.empty());
    }

    private static final String INTERACTIVE_JWT_ONLY =
            "isAuthenticated() and !hasAuthority('ROLE_API_CLIENT') and !hasAuthority('ROLE_PAT_CLIENT') and !hasAuthority('ROLE_SCOPED_CLIENT')";
    private static final int EMAIL_OTP_MAX_PER_WINDOW = 3;
    private static final Duration EMAIL_OTP_RATE_WINDOW = Duration.ofMinutes(10);

    // Fallback challenge & rate-limit in-memory cache if Redis is not bound
    private static final Map<String, Long> challengeExpiryMap = new ConcurrentHashMap<>();
    private static final Map<String, String> challengeStore = new ConcurrentHashMap<>();
    private static final Map<String, Long> emailOtpRateWindowExpiry = new ConcurrentHashMap<>();
    private static final Map<String, Integer> emailOtpRateCounts = new ConcurrentHashMap<>();

    @GetMapping("/devices")
    @PreAuthorize(INTERACTIVE_JWT_ONLY)
    @org.springframework.transaction.annotation.Transactional
    public ResponseEntity<List<UserDeviceDto>> getDevices(
            @AuthenticationPrincipal Jwt jwt,
            HttpServletRequest request) {
        if (jwt == null) {
            return ResponseEntity.status(403).build();
        }
        UUID userId = UUID.fromString(jwt.getSubject());
        User user = userRepository.findById(userId).orElse(null);
        String targetRealm = resolveRealmFromJwt(jwt);

        String currentSid = extractCurrentSessionId(jwt);
        String userAgent = request != null ? request.getHeader("User-Agent") : null;
        String ipAddress = extractClientIp(request);
        String browser = parseBrowserFromUserAgent(userAgent);
        String os = parseOsFromUserAgent(userAgent);
        String currentFp = resolveCurrentDeviceFingerprint(currentSid, request != null, browser, os, ipAddress);

        List<UserDevice> devices = new ArrayList<>(userDeviceRepository.findAllByUserId(userId));

        // 1. Upsert caller's current device session if we have request metadata or a Keycloak session ID
        if (user != null && (!currentFp.isBlank() || devices.isEmpty())) {
            String effectiveFp = !currentFp.isBlank()
                    ? currentFp
                    : "session-" + UUID.randomUUID().toString().substring(0, 8);
            currentFp = effectiveFp;

            UserDevice existingCurrent = null;
            for (UserDevice d : devices) {
                if (effectiveFp.equals(d.getDeviceFingerprint())) {
                    existingCurrent = d;
                    break;
                }
            }

            java.time.LocalDateTime now = java.time.LocalDateTime.now();
            if (existingCurrent != null) {
                existingCurrent.setLastUsedAt(now);
                if (request != null) {
                    existingCurrent.setBrowser(browser);
                    existingCurrent.setOs(os);
                    existingCurrent.setIpAddress(ipAddress);
                }
                existingCurrent.setVerified(true);
                userDeviceRepository.save(existingCurrent);
            } else {
                UserDevice activeDevice = UserDevice.builder()
                        .user(user)
                        .deviceFingerprint(effectiveFp)
                        .browser(browser)
                        .os(os)
                        .ipAddress(ipAddress)
                        .verified(true)
                        .createdAt(now)
                        .lastUsedAt(now)
                        .build();
                UserDevice saved = userDeviceRepository.save(activeDevice);
                devices.add(saved);
            }
        }

        // 2. Reconcile live Keycloak user sessions into user_devices
        List<org.keycloak.representations.idm.UserSessionRepresentation> kcSessions =
                keycloakAdminService.getUserActiveSessionsInRealm(targetRealm, userId.toString());
        if (kcSessions != null && !kcSessions.isEmpty()) {
            Set<String> activeKcFps = new HashSet<>();
            Map<String, UserDevice> byFp = new HashMap<>();
            for (UserDevice d : devices) {
                if (d.getDeviceFingerprint() != null) {
                    byFp.put(d.getDeviceFingerprint(), d);
                }
            }

            for (var sess : kcSessions) {
                if (sess.getId() == null || sess.getId().isBlank()) continue;
                String kcFp = "kc-" + sess.getId();
                activeKcFps.add(kcFp);

                if (!byFp.containsKey(kcFp) && user != null) {
                    boolean isThisCurrent = sess.getId().equals(currentSid);
                    java.time.LocalDateTime startTime = sess.getStart() > 0
                            ? java.time.LocalDateTime.ofInstant(java.time.Instant.ofEpochMilli(sess.getStart()), java.time.ZoneId.systemDefault())
                            : java.time.LocalDateTime.now();
                    java.time.LocalDateTime lastAccess = sess.getLastAccess() > 0
                            ? java.time.LocalDateTime.ofInstant(java.time.Instant.ofEpochMilli(sess.getLastAccess()), java.time.ZoneId.systemDefault())
                            : startTime;

                    UserDevice synced = UserDevice.builder()
                            .user(user)
                            .deviceFingerprint(kcFp)
                            .browser(isThisCurrent ? browser : "Web Browser Session")
                            .os(isThisCurrent ? os : "Authenticated Device")
                            .ipAddress(sess.getIpAddress() != null && !sess.getIpAddress().isBlank() ? sess.getIpAddress() : ipAddress)
                            .verified(true)
                            .createdAt(startTime)
                            .lastUsedAt(lastAccess)
                            .build();
                    UserDevice saved = userDeviceRepository.save(synced);
                    devices.add(saved);
                    byFp.put(kcFp, saved);
                }
            }

            // Prune stale kc-* rows that are no longer active in Keycloak
            Iterator<UserDevice> it = devices.iterator();
            while (it.hasNext()) {
                UserDevice d = it.next();
                String fp = d.getDeviceFingerprint();
                if (fp != null && fp.startsWith("kc-") && !activeKcFps.contains(fp) && !fp.equals(currentFp)) {
                    userDeviceRepository.delete(d);
                    it.remove();
                }
            }
        }

        // Sort by lastUsedAt descending before determining fallback current session
        devices.sort((a, b) -> {
            java.time.LocalDateTime la = a.getLastUsedAt() != null ? a.getLastUsedAt() : java.time.LocalDateTime.MIN;
            java.time.LocalDateTime lb = b.getLastUsedAt() != null ? b.getLastUsedAt() : java.time.LocalDateTime.MIN;
            return lb.compareTo(la);
        });

        final String matchedCurrentFp = resolveMatchedCurrentFingerprint(devices, currentFp);

        List<UserDeviceDto> dtos = devices.stream()
                .map(d -> new UserDeviceDto(
                        d.getId(),
                        d.getDeviceFingerprint(),
                        d.getBrowser(),
                        d.getOs(),
                        d.getIpAddress(),
                        d.isVerified(),
                        d.getLastUsedAt() != null ? d.getLastUsedAt().toString() : "",
                        d.getCreatedAt() != null ? d.getCreatedAt().toString() : "",
                        d.getDeviceFingerprint() != null && d.getDeviceFingerprint().equals(matchedCurrentFp)
                ))
                .sorted((a, b) -> Boolean.compare(b.isCurrent(), a.isCurrent()))
                .collect(Collectors.toList());

        return ResponseEntity.ok(dtos);
    }

    public ResponseEntity<List<UserDeviceDto>> getDevices(Jwt jwt) {
        return getDevices(jwt, null);
    }

    @DeleteMapping("/devices/{deviceId}")
    @PreAuthorize(INTERACTIVE_JWT_ONLY)
    @org.springframework.transaction.annotation.Transactional
    public ResponseEntity<?> revokeDevice(
            @AuthenticationPrincipal Jwt jwt,
            @PathVariable Long deviceId) {
        if (jwt == null) {
            return ResponseEntity.status(403).build();
        }

        UUID userId = UUID.fromString(jwt.getSubject());
        String targetRealm = resolveRealmFromJwt(jwt);
        return userDeviceRepository.findById(deviceId)
                .map(device -> {
                    if (!device.getUser().getId().equals(userId)) {
                        return ResponseEntity.status(403).body(Map.of(
                                "success", false,
                                "message", "Unauthorized to revoke this device"
                        ));
                    }
                    String fp = device.getDeviceFingerprint();
                    if (fp != null && fp.startsWith("kc-")) {
                        String kcSessionId = fp.substring(3);
                        keycloakAdminService.terminateUserSessionInRealm(targetRealm, kcSessionId);
                    }
                    userDeviceRepository.delete(device);
                    log.info("🗑️ Caller {} untrusted and revoked device {} (fp={})", userId, deviceId, fp);
                    return ResponseEntity.ok(Map.of(
                            "success", true,
                            "message", "Device untrusted and deleted successfully"
                    ));
                })
                .orElse(ResponseEntity.notFound().build());
    }

    @DeleteMapping("/devices/others")
    @PreAuthorize(INTERACTIVE_JWT_ONLY)
    @org.springframework.transaction.annotation.Transactional
    public ResponseEntity<?> revokeOtherDevices(
            @AuthenticationPrincipal Jwt jwt,
            HttpServletRequest request) {
        if (jwt == null) {
            return ResponseEntity.status(403).build();
        }

        UUID userId = UUID.fromString(jwt.getSubject());
        String targetRealm = resolveRealmFromJwt(jwt);
        String currentSid = extractCurrentSessionId(jwt);
        String userAgent = request != null ? request.getHeader("User-Agent") : null;
        String ipAddress = extractClientIp(request);
        String browser = parseBrowserFromUserAgent(userAgent);
        String os = parseOsFromUserAgent(userAgent);
        String currentFp = resolveCurrentDeviceFingerprint(currentSid, request != null, browser, os, ipAddress);

        // 1. Terminate all other live Keycloak sessions for this user
        int kcTerminated = keycloakAdminService.terminateOtherUserSessionsInRealm(targetRealm, userId.toString(), currentSid);

        // 2. Delete all other device records in PostgreSQL except the caller's current device
        List<UserDevice> devices = new ArrayList<>(userDeviceRepository.findAllByUserId(userId));
        devices.sort((a, b) -> {
            java.time.LocalDateTime la = a.getLastUsedAt() != null ? a.getLastUsedAt() : java.time.LocalDateTime.MIN;
            java.time.LocalDateTime lb = b.getLastUsedAt() != null ? b.getLastUsedAt() : java.time.LocalDateTime.MIN;
            return lb.compareTo(la);
        });

        String keepFp = resolveMatchedCurrentFingerprint(devices, currentFp);
        List<UserDevice> toDelete = new ArrayList<>();
        for (UserDevice d : devices) {
            if (keepFp == null || !keepFp.equals(d.getDeviceFingerprint())) {
                String fp = d.getDeviceFingerprint();
                if (fp != null && fp.startsWith("kc-")) {
                    String sid = fp.substring(3);
                    if (!sid.equals(currentSid)) {
                        keycloakAdminService.terminateUserSessionInRealm(targetRealm, sid);
                    }
                }
                toDelete.add(d);
            }
        }

        if (!toDelete.isEmpty()) {
            userDeviceRepository.deleteAll(toDelete);
        }

        int revokedCount = Math.max(toDelete.size(), kcTerminated);
        log.info("🛡️ Caller {} revoked {} other device sessions in realm {}", userId, revokedCount, targetRealm);
        return ResponseEntity.ok(Map.of(
                "success", true,
                "revokedCount", revokedCount,
                "message", "All other device sessions have been revoked successfully."
        ));
    }

    private static String extractCurrentSessionId(Jwt jwt) {
        if (jwt == null) return "";
        String sid = jwt.getClaimAsString("sid");
        if (sid != null && !sid.isBlank()) {
            return sid.trim();
        }
        String sessionState = jwt.getClaimAsString("session_state");
        if (sessionState != null && !sessionState.isBlank()) {
            return sessionState.trim();
        }
        return "";
    }

    private static String extractClientIp(HttpServletRequest request) {
        if (request == null) return "127.0.0.1";
        String resolved = com.company.ftthgis.config.security.ClientIpResolver.resolveClientIp(request);
        return (resolved != null && !resolved.isBlank()) ? resolved : "127.0.0.1";
    }

    private static String parseBrowserFromUserAgent(String userAgent) {
        if (userAgent == null || userAgent.isBlank()) return "Current Web Browser";
        if (userAgent.contains("Edg/")) return "Microsoft Edge";
        if (userAgent.contains("OPR/") || userAgent.contains("Opera")) return "Opera";
        if (userAgent.contains("Chrome/")) return "Google Chrome";
        if (userAgent.contains("Firefox/")) return "Mozilla Firefox";
        if (userAgent.contains("Safari/")) return "Apple Safari";
        return "Web Browser";
    }

    private static String parseOsFromUserAgent(String userAgent) {
        if (userAgent == null || userAgent.isBlank()) return "Current OS";
        if (userAgent.contains("Windows NT 10.0") || userAgent.contains("Windows")) return "Windows";
        if (userAgent.contains("Android")) return "Android";
        if (userAgent.contains("iPhone") || userAgent.contains("iPad")) return "iOS";
        if (userAgent.contains("Mac OS X") || userAgent.contains("Macintosh")) return "macOS";
        if (userAgent.contains("Linux")) return "Linux";
        return "Desktop OS";
    }

    private static String resolveCurrentDeviceFingerprint(
            String currentSid, boolean hasRequest, String browser, String os, String ipAddress) {
        if (currentSid != null && !currentSid.isBlank()) {
            return "kc-" + currentSid;
        }
        if (!hasRequest) {
            return "";
        }
        try {
            java.security.MessageDigest digest = java.security.MessageDigest.getInstance("SHA-256");
            byte[] hash = digest.digest((browser + "|" + os + "|" + ipAddress).getBytes(java.nio.charset.StandardCharsets.UTF_8));
            StringBuilder hex = new StringBuilder();
            for (int i = 0; i < 8 && i < hash.length; i++) {
                hex.append(String.format("%02x", hash[i]));
            }
            return "fp-" + hex;
        } catch (Exception e) {
            return "fp-current";
        }
    }

    private static String resolveMatchedCurrentFingerprint(List<UserDevice> sortedDevices, String currentFp) {
        if (sortedDevices == null || sortedDevices.isEmpty()) return null;
        if (currentFp != null && !currentFp.isBlank()) {
            for (UserDevice d : sortedDevices) {
                if (currentFp.equals(d.getDeviceFingerprint())) {
                    return currentFp;
                }
            }
        }
        return sortedDevices.get(0).getDeviceFingerprint();
    }

    @PostMapping("/devices/trust-current")
    @PreAuthorize(INTERACTIVE_JWT_ONLY)
    public ResponseEntity<?> trustCurrentDevice(
            @AuthenticationPrincipal Jwt jwt,
            @RequestBody TrustDevicePayload payload,
            HttpServletRequest request) {
        if (jwt == null) {
            return ResponseEntity.status(403).build();
        }

        if (payload.deviceFingerprint() == null || payload.deviceFingerprint().trim().isEmpty()) {
            return ResponseEntity.badRequest().body(Map.of(
                    "success", false,
                    "message", "deviceFingerprint is required"
            ));
        }

        UUID userId = UUID.fromString(jwt.getSubject());
        String ipAddress = extractClientIp(request);

        boolean verified = deviceVerificationService.trustDeviceDirectly(
                userId,
                payload.deviceFingerprint(),
                payload.browser() != null ? payload.browser() : "Current Browser",
                payload.os() != null ? payload.os() : "Current OS",
                ipAddress
        );

        if (verified) {
            return ResponseEntity.ok(Map.of(
                    "success", true,
                    "message", "Perangkat berhasil diverifikasi dan ditambahkan ke daftar perangkat terpercaya."
            ));
        } else {
            return ResponseEntity.internalServerError().body(Map.of(
                    "success", false,
                    "message", "Gagal mendaftarkan perangkat terpercaya"
            ));
        }
    }

    private String resolveRealmFromJwt(Jwt jwt) {
        if (jwt != null && jwt.getIssuer() != null) {
            String iss = jwt.getIssuer().toString();
            if (iss.endsWith("/realms/ftth-realm")) {
                return "ftth-realm";
            }
        }
        return "k2net-tenants";
    }

    @GetMapping("/security")
    @PreAuthorize(INTERACTIVE_JWT_ONLY)
    @org.springframework.transaction.annotation.Transactional
    public ResponseEntity<PersonalSecuritySummaryDto> getSecuritySummary(@AuthenticationPrincipal Jwt jwt) {
        if (jwt == null) {
            return ResponseEntity.status(403).build();
        }
        UUID userId = UUID.fromString(jwt.getSubject());
        User user = userRepository.findById(userId).orElse(null);

        String email = jwt.getClaimAsString("email");
        String username = jwt.getClaimAsString("preferred_username");
        String phone = user != null ? user.getPhone() : "";
        String targetRealm = resolveRealmFromJwt(jwt);

        // Resolve organization slug ("system" for platform internal staff, or tenant slug)
        String orgSlug = "system";
        if (user != null && user.getOrganization() != null) {
            orgSlug = user.getOrganization().getSlug();
        }

        EffectiveSecurityPolicyDto effectivePolicy = securityPolicyService.resolveEffectivePolicy(orgSlug);

        // Check Keycloak credentials live and registered WebAuthn passkeys
        String lookupIdentifier = (email != null && !email.isBlank()) ? email : (username != null && !username.isBlank() ? username : userId.toString());
        boolean hasKeycloakMfa = keycloakAdminService.hasMfaConfigured(targetRealm, lookupIdentifier);
        if (!hasKeycloakMfa && !lookupIdentifier.equals(userId.toString())) {
            hasKeycloakMfa = keycloakAdminService.hasMfaConfigured(targetRealm, userId.toString());
        }
        boolean emailOtpActive = keycloakAdminService.isEmailOtpEnabled(targetRealm, lookupIdentifier);
        if (!emailOtpActive && !lookupIdentifier.equals(userId.toString())) {
            emailOtpActive = keycloakAdminService.isEmailOtpEnabled(targetRealm, userId.toString());
        }
        boolean hasWebauthnCreds = !userWebauthnCredentialRepository.findAllByUserId(userId).isEmpty();
        boolean totpActive = hasKeycloakMfa || (user != null && user.isMfaEnabled() && !hasWebauthnCreds && !emailOtpActive);
        boolean mfaActive = (user != null && user.isMfaEnabled()) || hasKeycloakMfa || hasWebauthnCreds || emailOtpActive;

        String effectiveEmail = (email != null && !email.isBlank()) ? email : (user != null && user.getEmail() != null ? user.getEmail() : "");
        boolean emailVerified = !effectiveEmail.isBlank() && (
                Boolean.TRUE.equals(jwt.getClaimAsBoolean("email_verified"))
                        || (user != null && !"PENDING_ACTIVATION".equalsIgnoreCase(user.getStatus()) && !"PENDING".equalsIgnoreCase(user.getStatus()))
                        || keycloakAdminService.isUserEmailVerified(targetRealm, lookupIdentifier)
        );

        if (user != null && (hasKeycloakMfa || hasWebauthnCreds || emailOtpActive) && !user.isMfaEnabled()) {
            user.setMfaEnabled(true);
            userRepository.save(user);
        }

        int devicesCount = userDeviceRepository.findAllByUserId(userId).size();

        // Linked social identities
        List<String> linkedProviders = new ArrayList<>();
        try {
            var identities = keycloakAdminService.getUserFederatedIdentities(targetRealm, userId.toString());
            for (var idp : identities) {
                linkedProviders.add(idp.getIdentityProvider());
            }
        } catch (Exception ignored) {}

        String fullName = user != null && user.getFullName() != null && !user.getFullName().isBlank()
                ? user.getFullName()
                : (jwt.getClaimAsString("name") != null ? jwt.getClaimAsString("name") : "");

        long backupCodesRemaining = userBackupCodeRepository != null ? userBackupCodeRepository.countByUserIdAndIsUsedFalse(userId) : 0;
        long backupCodesTotal = userBackupCodeRepository != null ? userBackupCodeRepository.countByUserId(userId) : 0;

        PersonalSecuritySummaryDto summary = PersonalSecuritySummaryDto.builder()
                .fullName(fullName)
                .email(effectiveEmail)
                .username(username != null ? username : "")
                .phone(phone != null ? phone : "")
                .avatarUrl(user != null ? user.getAvatarUrl() : null)
                .mfaEnabled(mfaActive)
                .totpEnabled(totpActive)
                .passkeyEnabled(hasWebauthnCreds)
                .emailOtpEnabled(emailOtpActive)
                .emailVerified(emailVerified)
                .mfaEnforced(effectivePolicy.isMfaRequired())
                .mfaEnforcementSource(effectivePolicy.getEffectiveSource())
                .trustedDevicesCount(devicesCount)
                .activeSessionsCount(Math.max(devicesCount, 1))
                .linkedProviders(linkedProviders)
                .backupCodesConfigured(backupCodesTotal > 0)
                .backupCodesRemaining((int) backupCodesRemaining)
                .backupCodesTotal((int) backupCodesTotal)
                .build();

        return ResponseEntity.ok(summary);
    }

    @GetMapping("/mfa/backup-codes")
    @PreAuthorize(INTERACTIVE_JWT_ONLY)
    @org.springframework.transaction.annotation.Transactional(readOnly = true)
    public ResponseEntity<Map<String, Object>> getBackupCodesStatus(@AuthenticationPrincipal Jwt jwt) {
        if (jwt == null) {
            return ResponseEntity.status(403).build();
        }
        UUID userId = UUID.fromString(jwt.getSubject());
        if (userBackupCodeRepository == null) {
            return ResponseEntity.ok(Map.of(
                    "hasBackupCodes", false,
                    "remainingCount", 0,
                    "totalCount", 0,
                    "codes", List.of()
            ));
        }

        List<UserBackupCode> codes = userBackupCodeRepository.findAllByUserIdOrderByCreatedAtDesc(userId);
        long remaining = codes.stream().filter(c -> !c.isUsed()).count();
        List<Map<String, Object>> hints = codes.stream().map(c -> {
            Map<String, Object> item = new LinkedHashMap<>();
            item.put("id", c.getId().toString());
            item.put("codeHint", c.getCodeHint());
            item.put("isUsed", c.isUsed());
            item.put("usedAt", c.getUsedAt() != null ? c.getUsedAt().toString() : null);
            return item;
        }).collect(Collectors.toList());

        java.time.LocalDateTime generatedAt = codes.isEmpty() ? null : codes.get(0).getCreatedAt();

        Map<String, Object> resp = new LinkedHashMap<>();
        resp.put("hasBackupCodes", !codes.isEmpty());
        resp.put("remainingCount", remaining);
        resp.put("totalCount", codes.size());
        resp.put("generatedAt", generatedAt != null ? generatedAt.toString() : null);
        resp.put("codes", hints);

        return ResponseEntity.ok(resp);
    }

    @PostMapping("/mfa/backup-codes/generate")
    @PreAuthorize(INTERACTIVE_JWT_ONLY)
    @RequireSudoMode(action = "account.backup_codes.generate")
    @org.springframework.transaction.annotation.Transactional
    public ResponseEntity<Map<String, Object>> generateBackupCodes(@AuthenticationPrincipal Jwt jwt) {
        if (jwt == null) {
            return ResponseEntity.status(403).build();
        }
        UUID userId = UUID.fromString(jwt.getSubject());
        User user = userRepository.findById(userId).orElse(null);
        if (user == null) {
            return ResponseEntity.status(404).body(Map.of(
                    "success", false,
                    "message", "Pengguna tidak ditemukan."
            ));
        }

        if (userBackupCodeRepository == null) {
            return ResponseEntity.status(500).body(Map.of(
                    "success", false,
                    "message", "Repositori kode cadangan tidak tersedia."
            ));
        }

        // Invalidate / remove previous backup codes for this user to prevent stale code accumulation
        userBackupCodeRepository.deleteAllByUserId(userId);

        // Standard Crockford-compatible alphanumeric alphabet (anti-ambiguous characters: no 0/O, no 1/I/L)
        final String ALPHABET = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";
        java.security.SecureRandom random = new java.security.SecureRandom();
        List<String> plainCodes = new ArrayList<>(10);
        List<UserBackupCode> entities = new ArrayList<>(10);
        java.time.LocalDateTime now = java.time.LocalDateTime.now();

        for (int i = 0; i < 10; i++) {
            StringBuilder sb = new StringBuilder(9);
            for (int j = 0; j < 4; j++) {
                sb.append(ALPHABET.charAt(random.nextInt(ALPHABET.length())));
            }
            sb.append("-");
            for (int j = 0; j < 4; j++) {
                sb.append(ALPHABET.charAt(random.nextInt(ALPHABET.length())));
            }
            String plain = sb.toString();
            plainCodes.add(plain);

            String hash = passwordEncoder.encode(plain);
            String hint = "****-" + plain.substring(5);

            entities.add(UserBackupCode.builder()
                    .user(user)
                    .codeHash(hash)
                    .codeHint(hint)
                    .isUsed(false)
                    .build());
        }

        userBackupCodeRepository.saveAll(entities);

        log.info("Generated 10 new emergency backup codes for user {} ({})", user.getEmail(), user.getId());

        Map<String, Object> resp = new LinkedHashMap<>();
        resp.put("success", true);
        resp.put("message", "10 Kode pemulihan darurat offline berhasil dibuat.");
        resp.put("codes", plainCodes);
        resp.put("generatedAt", now.toString());
        resp.put("remainingCount", 10);
        resp.put("totalCount", 10);

        return ResponseEntity.ok(resp);
    }

    public record TotpVerifyPayload(String secret, String code) {}

    @PostMapping("/mfa/totp/setup")
    @PreAuthorize(INTERACTIVE_JWT_ONLY)
    public ResponseEntity<Map<String, String>> generateTotpSetup(@AuthenticationPrincipal Jwt jwt) {
        if (jwt == null) {
            return ResponseEntity.status(403).build();
        }
        String email = jwt.getClaimAsString("email");
        String username = jwt.getClaimAsString("preferred_username");
        String accountLabel = (email != null && !email.isBlank()) ? email : (username != null ? username : jwt.getSubject());
        String issuer = "K2NET FTTH";

        String base32Secret = generateRandomBase32Secret(20);
        String formattedSecret = base32Secret.replaceAll("(.{4})", "$1 ").trim();
        String encodedIssuer = java.net.URLEncoder.encode(issuer, java.nio.charset.StandardCharsets.UTF_8).replace("+", "%20");
        // Keep account label unencoded for '@' per RFC 6238 & Google Authenticator URI specification
        String safeAccount = accountLabel.replace(":", "");

        String otpauthUri = String.format(
                "otpauth://totp/%s:%s?secret=%s&issuer=%s",
                encodedIssuer,
                safeAccount,
                base32Secret,
                encodedIssuer
        );

        return ResponseEntity.ok(Map.of(
                "secret", base32Secret,
                "formattedSecret", formattedSecret,
                "otpauthUri", otpauthUri,
                "accountName", accountLabel,
                "issuer", issuer
        ));
    }

    @PostMapping("/mfa/totp/verify")
    @PreAuthorize(INTERACTIVE_JWT_ONLY)
    @org.springframework.transaction.annotation.Transactional
    public ResponseEntity<?> verifyAndActivateTotp(
            @AuthenticationPrincipal Jwt jwt,
            @RequestBody TotpVerifyPayload payload) {
        if (jwt == null) {
            return ResponseEntity.status(403).build();
        }

        if (payload == null || payload.secret() == null || payload.secret().isBlank()
                || payload.code() == null || !payload.code().trim().matches("^[0-9]{6}$")) {
            return ResponseEntity.badRequest().body(Map.of(
                    "success", false,
                    "message", "Kode autentikator 6 digit dan kunci rahasia wajib diisi."
            ));
        }

        String cleanSecret = payload.secret().replaceAll("\\s+", "").toUpperCase(Locale.ROOT);
        String cleanCode = payload.code().trim();

        if (!verifyTotpCode(cleanSecret, cleanCode)) {
            return ResponseEntity.badRequest().body(Map.of(
                    "success", false,
                    "message", "Kode 6 digit tidak valid atau telah kedaluwarsa. Pastikan waktu perangkat Anda sinkron."
            ));
        }

        UUID userId = UUID.fromString(jwt.getSubject());
        String email = jwt.getClaimAsString("email");
        String username = jwt.getClaimAsString("preferred_username");
        String targetRealm = resolveRealmFromJwt(jwt);
        String lookupEmail = (email != null && !email.isBlank()) ? email : (username != null && !username.isBlank() ? username : userId.toString());

        keycloakAdminService.saveUserTotpSecret(targetRealm, lookupEmail, cleanSecret);

        userRepository.findById(userId).ifPresent(u -> {
            u.setMfaEnabled(true);
            userRepository.save(u);
        });

        log.info("🛡️ Caller {} activated TOTP 2FA in realm {}", lookupEmail, targetRealm);
        return ResponseEntity.ok(Map.of(
                "success", true,
                "mfaEnabled", true,
                "totpEnabled", true,
                "message", "Authenticator App (2FA/TOTP) berhasil diaktifkan."
        ));
    }

    @DeleteMapping("/mfa/totp")
    @PreAuthorize(INTERACTIVE_JWT_ONLY)
    @RequireSudoMode(action = "account.mfa.totp.disable")
    @org.springframework.transaction.annotation.Transactional
    public ResponseEntity<?> disableTotp(@AuthenticationPrincipal Jwt jwt) {
        if (jwt == null) {
            return ResponseEntity.status(403).build();
        }
        UUID userId = UUID.fromString(jwt.getSubject());
        User user = userRepository.findById(userId).orElse(null);
        String orgSlug = (user != null && user.getOrganization() != null) ? user.getOrganization().getSlug() : "system";
        EffectiveSecurityPolicyDto effectivePolicy = securityPolicyService.resolveEffectivePolicy(orgSlug);

        String email = jwt.getClaimAsString("email");
        String username = jwt.getClaimAsString("preferred_username");
        String targetRealm = resolveRealmFromJwt(jwt);
        String lookupEmail = (email != null && !email.isBlank()) ? email : (username != null && !username.isBlank() ? username : userId.toString());

        boolean hasRemainingPasskeys = !userWebauthnCredentialRepository.findAllByUserId(userId).isEmpty();
        boolean emailOtpActive = keycloakAdminService.isEmailOtpEnabled(targetRealm, lookupEmail);

        if (effectivePolicy.isMfaRequired() && !hasRemainingPasskeys && !emailOtpActive) {
            return ResponseEntity.badRequest().body(Map.of(
                    "success", false,
                    "message", "Tidak dapat menonaktifkan 2FA karena organisasi atau platform mewajibkan MFA."
            ));
        }

        keycloakAdminService.disableUserTotp(targetRealm, lookupEmail);

        boolean anyMfaRemaining = hasRemainingPasskeys || emailOtpActive;
        if (user != null) {
            user.setMfaEnabled(anyMfaRemaining);
            userRepository.save(user);
        }

        return ResponseEntity.ok(Map.of(
                "success", true,
                "mfaEnabled", anyMfaRemaining,
                "totpEnabled", false,
                "message", "Authenticator App (2FA/TOTP) berhasil dinonaktifkan."
        ));
    }

    // =========================================================================
    // Email Authentication (Email OTP 2FA) Self-Service Endpoints
    // =========================================================================

    public record EmailOtpVerifyPayload(String code) {}

    private static String maskEmailAddress(String email) {
        if (email == null || !email.contains("@")) return "***";
        String[] parts = email.split("@", 2);
        String local = parts[0];
        String domain = parts[1];
        if (local.length() <= 2) {
            return local.charAt(0) + "***@" + domain;
        }
        return local.substring(0, 2) + "***@" + domain;
    }

    private boolean isEmailOtpRateLimited(UUID userId) {
        String rateKey = "auth:me-email-otp-rate:" + userId;
        if (redisTemplate.isPresent()) {
            try {
                Long count = redisTemplate.get().opsForValue().increment(rateKey);
                if (count != null && count == 1L) {
                    redisTemplate.get().expire(rateKey, EMAIL_OTP_RATE_WINDOW);
                }
                return count != null && count > EMAIL_OTP_MAX_PER_WINDOW;
            } catch (Exception e) {
                log.warn("Redis rate-limit fallback for email OTP setup: {}", e.getMessage());
            }
        }
        long now = System.currentTimeMillis();
        Long expiry = emailOtpRateWindowExpiry.get(rateKey);
        if (expiry == null || now > expiry) {
            emailOtpRateWindowExpiry.put(rateKey, now + EMAIL_OTP_RATE_WINDOW.toMillis());
            emailOtpRateCounts.put(rateKey, 1);
            return false;
        }
        int next = emailOtpRateCounts.merge(rateKey, 1, Integer::sum);
        return next > EMAIL_OTP_MAX_PER_WINDOW;
    }

    @PostMapping("/mfa/email/setup")
    @PreAuthorize(INTERACTIVE_JWT_ONLY)
    @org.springframework.transaction.annotation.Transactional(readOnly = true)
    public ResponseEntity<?> initiateEmailOtpSetup(
            @AuthenticationPrincipal Jwt jwt,
            HttpServletRequest request) {
        if (jwt == null) {
            return ResponseEntity.status(403).build();
        }
        UUID userId = UUID.fromString(jwt.getSubject());
        if (isEmailOtpRateLimited(userId)) {
            return ResponseEntity.status(429).body(Map.of(
                    "success", false,
                    "error", "TOO_MANY_REQUESTS",
                    "message", "Terlalu banyak permintaan kode verifikasi email. Harap tunggu beberapa menit sebelum mencoba lagi."
            ));
        }
        User user = userRepository.findById(userId).orElse(null);
        String email = jwt.getClaimAsString("email");
        if ((email == null || email.isBlank()) && user != null) {
            email = user.getEmail();
        }
        String username = jwt.getClaimAsString("preferred_username");
        String targetRealm = resolveRealmFromJwt(jwt);
        String lookupIdentifier = (email != null && !email.isBlank()) ? email : (username != null && !username.isBlank() ? username : userId.toString());

        boolean emailVerified = (email != null && !email.isBlank()) && (
                Boolean.TRUE.equals(jwt.getClaimAsBoolean("email_verified"))
                        || (user != null && !"PENDING_ACTIVATION".equalsIgnoreCase(user.getStatus()) && !"PENDING".equalsIgnoreCase(user.getStatus()))
                        || keycloakAdminService.isUserEmailVerified(targetRealm, lookupIdentifier)
        );

        if (!emailVerified || email == null || email.isBlank()) {
            return ResponseEntity.badRequest().body(Map.of(
                    "success", false,
                    "message", "Alamat email akun Anda belum terverifikasi. Metode autentikasi email hanya dapat digunakan pada email terverifikasi."
            ));
        }

        String otpCode = String.format("%06d", new java.security.SecureRandom().nextInt(1_000_000));
        String cacheKey = "auth:me-email-otp:" + userId;
        if (redisTemplate.isPresent()) {
            redisTemplate.get().opsForValue().set(cacheKey, otpCode, Duration.ofMinutes(5));
        } else {
            challengeStore.put(cacheKey, otpCode);
            challengeExpiryMap.put(cacheKey, System.currentTimeMillis() + 300_000L);
        }

        if (emailService != null) {
            String recipientName = jwt.getClaimAsString("name");
            if ((recipientName == null || recipientName.isBlank()) && user != null) {
                recipientName = (user.getFullName() != null && !user.getFullName().isBlank())
                        ? user.getFullName()
                        : user.getUsername();
            }
            if (recipientName == null || recipientName.isBlank()) {
                recipientName = (username != null && !username.isBlank()) ? username : email;
            }

            String clientIp = extractClientIp(request);

            emailService.sendMfaOtpEmail(email, recipientName, otpCode, clientIp);
        }

        return ResponseEntity.ok(Map.of(
                "success", true,
                "maskedEmail", maskEmailAddress(email),
                "message", "Kode verifikasi 6 digit telah dikirimkan ke alamat email Anda."
        ));
    }

    public ResponseEntity<?> initiateEmailOtpSetup(Jwt jwt) {
        return initiateEmailOtpSetup(jwt, null);
    }

    @PostMapping("/mfa/email/verify")
    @PreAuthorize(INTERACTIVE_JWT_ONLY)
    @org.springframework.transaction.annotation.Transactional
    public ResponseEntity<?> verifyAndActivateEmailOtp(
            @AuthenticationPrincipal Jwt jwt,
            @RequestBody EmailOtpVerifyPayload payload) {
        if (jwt == null) {
            return ResponseEntity.status(403).build();
        }

        if (payload == null || payload.code() == null || !payload.code().trim().matches("^[0-9]{6}$")) {
            return ResponseEntity.badRequest().body(Map.of(
                    "success", false,
                    "message", "Kode verifikasi 6 digit wajib diisi."
            ));
        }

        UUID userId = UUID.fromString(jwt.getSubject());
        String cacheKey = "auth:me-email-otp:" + userId;
        String expectedCode = null;
        if (redisTemplate.isPresent()) {
            expectedCode = redisTemplate.get().opsForValue().get(cacheKey);
        } else {
            Long expiry = challengeExpiryMap.get(cacheKey);
            if (expiry != null && System.currentTimeMillis() < expiry) {
                expectedCode = challengeStore.get(cacheKey);
            }
        }

        if (expectedCode == null || !expectedCode.equals(payload.code().trim())) {
            return ResponseEntity.badRequest().body(Map.of(
                    "success", false,
                    "message", "Kode verifikasi 6 digit tidak valid atau telah kedaluwarsa."
            ));
        }

        if (redisTemplate.isPresent()) {
            redisTemplate.get().delete(cacheKey);
        } else {
            challengeStore.remove(cacheKey);
            challengeExpiryMap.remove(cacheKey);
        }

        String email = jwt.getClaimAsString("email");
        String username = jwt.getClaimAsString("preferred_username");
        String targetRealm = resolveRealmFromJwt(jwt);
        String lookupEmail = (email != null && !email.isBlank()) ? email : (username != null && !username.isBlank() ? username : userId.toString());

        keycloakAdminService.setEmailOtpEnabled(targetRealm, lookupEmail, true);

        userRepository.findById(userId).ifPresent(u -> {
            u.setMfaEnabled(true);
            userRepository.save(u);
        });

        log.info("✉️ Caller {} activated Email OTP 2FA in realm {}", lookupEmail, targetRealm);
        return ResponseEntity.ok(Map.of(
                "success", true,
                "mfaEnabled", true,
                "emailOtpEnabled", true,
                "message", "Autentikasi Dua Faktor via Email berhasil diaktifkan."
        ));
    }

    @DeleteMapping("/mfa/email")
    @PreAuthorize(INTERACTIVE_JWT_ONLY)
    @RequireSudoMode(action = "account.mfa.email.disable")
    @org.springframework.transaction.annotation.Transactional
    public ResponseEntity<?> disableEmailOtp(@AuthenticationPrincipal Jwt jwt) {
        if (jwt == null) {
            return ResponseEntity.status(403).build();
        }
        UUID userId = UUID.fromString(jwt.getSubject());
        User user = userRepository.findById(userId).orElse(null);
        String orgSlug = (user != null && user.getOrganization() != null) ? user.getOrganization().getSlug() : "system";
        EffectiveSecurityPolicyDto effectivePolicy = securityPolicyService.resolveEffectivePolicy(orgSlug);

        String email = jwt.getClaimAsString("email");
        String username = jwt.getClaimAsString("preferred_username");
        String targetRealm = resolveRealmFromJwt(jwt);
        String lookupEmail = (email != null && !email.isBlank()) ? email : (username != null && !username.isBlank() ? username : userId.toString());

        boolean hasRemainingPasskeys = !userWebauthnCredentialRepository.findAllByUserId(userId).isEmpty();
        boolean hasTotp = keycloakAdminService.hasMfaConfigured(targetRealm, lookupEmail);

        if (effectivePolicy.isMfaRequired() && !hasRemainingPasskeys && !hasTotp) {
            return ResponseEntity.badRequest().body(Map.of(
                    "success", false,
                    "message", "Tidak dapat menonaktifkan Email 2FA karena organisasi atau platform mewajibkan MFA."
            ));
        }

        keycloakAdminService.setEmailOtpEnabled(targetRealm, lookupEmail, false);

        boolean anyMfaRemaining = hasRemainingPasskeys || hasTotp;
        if (user != null) {
            user.setMfaEnabled(anyMfaRemaining);
            userRepository.save(user);
        }

        return ResponseEntity.ok(Map.of(
                "success", true,
                "mfaEnabled", anyMfaRemaining,
                "emailOtpEnabled", false,
                "message", "Autentikasi Email 2FA berhasil dinonaktifkan."
        ));
    }

    // =========================================================================
    // WebAuthn / FIDO2 Passkeys Self-Service Endpoints
    // =========================================================================

    public record WebauthnCredentialDto(
            UUID id,
            String credentialId,
            String deviceName,
            Integer algorithm,
            Long signCounter,
            String createdAt,
            String lastUsedAt
    ) {}

    @GetMapping("/webauthn/credentials")
    @PreAuthorize(INTERACTIVE_JWT_ONLY)
    @org.springframework.transaction.annotation.Transactional(readOnly = true)
    public ResponseEntity<List<WebauthnCredentialDto>> getWebauthnCredentials(@AuthenticationPrincipal Jwt jwt) {
        if (jwt == null) {
            return ResponseEntity.status(403).build();
        }
        UUID userId = UUID.fromString(jwt.getSubject());
        List<UserWebauthnCredential> creds = userWebauthnCredentialRepository.findAllByUserId(userId);
        List<WebauthnCredentialDto> dtos = creds.stream()
                .map(c -> new WebauthnCredentialDto(
                        c.getId(),
                        c.getCredentialId(),
                        c.getDeviceName(),
                        c.getAlgorithm(),
                        c.getSignCounter(),
                        c.getCreatedAt() != null ? c.getCreatedAt().toString() : "",
                        c.getLastUsedAt() != null ? c.getLastUsedAt().toString() : ""
                ))
                .collect(Collectors.toList());
        return ResponseEntity.ok(dtos);
    }

    @PostMapping("/webauthn/register/challenge")
    @PreAuthorize(INTERACTIVE_JWT_ONLY)
    public ResponseEntity<Map<String, Object>> getWebauthnRegisterChallenge(
            @AuthenticationPrincipal Jwt jwt,
            HttpServletRequest request) {
        if (jwt == null) {
            return ResponseEntity.status(403).build();
        }

        UUID userId = UUID.fromString(jwt.getSubject());
        byte[] challengeBytes = new byte[32];
        new java.security.SecureRandom().nextBytes(challengeBytes);
        String challengeStr = Base64.getUrlEncoder().withoutPadding().encodeToString(challengeBytes);

        String cacheKey = "auth:webauthn-reg-challenge:" + userId;
        if (redisTemplate.isPresent()) {
            redisTemplate.get().opsForValue().set(cacheKey, challengeStr, Duration.ofMinutes(2));
        } else {
            challengeStore.put(cacheKey, challengeStr);
            challengeExpiryMap.put(cacheKey, System.currentTimeMillis() + 120_000L);
        }

        String host = request.getHeader("Host");
        String rpId = (host != null && host.contains("localhost")) ? "localhost" : "kdua.net";
        String email = jwt.getClaimAsString("email");
        String username = jwt.getClaimAsString("preferred_username");
        String displayName = (email != null && !email.isBlank()) ? email : (username != null ? username : jwt.getSubject());

        return ResponseEntity.ok(Map.of(
                "challenge", challengeStr,
                "rp", Map.of("id", rpId, "name", "K2NET FTTH GIS"),
                "user", Map.of(
                        "id", Base64.getUrlEncoder().withoutPadding().encodeToString(userId.toString().getBytes(java.nio.charset.StandardCharsets.UTF_8)),
                        "name", displayName,
                        "displayName", displayName
                ),
                "pubKeyCredParams", List.of(
                        Map.of("type", "public-key", "alg", -7),  // ES256
                        Map.of("type", "public-key", "alg", -257) // RS256
                ),
                "timeout", 60000,
                "attestation", "none"
        ));
    }

    public record WebauthnRegisterVerifyPayload(
            String credentialId,
            String clientDataJSON,
            String attestationObject,
            String deviceName,
            String publicKeySpki,
            Integer publicKeyAlgorithm
    ) {}

    private static final com.fasterxml.jackson.databind.ObjectMapper WEBAUTHN_JSON =
            new com.fasterxml.jackson.databind.ObjectMapper();

    private static byte[] decodeBase64Flexible(String raw) {
        String trimmed = raw.trim();
        try {
            return Base64.getUrlDecoder().decode(trimmed);
        } catch (IllegalArgumentException ignored) {
            return Base64.getDecoder().decode(trimmed);
        }
    }

    private static boolean isTrustedWebauthnRegistrationOrigin(String rawOrigin) {
        if (rawOrigin == null || rawOrigin.isBlank()) {
            return false;
        }
        try {
            java.net.URI uri = java.net.URI.create(rawOrigin.trim());
            String scheme = uri.getScheme() != null ? uri.getScheme().toLowerCase(Locale.ROOT) : "";
            String host = uri.getHost() != null ? uri.getHost().toLowerCase(Locale.ROOT) : "";
            if (host.isEmpty()) {
                return false;
            }
            if ((uri.getPath() != null && !uri.getPath().isEmpty())
                    || uri.getQuery() != null
                    || uri.getFragment() != null
                    || uri.getUserInfo() != null) {
                return false;
            }
            if ("localhost".equals(host) || "127.0.0.1".equals(host)) {
                return "http".equals(scheme) || "https".equals(scheme);
            }
            return "https".equals(scheme) && ("kdua.net".equals(host) || host.endsWith(".kdua.net"));
        } catch (IllegalArgumentException e) {
            return false;
        }
    }

    private static String parseAndFormatSpkiPem(String publicKeySpkiB64, Integer requestedAlgorithm) {
        if (publicKeySpkiB64 == null || publicKeySpkiB64.isBlank()) {
            throw new IllegalArgumentException("Kunci publik SPKI Passkey wajib disertakan.");
        }
        byte[] spkiBytes = decodeBase64Flexible(publicKeySpkiB64);
        if (spkiBytes.length < 32 || spkiBytes.length > 4096) {
            throw new IllegalArgumentException("Ukuran kunci publik SPKI Passkey tidak valid.");
        }
        java.security.spec.X509EncodedKeySpec keySpec = new java.security.spec.X509EncodedKeySpec(spkiBytes);
        String preferredAlg = (requestedAlgorithm != null && requestedAlgorithm == -257) ? "RSA" : "EC";
        String fallbackAlg = "RSA".equals(preferredAlg) ? "EC" : "RSA";
        java.security.PublicKey parsed = null;
        for (String alg : List.of(preferredAlg, fallbackAlg)) {
            try {
                parsed = java.security.KeyFactory.getInstance(alg).generatePublic(keySpec);
                break;
            } catch (Exception ignored) {
                // Try fallback key algorithm
            }
        }
        if (parsed == null) {
            throw new IllegalArgumentException("Kunci publik Passkey bukan kunci EC/RSA SPKI yang valid.");
        }
        String base64Body = Base64.getMimeEncoder(64, "\n".getBytes(java.nio.charset.StandardCharsets.US_ASCII))
                .encodeToString(parsed.getEncoded());
        return "-----BEGIN PUBLIC KEY-----\n" + base64Body + "\n-----END PUBLIC KEY-----";
    }

    @PostMapping("/webauthn/register/verify")
    @PreAuthorize(INTERACTIVE_JWT_ONLY)
    @org.springframework.transaction.annotation.Transactional
    public ResponseEntity<?> verifyWebauthnRegister(
            @AuthenticationPrincipal Jwt jwt,
            @RequestBody WebauthnRegisterVerifyPayload payload) {
        if (jwt == null) {
            return ResponseEntity.status(403).build();
        }

        if (payload == null || payload.credentialId() == null || payload.credentialId().isBlank()
                || payload.clientDataJSON() == null || payload.clientDataJSON().isBlank()) {
            return ResponseEntity.badRequest().body(Map.of(
                    "success", false,
                    "message", "Payload pendaftaran Passkey tidak lengkap."
            ));
        }

        UUID userId = UUID.fromString(jwt.getSubject());
        String cacheKey = "auth:webauthn-reg-challenge:" + userId;
        String expectedChallenge = null;

        if (redisTemplate.isPresent()) {
            expectedChallenge = redisTemplate.get().opsForValue().getAndDelete(cacheKey);
        } else {
            Long expiry = challengeExpiryMap.get(cacheKey);
            if (expiry != null && System.currentTimeMillis() < expiry) {
                expectedChallenge = challengeStore.remove(cacheKey);
            }
            challengeExpiryMap.remove(cacheKey);
        }

        if (expectedChallenge == null || expectedChallenge.isBlank()) {
            return ResponseEntity.status(401).body(Map.of(
                    "success", false,
                    "message", "Sesi challenge pendaftaran telah kedaluwarsa. Silakan coba lagi."
            ));
        }

        // Strict JSON validation of clientDataJSON (type, constant-time challenge, trusted origin)
        try {
            byte[] clientDataBytes = decodeBase64Flexible(payload.clientDataJSON());
            @SuppressWarnings("unchecked")
            Map<String, Object> clientData = WEBAUTHN_JSON.readValue(clientDataBytes, Map.class);
            String type = clientData.get("type") instanceof String s ? s : "";
            String challenge = clientData.get("challenge") instanceof String s ? s : "";
            String origin = clientData.get("origin") instanceof String s ? s : "";

            boolean challengeOk = java.security.MessageDigest.isEqual(
                    challenge.getBytes(java.nio.charset.StandardCharsets.UTF_8),
                    expectedChallenge.getBytes(java.nio.charset.StandardCharsets.UTF_8)
            );
            if (!"webauthn.create".equals(type) || !challengeOk) {
                return ResponseEntity.badRequest().body(Map.of(
                        "success", false,
                        "message", "Challenge pendaftaran biometrik tidak cocok."
                ));
            }
            if (!isTrustedWebauthnRegistrationOrigin(origin)) {
                return ResponseEntity.badRequest().body(Map.of(
                        "success", false,
                        "error", "ORIGIN_MISMATCH",
                        "message", "Origin pendaftaran Passkey tidak diizinkan."
                ));
            }
        } catch (Exception e) {
            return ResponseEntity.badRequest().body(Map.of(
                    "success", false,
                    "message", "Format clientDataJSON tidak valid."
            ));
        }

        // Strict fail-close SPKI Public Key validation & canonical PEM persistence (BUG-SEC-F3-02)
        String publicKeyPem;
        try {
            publicKeyPem = parseAndFormatSpkiPem(payload.publicKeySpki(), payload.publicKeyAlgorithm());
        } catch (IllegalArgumentException e) {
            return ResponseEntity.badRequest().body(Map.of(
                    "success", false,
                    "error", "PASSKEY_PUBLIC_KEY_REQUIRED",
                    "message", e.getMessage()
            ));
        }
        int resolvedAlgorithm = (payload.publicKeyAlgorithm() != null && (payload.publicKeyAlgorithm() == -7 || payload.publicKeyAlgorithm() == -257))
                ? payload.publicKeyAlgorithm()
                : -7;

        User user = userRepository.findById(userId).orElse(null);
        if (user == null) {
            return ResponseEntity.status(404).body(Map.of("success", false, "message", "User tidak ditemukan"));
        }

        String rawCredId = payload.credentialId().trim();
        String deviceName = (payload.deviceName() != null && !payload.deviceName().isBlank())
                ? payload.deviceName().trim()
                : "Passkey Security Key";

        var existingOpt = userWebauthnCredentialRepository.findByCredentialId(rawCredId);
        if (existingOpt.isPresent()) {
            UserWebauthnCredential existing = existingOpt.get();
            if (existing.getUser() == null || !existing.getUser().getId().equals(userId)) {
                return ResponseEntity.status(409).body(Map.of(
                        "success", false,
                        "error", "CREDENTIAL_ALREADY_OWNED",
                        "message", "Kredensial Passkey ini sudah terdaftar pada akun lain."
                ));
            }
            existing.setDeviceName(deviceName);
            existing.setPublicKeyPem(publicKeyPem);
            existing.setAlgorithm(resolvedAlgorithm);
            if (payload.attestationObject() != null && !payload.attestationObject().isBlank()) {
                existing.setPublicKeyCose(payload.attestationObject());
            }
            existing.setLastUsedAt(OffsetDateTime.now());
            if (existing.getTransports() == null || existing.getTransports().isBlank()) {
                existing.setTransports("[\"internal\",\"hybrid\"]");
            }
            userWebauthnCredentialRepository.save(existing);
        } else {
            UserWebauthnCredential credential = UserWebauthnCredential.builder()
                    .user(user)
                    .credentialId(rawCredId)
                    .publicKeyCose(payload.attestationObject() != null ? payload.attestationObject() : rawCredId)
                    .publicKeyPem(publicKeyPem)
                    .algorithm(resolvedAlgorithm)
                    .signCounter(0L)
                    .deviceName(deviceName)
                    .transports("[\"internal\",\"hybrid\"]")
                    .lastUsedAt(OffsetDateTime.now())
                    .build();
            userWebauthnCredentialRepository.save(credential);
        }

        user.setMfaEnabled(true);
        userRepository.save(user);

        log.info("✅ WebAuthn Passkey '{}' registered successfully for user '{}' ({})",
                deviceName, user.getEmail(), user.getId());

        return ResponseEntity.ok(Map.of(
                "success", true,
                "message", "Passkey / Kunci Keamanan berhasil didaftarkan.",
                "credentialId", rawCredId,
                "deviceName", deviceName
        ));
    }

    @DeleteMapping("/webauthn/credentials/{credentialId}")
    @PreAuthorize(INTERACTIVE_JWT_ONLY)
    @RequireSudoMode(action = "account.webauthn.delete")
    @org.springframework.transaction.annotation.Transactional
    public ResponseEntity<?> deleteWebauthnCredential(
            @AuthenticationPrincipal Jwt jwt,
            @PathVariable String credentialId) {
        if (jwt == null) {
            return ResponseEntity.status(403).build();
        }

        UUID userId = UUID.fromString(jwt.getSubject());
        var opt = userWebauthnCredentialRepository.findByCredentialId(credentialId);
        if (opt.isEmpty() || !opt.get().getUser().getId().equals(userId)) {
            return ResponseEntity.status(404).body(Map.of(
                    "success", false,
                    "message", "Kredensial Passkey tidak ditemukan atau tidak memiliki hak akses."
            ));
        }

        User user = userRepository.findById(userId).orElse(null);
        String orgSlug = (user != null && user.getOrganization() != null) ? user.getOrganization().getSlug() : "system";
        EffectiveSecurityPolicyDto effectivePolicy = securityPolicyService.resolveEffectivePolicy(orgSlug);

        String targetRealm = resolveRealmFromJwt(jwt);
        String email = jwt.getClaimAsString("email");
        String username = jwt.getClaimAsString("preferred_username");
        String lookupEmail = (email != null && !email.isBlank()) ? email : (username != null && !username.isBlank() ? username : userId.toString());
        boolean hasKeycloakMfa = keycloakAdminService.hasMfaConfigured(targetRealm, lookupEmail);
        boolean hasEmailOtp = keycloakAdminService.isEmailOtpEnabled(targetRealm, lookupEmail);

        List<UserWebauthnCredential> existingAll = userWebauthnCredentialRepository.findAllByUserId(userId);
        long remainingPasskeyCount = existingAll.stream()
                .filter(c -> !credentialId.equals(c.getCredentialId()))
                .count();

        if (effectivePolicy != null && effectivePolicy.isMfaRequired()
                && remainingPasskeyCount == 0 && !hasKeycloakMfa && !hasEmailOtp) {
            return ResponseEntity.badRequest().body(Map.of(
                    "success", false,
                    "message", "Tidak dapat menghapus Passkey terakhir karena organisasi atau platform mewajibkan MFA."
            ));
        }

        userWebauthnCredentialRepository.delete(opt.get());

        if (remainingPasskeyCount == 0 && !hasKeycloakMfa && !hasEmailOtp && user != null) {
            user.setMfaEnabled(false);
            userRepository.save(user);
        }

        return ResponseEntity.ok(Map.of(
                "success", true,
                "message", "Kredensial Passkey berhasil dihapus."
        ));
    }

    private static final String BASE32_CHARS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

    private static String generateRandomBase32Secret(int byteLength) {
        byte[] bytes = new byte[byteLength];
        new java.security.SecureRandom().nextBytes(bytes);
        StringBuilder sb = new StringBuilder((byteLength * 8 + 4) / 5);
        int buffer = bytes[0] & 0xFF;
        int next = 1;
        int bitsLeft = 8;
        while (bitsLeft > 0 || next < bytes.length) {
            if (bitsLeft < 5) {
                if (next < bytes.length) {
                    buffer <<= 8;
                    buffer |= (bytes[next++] & 0xFF);
                    bitsLeft += 8;
                } else {
                    int pad = 5 - bitsLeft;
                    buffer <<= pad;
                    bitsLeft += pad;
                }
            }
            int index = 0x1F & (buffer >> (bitsLeft - 5));
            bitsLeft -= 5;
            sb.append(BASE32_CHARS.charAt(index));
        }
        return sb.toString();
    }

    private static byte[] decodeBase32(String base32) {
        String clean = base32.replaceAll("[=\\s]", "").toUpperCase(Locale.ROOT);
        int outLength = clean.length() * 5 / 8;
        byte[] result = new byte[outLength];
        int buffer = 0;
        int bitsLeft = 0;
        int count = 0;
        for (int i = 0; i < clean.length(); i++) {
            int val = BASE32_CHARS.indexOf(clean.charAt(i));
            if (val < 0) continue;
            buffer <<= 5;
            buffer |= val & 0x1F;
            bitsLeft += 5;
            if (bitsLeft >= 8) {
                result[count++] = (byte) ((buffer >> (bitsLeft - 8)) & 0xFF);
                bitsLeft -= 8;
            }
        }
        return result;
    }

    public static boolean verifyTotpCode(String base32Secret, String code) {
        try {
            byte[] keyBytes = decodeBase32(base32Secret);
            long currentWindow = System.currentTimeMillis() / 1000L / 30L;
            for (long offset = -1; offset <= 1; offset++) {
                String candidate = generateTotpAtWindow(keyBytes, currentWindow + offset);
                if (candidate.equals(code)) {
                    return true;
                }
            }
            return false;
        } catch (Exception e) {
            return false;
        }
    }

    private static String generateTotpAtWindow(byte[] key, long window) throws Exception {
        byte[] data = new byte[8];
        long value = window;
        for (int i = 7; i >= 0; i--) {
            data[i] = (byte) (value & 0xFF);
            value >>= 8;
        }
        javax.crypto.Mac mac = javax.crypto.Mac.getInstance("HmacSHA1");
        mac.init(new javax.crypto.spec.SecretKeySpec(key, "HmacSHA1"));
        byte[] hash = mac.doFinal(data);
        int offset = hash[hash.length - 1] & 0x0F;
        int binary = ((hash[offset] & 0x7F) << 24)
                | ((hash[offset + 1] & 0xFF) << 16)
                | ((hash[offset + 2] & 0xFF) << 8)
                | (hash[offset + 3] & 0xFF);
        int otp = binary % 1_000_000;
        return String.format("%06d", otp);
    }
}

