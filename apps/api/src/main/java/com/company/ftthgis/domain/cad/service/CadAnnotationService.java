package com.company.ftthgis.domain.cad.service;

import com.company.ftthgis.config.logging.AuditRequired;
import com.company.ftthgis.config.security.SpatialSecurityEvaluator;
import com.company.ftthgis.config.tenant.OrganizationContext;
import com.company.ftthgis.domain.cad.dto.CadAnnotationDto;
import com.company.ftthgis.domain.cad.entity.CadAnnotation;
import com.company.ftthgis.domain.cad.repository.CadAnnotationRepository;
import com.company.ftthgis.domain.tenant.entity.Organization;
import com.company.ftthgis.domain.tenant.entity.Project;
import com.company.ftthgis.domain.tenant.repository.OrganizationRepository;
import com.company.ftthgis.domain.tenant.repository.ProjectRepository;
import com.company.ftthgis.service.FileStorageService;
import com.company.ftthgis.service.ProjectQuotaService;
import jakarta.persistence.EntityNotFoundException;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.locationtech.jts.geom.Coordinate;
import org.locationtech.jts.geom.GeometryFactory;
import org.locationtech.jts.geom.Point;
import org.locationtech.jts.geom.PrecisionModel;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.core.io.ByteArrayResource;
import org.springframework.http.*;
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

import java.net.URI;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.util.*;

@Service
@RequiredArgsConstructor
@Transactional
@Slf4j
public class CadAnnotationService {

    private static final GeometryFactory GF = new GeometryFactory(new PrecisionModel(), 4326);
    private static final Set<String> VALID_CATEGORIES = Set.of("SURVEY_NOTE", "OBSTACLE", "PERMIT", "PHOTO_PIN");
    private static final long MAX_PHOTO_BYTES = 10L * 1024L * 1024L;
    private static final String TENANT_BUCKET = "tenant-assets";

    private final CadAnnotationRepository annotationRepository;
    private final ProjectRepository projectRepository;
    private final OrganizationRepository organizationRepository;

    @Autowired(required = false)
    private SpatialSecurityEvaluator spatialSecurityEvaluator;

    @Autowired(required = false)
    private RestTemplate restTemplate;

    @Autowired(required = false)
    private FileStorageService fileStorageService;

    @Autowired(required = false)
    private ProjectQuotaService projectQuotaService;

    @Value("${app.gateway.storage-url:http://ftth-storage-gateway:5004}")
    private String storageGatewayUrl;

    @Value("${app.gateway.token:}")
    private String gatewayToken;

    @Value("${app.minio.endpoint:http://minio:9000}")
    private String minioEndpoint;

    @Transactional(readOnly = true)
    public List<CadAnnotationDto> listByProject(UUID projectId) {
        UUID orgId = requireOrgId();
        resolveAndAuthorizeProject(orgId, projectId, "network.view");
        return annotationRepository.findByOrganizationIdAndProjectIdOrderByCreatedAtDesc(orgId, projectId)
                .stream()
                .map(this::toDto)
                .toList();
    }

    @AuditRequired(action = "CAD_ANNOTATION_CREATED", resourceType = "CAD_ANNOTATION", logGroup = "NETWORK", scope = "PROJECT", category = "INFRASTRUCTURE")
    public CadAnnotationDto create(CadAnnotationDto dto) {
        UUID orgId = requireOrgId();
        if (dto == null || dto.getProjectId() == null || dto.getLng() == null || dto.getLat() == null) {
            throw new IllegalArgumentException("projectId, lng, and lat are required.");
        }
        validateWgs84(dto.getLng(), dto.getLat());
        Project project = resolveAndAuthorizeProject(orgId, dto.getProjectId(), "network.manage", "survey.create", "field.ops.use");
        String code = StringUtils.hasText(dto.getCode())
                ? dto.getCode().trim().substring(0, Math.min(dto.getCode().trim().length(), 80))
                : "NOTE-" + (System.currentTimeMillis() % 100000);
        String title = StringUtils.hasText(dto.getTitle())
                ? dto.getTitle().trim().substring(0, Math.min(dto.getTitle().trim().length(), 160))
                : code;
        String category = normalizeCategory(dto.getCategory());
        String photoKey = sanitizeOptionalPhotoKey(dto.getPhotoObjectKey(), project.getOrganization());

        Point point = GF.createPoint(new Coordinate(dto.getLng(), dto.getLat()));
        point.setSRID(4326);

        CadAnnotation entity = CadAnnotation.builder()
                .organization(project.getOrganization())
                .project(project)
                .workspaceId(dto.getWorkspaceId())
                .code(code)
                .title(title)
                .body(StringUtils.hasText(dto.getBody()) ? dto.getBody().trim() : null)
                .category(category)
                .photoObjectKey(photoKey)
                .geom(point)
                .build();
        return toDto(annotationRepository.save(entity));
    }

