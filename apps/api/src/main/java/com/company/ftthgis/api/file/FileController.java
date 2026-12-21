package com.company.ftthgis.api.file;

import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.core.io.ByteArrayResource;
import org.springframework.http.HttpEntity;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.util.LinkedMultiValueMap;
import org.springframework.util.MultiValueMap;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.client.RestTemplate;
import org.springframework.web.multipart.MultipartFile;

import java.util.Map;
import java.util.UUID;

import com.company.ftthgis.config.tenant.OrganizationContext;
import com.company.ftthgis.domain.tenant.entity.Organization;
import com.company.ftthgis.domain.tenant.repository.OrganizationRepository;
import com.company.ftthgis.service.FileStorageService;
import com.company.ftthgis.service.ProjectQuotaService;
import com.company.ftthgis.api.exception.QuotaExceededException;
import lombok.RequiredArgsConstructor;

@RestController
@RequestMapping("/api/v1/files")
@Slf4j
@RequiredArgsConstructor
@PreAuthorize("hasAnyAuthority('network.manage', 'system.contracts.upload', 'system.settings.manage', 'organizations.update', 'system.tenants.approve', 'system.tenants.create', 'system.documents.manage', 'ROLE_super_admin', 'ROLE_admin', 'super_admin', 'admin')")
public class FileController {

    @Value("${app.gateway.storage-url}")
    private String gatewayUrl;

    @Value("${app.gateway.token}")
    private String gatewayToken;

    @Value("${app.minio.endpoint:http://minio:9000}")
    private String minioEndpoint;

    private final RestTemplate restTemplate;
    private final FileStorageService fileStorageService;
    private final ProjectQuotaService projectQuotaService;
    private final OrganizationRepository organizationRepository;

    @GetMapping("/public/files/view")
    @PreAuthorize("permitAll()")
    public ResponseEntity<byte[]> viewPublicFile(
            @RequestParam(value = "bucket", defaultValue = "public-contents") String bucket,
            @RequestParam("key") String key) {
        if (key == null || key.isBlank() || key.contains("..") || key.contains("\\")) {
            return ResponseEntity.badRequest().build();
        }
        if (!"public-contents".equals(bucket)) {
            return ResponseEntity.status(org.springframework.http.HttpStatus.FORBIDDEN).build();
        }
        try {
            String sanitizedKey = key.startsWith("/") ? key.substring(1) : key;
            org.springframework.web.util.UriComponentsBuilder uriBuilder =
                    org.springframework.web.util.UriComponentsBuilder.fromUriString(minioEndpoint)
                            .pathSegment(bucket);
            for (String segment : sanitizedKey.split("/")) {
                if (!segment.isEmpty()) {
                    uriBuilder.pathSegment(segment);
                }
            }
            java.net.URI minioUri = uriBuilder.build().encode().toUri();

            ResponseEntity<byte[]> response = restTemplate.getForEntity(minioUri, byte[].class);
            if (response.getStatusCode().is2xxSuccessful() && response.getBody() != null) {
                MediaType mediaType = MediaType.APPLICATION_OCTET_STREAM;
                String lowerKey = sanitizedKey.toLowerCase();
                boolean isSvg = false;
                if (lowerKey.endsWith(".svg")) {
                    mediaType = MediaType.valueOf("image/svg+xml");
                    isSvg = true;
                } else if (lowerKey.endsWith(".png")) mediaType = MediaType.IMAGE_PNG;
                else if (lowerKey.endsWith(".jpg") || lowerKey.endsWith(".jpeg")) mediaType = MediaType.IMAGE_JPEG;
                else if (lowerKey.endsWith(".webp")) mediaType = MediaType.valueOf("image/webp");
                else if (lowerKey.endsWith(".ico")) mediaType = MediaType.valueOf("image/x-icon");

                ResponseEntity.BodyBuilder builder = ResponseEntity.ok()
                        .contentType(mediaType)
                        .header("X-Content-Type-Options", "nosniff")
                        .header(HttpHeaders.CACHE_CONTROL, "public, max-age=86400");
                if (isSvg) {
                    builder.header("Content-Security-Policy", "sandbox; default-src 'none'; img-src 'self' data:; style-src 'unsafe-inline'");
                }
                return builder.body(response.getBody());
            }
            return ResponseEntity.notFound().build();
        } catch (Exception e) {
            log.warn("⚠️ Failed to view public file from minio (bucket={}, key={}): {}", bucket, key, e.getMessage());
            return ResponseEntity.notFound().build();
        }
    }

