package com.company.ftthgis.api.user;

import com.company.ftthgis.api.user.dto.UserDto;
import com.company.ftthgis.api.user.dto.UserInviteRequest;
import com.company.ftthgis.api.user.dto.UserStatsDto;
import com.company.ftthgis.service.ConfigurableUserService;
import com.company.ftthgis.service.UserAvatarService;
import lombok.RequiredArgsConstructor;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.web.PageableDefault;
import org.springframework.http.CacheControl;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.multipart.MultipartFile;
import java.time.Duration;
import java.util.UUID;
import java.util.List;
import java.util.Map;

import com.company.ftthgis.service.SystemSettingService;
import java.util.HashMap;

@RestController
@RequestMapping("/api/v1/users")
@RequiredArgsConstructor
public class UserController {

    private static final String INTERACTIVE_JWT_ONLY =
            "isAuthenticated() and !hasAuthority('ROLE_API_CLIENT') and !hasAuthority('ROLE_PAT_CLIENT') and !hasAuthority('ROLE_SCOPED_CLIENT')";

    private final ConfigurableUserService userService;
    private final SystemSettingService settingService;
    private final UserAvatarService userAvatarService;

    @GetMapping("/password-policy")
    @PreAuthorize(INTERACTIVE_JWT_ONLY)
    public Map<String, Object> getPasswordPolicy() {
        int minLength = 8;
        try {
            minLength = Integer.parseInt(settingService.getSettingValue("password_min_length", "8"));
        } catch (NumberFormatException ignored) {}

        int historyLimit = 3;
        try {
            historyLimit = Integer.parseInt(settingService.getSettingValue("password_history_limit", "3"));
        } catch (NumberFormatException ignored) {}

        int expiryDays = 90;
        try {
            expiryDays = Integer.parseInt(settingService.getSettingValue("password_expiry_days", "90"));
        } catch (NumberFormatException ignored) {}

        return Map.of(
            "minLength", minLength,
            "requireSymbols", "true".equalsIgnoreCase(settingService.getSettingValue("password_require_symbols", "true")),
            "requireNumbers", "true".equalsIgnoreCase(settingService.getSettingValue("password_require_numbers", "true")),
            "requireUppercase", "true".equalsIgnoreCase(settingService.getSettingValue("password_require_uppercase", "true")),
            "historyLimit", historyLimit,
            "expiryDays", expiryDays
        );
    }

    @GetMapping("/me")
    @PreAuthorize(INTERACTIVE_JWT_ONLY)
    public UserDto me(@AuthenticationPrincipal Jwt jwt) {
        if (jwt == null) {
            throw new org.springframework.security.access.AccessDeniedException("Interactive JWT session is required.");
        }
        return userService.getCurrentUser(jwt.getSubject());
    }

    @GetMapping("/stats")
    @PreAuthorize("hasRole('super_admin') or hasAuthority('users.view')")
    public UserStatsDto getStats() {
        return userService.getUserStats();
    }

    @GetMapping
    @PreAuthorize("hasRole('super_admin') or hasAuthority('users.view') or hasAuthority('members.view') or hasAuthority('team.view')")
    public Page<UserDto> index(
            @PageableDefault(size = 10, sort = "createdAt") Pageable pageable,
            @RequestParam(required = false) String search,
            @RequestParam(required = false) String role,
            @RequestParam(required = false) String status,
            @RequestParam(required = false) String org,
            @RequestParam(required = false) String scope) {
        return userService.findAll(search, role, status, org, scope, pageable);
    }

    @PostMapping("/invite")
    @PreAuthorize("hasRole('super_admin') or hasAuthority('system.users.create') or hasAuthority('system.security.manage')")
    public org.springframework.http.ResponseEntity<UserDto> invitePlatformUser(@RequestBody UserInviteRequest request) {
        return org.springframework.http.ResponseEntity.ok(userService.inviteUser("system", request));
    }

    @PostMapping("/{id}/resend-verification")
    @PreAuthorize("hasRole('super_admin') or hasAuthority('system.users.manage') or hasAuthority('system.users.create') or hasAuthority('users.manage') or hasAuthority('users.invite') or hasAuthority('members.invite') or hasAuthority('team.invite')")
    public org.springframework.http.ResponseEntity<UserDto> resendVerification(
            @PathVariable UUID id,
            @AuthenticationPrincipal Jwt jwt) {
        String actorId = jwt != null ? jwt.getSubject() : "system";
        return org.springframework.http.ResponseEntity.ok(userService.resendVerification(id, actorId));
    }

    @PutMapping("/{id}")
    @PreAuthorize("hasRole('super_admin') or hasAuthority('users.manage') or hasAuthority('members.manage') or hasAuthority('team.manage') or hasAuthority('system.users.manage')")
    public UserDto update(
            @PathVariable UUID id,
            @RequestBody UpdateUserRequest request,
            @AuthenticationPrincipal Jwt jwt) {
        return userService.updateUser(id, request.fullName(), request.role(), request.status(), request.reason(), request.jobTitle(), request.phone(), jwt.getSubject());
    }

