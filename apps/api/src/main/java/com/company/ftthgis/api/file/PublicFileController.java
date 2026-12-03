package com.company.ftthgis.api.file;

import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.client.RestTemplate;
import org.springframework.web.util.UriComponentsBuilder;

import java.net.URI;

/**
 * Public read-only proxy for whitelabel branding assets (logos, favicons) stored in MinIO `public-contents`.
 * Mapped to `/api/v1/public/files/view` (matching SecurityConfig permitAll & upload URLs).
 */
@RestController
@RequestMapping("/api/v1/public/files")
@RequiredArgsConstructor
@Slf4j
public class PublicFileController {

    @Value("${app.minio.endpoint:http://minio:9000}")
    private String minioEndpoint;

    private final RestTemplate restTemplate;

    @GetMapping("/view")
    @PreAuthorize("permitAll()")
    public ResponseEntity<byte[]> viewPublicFile(
            @RequestParam(value = "bucket", defaultValue = "public-contents") String bucket,
            @RequestParam("key") String key) {
        if (key == null || key.isBlank() || key.contains("..") || key.contains("\\")) {
            return ResponseEntity.badRequest().build();
        }
        if (!"public-contents".equals(bucket)) {
            return ResponseEntity.status(HttpStatus.FORBIDDEN).build();
        }
        try {
            String sanitizedKey = key.startsWith("/") ? key.substring(1) : key;
            String[] segments = sanitizedKey.split("/");
            UriComponentsBuilder uriBuilder = UriComponentsBuilder.fromUriString(minioEndpoint)
                    .pathSegment(bucket);
            for (String segment : segments) {
                if (!segment.isEmpty()) {
                    uriBuilder.pathSegment(segment);
                }
            }
            URI minioUri = uriBuilder.build().encode().toUri();

            ResponseEntity<byte[]> response = restTemplate.getForEntity(minioUri, byte[].class);
            if (response.getStatusCode().is2xxSuccessful() && response.getBody() != null) {
                MediaType mediaType = MediaType.APPLICATION_OCTET_STREAM;
                String lowerKey = sanitizedKey.toLowerCase();
                boolean isSvg = false;
                if (lowerKey.endsWith(".svg")) {
                    mediaType = MediaType.valueOf("image/svg+xml");
                    isSvg = true;
                } else if (lowerKey.endsWith(".png")) {
                    mediaType = MediaType.IMAGE_PNG;
                } else if (lowerKey.endsWith(".jpg") || lowerKey.endsWith(".jpeg")) {
                    mediaType = MediaType.IMAGE_JPEG;
                } else if (lowerKey.endsWith(".webp")) {
                    mediaType = MediaType.valueOf("image/webp");
                } else if (lowerKey.endsWith(".ico")) {
                    mediaType = MediaType.valueOf("image/x-icon");
                }

                ResponseEntity.BodyBuilder builder = ResponseEntity.ok()
                        .contentType(mediaType)
                        .header("X-Content-Type-Options", "nosniff")
                        .header(HttpHeaders.CACHE_CONTROL, "public, max-age=86400");
                if (isSvg) {
                    // Prevent script execution if an SVG is opened directly in a top-level browsing context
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
}