    @GetMapping("/storage/usage")
    @PreAuthorize("hasAnyAuthority('network.manage', 'system.settings.manage', 'organizations.update', 'system.documents.manage', 'ROLE_super_admin', 'ROLE_admin', 'super_admin', 'admin')")
    public ResponseEntity<?> getStorageUsage() {
        UUID orgId = OrganizationContext.getOrganizationId();
        Organization org = orgId != null ? organizationRepository.findById(orgId).orElse(null) : null;
        if (org == null) {
            return ResponseEntity.ok(Map.of("totalBytes", 0, "effectiveMaxStorageGb", 2, "usedPercentage", 0.0));
        }

        if (org.getSlug() == null || org.getSlug().isBlank()) {
            return ResponseEntity.badRequest().body(Map.of("error", "Organization slug is required to calculate storage usage."));
        }
        String effectiveSlug = org.getSlug().trim();
        long currentBytes = fileStorageService.getTenantStorageUsageBytes(effectiveSlug);
        int maxGb = projectQuotaService.getEffectiveMaxStorageGb(org);
        long maxBytes = (long) maxGb * 1024L * 1024L * 1024L;
        double percentage = maxBytes > 0 ? ((double) currentBytes / maxBytes) * 100.0 : 0.0;
        int boosterGb = projectQuotaService.getActivePackageDelta(org.getId(), "deltaStorageGb");

        return ResponseEntity.ok(Map.of(
            "tenantSlug", effectiveSlug,
            "totalBytes", currentBytes,
            "totalSizeMb", (double) currentBytes / (1024 * 1024),
            "effectiveMaxStorageGb", maxGb,
            "effectiveMaxStorageBytes", maxBytes,
            "packageBoosterStorageGb", boosterGb,
            "usedPercentage", Math.min(100.0, percentage)
        ));
    }

    @PostMapping("/upload")
    @PreAuthorize("hasAnyAuthority('network.manage', 'system.contracts.upload', 'system.settings.manage', 'organizations.update', 'system.tenants.approve', 'system.tenants.create', 'system.documents.manage', 'ROLE_super_admin', 'ROLE_admin', 'super_admin', 'admin')")
    public ResponseEntity<?> uploadFile(
            @RequestParam("file") MultipartFile file,
            @RequestParam(value = "tenant", required = false) String tenant,
            @RequestParam(value = "folder", required = false, defaultValue = "documents") String folder) {
        if (file.isEmpty()) {
            return ResponseEntity.badRequest().body("File is empty");
        }

        try {
            String originalFilename = file.getOriginalFilename();
            String rawFolder = folder != null ? folder.trim() : "documents";
            if (rawFolder.contains(",")) {
                rawFolder = rawFolder.split(",")[0].trim();
            }
            // Path traversal guard (BUG-SEC-F4-12)
            if (rawFolder.contains("..") || rawFolder.contains("\\") || rawFolder.startsWith("/")) {
                return ResponseEntity.badRequest().body(Map.of(
                        "error", "INVALID_FOLDER_PATH",
                        "message", "Folder path contains illegal traversal characters."
                ));
            }
            rawFolder = rawFolder.replaceAll("/+", "/");

            String bucket = "tenant-assets";
            boolean isPublicContent = rawFolder.startsWith("public") || rawFolder.startsWith("tasks/public") || rawFolder.contains("branding");
            if (isPublicContent) {
                bucket = "public-contents";
            }

            // --- Multi-Tenant Context Resolution & Sandboxing (BUG-SEC-F4-12) ---
            org.springframework.security.core.Authentication auth =
                    org.springframework.security.core.context.SecurityContextHolder.getContext().getAuthentication();
            boolean isPlatformAdmin = auth != null && auth.getPrincipal() instanceof org.springframework.security.oauth2.jwt.Jwt jwt
                    && jwt.getIssuer() != null
                    && (jwt.getIssuer().toString().endsWith("/realms/ftth-realm") || jwt.getIssuer().toString().endsWith("/realms/master"))
                    && auth.getAuthorities().stream().anyMatch(a ->
                            "ROLE_super_admin".equalsIgnoreCase(a.getAuthority())
                            || "system.organizations.manage".equalsIgnoreCase(a.getAuthority())
                            || "system.documents.manage".equalsIgnoreCase(a.getAuthority()));

            UUID orgId = OrganizationContext.getOrganizationId();
            Organization org = null;
            if (orgId != null) {
                org = organizationRepository.findById(orgId).orElse(null);
            } else if (isPlatformAdmin && tenant != null && !tenant.isBlank()) {
                org = organizationRepository.findBySlug(tenant.trim()).orElse(null);
            } else if (!isPlatformAdmin) {
                return ResponseEntity.status(403).body(Map.of(
                        "error", "TENANT_CONTEXT_REQUIRED",
                        "message", "Active tenant organization context is required to upload files."
                ));
            }

            String effectiveTenantSlug = (org != null && org.getSlug() != null)
                    ? org.getSlug()
                    : (isPlatformAdmin && tenant != null && !tenant.isBlank() ? tenant.trim() : "platform");

            // --- Storage Quota Enforcement (PKG_BOOSTER_STORAGE_50 Aware) ---
            if ("tenant-assets".equals(bucket) && org != null && projectQuotaService != null) {
                long currentUsedBytes = fileStorageService.getTenantStorageUsageBytes(effectiveTenantSlug);
                projectQuotaService.assertCanUploadBytes(org, file.getSize(), currentUsedBytes);
            }

            // Sandboxing folder inside tenant vault prefix
            String effectiveFolder = rawFolder;
            String tenantPrefix = "tenants/" + effectiveTenantSlug;
            if (!effectiveFolder.startsWith(tenantPrefix)) {
                effectiveFolder = tenantPrefix + "/" + effectiveFolder;
            }

            log.info("Forwarding upload of file: {} to storage-gateway (bucket: {}, folder: {})...", originalFilename, bucket, effectiveFolder);

            // Configure headers
            HttpHeaders headers = new HttpHeaders();
            headers.setContentType(MediaType.MULTIPART_FORM_DATA);
            headers.set("X-Gateway-Token", gatewayToken);
            headers.set("X-Tenant-ID", effectiveTenantSlug);

            // Configure body
            MultiValueMap<String, Object> body = new LinkedMultiValueMap<>();
            ByteArrayResource resource = new ByteArrayResource(file.getBytes()) {
                @Override
                public String getFilename() {
                    return originalFilename;
                }
            };
            body.add("file", resource);
            body.add("bucket", bucket);
            body.add("folder", effectiveFolder);

            HttpEntity<MultiValueMap<String, Object>> requestEntity = new HttpEntity<>(body, headers);
            String apiUrl = gatewayUrl + "/api/v1/upload";

            ResponseEntity<Map> response = restTemplate.postForEntity(apiUrl, requestEntity, Map.class);

            if (response.getStatusCode().is2xxSuccessful() && response.getBody() != null) {
                Map<?, ?> responseBody = response.getBody();
                String remoteUrl = (String) responseBody.get("url");
                log.info("File uploaded successfully to gateway: {} -> {}", originalFilename, remoteUrl);

                String fileKey = "";
                if (remoteUrl != null && remoteUrl.contains("/" + bucket + "/")) {
                    fileKey = remoteUrl.substring(remoteUrl.indexOf("/" + bucket + "/") + bucket.length() + 2);
                } else if (remoteUrl != null) {
                    fileKey = remoteUrl.substring(remoteUrl.lastIndexOf("/") + 1);
                }
                String publicViewUrl = "/api/v1/public/files/view?bucket=" + bucket + "&key=" + fileKey;

                return ResponseEntity.ok(Map.of(
                    "url", publicViewUrl,
                    "rawUrl", remoteUrl != null ? remoteUrl : "",
                    "name", originalFilename,
                    "size", file.getSize(),
                    "bucket", bucket,
                    "folder", effectiveFolder
                ));
            } else {
                log.error("Storage-gateway returned error: Status={}, Body={}", response.getStatusCode(), response.getBody());
                return ResponseEntity.status(response.getStatusCode())
                        .body("Failed to upload file via gateway: " + response.getStatusCode());
            }

        } catch (QuotaExceededException qe) {
            log.warn("🚫 Upload blocked by storage quota: {}", qe.getMessage());
            return ResponseEntity.status(409).body(Map.of(
                "errorCode", qe.getErrorCode(),
                "message", qe.getMessage(),
                "current", qe.getCurrent(),
                "max", qe.getMax()
            ));
        } catch (Exception e) {
            log.error("Failed to upload file to storage-gateway", e);
            return ResponseEntity.status(500).body("Could not upload file: " + e.getMessage());
        }
    }