    @AuditRequired(action = "CAD_ANNOTATION_UPDATED", resourceType = "CAD_ANNOTATION", logGroup = "NETWORK", scope = "PROJECT", category = "INFRASTRUCTURE")
    public CadAnnotationDto update(UUID id, CadAnnotationDto dto) {
        UUID orgId = requireOrgId();
        CadAnnotation entity = annotationRepository.findByIdAndOrganizationId(id, orgId)
                .orElseThrow(() -> new EntityNotFoundException("Annotation not found: " + id));
        resolveAndAuthorizeProject(orgId, entity.getProject().getId(), "network.manage");
        if (dto != null) {
            if (StringUtils.hasText(dto.getTitle())) {
                String t = dto.getTitle().trim();
                entity.setTitle(t.substring(0, Math.min(t.length(), 160)));
            }
            if (dto.getBody() != null) {
                entity.setBody(StringUtils.hasText(dto.getBody()) ? dto.getBody().trim() : null);
            }
            if (StringUtils.hasText(dto.getCategory())) {
                entity.setCategory(normalizeCategory(dto.getCategory()));
            }
            if (dto.getPhotoObjectKey() != null) {
                entity.setPhotoObjectKey(sanitizeOptionalPhotoKey(dto.getPhotoObjectKey(), entity.getOrganization()));
            }
        }
        return toDto(annotationRepository.save(entity));
    }

    @AuditRequired(action = "CAD_ANNOTATION_DELETED", resourceType = "CAD_ANNOTATION", logGroup = "NETWORK", scope = "PROJECT", category = "INFRASTRUCTURE")
    public void delete(UUID id) {
        UUID orgId = requireOrgId();
        CadAnnotation entity = annotationRepository.findByIdAndOrganizationId(id, orgId)
                .orElseThrow(() -> new EntityNotFoundException("Annotation not found: " + id));
        resolveAndAuthorizeProject(orgId, entity.getProject().getId(), "network.manage");
        annotationRepository.delete(entity);
    }

