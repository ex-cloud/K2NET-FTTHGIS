package com.company.ftthgis.service;

import com.company.ftthgis.config.tenant.OrganizationContext;
import com.company.ftthgis.domain.tenant.entity.Organization;
import com.company.ftthgis.domain.tenant.entity.OrganizationMember;
import com.company.ftthgis.domain.tenant.repository.OrganizationMemberRepository;
import com.company.ftthgis.domain.tenant.repository.OrganizationRepository;
import com.company.ftthgis.domain.user.entity.User;
import com.company.ftthgis.domain.user.repository.UserRepository;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.core.io.ByteArrayResource;
import org.springframework.http.HttpEntity;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpMethod;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.util.LinkedMultiValueMap;
import org.springframework.util.MultiValueMap;
import org.springframework.util.StringUtils;
import org.springframework.web.client.RestTemplate;
import org.springframework.web.multipart.MultipartFile;
import org.springframework.web.server.ResponseStatusException;
import org.springframework.web.util.UriComponentsBuilder;

import java.io.IOException;
import java.net.URI;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Multi-tenant isolated user profile avatar service backed by Go storage-gateway (:5004) & MinIO private vault.
 *
 * Security invariants:
 * - Strictly accepts raster JPEG, PNG, or WebP verified by magic bytes (<= 2 MB); blocks SVG/GIF/HTML/XSS.
 * - Stores exclusively inside private `tenant-assets` bucket under server-enforced path:
 *   `tenants/<storageSlug>/avatars/<userId>/<random>.webp`.
 * - Automatically deletes previous vault avatar object upon replacement or removal (zero orphan bloat).
 * - Authenticated proxy verifies same-organization membership before streaming image bytes.
 */
@Service
@Slf4j
@RequiredArgsConstructor
public class UserAvatarService {

    public static final long MAX_AVATAR_BYTES = 2L * 1024L * 1024L;
    private static final String TENANT_ASSETS_BUCKET = "tenant-assets";
    private static final String PLATFORM_STAFF_STORAGE_SLUG = "platform-staff";
    private static final Pattern SAFE_SLUG_PATTERN = Pattern.compile("^[a-z0-9][a-z0-9-]{0,62}$");
    private static final Pattern SAFE_FILENAME_PATTERN = Pattern.compile("^[a-zA-Z0-9._-]{1,120}$");
    private static final Pattern VAULT_OBJ_PARAM_PATTERN =
            Pattern.compile("[?&]obj=([a-z0-9][a-z0-9-]{0,62})/([a-zA-Z0-9._-]{1,120})(?:&|$)");

    private final UserRepository userRepository;
    private final OrganizationRepository organizationRepository;
    private final OrganizationMemberRepository organizationMemberRepository;
    private final RestTemplate restTemplate;

    @Value("${app.gateway.storage-url:http://ftth-storage-gateway:5004}")
    private String storageGatewayUrl;

    @Value("${app.gateway.token:}")
    private String gatewayToken;

    public record AvatarUploadResult(String avatarUrl, long sizeBytes, String contentType) {
    }

    public record AvatarBinary(byte[] bytes, String contentType) {
    }

    public record VaultAvatarRef(String storageSlug, String fileName) {
        public String toObjectKey(UUID userId) {
            return "tenants/" + storageSlug + "/avatars/" + userId + "/" + fileName;
        }
    }

    /**
     * Validates strict raster image magic bytes. Rejects SVG, GIF, HTML, scripts, and malformed files.
     */
    public static String detectAllowedRasterMime(byte[] bytes) {
        if (bytes == null || bytes.length < 12) {
            return null;
        }
        // JPEG: FF D8 FF
        if ((bytes[0] & 0xFF) == 0xFF && (bytes[1] & 0xFF) == 0xD8 && (bytes[2] & 0xFF) == 0xFF) {
            return MediaType.IMAGE_JPEG_VALUE;
        }
        // PNG: 89 50 4E 47 0D 0A 1A 0A
        if ((bytes[0] & 0xFF) == 0x89 && bytes[1] == 0x50 && bytes[2] == 0x4E && bytes[3] == 0x47
                && bytes[4] == 0x0D && bytes[5] == 0x0A && bytes[6] == 0x1A && bytes[7] == 0x0A) {
            return MediaType.IMAGE_PNG_VALUE;
        }
        // WebP: RIFF....WEBP
        if (bytes[0] == 'R' && bytes[1] == 'I' && bytes[2] == 'F' && bytes[3] == 'F'
                && bytes[8] == 'W' && bytes[9] == 'E' && bytes[10] == 'B' && bytes[11] == 'P') {
            return "image/webp";
        }
        return null;
    }