    @PostMapping("/init-tenant-vault")
    @PreAuthorize("hasAnyAuthority('system.tenants.create', 'system.organizations.manage', 'ROLE_super_admin', 'super_admin') or (@tenantSecurity.isOwner(#request['slug']) and hasAuthority('organizations.update'))")
    public ResponseEntity<?> initTenantVault(@RequestBody Map<String, String> request) {
        String slug = request.get("slug");
        if (slug == null || slug.isBlank()) {
            return ResponseEntity.badRequest().body(Map.of("error", "Tenant slug is required"));
        }

        try {
            log.info("Forwarding init-tenant-vault for slug '{}' to storage-gateway...", slug);
            HttpHeaders headers = new HttpHeaders();
            headers.setContentType(MediaType.APPLICATION_JSON);
            headers.set("X-Gateway-Token", gatewayToken);
            headers.set("X-Tenant-ID", slug);

            HttpEntity<Map<String, String>> requestEntity = new HttpEntity<>(Map.of("slug", slug), headers);
            String apiUrl = gatewayUrl + "/api/v1/init-tenant-vault";

            ResponseEntity<Map> response = restTemplate.postForEntity(apiUrl, requestEntity, Map.class);
            return ResponseEntity.status(response.getStatusCode()).body(response.getBody());
        } catch (Exception e) {
            log.error("Failed to init tenant vault in storage-gateway", e);
            return ResponseEntity.status(500).body(Map.of("error", "Could not init tenant vault: " + e.getMessage()));
        }
    }
}