    @AuditRequired(action = "CAD_ANNOTATION_PHOTO_UPLOADED", resourceType = "CAD_ANNOTATION", logGroup = "NETWORK", scope = "PROJECT", category = "INFRASTRUCTURE")
    public Map<String, Object> uploadPhoto(UUID projectId, MultipartFile file) {
        UUID orgId = requireOrgId();
        Project project = resolveAndAuthorizeProject(orgId, projectId, "network.manage", "survey.create", "field.ops.use");
        Organization org = project.getOrganization();
        if (file == null || file.isEmpty()) {
            throw new IllegalArgumentException("Photo file is required.");
        }
        if (file.getSize() > MAX_PHOTO_BYTES) {
            throw new ResponseStatusException(HttpStatus.PAYLOAD_TOO_LARGE, "Photo exceeds maximum allowed size of 10 MB.");
        }
        byte[] bytes;
        try {
            bytes = file.getBytes();
        } catch (Exception e) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Failed to read uploaded photo.");
        }
        String ext = detectAllowedImageExtension(bytes, file.getContentType());
        if (ext == null) {
            throw new ResponseStatusException(HttpStatus.UNSUPPORTED_MEDIA_TYPE, "Only JPEG, PNG, and WebP images are supported.");
        }
        String slug = org.getSlug();
        if (!StringUtils.hasText(slug)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Organization slug is missing.");
        }
        if (fileStorageService != null && projectQuotaService != null) {
            long used = fileStorageService.getTenantStorageUsageBytes(slug);
            projectQuotaService.assertCanUploadBytes(org, bytes.length, used);
        }
        if (restTemplate == null) {
            throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, "Storage client unavailable.");
        }
        String safeName = UUID.randomUUID() + ext;
        String folder = "tenants/" + slug + "/cad-annotations/" + projectId;
        HttpHeaders headers = new HttpHeaders();
        headers.setContentType(MediaType.MULTIPART_FORM_DATA);
        headers.set("X-Gateway-Token", gatewayToken);
        headers.set("X-Tenant-ID", slug);
        MultiValueMap<String, Object> body = new LinkedMultiValueMap<>();
        body.add("file", new ByteArrayResource(bytes) {
            @Override
            public String getFilename() {
                return safeName;
            }
        });
        body.add("bucket", TENANT_BUCKET);
        body.add("folder", folder);

        ResponseEntity<Map> resp = restTemplate.postForEntity(
                storageGatewayUrl + "/api/v1/upload",
                new HttpEntity<>(body, headers),
                Map.class
        );
        if (!resp.getStatusCode().is2xxSuccessful() || resp.getBody() == null) {
            throw new ResponseStatusException(HttpStatus.BAD_GATEWAY, "Failed to store survey photo.");
        }
        String remoteUrl = resp.getBody().get("url") instanceof String s ? s : "";
        String key = extractObjectKey(remoteUrl, folder + "/" + safeName);
        return Map.of(
                "photoObjectKey", key,
                "photoPreviewUrl", buildPreviewUrl(key),
                "size", bytes.length
        );
    }

    @Transactional(readOnly = true)
    public ResponseEntity<byte[]> fetchTenantPhoto(String key) {
        UUID orgId = requireOrgId();
        Organization org = organizationRepository.findById(orgId)
                .orElseThrow(() -> new AccessDeniedException("Organization not found."));
        String slug = org.getSlug();
        if (!StringUtils.hasText(key) || !StringUtils.hasText(slug) || key.contains("..") || key.contains("\\")) {
            return ResponseEntity.badRequest().build();
        }
        String normalized = key.startsWith("/") ? key.substring(1) : key;
        String requiredPrefix = "tenants/" + slug + "/cad-annotations/";
        if (!normalized.startsWith(requiredPrefix)) {
            return ResponseEntity.status(HttpStatus.FORBIDDEN).build();
        }
        if (restTemplate == null) {
            return ResponseEntity.status(HttpStatus.SERVICE_UNAVAILABLE).build();
        }
        try {
            HttpHeaders headers = new HttpHeaders();
            headers.set("X-Gateway-Token", gatewayToken);
            headers.set("X-Tenant-ID", slug);
            URI presignUri = UriComponentsBuilder.fromUriString(storageGatewayUrl + "/api/v1/presigned-url")
                    .queryParam("bucket", TENANT_BUCKET)
                    .queryParam("key", normalized)
                    .queryParam("expiry_minutes", 5)
                    .build()
                    .encode()
                    .toUri();
            ResponseEntity<Map> psRes = restTemplate.exchange(presignUri, HttpMethod.GET, new HttpEntity<>(headers), Map.class);
            Object rawUrl = psRes.getBody() != null ? psRes.getBody().get("url") : null;
            if (!psRes.getStatusCode().is2xxSuccessful() || !(rawUrl instanceof String signedUrl) || signedUrl.isBlank()) {
                return ResponseEntity.notFound().build();
            }
            ResponseEntity<byte[]> res = restTemplate.getForEntity(URI.create(signedUrl), byte[].class);
            if (!res.getStatusCode().is2xxSuccessful() || res.getBody() == null) {
                return ResponseEntity.notFound().build();
            }
            String lower = normalized.toLowerCase(Locale.ROOT);
            MediaType mt = MediaType.IMAGE_JPEG;
            if (lower.endsWith(".png")) mt = MediaType.IMAGE_PNG;
            else if (lower.endsWith(".webp")) mt = MediaType.valueOf("image/webp");
            return ResponseEntity.ok()
                    .contentType(mt)
                    .header("X-Content-Type-Options", "nosniff")
                    .header(HttpHeaders.CACHE_CONTROL, "private, max-age=3600")
                    .body(res.getBody());
        } catch (Exception e) {
            log.warn("Failed to load CAD annotation photo {}: {}", normalized, e.getMessage());
            return ResponseEntity.notFound().build();
        }
    }

    private String sanitizeOptionalPhotoKey(String key, Organization org) {
        if (!StringUtils.hasText(key)) return null;
        String clean = key.trim().startsWith("/") ? key.trim().substring(1) : key.trim();
        if (clean.contains("..") || clean.contains("\\")) {
            throw new IllegalArgumentException("Invalid photo key.");
        }
        String slug = org != null ? org.getSlug() : null;
        if (StringUtils.hasText(slug) && !clean.startsWith("tenants/" + slug + "/cad-annotations/")) {
            throw new AccessDeniedException("Photo key does not belong to this tenant vault.");
        }
        return clean.length() > 512 ? clean.substring(0, 512) : clean;
    }

    private String extractObjectKey(String remoteUrl, String fallback) {
        String marker = "/" + TENANT_BUCKET + "/";
        if (StringUtils.hasText(remoteUrl) && remoteUrl.contains(marker)) {
            return remoteUrl.substring(remoteUrl.indexOf(marker) + marker.length());
        }
        return fallback;
    }

    private String buildPreviewUrl(String key) {
        if (!StringUtils.hasText(key)) return null;
        return "/api/v1/network/cad/annotations/photo?key=" + URLEncoder.encode(key, StandardCharsets.UTF_8);
    }

    private String detectAllowedImageExtension(byte[] b, String contentType) {
        if (b.length >= 3 && (b[0] & 0xFF) == 0xFF && (b[1] & 0xFF) == 0xD8 && (b[2] & 0xFF) == 0xFF) {
            return ".jpg";
        }
        if (b.length >= 8 && (b[0] & 0xFF) == 0x89 && b[1] == 0x50 && b[2] == 0x4E && b[3] == 0x47) {
            return ".png";
        }
        if (b.length >= 12 && b[0] == 'R' && b[1] == 'I' && b[2] == 'F' && b[3] == 'F'
                && b[8] == 'W' && b[9] == 'E' && b[10] == 'B' && b[11] == 'P') {
            return ".webp";
        }
        if (contentType != null) {
            String ct = contentType.toLowerCase(Locale.ROOT);
            if (ct.contains("jpeg") || ct.contains("jpg")) return ".jpg";
            if (ct.contains("png")) return ".png";
            if (ct.contains("webp")) return ".webp";
        }
        return null;
    }

    private String normalizeCategory(String raw) {
        if (!StringUtils.hasText(raw)) return "SURVEY_NOTE";
        String up = raw.trim().toUpperCase(Locale.ROOT);
        return VALID_CATEGORIES.contains(up) ? up : "SURVEY_NOTE";
    }

    private void validateWgs84(double lng, double lat) {
        if (Double.isNaN(lng) || Double.isNaN(lat) || lng < -180.0 || lng > 180.0 || lat < -90.0 || lat > 90.0) {
            throw new IllegalArgumentException("Coordinates must be valid WGS84 (lng -180..180, lat -90..90).");
        }
    }

    private UUID requireOrgId() {
        UUID orgId = OrganizationContext.getOrganizationId();
        if (orgId == null) {
            throw new AccessDeniedException("Organization context is required.");
        }
        return orgId;
    }

    private Project resolveAndAuthorizeProject(UUID orgId, UUID projectId, String... permissions) {
        Project project = projectRepository.findById(projectId)
                .filter(p -> p.getOrganization() != null && orgId.equals(p.getOrganization().getId()))
                .orElseThrow(() -> new EntityNotFoundException("Project not found: " + projectId));
        if (spatialSecurityEvaluator != null && !spatialSecurityEvaluator.isCurrentUserPlatformAdmin()) {
            boolean allowed = false;
            for (String perm : permissions) {
                if (spatialSecurityEvaluator.hasProjectPermission(projectId, perm)) {
                    allowed = true;
                    break;
                }
            }
            if (!allowed) {
                throw new AccessDeniedException("Missing project permission: " + String.join(" or ", permissions));
            }
        }
        return project;
    }

    private CadAnnotationDto toDto(CadAnnotation a) {
        return CadAnnotationDto.builder()
                .id(a.getId())
                .projectId(a.getProject() != null ? a.getProject().getId() : null)
                .workspaceId(a.getWorkspaceId())
                .code(a.getCode())
                .title(a.getTitle())
                .body(a.getBody())
                .category(a.getCategory())
                .photoObjectKey(a.getPhotoObjectKey())
                .photoPreviewUrl(buildPreviewUrl(a.getPhotoObjectKey()))
                .lng(a.getGeom() != null ? a.getGeom().getX() : null)
                .lat(a.getGeom() != null ? a.getGeom().getY() : null)
                .createdAt(a.getCreatedAt())
                .updatedAt(a.getUpdatedAt())
                .createdBy(a.getCreatedBy())
                .build();
    }
}