    public static Optional<VaultAvatarRef> parseVaultAvatarRef(String avatarUrl) {
        if (!StringUtils.hasText(avatarUrl)) {
            return Optional.empty();
        }
        Matcher m = VAULT_OBJ_PARAM_PATTERN.matcher(avatarUrl);
        if (!m.find()) {
            return Optional.empty();
        }
        String slug = m.group(1);
        String fileName = m.group(2);
        if (!SAFE_SLUG_PATTERN.matcher(slug).matches()
                || !SAFE_FILENAME_PATTERN.matcher(fileName).matches()
                || fileName.contains("..")) {
            return Optional.empty();
        }
        return Optional.of(new VaultAvatarRef(slug, fileName));
    }

    @Transactional
    public AvatarUploadResult uploadMyAvatar(UUID userId, MultipartFile file) {
        if (file == null || file.isEmpty()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Avatar image file is required.");
        }
        if (file.getSize() > MAX_AVATAR_BYTES) {
            throw new ResponseStatusException(HttpStatus.PAYLOAD_TOO_LARGE, "Avatar image exceeds maximum size of 2 MB.");
        }

        byte[] rawBytes;
        try {
            rawBytes = file.getBytes();
        } catch (IOException e) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Failed to read uploaded avatar image.");
        }
        if (rawBytes.length == 0 || rawBytes.length > MAX_AVATAR_BYTES) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Invalid avatar image size.");
        }

        String detectedMime = detectAllowedRasterMime(rawBytes);
        if (detectedMime == null) {
            throw new ResponseStatusException(
                    HttpStatus.BAD_REQUEST,
                    "INVALID_AVATAR_IMAGE: Only JPEG, PNG, or WebP raster images are permitted."
            );
        }

        User user = userRepository.findById(userId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "User not found."));

        Optional<VaultAvatarRef> previousRef = parseVaultAvatarRef(user.getAvatarUrl());
        String storageSlug = resolveStorageSlugForUser(user);
        String folder = "tenants/" + storageSlug + "/avatars/" + userId;
        String safeUploadName = buildSafeUploadFilename(detectedMime);

        String storedKey = uploadToStorageGateway(storageSlug, userId, folder, safeUploadName, detectedMime, rawBytes);
        String fileName = extractSafeFilenameFromKey(storedKey);
        String newAvatarUrl = "/api/v1/users/" + userId + "/avatar?v=" + System.currentTimeMillis()
                + "&obj=" + storageSlug + "/" + fileName;

        user.setAvatarUrl(newAvatarUrl);
        userRepository.save(user);

        // Best-effort cleanup of replaced vault avatar object to prevent orphan storage growth
        previousRef.ifPresent(prev -> {
            String oldKey = prev.toObjectKey(userId);
            if (!oldKey.equals(storedKey)) {
                deleteFromStorageGatewayQuietly(prev.storageSlug(), userId, oldKey);
            }
        });

        String resultMime = fileName.toLowerCase().endsWith(".webp") ? "image/webp" : detectedMime;
        return new AvatarUploadResult(newAvatarUrl, rawBytes.length, resultMime);
    }

    @Transactional
    public void deleteMyAvatar(UUID userId) {
        User user = userRepository.findById(userId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "User not found."));

        Optional<VaultAvatarRef> existingRef = parseVaultAvatarRef(user.getAvatarUrl());
        user.setAvatarUrl(null);
        userRepository.save(user);

        existingRef.ifPresent(ref -> deleteFromStorageGatewayQuietly(ref.storageSlug(), userId, ref.toObjectKey(userId)));
    }

    @Transactional(readOnly = true)
    public AvatarBinary loadAuthorizedAvatar(UUID callerId, boolean callerIsPlatformAdmin, UUID targetUserId) {
        if (!callerId.equals(targetUserId) && !callerIsPlatformAdmin) {
            UUID activeOrgId = OrganizationContext.getOrganizationId();
            if (activeOrgId == null) {
                throw new AccessDeniedException("Organization context is required to view member avatars.");
            }
            boolean callerInOrg = organizationMemberRepository
                    .findByUserIdAndOrganizationId(callerId, activeOrgId).isPresent();
            boolean targetInOrg = organizationMemberRepository
                    .findByUserIdAndOrganizationId(targetUserId, activeOrgId).isPresent();
            if (!callerInOrg || !targetInOrg) {
                throw new AccessDeniedException("Cross-tenant avatar access denied.");
            }
        }

        User targetUser = userRepository.findById(targetUserId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "User not found."));

        VaultAvatarRef ref = parseVaultAvatarRef(targetUser.getAvatarUrl())
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "User has no stored vault avatar."));

        String objectKey = ref.toObjectKey(targetUserId);
        return fetchBinaryFromStorageGateway(ref.storageSlug(), callerId, objectKey);
    }

    private String resolveStorageSlugForUser(User user) {
        UUID activeOrgId = OrganizationContext.getOrganizationId();
        if (activeOrgId != null) {
            Optional<Organization> org = organizationRepository.findById(activeOrgId);
            if (org.isPresent() && isUsableSlug(org.get().getSlug())) {
                return org.get().getSlug().trim().toLowerCase();
            }
        }
        if (user.getLastActiveOrganization() != null && isUsableSlug(user.getLastActiveOrganization().getSlug())) {
            return user.getLastActiveOrganization().getSlug().trim().toLowerCase();
        }
        List<OrganizationMember> memberships = organizationMemberRepository.findByUserId(user.getId());
        for (OrganizationMember member : memberships) {
            if (member.getOrganization() != null && isUsableSlug(member.getOrganization().getSlug())) {
                return member.getOrganization().getSlug().trim().toLowerCase();
            }
        }
        return PLATFORM_STAFF_STORAGE_SLUG;
    }

    private boolean isUsableSlug(String slug) {
        if (!StringUtils.hasText(slug)) return false;
        String clean = slug.trim().toLowerCase();
        return SAFE_SLUG_PATTERN.matcher(clean).matches()
                && !"system".equals(clean)
                && !"default".equals(clean)
                && !"admin".equals(clean);
    }

    private String buildSafeUploadFilename(String mime) {
        if (MediaType.IMAGE_PNG_VALUE.equals(mime)) return "avatar.png";
        if ("image/webp".equals(mime)) return "avatar.webp";
        return "avatar.jpg";
    }

    private String extractSafeFilenameFromKey(String key) {
        if (!StringUtils.hasText(key)) {
            throw new ResponseStatusException(HttpStatus.BAD_GATEWAY, "Storage gateway did not return an object key.");
        }
        String normalized = key.replace("\\", "/");
        int slash = normalized.lastIndexOf('/');
        String name = slash >= 0 ? normalized.substring(slash + 1) : normalized;
        if (!SAFE_FILENAME_PATTERN.matcher(name).matches() || name.contains("..")) {
            throw new ResponseStatusException(HttpStatus.BAD_GATEWAY, "Invalid object key returned by storage gateway.");
        }
        return name;
    }

    @SuppressWarnings("rawtypes")
    private String uploadToStorageGateway(
            String storageSlug,
            UUID actorId,
            String folder,
            String filename,
            String mimeType,
            byte[] rawBytes) {
        try {
            HttpHeaders headers = buildGatewayHeaders(storageSlug, actorId);
            headers.setContentType(MediaType.MULTIPART_FORM_DATA);

            HttpHeaders filePartHeaders = new HttpHeaders();
            filePartHeaders.setContentType(MediaType.parseMediaType(mimeType));
            ByteArrayResource resource = new ByteArrayResource(rawBytes) {
                @Override
                public String getFilename() {
                    return filename;
                }
            };

            MultiValueMap<String, Object> body = new LinkedMultiValueMap<>();
            body.add("file", new HttpEntity<>(resource, filePartHeaders));
            body.add("bucket", TENANT_ASSETS_BUCKET);
            body.add("folder", folder);

            ResponseEntity<Map> resp = restTemplate.postForEntity(
                    gatewayBaseUrl() + "/api/v1/upload",
                    new HttpEntity<>(body, headers),
                    Map.class
            );
            if (!resp.getStatusCode().is2xxSuccessful() || resp.getBody() == null) {
                throw new ResponseStatusException(HttpStatus.BAD_GATEWAY, "Storage gateway rejected avatar upload.");
            }
            Object rawKey = resp.getBody().get("key");
            String key = rawKey != null ? String.valueOf(rawKey) : "";
            if (!StringUtils.hasText(key)) {
                Object rawUrl = resp.getBody().get("url");
                String remoteUrl = rawUrl != null ? String.valueOf(rawUrl) : "";
                String marker = "/" + TENANT_ASSETS_BUCKET + "/";
                if (remoteUrl.contains(marker)) {
                    key = remoteUrl.substring(remoteUrl.indexOf(marker) + marker.length());
                }
            }
            return key;
        } catch (ResponseStatusException e) {
            throw e;
        } catch (Exception e) {
            log.error("Avatar upload forwarding to storage-gateway failed for slug='{}': {}", storageSlug, e.getMessage());
            throw new ResponseStatusException(HttpStatus.BAD_GATEWAY, "Failed to store avatar image.");
        }
    }

    private AvatarBinary fetchBinaryFromStorageGateway(String storageSlug, UUID actorId, String objectKey) {
        try {
            HttpHeaders headers = buildGatewayHeaders(storageSlug, actorId);
            URI uri = UriComponentsBuilder.fromUriString(gatewayBaseUrl() + "/api/v1/objects/content")
                    .queryParam("slug", storageSlug)
                    .queryParam("key", objectKey)
                    .build()
                    .encode()
                    .toUri();
            ResponseEntity<byte[]> resp = restTemplate.exchange(uri, HttpMethod.GET, new HttpEntity<>(headers), byte[].class);
            if (!resp.getStatusCode().is2xxSuccessful() || resp.getBody() == null) {
                throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Avatar not found in storage vault.");
            }
            String detected = detectAllowedRasterMime(resp.getBody());
            String contentType = detected != null
                    ? detected
                    : (objectKey.toLowerCase().endsWith(".webp") ? "image/webp" : MediaType.IMAGE_JPEG_VALUE);
            return new AvatarBinary(resp.getBody(), contentType);
        } catch (ResponseStatusException e) {
            throw e;
        } catch (Exception e) {
            log.warn("Failed fetching avatar '{}' for slug '{}': {}", objectKey, storageSlug, e.getMessage());
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Avatar could not be retrieved.");
        }
    }

    @SuppressWarnings("rawtypes")
    private void deleteFromStorageGatewayQuietly(String storageSlug, UUID actorId, String objectKey) {
        try {
            HttpHeaders headers = buildGatewayHeaders(storageSlug, actorId);
            URI uri = UriComponentsBuilder.fromUriString(gatewayBaseUrl() + "/api/v1/objects")
                    .queryParam("slug", storageSlug)
                    .queryParam("key", objectKey)
                    .build()
                    .encode()
                    .toUri();
            restTemplate.exchange(uri, HttpMethod.DELETE, new HttpEntity<>(headers), Map.class);
        } catch (Exception e) {
            log.warn("Non-fatal: failed cleaning up previous avatar '{}' in slug '{}': {}", objectKey, storageSlug, e.getMessage());
        }
    }

    private HttpHeaders buildGatewayHeaders(String storageSlug, UUID actorId) {
        HttpHeaders headers = new HttpHeaders();
        if (StringUtils.hasText(gatewayToken)) {
            headers.set("X-Gateway-Token", gatewayToken);
        }
        headers.set("X-Tenant-ID", storageSlug);
        if (actorId != null) {
            headers.set("X-Actor-ID", actorId.toString());
        }
        return headers;
    }

    private String gatewayBaseUrl() {
        return StringUtils.hasText(storageGatewayUrl)
                ? storageGatewayUrl.replaceAll("/+$", "")
                : "http://ftth-storage-gateway:5004";
    }
}