    @PostMapping("/{id}/reset-password")
    @PreAuthorize("hasRole('super_admin') or hasAuthority('system.users.manage') or @tenantSecurity.hasEffectivePermission('users.manage')")
    public org.springframework.http.ResponseEntity<?> resetPassword(
            @PathVariable UUID id,
            @RequestBody ResetPasswordRequest request,
            @AuthenticationPrincipal Jwt jwt) {
        if (jwt == null) {
            throw new org.springframework.security.access.AccessDeniedException("Interactive JWT session is required.");
        }
        try {
            userService.resetPassword(id, request.newPassword(), request.temporary(), jwt.getSubject());
            return org.springframework.http.ResponseEntity.ok().build();
        } catch (org.springframework.security.access.AccessDeniedException ade) {
            throw ade;
        } catch (Exception e) {
            return org.springframework.http.ResponseEntity.internalServerError().body(Map.of(
                    "error", "PASSWORD_RESET_FAILED",
                    "message", "Failed to reset user password."
            ));
        }
    }

    @PutMapping({"/profile", "/me/profile"})
    @PreAuthorize(INTERACTIVE_JWT_ONLY)
    public UserDto updateProfile(
            @RequestBody UpdateProfileRequest request,
            @AuthenticationPrincipal Jwt jwt) {
        if (jwt == null) {
            throw new org.springframework.security.access.AccessDeniedException("Interactive JWT session is required.");
        }
        UUID userId = UUID.fromString(jwt.getSubject());
        return userService.updateProfile(userId, request.fullName(), request.email(), request.avatarUrl(), request.phone());
    }

    @PostMapping(value = "/me/avatar", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    @PreAuthorize(INTERACTIVE_JWT_ONLY)
    public ResponseEntity<Map<String, Object>> uploadMyAvatar(
            @RequestParam("file") MultipartFile file,
            @AuthenticationPrincipal Jwt jwt) {
        if (jwt == null) {
            throw new org.springframework.security.access.AccessDeniedException("Interactive JWT session is required.");
        }
        UUID userId = UUID.fromString(jwt.getSubject());
        UserAvatarService.AvatarUploadResult result = userAvatarService.uploadMyAvatar(userId, file);
        return ResponseEntity.ok(Map.of(
                "success", true,
                "avatarUrl", result.avatarUrl(),
                "sizeBytes", result.sizeBytes(),
                "contentType", result.contentType()
        ));
    }

    @DeleteMapping("/me/avatar")
    @PreAuthorize(INTERACTIVE_JWT_ONLY)
    public ResponseEntity<Map<String, Object>> deleteMyAvatar(@AuthenticationPrincipal Jwt jwt) {
        if (jwt == null) {
            throw new org.springframework.security.access.AccessDeniedException("Interactive JWT session is required.");
        }
        UUID userId = UUID.fromString(jwt.getSubject());
        userAvatarService.deleteMyAvatar(userId);
        Map<String, Object> body = new HashMap<>();
        body.put("success", true);
        body.put("avatarUrl", null);
        return ResponseEntity.ok(body);
    }

    @GetMapping("/{id}/avatar")
    @PreAuthorize(INTERACTIVE_JWT_ONLY)
    public ResponseEntity<byte[]> viewAuthorizedAvatar(
            @PathVariable UUID id,
            @AuthenticationPrincipal Jwt jwt,
            Authentication authentication) {
        if (jwt == null) {
            throw new org.springframework.security.access.AccessDeniedException("Interactive JWT session is required.");
        }
        UUID callerId = UUID.fromString(jwt.getSubject());
        boolean isPlatformAdmin = authentication != null && authentication.getAuthorities().stream()
                .anyMatch(a -> "ROLE_super_admin".equals(a.getAuthority()) || "system.users.read".equals(a.getAuthority()));
        UserAvatarService.AvatarBinary binary = userAvatarService.loadAuthorizedAvatar(callerId, isPlatformAdmin, id);
        return ResponseEntity.ok()
                .contentType(MediaType.parseMediaType(binary.contentType()))
                .header("X-Content-Type-Options", "nosniff")
                .header(HttpHeaders.CACHE_CONTROL, CacheControl.maxAge(Duration.ofHours(1)).cachePrivate().getHeaderValue())
                .body(binary.bytes());
    }

    @GetMapping("/me/social-identities")
    @PreAuthorize(INTERACTIVE_JWT_ONLY)
    public List<Map<String, String>> getSocialIdentities(@AuthenticationPrincipal Jwt jwt) {
        if (jwt == null) {
            throw new org.springframework.security.access.AccessDeniedException("Interactive JWT session is required.");
        }
        UUID userId = UUID.fromString(jwt.getSubject());
        return userService.getUserSocialIdentitiesDetailed(userId);
    }

    @PostMapping("/me/change-password")
    @PreAuthorize(INTERACTIVE_JWT_ONLY)
    public org.springframework.http.ResponseEntity<?> changePassword(
            @RequestBody ChangePasswordRequest request,
            @AuthenticationPrincipal Jwt jwt) {
        if (jwt == null) {
            return org.springframework.http.ResponseEntity.status(403).build();
        }
        try {
            userService.changePassword(
                UUID.fromString(jwt.getSubject()), 
                request.currentPassword(), 
                request.newPassword()
            );
            return org.springframework.http.ResponseEntity.ok(Map.of("success", true, "message", "Password berhasil diubah."));
        } catch (Exception e) {
            return org.springframework.http.ResponseEntity.badRequest().body(Map.of("success", false, "message", e.getMessage()));
        }
    }

    public record UpdateProfileRequest(String fullName, String email, String avatarUrl, String phone) {
    }

    public record UpdateUserRequest(String role, String status, String reason, String jobTitle, String phone, String fullName) {
    }

    public record ResetPasswordRequest(String newPassword, boolean temporary) {
    }

    public record ChangePasswordRequest(String currentPassword, String newPassword) {
    }
}
