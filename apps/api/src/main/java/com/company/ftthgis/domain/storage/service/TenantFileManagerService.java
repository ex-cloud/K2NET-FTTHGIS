package com.company.ftthgis.domain.storage.service;

import com.company.ftthgis.config.logging.AuditRequired;
import com.company.ftthgis.config.tenant.AuditContext;
import com.company.ftthgis.config.tenant.OrganizationContext;
import com.company.ftthgis.domain.common.JpaProxyUtils;
import com.company.ftthgis.domain.storage.dto.TenantFileManagerDtos.*;
import com.company.ftthgis.domain.storage.entity.TenantFileMetadata;
import com.company.ftthgis.domain.storage.repository.TenantFileMetadataRepository;
import com.company.ftthgis.domain.tenant.entity.Organization;
import com.company.ftthgis.domain.tenant.entity.Project;
import com.company.ftthgis.domain.tenant.repository.OrganizationRepository;
import com.company.ftthgis.domain.tenant.repository.ProjectRepository;
import com.company.ftthgis.service.FileStorageService;
import com.company.ftthgis.service.ProjectQuotaService;
import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.core.io.ByteArrayResource;
import org.springframework.http.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.util.LinkedMultiValueMap;
import org.springframework.util.MultiValueMap;
import org.springframework.util.StringUtils;
import org.springframework.web.client.RestTemplate;
import org.springframework.web.multipart.MultipartFile;
import org.springframework.web.server.ResponseStatusException;
import org.springframework.web.util.UriComponentsBuilder;

import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.net.URI;
import java.net.URLDecoder;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.time.Instant;
import java.util.*;
import java.util.zip.ZipEntry;
import java.util.zip.ZipInputStream;

@Service
@Slf4j
@RequiredArgsConstructor
@Transactional
public class TenantFileManagerService {

    public static final String TENANT_ASSETS_BUCKET = "tenant-assets";
    public static final long MAX_IMAGE_BYTES = 10L * 1024L * 1024L;
    public static final long MAX_DOCUMENT_BYTES = 25L * 1024L * 1024L;
    public static final int MAX_BULK_DELETE_COUNT = 100;

    private static final Set<String> CANONICAL_FOLDERS = Set.of(
            "documents/legal",
            "documents/technical",
            "documents/compliance",
            "documents/billing",
            "cad-annotations",
            "network/assets",
            "tasks/attachments",
            "exports",
            "users/avatars",
            "branding"
    );

    private static final Set<String> ORPHAN_CANDIDATE_FOLDERS = Set.of(
            "cad-annotations",
            "exports",
            "tasks/attachments",
            "network/assets"
    );

    private static final Set<String> ALLOWED_EXTENSIONS = Set.of(
            ".pdf", ".doc", ".docx", ".xls", ".xlsx", ".csv", ".txt", ".md",
            ".png", ".jpg", ".jpeg", ".webp", ".gif",
            ".kml", ".kmz", ".geojson", ".json", ".gpkg", ".zip"
    );

    private static final Set<String> IMAGE_EXTENSIONS = Set.of(
            ".png", ".jpg", ".jpeg", ".webp", ".gif"
    );

    private static final Set<String> BLOCKED_EXTENSIONS = Set.of(
            ".html", ".htm", ".xhtml", ".shtml", ".svg",
            ".js", ".mjs", ".cjs", ".php", ".jsp", ".asp", ".aspx",
            ".exe", ".dll", ".sh", ".bat", ".ps1", ".cmd"
    );

    private static final Set<String> RESERVED_SLUGS = Set.of(
            "tenants", "public", "system", "admin", "api", "gateway", "storage", "root", "default", "null"
    );

    private final TenantFileMetadataRepository metadataRepository;
    private final OrganizationRepository organizationRepository;
    private final ProjectRepository projectRepository;
    private final ProjectQuotaService projectQuotaService;
    private final FileStorageService fileStorageService;
    private final RestTemplate restTemplate;
    private final ObjectMapper objectMapper;
    private final JdbcTemplate jdbcTemplate;
    private final TenantFileTrashService trashService;

    @Value("${app.gateway.storage-url:http://ftth-storage-gateway:5004}")
    private String storageGatewayUrl;

    @Value("${app.gateway.token:}")
    private String gatewayToken;

    // -------------------------------------------------------------------------
    // Summary & Listing (Hybrid S3-Truth + DB Metadata + Active DB Reference Guard)
    // -------------------------------------------------------------------------

    @org.springframework.beans.factory.annotation.Autowired(required = false)
    private com.company.ftthgis.domain.ai.service.AiKnowledgeEventPublisher aiKnowledgeEventPublisher;

    @Transactional(readOnly = true)
    public StorageVaultSummaryResponse getSummary() {
        Organization org = requireCurrentOrg();
        String slug = requireTenantSlug(org);

        List<VaultFileItemResponse> allItems = loadMergedVaultItems(org, slug);
        long totalBytes = 0L;
        int inUseCount = 0;
        int orphanCount = 0;
        long orphanBytes = 0L;

        Map<String, FolderAccumulator> byFolder = new LinkedHashMap<>();
        for (VaultFileItemResponse item : allItems) {
            totalBytes += item.sizeBytes();
            if (item.inUse()) {
                inUseCount++;
            }
            if (item.orphan()) {
                orphanCount++;
                orphanBytes += item.sizeBytes();
            }
            String folderKey = StringUtils.hasText(item.folder()) ? item.folder() : "general";
            FolderAccumulator acc = byFolder.computeIfAbsent(folderKey, k -> new FolderAccumulator(k, categorizeFolder(k)));
            acc.count++;
            acc.bytes += item.sizeBytes();
        }

        int maxGb = projectQuotaService.getEffectiveMaxStorageGb(org);
        long maxBytes = (long) maxGb * 1024L * 1024L * 1024L;
        TenantFileTrashService.TrashUsageSummary trashUsage = trashService != null
                ? trashService.getTrashUsageSummary(org.getId())
                : new TenantFileTrashService.TrashUsageSummary(0, 0L);
        long combinedTotalBytes = totalBytes + trashUsage.totalBytes();
        double usedPct = maxBytes > 0 ? Math.min(100.0, ((double) combinedTotalBytes / (double) maxBytes) * 100.0) : 0.0;
        int boosterGb = projectQuotaService.getActivePackageDelta(org.getId(), "deltaStorageGb");

        List<FolderUsageBreakdown> breakdown = byFolder.values().stream()
                .sorted(Comparator.comparingLong((FolderAccumulator a) -> a.bytes).reversed())
                .map(a -> new FolderUsageBreakdown(a.folder, a.category, a.count, a.bytes))
                .toList();

        return new StorageVaultSummaryResponse(
                slug,
                TENANT_ASSETS_BUCKET,
                combinedTotalBytes,
                (double) combinedTotalBytes / (1024.0 * 1024.0),
                maxGb,
                maxBytes,
                boosterGb,
                Math.round(usedPct * 100.0) / 100.0,
                allItems.size(),
                inUseCount,
                orphanCount,
                orphanBytes,
                trashUsage.count(),
                trashUsage.totalBytes(),
                breakdown
        );
    }

    @Transactional(readOnly = true)
    public VaultObjectListResponse listObjects(
            String folderFilter,
            String categoryFilter,
            UUID projectId,
            String search,
            boolean orphanOnly
    ) {
        Organization org = requireCurrentOrg();
        String slug = requireTenantSlug(org);

        List<VaultFileItemResponse> allItems = loadMergedVaultItems(org, slug);
        String cleanFolder = normalizeFilter(folderFilter);
        String cleanCategory = normalizeFilter(categoryFilter);
        String cleanSearch = normalizeFilter(search);

        List<VaultFileItemResponse> filtered = allItems.stream()
                .filter(it -> {
                    if (cleanFolder != null && !cleanFolder.equalsIgnoreCase("all")) {
                        if (it.folder() == null || !it.folder().toLowerCase(Locale.ROOT).startsWith(cleanFolder)) {
                            return false;
                        }
                    }
                    if (cleanCategory != null && !cleanCategory.equalsIgnoreCase("all")) {
                        if (it.category() == null || !it.category().equalsIgnoreCase(cleanCategory)) {
                            return false;
                        }
                    }
                    if (projectId != null && !projectId.equals(it.projectId())) {
                        return false;
                    }
                    if (orphanOnly && !it.orphan()) {
                        return false;
                    }
                    if (cleanSearch != null) {
                        boolean hit = containsIgnoreCase(it.displayName(), cleanSearch)
                                || containsIgnoreCase(it.fileName(), cleanSearch)
                                || containsIgnoreCase(it.folder(), cleanSearch)
                                || containsIgnoreCase(it.description(), cleanSearch)
                                || containsIgnoreCase(it.referencedBy(), cleanSearch)
                                || (it.tags() != null && it.tags().stream().anyMatch(tag -> containsIgnoreCase(tag, cleanSearch)));
                        if (!hit) return false;
                    }
                    return true;
                })
                .toList();

        long totalBytes = filtered.stream().mapToLong(VaultFileItemResponse::sizeBytes).sum();
        return new VaultObjectListResponse(slug, filtered.size(), totalBytes, filtered);
    }

    // -------------------------------------------------------------------------
    // Authenticated Upload with Magic-Bytes Validation & Quota Enforcement
    // -------------------------------------------------------------------------

    @AuditRequired(
            action = "FILE_UPLOADED",
            resourceType = "TENANT_FILE",
            scope = "ORGANIZATION",
            category = "STORAGE_VAULT"
    )
    public VaultFileItemResponse uploadObject(
            MultipartFile file,
            String folder,
            UUID projectId,
            String displayName,
            String description,
            List<String> tags
    ) {
        Organization org = requireCurrentOrg();
        String slug = requireTenantSlug(org);

        if (file == null || file.isEmpty()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Uploaded file cannot be empty.");
        }

        String originalName = sanitizeOriginalFilename(file.getOriginalFilename());
        String ext = extractExtension(originalName);
        byte[] rawBytes;
        try {
            rawBytes = file.getBytes();
        } catch (IOException e) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Unable to read uploaded file stream.");
        }

        // Security Gate: Extension Allowlist + Magic-Bytes + Zip-Slip + Size Limits
        validateUploadedFileSecurity(originalName, ext, file.getContentType(), rawBytes);

        // Quota Enforcement (PKG_BOOSTER_STORAGE_50 aware)
        long currentUsedBytes = fileStorageService.getTenantStorageUsageBytes(slug);
        projectQuotaService.assertCanUploadBytes(org, rawBytes.length, currentUsedBytes);

        // Validate optional project ownership within same tenant
        Project project = null;
        if (projectId != null) {
            project = projectRepository.findById(projectId)
                    .filter(p -> p.getOrganization() != null && org.getId().equals(p.getOrganization().getId()))
                    .orElseThrow(() -> new ResponseStatusException(HttpStatus.BAD_REQUEST, "Selected project does not belong to this organization."));
        }

        String safeFolder = resolveCanonicalFolder(folder);
        String gatewayFolder = "tenants/" + slug + "/" + safeFolder;
        String sha256 = computeSha256Hex(rawBytes);

        // TODO(security): Integrate ClamAV/ICAP malware scanning sandbox before persisting untrusted tenant files.
        GatewayUploadResult uploaded = forwardUploadToGateway(slug, gatewayFolder, originalName, rawBytes);
        String storedKey = validateTenantObjectKey(slug, uploaded.key(), false);

        String effectiveDisplayName = StringUtils.hasText(displayName) ? displayName.trim() : originalName;
        if (effectiveDisplayName.length() > 255) {
            effectiveDisplayName = effectiveDisplayName.substring(0, 255);
        }

        List<String> cleanTags = sanitizeTags(tags);
        String effectiveContentType = resolveSafeContentType(ext, uploaded.key(), file.getContentType());

        TenantFileMetadata meta = metadataRepository.findByOrganizationIdAndObjectKey(org.getId(), storedKey)
                .orElseGet(() -> TenantFileMetadata.builder()
                        .organization(org)
                        .objectKey(storedKey)
                        .bucket(TENANT_ASSETS_BUCKET)
                        .build());
        meta.setProject(project);
        meta.setFolder(safeFolder);
        meta.setDisplayName(effectiveDisplayName);
        meta.setDescription(StringUtils.hasText(description) ? description.trim() : null);
        meta.setTagsJson(writeTagsSafe(cleanTags));
        meta.setContentType(effectiveContentType);
        meta.setSizeBytes(uploaded.sizeBytes() > 0 ? uploaded.sizeBytes() : (long) rawBytes.length);
        meta.setSha256Checksum(sha256);

        TenantFileMetadata saved = metadataRepository.save(meta);
        if (aiKnowledgeEventPublisher != null) {
            aiKnowledgeEventPublisher.publishFileUpsert(org.getId(), saved.getObjectKey(), project != null ? project.getId() : null);
        }
        AuditContext.setResource(saved.getDisplayName(), saved.getObjectKey());
        if (project != null) {
            AuditContext.setProject(project.getName(), project.getId());
        }

        return new VaultFileItemResponse(
                saved.getId(),
                saved.getObjectKey(),
                extractFileName(saved.getObjectKey()),
                saved.getDisplayName(),
                saved.getFolder(),
                categorizeFolder(saved.getFolder()),
                saved.getContentType(),
                saved.getSizeBytes(),
                saved.getSha256Checksum(),
                saved.getDescription(),
                cleanTags,
                project != null ? project.getId() : null,
                project != null ? project.getName() : null,
                false,
                null,
                false,
                isPreviewable(saved.getContentType(), saved.getObjectKey()),
                saved.getCreatedBy(),
                saved.getUpdatedAt() != null ? saved.getUpdatedAt() : Instant.now()
        );
    }

    // -------------------------------------------------------------------------
    // Metadata Update (Rename / Description / Tags / Project Association)
    // -------------------------------------------------------------------------

    @AuditRequired(
            action = "FILE_METADATA_UPDATED",
            resourceType = "TENANT_FILE",
            scope = "ORGANIZATION",
            category = "STORAGE_VAULT"
    )
    public VaultFileItemResponse updateMetadata(UpdateFileMetadataRequest req) {
        Organization org = requireCurrentOrg();
        String slug = requireTenantSlug(org);

        if (req == null || !StringUtils.hasText(req.key())) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Object key is required.");
        }
        String cleanKey = validateTenantObjectKey(slug, req.key(), false);

        Project project = null;
        if (req.projectId() != null) {
            project = projectRepository.findById(req.projectId())
                    .filter(p -> p.getOrganization() != null && org.getId().equals(p.getOrganization().getId()))
                    .orElseThrow(() -> new ResponseStatusException(HttpStatus.BAD_REQUEST, "Selected project does not belong to this organization."));
        }

        String relFolder = extractRelativeFolder(slug, cleanKey);
        String rawFileName = extractFileName(cleanKey);

        TenantFileMetadata meta = metadataRepository.findByOrganizationIdAndObjectKey(org.getId(), cleanKey)
                .orElseGet(() -> TenantFileMetadata.builder()
                        .organization(org)
                        .objectKey(cleanKey)
                        .bucket(TENANT_ASSETS_BUCKET)
                        .folder(relFolder)
                        .displayName(rawFileName)
                        .contentType(resolveSafeContentType(extractExtension(rawFileName), cleanKey, null))
                        .sizeBytes(0L)
                        .build());

        if (StringUtils.hasText(req.displayName())) {
            String trimmed = req.displayName().trim();
            meta.setDisplayName(trimmed.length() > 255 ? trimmed.substring(0, 255) : trimmed);
        }
        meta.setDescription(StringUtils.hasText(req.description()) ? req.description().trim() : null);
        if (req.tags() != null) {
            meta.setTagsJson(writeTagsSafe(sanitizeTags(req.tags())));
        }
        meta.setProject(project);

        TenantFileMetadata saved = metadataRepository.save(meta);
        if (aiKnowledgeEventPublisher != null) {
            aiKnowledgeEventPublisher.publishFileUpsert(org.getId(), saved.getObjectKey(), project != null ? project.getId() : null);
        }
        AuditContext.setResource(saved.getDisplayName(), saved.getObjectKey());

        Map<String, String> activeRefs = loadActiveDbReferences(org.getId());
        String refLabel = findReferenceForKey(cleanKey, activeRefs);
        boolean inUse = refLabel != null;

        return new VaultFileItemResponse(
                saved.getId(),
                saved.getObjectKey(),
                rawFileName,
                saved.getDisplayName(),
                saved.getFolder(),
                categorizeFolder(saved.getFolder()),
                saved.getContentType(),
                saved.getSizeBytes(),
                saved.getSha256Checksum(),
                saved.getDescription(),
                readTagsSafe(saved.getTagsJson()),
                project != null ? project.getId() : null,
                project != null ? project.getName() : null,
                inUse,
                refLabel,
                !inUse && isOrphanCandidateFolder(saved.getFolder()) && saved.getId() == null,
                isPreviewable(saved.getContentType(), saved.getObjectKey()),
                saved.getCreatedBy(),
                saved.getUpdatedAt() != null ? saved.getUpdatedAt() : Instant.now()
        );
    }

    // -------------------------------------------------------------------------
    // Safe Authenticated Download & Preview Proxy (Zero MinIO Exposure)
    // -------------------------------------------------------------------------

    @Transactional(readOnly = true)
    public FileBinaryPayload fetchObjectBinary(String rawKey) {
        Organization org = requireCurrentOrg();
        return fetchObjectBinaryForOrganization(org, rawKey);
    }

    /**
     * Reusable cross-module storage upload for an explicit target Organization
     * (used by B2B Compliance & KYC sync from both Tenant Plane and Control Plane).
     */
    public VaultFileItemResponse uploadObjectForOrganization(
            Organization org,
            MultipartFile file,
            String folder,
            String displayName,
            String description,
            List<String> tags,
            boolean enforceQuota
    ) {
        String slug = requireTenantSlug(org);
        if (file == null || file.isEmpty()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Uploaded file must not be empty.");
        }
        String originalName = sanitizeOriginalFilename(file.getOriginalFilename());
        String ext = extractExtension(originalName);

        byte[] rawBytes;
        try {
            rawBytes = file.getBytes();
        } catch (IOException e) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Unable to read uploaded file stream.");
        }

        validateUploadedFileSecurity(originalName, ext, file.getContentType(), rawBytes);
        if (enforceQuota) {
            long currentUsedBytes = fileStorageService.getTenantStorageUsageBytes(slug);
            projectQuotaService.assertCanUploadBytes(org, rawBytes.length, currentUsedBytes);
        }

        String safeFolder = resolveCanonicalFolder(folder);
        String gatewayFolder = "tenants/" + slug + "/" + safeFolder;
        String sha256 = computeSha256Hex(rawBytes);

        GatewayUploadResult uploaded = forwardUploadToGateway(slug, gatewayFolder, originalName, rawBytes);
        String storedKey = validateTenantObjectKey(slug, uploaded.key(), false);

        String effectiveDisplayName = StringUtils.hasText(displayName) ? displayName.trim() : originalName;
        if (effectiveDisplayName.length() > 255) {
            effectiveDisplayName = effectiveDisplayName.substring(0, 255);
        }

        List<String> cleanTags = sanitizeTags(tags);
        String effectiveContentType = resolveSafeContentType(ext, uploaded.key(), file.getContentType());

        TenantFileMetadata meta = metadataRepository.findByOrganizationIdAndObjectKey(org.getId(), storedKey)
                .orElseGet(() -> TenantFileMetadata.builder()
                        .organization(org)
                        .objectKey(storedKey)
                        .bucket(TENANT_ASSETS_BUCKET)
                        .build());
        meta.setFolder(safeFolder);
        meta.setDisplayName(effectiveDisplayName);
        meta.setDescription(StringUtils.hasText(description) ? description.trim() : null);
        meta.setTagsJson(writeTagsSafe(cleanTags));
        meta.setContentType(effectiveContentType);
        meta.setSizeBytes(uploaded.sizeBytes() > 0 ? uploaded.sizeBytes() : (long) rawBytes.length);
        meta.setSha256Checksum(sha256);

        TenantFileMetadata saved = metadataRepository.save(meta);
        return new VaultFileItemResponse(
                saved.getId(),
                saved.getObjectKey(),
                extractFileName(saved.getObjectKey()),
                saved.getDisplayName(),
                saved.getFolder(),
                categorizeFolder(saved.getFolder()),
                saved.getContentType(),
                saved.getSizeBytes(),
                saved.getSha256Checksum(),
                saved.getDescription(),
                cleanTags,
                null,
                null,
                true,
                "B2B Compliance",
                false,
                isPreviewable(saved.getContentType(), saved.getObjectKey()),
                saved.getCreatedBy(),
                saved.getUpdatedAt() != null ? saved.getUpdatedAt() : Instant.now()
        );
    }

    /**
     * Reusable server-side binary upload into Tenant File Manager Vault (e.g. generated Field BAA PDFs).
     */
    public VaultFileItemResponse uploadBytesForOrganization(
            Organization org,
            Project project,
            String rawFilename,
            String contentType,
            byte[] rawBytes,
            String folder,
            String displayName,
            String description,
            List<String> tags,
            boolean enforceQuota
    ) {
        String slug = requireTenantSlug(org);
        if (rawBytes == null || rawBytes.length == 0) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Uploaded file must not be empty.");
        }
        if (project != null && (project.getOrganization() == null || !org.getId().equals(project.getOrganization().getId()))) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Project does not belong to target organization.");
        }
        String originalName = sanitizeOriginalFilename(rawFilename);
        String ext = extractExtension(originalName);
        validateUploadedFileSecurity(originalName, ext, contentType, rawBytes);
        if (enforceQuota) {
            long currentUsedBytes = fileStorageService.getTenantStorageUsageBytes(slug);
            projectQuotaService.assertCanUploadBytes(org, rawBytes.length, currentUsedBytes);
        }

        String safeFolder = resolveCanonicalFolder(folder);
        String gatewayFolder = "tenants/" + slug + "/" + safeFolder;
        String sha256 = computeSha256Hex(rawBytes);

        GatewayUploadResult uploaded = forwardUploadToGateway(slug, gatewayFolder, originalName, rawBytes);
        String storedKey = validateTenantObjectKey(slug, uploaded.key(), false);

        String effectiveDisplayName = StringUtils.hasText(displayName) ? displayName.trim() : originalName;
        if (effectiveDisplayName.length() > 255) {
            effectiveDisplayName = effectiveDisplayName.substring(0, 255);
        }

        List<String> cleanTags = sanitizeTags(tags);
        String effectiveContentType = resolveSafeContentType(ext, uploaded.key(), contentType);

        TenantFileMetadata meta = metadataRepository.findByOrganizationIdAndObjectKey(org.getId(), storedKey)
                .orElseGet(() -> TenantFileMetadata.builder()
                        .organization(org)
                        .objectKey(storedKey)
                        .bucket(TENANT_ASSETS_BUCKET)
                        .build());
        meta.setProject(project);
        meta.setFolder(safeFolder);
        meta.setDisplayName(effectiveDisplayName);
        meta.setDescription(StringUtils.hasText(description) ? description.trim() : null);
        meta.setTagsJson(writeTagsSafe(cleanTags));
        meta.setContentType(effectiveContentType);
        meta.setSizeBytes(uploaded.sizeBytes() > 0 ? uploaded.sizeBytes() : (long) rawBytes.length);
        meta.setSha256Checksum(sha256);

        TenantFileMetadata saved = metadataRepository.save(meta);
        if (aiKnowledgeEventPublisher != null) {
            aiKnowledgeEventPublisher.publishFileUpsert(org.getId(), saved.getObjectKey(), project != null ? project.getId() : null);
        }
        return new VaultFileItemResponse(
                saved.getId(),
                saved.getObjectKey(),
                extractFileName(saved.getObjectKey()),
                saved.getDisplayName(),
                saved.getFolder(),
                categorizeFolder(saved.getFolder()),
                saved.getContentType(),
                saved.getSizeBytes(),
                saved.getSha256Checksum(),
                saved.getDescription(),
                cleanTags,
                project != null ? project.getId() : null,
                project != null ? project.getName() : null,
                true,
                "Field Ops BAA",
                false,
                isPreviewable(saved.getContentType(), saved.getObjectKey()),
                saved.getCreatedBy(),
                saved.getUpdatedAt() != null ? saved.getUpdatedAt() : Instant.now()
        );
    }

    @Transactional(readOnly = true)
    public FileBinaryPayload fetchObjectBinaryForOrganization(Organization org, String rawKey) {
        String slug = requireTenantSlug(org);
        String cleanKey = validateTenantObjectKey(slug, rawKey, false);

        FileBinaryPayload payload = fetchBinaryFromGateway(slug, cleanKey);
        String preferredName = metadataRepository.findByOrganizationIdAndObjectKey(org.getId(), cleanKey)
                .map(TenantFileMetadata::getDisplayName)
                .filter(StringUtils::hasText)
                .orElse(payload.fileName());

        return new FileBinaryPayload(payload.bytes(), payload.contentType(), sanitizeDownloadFileName(preferredName, payload.fileName()));
    }

    public void deleteObjectQuietlyForOrganization(Organization org, String rawKey) {
        if (org == null || !StringUtils.hasText(rawKey)) {
            return;
        }
        try {
            String slug = requireTenantSlug(org);
            String cleanKey = validateTenantObjectKey(slug, rawKey, false);
            deleteSingleFromGateway(slug, cleanKey);
            metadataRepository.findByOrganizationIdAndObjectKey(org.getId(), cleanKey)
                    .ifPresent(metadataRepository::delete);
        } catch (Exception e) {
            log.warn("Best-effort S3 rollback cleanup failed for key '{}': {}", rawKey, e.getMessage());
        }
    }

    // -------------------------------------------------------------------------
    // Single & Bulk Delete with Active DB Reference Guard
    // -------------------------------------------------------------------------

    @AuditRequired(
            action = "FILE_DELETED",
            resourceType = "TENANT_FILE",
            scope = "ORGANIZATION",
            category = "STORAGE_VAULT"
    )
    public void deleteObject(String rawKey, boolean force) {
        Organization org = requireCurrentOrg();
        String slug = requireTenantSlug(org);
        String cleanKey = validateTenantObjectKey(slug, rawKey, false);

        Map<String, String> activeRefs = loadActiveDbReferences(org.getId());
        String refLabel = findReferenceForKey(cleanKey, activeRefs);
        if (refLabel != null && refLabel.startsWith("B2B Compliance")) {
            throw new ResponseStatusException(
                    HttpStatus.CONFLICT,
                    "File is locked by " + refLabel + " for B2B legal non-repudiation and cannot be deleted from File Manager."
            );
        }
        if (refLabel != null && !force) {
            throw new ResponseStatusException(
                    HttpStatus.CONFLICT,
                    "File is currently referenced by " + refLabel + ". Pass force=true to confirm deletion."
            );
        }

        if (trashService != null) {
            Optional<TenantFileMetadata> metaOpt = metadataRepository.findByOrganizationIdAndObjectKey(org.getId(), cleanKey);
            trashService.quarantineObjectToTrash(
                    org,
                    slug,
                    cleanKey,
                    metaOpt,
                    null,
                    null,
                    "FILE",
                    force ? "Forced move to Recycle Bin" : "Deleted from File Manager"
            );
        } else {
            deleteSingleFromGateway(slug, cleanKey);
            metadataRepository.findByOrganizationIdAndObjectKey(org.getId(), cleanKey)
                    .ifPresent(metadataRepository::delete);
        }

        AuditContext.setResource(extractFileName(cleanKey), cleanKey);
    }

    @AuditRequired(
            action = "FILE_BULK_DELETED",
            resourceType = "TENANT_FILE",
            scope = "ORGANIZATION",
            category = "STORAGE_VAULT"
    )
    public BulkDeleteFilesResponse bulkDeleteObjects(BulkDeleteFilesRequest req) {
        Organization org = requireCurrentOrg();
        String slug = requireTenantSlug(org);

        if (req == null || req.keys() == null || req.keys().isEmpty()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "At least one file key is required.");
        }
        if (req.keys().size() > MAX_BULK_DELETE_COUNT) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Maximum " + MAX_BULK_DELETE_COUNT + " files per bulk delete.");
        }

        List<String> validated = new ArrayList<>();
        Set<String> seen = new LinkedHashSet<>();
        for (String rawKey : req.keys()) {
            String ck = validateTenantObjectKey(slug, rawKey, false);
            if (seen.add(ck)) {
                validated.add(ck);
            }
        }

        Map<String, String> activeRefs = loadActiveDbReferences(org.getId());
        List<String> deletable = new ArrayList<>();
        List<String> skippedInUse = new ArrayList<>();

        for (String key : validated) {
            String ref = findReferenceForKey(key, activeRefs);
            if (ref != null && (ref.startsWith("B2B Compliance") || !req.force())) {
                skippedInUse.add(key);
            } else {
                deletable.add(key);
            }
        }

        if (!deletable.isEmpty()) {
            if (trashService != null) {
                UUID batchId = deletable.size() > 1 ? UUID.randomUUID() : null;
                Map<String, TenantFileMetadata> metaByKey = new HashMap<>();
                for (TenantFileMetadata m : metadataRepository.findByOrganizationIdAndObjectKeyIn(org.getId(), deletable)) {
                    metaByKey.put(m.getObjectKey(), m);
                }
                for (String key : deletable) {
                    trashService.quarantineObjectToTrash(
                            org,
                            slug,
                            key,
                            Optional.ofNullable(metaByKey.get(key)),
                            batchId,
                            null,
                            "FILE",
                            "Bulk deleted from File Manager"
                    );
                }
            } else {
                batchDeleteFromGateway(slug, deletable);
                List<TenantFileMetadata> metas = metadataRepository.findByOrganizationIdAndObjectKeyIn(org.getId(), deletable);
                if (!metas.isEmpty()) {
                    metadataRepository.deleteAll(metas);
                }
            }
        }

        AuditContext.setResource(slug + " (" + deletable.size() + " files)", slug);
        return new BulkDeleteFilesResponse(deletable.size(), deletable, skippedInUse);
    }

    // -------------------------------------------------------------------------
    // Folder Hierarchy & Move Between Folders (Fase 3.4)
    // -------------------------------------------------------------------------

    @Transactional(readOnly = true)
    public VaultFolderListResponse listFolders() {
        Organization org = requireCurrentOrg();
        String slug = requireTenantSlug(org);
        List<String> folders = fetchFoldersFromGateway(slug);
        return new VaultFolderListResponse(slug, folders);
    }

    @AuditRequired(
            action = "FILE_FOLDER_CREATED",
            resourceType = "TENANT_FILE_FOLDER",
            scope = "ORGANIZATION",
            category = "STORAGE_VAULT"
    )
    public CreateFolderResponse createFolder(CreateFolderRequest req) {
        Organization org = requireCurrentOrg();
        String slug = requireTenantSlug(org);

        if (req == null || !StringUtils.hasText(req.folderName())) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Folder name is required.");
        }
        String parent = StringUtils.hasText(req.parentFolder())
                ? resolveCanonicalFolder(req.parentFolder())
                : "documents";

        String sanitizedSeg = req.folderName().trim()
                .replaceAll("\\s+", "-")
                .replaceAll("[^a-zA-Z0-9._-]+", "")
                .replaceAll("^[._-]+|[._-]+$", "");
        if (sanitizedSeg.isEmpty() || sanitizedSeg.length() > 64) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Folder name must use alphanumeric characters (1–64 chars).");
        }

        String fullRelative = resolveCanonicalFolder(parent + "/" + sanitizedSeg);
        String created = createFolderInGateway(slug, fullRelative);
        AuditContext.setResource(created, created);
        return new CreateFolderResponse(created, categorizeFolder(created));
    }

    @AuditRequired(
            action = "FILE_FOLDER_RENAMED",
            resourceType = "TENANT_FOLDER",
            scope = "ORGANIZATION",
            category = "STORAGE_VAULT"
    )
    public RenameFolderResponse renameFolder(RenameFolderRequest req) {
        Organization org = requireCurrentOrg();
        String slug = requireTenantSlug(org);

        if (req == null || !StringUtils.hasText(req.folder()) || !StringUtils.hasText(req.newName())) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Folder path and new name are required.");
        }
        String oldFolder = resolveCanonicalFolder(req.folder());
        if (isProtectedSystemFolder(oldFolder)) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "System vault root folders cannot be renamed.");
        }

        String sanitizedSeg = req.newName().trim()
                .replaceAll("\\s+", "-")
                .replaceAll("[^a-zA-Z0-9._-]+", "")
                .replaceAll("^[._-]+|[._-]+$", "");
        if (sanitizedSeg.isEmpty() || sanitizedSeg.length() > 64) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "New folder name must use alphanumeric characters (1–64 chars).");
        }

        int lastSlash = oldFolder.lastIndexOf('/');
        String parentPath = lastSlash > 0 ? oldFolder.substring(0, lastSlash) : "documents";
        String newFolder = resolveCanonicalFolder(parentPath + "/" + sanitizedSeg);

        if (oldFolder.equalsIgnoreCase(newFolder)) {
            return new RenameFolderResponse(oldFolder, newFolder, 0);
        }

        // Guard: block rename if any object inside this folder is actively referenced (In Use)
        assertNoInUseObjectsUnderFolder(org, slug, oldFolder, "rename");

        List<Map<String, String>> migrations = renameFolderInGateway(slug, oldFolder, newFolder);
        for (Map<String, String> entry : migrations) {
            String oldKey = entry.get("old_key");
            String newKey = entry.get("new_key");
            if (StringUtils.hasText(oldKey) && StringUtils.hasText(newKey)) {
                String cleanOld = validateTenantObjectKey(slug, oldKey, false);
                String cleanNew = validateTenantObjectKey(slug, newKey, false);
                String updatedFolder = extractRelativeFolder(slug, cleanNew);
                metadataRepository.findByOrganizationIdAndObjectKey(org.getId(), cleanOld)
                        .ifPresent(meta -> {
                            meta.setObjectKey(cleanNew);
                            meta.setFolder(updatedFolder);
                            metadataRepository.save(meta);
                        });
            }
        }

        AuditContext.setResource(oldFolder + " -> " + newFolder, newFolder);
        return new RenameFolderResponse(oldFolder, newFolder, migrations.size());
    }

    @AuditRequired(
            action = "FILE_FOLDER_DELETED",
            resourceType = "TENANT_FOLDER",
            scope = "ORGANIZATION",
            category = "STORAGE_VAULT"
    )
    public DeleteFolderResponse deleteFolder(String rawFolder) {
        Organization org = requireCurrentOrg();
        String slug = requireTenantSlug(org);

        if (!StringUtils.hasText(rawFolder)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Folder path is required.");
        }
        String cleanFolder = resolveCanonicalFolder(rawFolder);
        if (isProtectedSystemFolder(cleanFolder)) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "System vault root folders cannot be deleted.");
        }

        // Guard: block deletion if any object inside this folder is actively referenced (In Use)
        assertNoInUseObjectsUnderFolder(org, slug, cleanFolder, "delete");

        int trashedCount = 0;
        if (trashService != null) {
            String folderPrefix = "tenants/" + slug + "/" + cleanFolder + "/";
            List<GatewayObjectRecord> folderObjects = fetchObjectsFromGateway(slug).stream()
                    .filter(obj -> obj.key() != null && obj.key().startsWith(folderPrefix))
                    .toList();
            if (!folderObjects.isEmpty()) {
                UUID batchId = UUID.randomUUID();
                List<String> keys = folderObjects.stream().map(GatewayObjectRecord::key).toList();
                Map<String, TenantFileMetadata> metaByKey = new HashMap<>();
                for (TenantFileMetadata m : metadataRepository.findByOrganizationIdAndObjectKeyIn(org.getId(), keys)) {
                    metaByKey.put(m.getObjectKey(), m);
                }
                for (GatewayObjectRecord obj : folderObjects) {
                    String ck = validateTenantObjectKey(slug, obj.key(), false);
                    trashService.quarantineObjectToTrash(
                            org,
                            slug,
                            ck,
                            Optional.ofNullable(metaByKey.get(ck)),
                            batchId,
                            cleanFolder,
                            "FOLDER_ITEM",
                            "Folder deleted: " + cleanFolder
                    );
                    trashedCount++;
                }
            }
            // Remove remaining empty folder & .keep markers
            deleteFolderInGateway(slug, cleanFolder);
        } else {
            List<String> deletedKeys = deleteFolderInGateway(slug, cleanFolder);
            for (String dk : deletedKeys) {
                if (StringUtils.hasText(dk)) {
                    String cleanKey = validateTenantObjectKey(slug, dk, false);
                    metadataRepository.findByOrganizationIdAndObjectKey(org.getId(), cleanKey)
                            .ifPresent(metadataRepository::delete);
                }
            }
            trashedCount = deletedKeys.size();
        }

        AuditContext.setResource(cleanFolder + " (" + trashedCount + " files)", cleanFolder);
        return new DeleteFolderResponse(cleanFolder, trashedCount);
    }

    private void assertNoInUseObjectsUnderFolder(Organization org, String slug, String folder, String action) {
        Map<String, String> activeRefs = loadActiveDbReferences(org.getId());
        if (activeRefs.isEmpty()) {
            return;
        }
        String keyPrefix = "tenants/" + slug + "/" + folder + "/";
        for (GatewayObjectRecord obj : fetchObjectsFromGateway(slug)) {
            if (obj.key() != null && obj.key().startsWith(keyPrefix)) {
                String ref = findReferenceForKey(obj.key(), activeRefs);
                if (ref != null) {
                    throw new ResponseStatusException(
                            HttpStatus.CONFLICT,
                            "Cannot " + action + " folder because '" + obj.fileName() + "' inside it is actively referenced by " + ref + "."
                    );
                }
            }
        }
    }

    static boolean isProtectedSystemFolder(String folder) {
        if (!StringUtils.hasText(folder)) return true;
        String norm = folder.trim().replaceAll("^/+|/+$", "").toLowerCase(Locale.ROOT);
        return "documents".equals(norm) || CANONICAL_FOLDERS.contains(norm);
    }

    List<Map<String, String>> renameFolderInGateway(String slug, String oldFolder, String newFolder) {
        try {
            HttpHeaders headers = buildGatewayHeaders(slug);
            headers.setContentType(MediaType.APPLICATION_JSON);
            ResponseEntity<Map> resp = restTemplate.postForEntity(
                    gatewayBaseUrl() + "/api/v1/folders/rename",
                    new HttpEntity<>(Map.of("slug", slug, "old_folder", oldFolder, "new_folder", newFolder), headers),
                    Map.class
            );
            if (!resp.getStatusCode().is2xxSuccessful() || resp.getBody() == null) {
                throw new ResponseStatusException(HttpStatus.BAD_GATEWAY, "Storage gateway rejected folder rename.");
            }
            Object raw = resp.getBody().get("migrations");
            List<Map<String, String>> result = new ArrayList<>();
            if (raw instanceof List<?> list) {
                for (Object item : list) {
                    if (item instanceof Map<?, ?> m) {
                        result.add(Map.of(
                                "old_key", asString(m.get("old_key")),
                                "new_key", asString(m.get("new_key"))
                        ));
                    }
                }
            }
            return result;
        } catch (ResponseStatusException e) {
            throw e;
        } catch (Exception e) {
            log.error("Rename folder failed at storage-gateway for '{}' -> '{}': {}", oldFolder, newFolder, e.getMessage());
            throw new ResponseStatusException(HttpStatus.BAD_GATEWAY, "Storage gateway folder rename failed.");
        }
    }

    List<String> deleteFolderInGateway(String slug, String folder) {
        try {
            HttpHeaders headers = buildGatewayHeaders(slug);
            URI uri = UriComponentsBuilder.fromUriString(gatewayBaseUrl() + "/api/v1/folders")
                    .queryParam("slug", slug)
                    .queryParam("folder", folder)
                    .build()
                    .encode()
                    .toUri();
            ResponseEntity<Map> resp = restTemplate.exchange(uri, HttpMethod.DELETE, new HttpEntity<>(headers), Map.class);
            if (!resp.getStatusCode().is2xxSuccessful() || resp.getBody() == null) {
                throw new ResponseStatusException(HttpStatus.BAD_GATEWAY, "Storage gateway rejected folder deletion.");
            }
            Object raw = resp.getBody().get("deleted_keys");
            if (raw instanceof List<?> list) {
                return list.stream().map(TenantFileManagerService::asString).filter(StringUtils::hasText).toList();
            }
            return List.of();
        } catch (ResponseStatusException e) {
            throw e;
        } catch (Exception e) {
            log.error("Delete folder failed at storage-gateway for '{}': {}", folder, e.getMessage());
            throw new ResponseStatusException(HttpStatus.BAD_GATEWAY, "Storage gateway folder deletion failed.");
        }
    }

    @AuditRequired(
            action = "FILE_MOVED",
            resourceType = "TENANT_FILE",
            scope = "ORGANIZATION",
            category = "STORAGE_VAULT"
    )
    public MoveFilesResponse moveObjects(MoveFilesRequest req) {
        Organization org = requireCurrentOrg();
        String slug = requireTenantSlug(org);

        if (req == null || req.keys() == null || req.keys().isEmpty()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "At least one file key is required.");
        }
        if (req.keys().size() > MAX_BULK_DELETE_COUNT) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Maximum " + MAX_BULK_DELETE_COUNT + " files per move operation.");
        }

        String targetFolder = resolveCanonicalFolder(req.targetFolder());
        Map<String, String> activeRefs = loadActiveDbReferences(org.getId());

        List<String> newKeys = new ArrayList<>();
        List<String> skippedInUse = new ArrayList<>();

        for (String rawKey : new LinkedHashSet<>(req.keys())) {
            String cleanKey = validateTenantObjectKey(slug, rawKey, false);
            String refLabel = findReferenceForKey(cleanKey, activeRefs);
            if (refLabel != null) {
                if (req.keys().size() == 1) {
                    throw new ResponseStatusException(
                            HttpStatus.CONFLICT,
                            "Cannot move file because it is actively referenced by " + refLabel + "."
                    );
                }
                skippedInUse.add(cleanKey);
                continue;
            }

            String movedKey = moveSingleInGateway(slug, cleanKey, targetFolder);
            String validatedMovedKey = validateTenantObjectKey(slug, movedKey, false);
            newKeys.add(validatedMovedKey);

            metadataRepository.findByOrganizationIdAndObjectKey(org.getId(), cleanKey)
                    .ifPresent(meta -> {
                        meta.setObjectKey(validatedMovedKey);
                        meta.setFolder(targetFolder);
                        metadataRepository.save(meta);
                    });
        }

        AuditContext.setResource(targetFolder + " (" + newKeys.size() + " files)", targetFolder);
        return new MoveFilesResponse(newKeys.size(), newKeys, skippedInUse, targetFolder);
    }

    // -------------------------------------------------------------------------
    // Security Validators (Package-private for Unit Testing)
    // -------------------------------------------------------------------------

    static String validateTenantObjectKey(String tenantSlug, String rawKey, boolean allowKeep) {
        String cleanSlug = tenantSlug == null ? "" : tenantSlug.trim().toLowerCase(Locale.ROOT);
        if (cleanSlug.isEmpty() || RESERVED_SLUGS.contains(cleanSlug)) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Invalid or reserved tenant slug.");
        }
        if (rawKey == null || rawKey.isBlank()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Object key is required.");
        }
        if (rawKey.indexOf('\0') >= 0) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Invalid object key: null byte detected.");
        }

        String decoded;
        try {
            decoded = URLDecoder.decode(rawKey, StandardCharsets.UTF_8);
        } catch (IllegalArgumentException e) {
            decoded = rawKey;
        }
        String lower = decoded.toLowerCase(Locale.ROOT);
        if (lower.contains("..") || lower.contains("%2e") || lower.contains("\\") || lower.contains("//")) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Invalid object key: path traversal characters are forbidden.");
        }
        for (int i = 0; i < decoded.length(); i++) {
            char c = decoded.charAt(i);
            if (c < 32 || c == 127) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Invalid object key: control characters are forbidden.");
            }
        }

        String normalized = decoded.startsWith("/") ? decoded.substring(1) : decoded;
        String expectedPrefix = "tenants/" + cleanSlug + "/";
        if (!normalized.startsWith(expectedPrefix)) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Cross-tenant storage access prohibited.");
        }
        if (normalized.startsWith(expectedPrefix + ".trash/") || normalized.equals(expectedPrefix + ".trash")) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Quarantined Recycle Bin objects must be accessed via Recycle Bin API.");
        }
        if (!allowKeep && (normalized.endsWith("/.keep") || normalized.equals(expectedPrefix + ".keep"))) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Protected folder marker (.keep) cannot be modified or deleted.");
        }
        return normalized;
    }

    static void validateUploadedFileSecurity(String filename, String ext, String contentType, byte[] bytes) {
        if (BLOCKED_EXTENSIONS.contains(ext)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "File type '" + ext + "' is permanently blocked for security reasons.");
        }
        if (!ALLOWED_EXTENSIONS.contains(ext)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Unsupported file extension '" + ext + "'. Allowed: PDF, Office, Images, GIS (KML/KMZ/GeoJSON/GPKG), CSV, TXT, MD, ZIP.");
        }
        boolean isImage = IMAGE_EXTENSIONS.contains(ext);
        long maxAllowed = isImage ? MAX_IMAGE_BYTES : MAX_DOCUMENT_BYTES;
        if (bytes.length > maxAllowed) {
            long mb = maxAllowed / (1024L * 1024L);
            throw new ResponseStatusException(HttpStatus.PAYLOAD_TOO_LARGE, "File exceeds maximum allowed size of " + mb + " MB.");
        }
        String lowerMime = contentType == null ? "" : contentType.toLowerCase(Locale.ROOT);
        if (lowerMime.contains("text/html") || lowerMime.contains("javascript") || lowerMime.contains("x-sh")) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Blocked MIME type: " + contentType);
        }

        // Magic-bytes signature verification
        switch (ext) {
            case ".pdf" -> {
                if (!startsWithAscii(bytes, "%PDF-")) {
                    throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Invalid PDF file signature.");
                }
            }
            case ".png" -> {
                if (bytes.length < 4 || (bytes[0] & 0xFF) != 0x89 || bytes[1] != 'P' || bytes[2] != 'N' || bytes[3] != 'G') {
                    throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Invalid PNG file signature.");
                }
            }
            case ".jpg", ".jpeg" -> {
                if (bytes.length < 3 || (bytes[0] & 0xFF) != 0xFF || (bytes[1] & 0xFF) != 0xD8 || (bytes[2] & 0xFF) != 0xFF) {
                    throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Invalid JPEG file signature.");
                }
            }
            case ".webp" -> {
                if (bytes.length < 12 || !startsWithAscii(bytes, "RIFF") || !matchesAsciiAt(bytes, 8, "WEBP")) {
                    throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Invalid WebP file signature.");
                }
            }
            case ".gif" -> {
                if (!startsWithAscii(bytes, "GIF87a") && !startsWithAscii(bytes, "GIF89a")) {
                    throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Invalid GIF file signature.");
                }
            }
            case ".gpkg" -> {
                if (!startsWithAscii(bytes, "SQLite format 3")) {
                    throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Invalid GeoPackage SQLite header.");
                }
            }
            case ".zip", ".kmz", ".docx", ".xlsx" -> {
                if (bytes.length < 4 || bytes[0] != 'P' || bytes[1] != 'K') {
                    throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Invalid ZIP/Office archive signature.");
                }
                verifyZipSlipSafe(bytes);
            }
            case ".kml", ".geojson", ".json", ".txt", ".md", ".csv" -> {
                String head = new String(bytes, 0, Math.min(bytes.length, 4096), StandardCharsets.UTF_8).toLowerCase(Locale.ROOT);
                if (head.contains("<script") || head.contains("<!entity") || head.contains("<!doctype html")) {
                    throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Prohibited active script or XML entity declaration detected.");
                }
            }
            default -> {
                // .doc / .xls (OLE2 or modern XML)
            }
        }
    }

    private static void verifyZipSlipSafe(byte[] zipBytes) {
        try (ZipInputStream zis = new ZipInputStream(new ByteArrayInputStream(zipBytes))) {
            ZipEntry entry;
            int count = 0;
            while ((entry = zis.getNextEntry()) != null) {
                if (++count > 2000) {
                    throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Archive exceeds maximum entry limit (2,000).");
                }
                String name = entry.getName();
                if (name == null || name.contains("..") || name.startsWith("/") || name.startsWith("\\") || name.contains(":\\")) {
                    throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Malicious path traversal entry detected in archive.");
                }
            }
        } catch (ResponseStatusException e) {
            throw e;
        } catch (IOException e) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Corrupted or unreadable ZIP archive.");
        }
    }

    // -------------------------------------------------------------------------
    // Hybrid Merger & Gateway HTTP Calls (Package-private hooks for tests)
    // -------------------------------------------------------------------------

    private List<VaultFileItemResponse> loadMergedVaultItems(Organization org, String slug) {
        List<GatewayObjectRecord> liveObjects = fetchObjectsFromGateway(slug);
        List<TenantFileMetadata> dbMetas = metadataRepository.findByOrganizationIdOrderByCreatedAtDesc(org.getId());
        Map<String, TenantFileMetadata> metaByKey = new HashMap<>();
        for (TenantFileMetadata m : dbMetas) {
            metaByKey.put(m.getObjectKey(), m);
        }

        Map<String, String> activeRefs = loadActiveDbReferences(org.getId());
        Map<String, ProjectRef> activeProjects = loadActiveProjectOwnership(org.getId());
        List<VaultFileItemResponse> result = new ArrayList<>(liveObjects.size());

        for (GatewayObjectRecord obj : liveObjects) {
            TenantFileMetadata meta = metaByKey.get(obj.key());
            String folder = meta != null && StringUtils.hasText(meta.getFolder()) ? meta.getFolder() : obj.folder();
            String displayName = meta != null && StringUtils.hasText(meta.getDisplayName()) ? meta.getDisplayName() : obj.fileName();
            String contentType = meta != null && StringUtils.hasText(meta.getContentType()) ? meta.getContentType() : obj.contentType();
            UUID projectId = meta != null ? JpaProxyUtils.safeGet(() -> meta.getProject() != null ? meta.getProject().getId() : null) : null;
            String projectName = projectId != null ? JpaProxyUtils.safeGet(() -> meta.getProject().getName()) : null;
            if (projectId == null) {
                ProjectRef inherited = findProjectForKey(obj.key(), activeProjects);
                if (inherited != null) {
                    projectId = inherited.projectId();
                    projectName = inherited.projectName();
                }
            }
            String refLabel = findReferenceForKey(obj.key(), activeRefs);
            boolean inUse = refLabel != null;
            boolean isOrphan = !inUse && isOrphanCandidateFolder(folder) && meta == null;

            Instant lastMod = parseInstantSafe(obj.lastModified(), meta != null ? meta.getUpdatedAt() : null);

            result.add(new VaultFileItemResponse(
                    meta != null ? meta.getId() : null,
                    obj.key(),
                    obj.fileName(),
                    displayName,
                    folder,
                    categorizeFolder(folder),
                    contentType,
                    obj.sizeBytes(),
                    meta != null ? meta.getSha256Checksum() : null,
                    meta != null ? meta.getDescription() : null,
                    meta != null ? readTagsSafe(meta.getTagsJson()) : List.of(),
                    projectId,
                    projectName,
                    inUse,
                    refLabel,
                    isOrphan,
                    isPreviewable(contentType, obj.key()),
                    meta != null ? meta.getCreatedBy() : null,
                    lastMod
            ));
        }
        return result;
    }

    Map<String, String> loadActiveDbReferences(UUID orgId) {
        Map<String, String> refs = new HashMap<>();
        if (jdbcTemplate == null) {
            return refs;
        }
        try {
            jdbcTemplate.query(
                    "SELECT code, photo_object_key FROM cad_annotations WHERE organization_id = ? AND deleted_at IS NULL AND photo_object_key IS NOT NULL",
                    rs -> {
                        String code = rs.getString("code");
                        String key = rs.getString("photo_object_key");
                        if (StringUtils.hasText(key)) {
                            refs.put(key.trim(), "Survey Pin " + (code != null ? code : "CAD"));
                        }
                    },
                    orgId
            );
        } catch (Exception e) {
            log.debug("Non-fatal: failed reading cad_annotations references: {}", e.getMessage());
        }
        try {
            jdbcTemplate.query(
                    "SELECT permit_number, document_url FROM utility_pole_permits WHERE organization_id = ? AND document_url IS NOT NULL",
                    rs -> {
                        String num = rs.getString("permit_number");
                        String url = rs.getString("document_url");
                        if (StringUtils.hasText(url)) {
                            refs.put(url.trim(), "RoW Permit " + (num != null ? num : "PLN"));
                        }
                    },
                    orgId
            );
        } catch (Exception e) {
            log.debug("Non-fatal: failed reading utility_pole_permits references: {}", e.getMessage());
        }
        try {
            jdbcTemplate.query(
                    "SELECT logo_url, favicon_url FROM tenant_branding WHERE organization_id = ?",
                    rs -> {
                        String logo = rs.getString("logo_url");
                        String fav = rs.getString("favicon_url");
                        if (StringUtils.hasText(logo)) refs.put(logo.trim(), "Tenant Branding Logo");
                        if (StringUtils.hasText(fav)) refs.put(fav.trim(), "Tenant Branding Favicon");
                    },
                    orgId
            );
        } catch (Exception e) {
            log.debug("Non-fatal: failed reading tenant_branding references: {}", e.getMessage());
        }
        try {
            jdbcTemplate.query(
                    "SELECT doc_code, object_key FROM tenant_compliance_documents WHERE organization_id = ? AND deleted_at IS NULL AND object_key IS NOT NULL",
                    rs -> {
                        String code = rs.getString("doc_code");
                        String key = rs.getString("object_key");
                        if (StringUtils.hasText(key)) {
                            refs.put(key.trim(), "B2B Compliance · " + (code != null ? code : "KYC"));
                        }
                    },
                    orgId
            );
            jdbcTemplate.query(
                    """
                    SELECT d.doc_code, v.version_number, v.object_key
                    FROM tenant_compliance_document_versions v
                    JOIN tenant_compliance_documents d ON d.id = v.document_id
                    WHERE v.organization_id = ? AND d.deleted_at IS NULL AND v.object_key IS NOT NULL
                    """,
                    rs -> {
                        String code = rs.getString("doc_code");
                        int ver = rs.getInt("version_number");
                        String key = rs.getString("object_key");
                        if (StringUtils.hasText(key)) {
                            refs.putIfAbsent(key.trim(), "B2B Compliance · " + (code != null ? code : "KYC") + " v" + ver);
                        }
                    },
                    orgId
            );
        } catch (Exception e) {
            log.debug("Non-fatal: failed reading tenant_compliance_documents references: {}", e.getMessage());
        }
        try {
            jdbcTemplate.query(
                    "SELECT signer_name, signature_object_key, baa_pdf_object_key FROM field_customer_signoffs WHERE organization_id = ?",
                    rs -> {
                        String signer = rs.getString("signer_name");
                        String sigKey = rs.getString("signature_object_key");
                        String pdfKey = rs.getString("baa_pdf_object_key");
                        if (StringUtils.hasText(sigKey)) {
                            refs.putIfAbsent(sigKey.trim(), "Field Customer e-Sign · " + (signer != null ? signer : "BAA"));
                        }
                        if (StringUtils.hasText(pdfKey)) {
                            refs.putIfAbsent(pdfKey.trim(), "Field Ops BAA · " + (signer != null ? signer : "Activation"));
                        }
                    },
                    orgId
            );
            jdbcTemplate.query(
                    "SELECT action_type, photo_object_key FROM field_work_logs WHERE organization_id = ? AND photo_object_key IS NOT NULL",
                    rs -> {
                        String action = rs.getString("action_type");
                        String key = rs.getString("photo_object_key");
                        if (StringUtils.hasText(key)) {
                            refs.putIfAbsent(key.trim(), "Field Evidence · " + (action != null ? action : "LOG"));
                        }
                    },
                    orgId
            );
        } catch (Exception e) {
            log.debug("Non-fatal: failed reading field ops references: {}", e.getMessage());
        }
        return refs;
    }

    Map<String, ProjectRef> loadActiveProjectOwnership(UUID orgId) {
        Map<String, ProjectRef> map = new HashMap<>();
        if (jdbcTemplate == null) {
            return map;
        }
        try {
            jdbcTemplate.query(
                    """
                    SELECT ca.photo_object_key, p.id AS project_id, p.name AS project_name
                    FROM cad_annotations ca
                    JOIN projects p ON p.id = ca.project_id
                    WHERE ca.organization_id = ? AND ca.deleted_at IS NULL AND ca.photo_object_key IS NOT NULL
                    """,
                    rs -> {
                        String key = rs.getString("photo_object_key");
                        UUID pid = (UUID) rs.getObject("project_id");
                        String pname = rs.getString("project_name");
                        if (StringUtils.hasText(key) && pid != null) {
                            map.put(key.trim(), new ProjectRef(pid, pname));
                        }
                    },
                    orgId
            );
        } catch (Exception e) {
            log.debug("Non-fatal: failed reading cad_annotations project ownership: {}", e.getMessage());
        }
        try {
            jdbcTemplate.query(
                    """
                    SELECT up.document_url, p.id AS project_id, p.name AS project_name
                    FROM utility_pole_permits up
                    JOIN projects p ON p.id = up.project_id
                    WHERE up.organization_id = ? AND up.document_url IS NOT NULL
                    """,
                    rs -> {
                        String url = rs.getString("document_url");
                        UUID pid = (UUID) rs.getObject("project_id");
                        String pname = rs.getString("project_name");
                        if (StringUtils.hasText(url) && pid != null) {
                            map.put(url.trim(), new ProjectRef(pid, pname));
                        }
                    },
                    orgId
            );
        } catch (Exception e) {
            log.debug("Non-fatal: failed reading utility_pole_permits project ownership: {}", e.getMessage());
        }
        try {
            jdbcTemplate.query(
                    """
                    SELECT s.signature_object_key, s.baa_pdf_object_key, p.id AS project_id, p.name AS project_name
                    FROM field_customer_signoffs s
                    JOIN projects p ON p.id = s.project_id
                    WHERE s.organization_id = ?
                    """,
                    rs -> {
                        UUID pid = (UUID) rs.getObject("project_id");
                        String pname = rs.getString("project_name");
                        String sigKey = rs.getString("signature_object_key");
                        String pdfKey = rs.getString("baa_pdf_object_key");
                        if (pid != null) {
                            ProjectRef pr = new ProjectRef(pid, pname);
                            if (StringUtils.hasText(sigKey)) map.putIfAbsent(sigKey.trim(), pr);
                            if (StringUtils.hasText(pdfKey)) map.putIfAbsent(pdfKey.trim(), pr);
                        }
                    },
                    orgId
            );
            jdbcTemplate.query(
                    """
                    SELECT wl.photo_object_key, p.id AS project_id, p.name AS project_name
                    FROM field_work_logs wl
                    JOIN projects p ON p.id = wl.project_id
                    WHERE wl.organization_id = ? AND wl.photo_object_key IS NOT NULL
                    """,
                    rs -> {
                        UUID pid = (UUID) rs.getObject("project_id");
                        String pname = rs.getString("project_name");
                        String key = rs.getString("photo_object_key");
                        if (pid != null && StringUtils.hasText(key)) {
                            map.putIfAbsent(key.trim(), new ProjectRef(pid, pname));
                        }
                    },
                    orgId
            );
        } catch (Exception e) {
            log.debug("Non-fatal: failed reading field ops project ownership: {}", e.getMessage());
        }
        return map;
    }

    private static ProjectRef findProjectForKey(String key, Map<String, ProjectRef> activeProjects) {
        if (activeProjects == null || activeProjects.isEmpty()) return null;
        if (activeProjects.containsKey(key)) return activeProjects.get(key);
        for (Map.Entry<String, ProjectRef> entry : activeProjects.entrySet()) {
            String refVal = entry.getKey();
            if (refVal.contains(key) || key.endsWith("/" + refVal)) {
                return entry.getValue();
            }
        }
        return null;
    }

    record ProjectRef(UUID projectId, String projectName) {}

    private static String findReferenceForKey(String key, Map<String, String> activeRefs) {
        if (activeRefs == null || activeRefs.isEmpty()) return null;
        if (activeRefs.containsKey(key)) return activeRefs.get(key);
        for (Map.Entry<String, String> entry : activeRefs.entrySet()) {
            String refVal = entry.getKey();
            if (refVal.contains(key) || key.endsWith("/" + refVal)) {
                return entry.getValue();
            }
        }
        return null;
    }

    List<GatewayObjectRecord> fetchObjectsFromGateway(String slug) {
        try {
            HttpHeaders headers = buildGatewayHeaders(slug);
            URI uri = UriComponentsBuilder.fromUriString(gatewayBaseUrl() + "/api/v1/objects")
                    .queryParam("slug", slug)
                    .queryParam("limit", 1000)
                    .build(true)
                    .toUri();
            ResponseEntity<Map> resp = restTemplate.exchange(uri, HttpMethod.GET, new HttpEntity<>(headers), Map.class);
            if (!resp.getStatusCode().is2xxSuccessful() || resp.getBody() == null) {
                return List.of();
            }
            Object rawList = resp.getBody().get("objects");
            if (!(rawList instanceof List<?> list)) {
                return List.of();
            }
            List<GatewayObjectRecord> out = new ArrayList<>(list.size());
            for (Object item : list) {
                if (item instanceof Map<?, ?> m) {
                    out.add(new GatewayObjectRecord(
                            asString(m.get("key")),
                            asString(m.get("file_name")),
                            asString(m.get("folder")),
                            asLong(m.get("size_bytes")),
                            asString(m.get("last_modified")),
                            asString(m.get("content_type"))
                    ));
                }
            }
            return out;
        } catch (Exception e) {
            log.warn("Failed to list tenant vault objects from storage-gateway for '{}': {}", slug, e.getMessage());
            throw new ResponseStatusException(HttpStatus.BAD_GATEWAY, "Storage gateway unavailable while listing files.");
        }
    }

    GatewayUploadResult forwardUploadToGateway(String slug, String gatewayFolder, String originalName, byte[] rawBytes) {
        try {
            HttpHeaders headers = buildGatewayHeaders(slug);
            headers.setContentType(MediaType.MULTIPART_FORM_DATA);

            MultiValueMap<String, Object> body = new LinkedMultiValueMap<>();
            ByteArrayResource resource = new ByteArrayResource(rawBytes) {
                @Override
                public String getFilename() {
                    return originalName;
                }
            };
            body.add("file", resource);
            body.add("bucket", TENANT_ASSETS_BUCKET);
            body.add("folder", gatewayFolder);

            ResponseEntity<Map> resp = restTemplate.postForEntity(
                    gatewayBaseUrl() + "/api/v1/upload",
                    new HttpEntity<>(body, headers),
                    Map.class
            );
            if (!resp.getStatusCode().is2xxSuccessful() || resp.getBody() == null) {
                throw new ResponseStatusException(HttpStatus.BAD_GATEWAY, "Storage gateway rejected upload.");
            }
            String key = asString(resp.getBody().get("key"));
            if (!StringUtils.hasText(key)) {
                String remoteUrl = asString(resp.getBody().get("url"));
                String marker = "/" + TENANT_ASSETS_BUCKET + "/";
                if (remoteUrl.contains(marker)) {
                    key = remoteUrl.substring(remoteUrl.indexOf(marker) + marker.length());
                }
            }
            long size = asLong(resp.getBody().get("size"));
            return new GatewayUploadResult(key, size > 0 ? size : rawBytes.length);
        } catch (ResponseStatusException e) {
            throw e;
        } catch (Exception e) {
            log.error("Upload forwarding to storage-gateway failed: {}", e.getMessage());
            throw new ResponseStatusException(HttpStatus.BAD_GATEWAY, "Failed to store file in object vault.");
        }
    }

    FileBinaryPayload fetchBinaryFromGateway(String slug, String cleanKey) {
        try {
            HttpHeaders headers = buildGatewayHeaders(slug);
            URI uri = UriComponentsBuilder.fromUriString(gatewayBaseUrl() + "/api/v1/objects/content")
                    .queryParam("slug", slug)
                    .queryParam("key", cleanKey)
                    .build()
                    .encode()
                    .toUri();
            ResponseEntity<byte[]> resp = restTemplate.exchange(uri, HttpMethod.GET, new HttpEntity<>(headers), byte[].class);
            if (!resp.getStatusCode().is2xxSuccessful() || resp.getBody() == null) {
                throw new ResponseStatusException(HttpStatus.NOT_FOUND, "File not found in vault.");
            }
            MediaType ct = resp.getHeaders().getContentType();
            String contentType = ct != null ? ct.toString() : resolveSafeContentType(extractExtension(cleanKey), cleanKey, null);
            String fileName = resp.getHeaders().getFirst("X-Object-File-Name");
            if (!StringUtils.hasText(fileName)) {
                fileName = extractFileName(cleanKey);
            }
            return new FileBinaryPayload(resp.getBody(), contentType, fileName);
        } catch (ResponseStatusException e) {
            throw e;
        } catch (Exception e) {
            log.warn("Failed fetching binary object '{}' for '{}': {}", cleanKey, slug, e.getMessage());
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Requested file could not be retrieved.");
        }
    }

    void deleteSingleFromGateway(String slug, String cleanKey) {
        try {
            HttpHeaders headers = buildGatewayHeaders(slug);
            URI uri = UriComponentsBuilder.fromUriString(gatewayBaseUrl() + "/api/v1/objects")
                    .queryParam("slug", slug)
                    .queryParam("key", cleanKey)
                    .build()
                    .encode()
                    .toUri();
            ResponseEntity<Map> resp = restTemplate.exchange(uri, HttpMethod.DELETE, new HttpEntity<>(headers), Map.class);
            if (!resp.getStatusCode().is2xxSuccessful()) {
                throw new ResponseStatusException(HttpStatus.BAD_GATEWAY, "Failed to delete file from object vault.");
            }
        } catch (ResponseStatusException e) {
            throw e;
        } catch (Exception e) {
            log.error("Failed deleting object '{}' from storage-gateway: {}", cleanKey, e.getMessage());
            throw new ResponseStatusException(HttpStatus.BAD_GATEWAY, "Storage gateway delete failed.");
        }
    }

    void batchDeleteFromGateway(String slug, List<String> cleanKeys) {
        try {
            HttpHeaders headers = buildGatewayHeaders(slug);
            headers.setContentType(MediaType.APPLICATION_JSON);
            Map<String, Object> body = Map.of("slug", slug, "keys", cleanKeys);
            ResponseEntity<Map> resp = restTemplate.postForEntity(
                    gatewayBaseUrl() + "/api/v1/objects/batch-delete",
                    new HttpEntity<>(body, headers),
                    Map.class
            );
            if (!resp.getStatusCode().is2xxSuccessful()) {
                throw new ResponseStatusException(HttpStatus.BAD_GATEWAY, "Batch delete failed at storage gateway.");
            }
        } catch (ResponseStatusException e) {
            throw e;
        } catch (Exception e) {
            log.error("Batch delete failed at storage-gateway for '{}': {}", slug, e.getMessage());
            throw new ResponseStatusException(HttpStatus.BAD_GATEWAY, "Storage gateway batch delete failed.");
        }
    }

    List<String> fetchFoldersFromGateway(String slug) {
        try {
            HttpHeaders headers = buildGatewayHeaders(slug);
            URI uri = UriComponentsBuilder.fromUriString(gatewayBaseUrl() + "/api/v1/folders")
                    .queryParam("slug", slug)
                    .build(true)
                    .toUri();
            ResponseEntity<Map> resp = restTemplate.exchange(uri, HttpMethod.GET, new HttpEntity<>(headers), Map.class);
            if (!resp.getStatusCode().is2xxSuccessful() || resp.getBody() == null) {
                return new ArrayList<>(CANONICAL_FOLDERS).stream().sorted().toList();
            }
            Object raw = resp.getBody().get("folders");
            if (raw instanceof List<?> list) {
                return list.stream().map(TenantFileManagerService::asString).filter(StringUtils::hasText).sorted().toList();
            }
            return new ArrayList<>(CANONICAL_FOLDERS).stream().sorted().toList();
        } catch (Exception e) {
            log.debug("Non-fatal: falling back to canonical folder list for '{}': {}", slug, e.getMessage());
            return new ArrayList<>(CANONICAL_FOLDERS).stream().sorted().toList();
        }
    }

    String createFolderInGateway(String slug, String folder) {
        try {
            HttpHeaders headers = buildGatewayHeaders(slug);
            headers.setContentType(MediaType.APPLICATION_JSON);
            ResponseEntity<Map> resp = restTemplate.postForEntity(
                    gatewayBaseUrl() + "/api/v1/folders",
                    new HttpEntity<>(Map.of("slug", slug, "folder", folder), headers),
                    Map.class
            );
            if (!resp.getStatusCode().is2xxSuccessful() || resp.getBody() == null) {
                throw new ResponseStatusException(HttpStatus.BAD_GATEWAY, "Storage gateway rejected folder creation.");
            }
            String created = asString(resp.getBody().get("folder"));
            return StringUtils.hasText(created) ? created : folder;
        } catch (ResponseStatusException e) {
            throw e;
        } catch (Exception e) {
            log.error("Create folder failed at storage-gateway for '{}': {}", slug, e.getMessage());
            throw new ResponseStatusException(HttpStatus.BAD_GATEWAY, "Storage gateway folder creation failed.");
        }
    }

    String moveSingleInGateway(String slug, String sourceKey, String targetFolder) {
        try {
            HttpHeaders headers = buildGatewayHeaders(slug);
            headers.setContentType(MediaType.APPLICATION_JSON);
            ResponseEntity<Map> resp = restTemplate.postForEntity(
                    gatewayBaseUrl() + "/api/v1/objects/move",
                    new HttpEntity<>(Map.of("slug", slug, "source_key", sourceKey, "target_folder", targetFolder), headers),
                    Map.class
            );
            if (!resp.getStatusCode().is2xxSuccessful() || resp.getBody() == null) {
                throw new ResponseStatusException(HttpStatus.BAD_GATEWAY, "Storage gateway move failed.");
            }
            String newKey = asString(resp.getBody().get("new_key"));
            if (!StringUtils.hasText(newKey)) {
                throw new ResponseStatusException(HttpStatus.BAD_GATEWAY, "Storage gateway returned empty destination key.");
            }
            return newKey;
        } catch (ResponseStatusException e) {
            throw e;
        } catch (Exception e) {
            log.error("Move object failed at storage-gateway for '{}': {}", sourceKey, e.getMessage());
            throw new ResponseStatusException(HttpStatus.BAD_GATEWAY, "Storage gateway move failed.");
        }
    }

    // -------------------------------------------------------------------------
    // Helpers
    // -------------------------------------------------------------------------

    private Organization requireCurrentOrg() {
        UUID orgId = OrganizationContext.getOrganizationId();
        if (orgId == null) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Active organization context is required.");
        }
        return organizationRepository.findById(orgId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.FORBIDDEN, "Organization not found."));
    }

    private String requireTenantSlug(Organization org) {
        String slug = org.getSlug() == null ? "" : org.getSlug().trim().toLowerCase(Locale.ROOT);
        if (slug.isEmpty() || RESERVED_SLUGS.contains(slug)) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Valid organization slug is required for storage access.");
        }
        return slug;
    }

    private HttpHeaders buildGatewayHeaders(String slug) {
        HttpHeaders headers = new HttpHeaders();
        if (StringUtils.hasText(gatewayToken)) {
            headers.set("X-Gateway-Token", gatewayToken.trim());
        }
        headers.set("X-Tenant-ID", slug);
        return headers;
    }

    private String gatewayBaseUrl() {
        return StringUtils.hasText(storageGatewayUrl) ? storageGatewayUrl.replaceAll("/+$", "") : "http://ftth-storage-gateway:5004";
    }

    static String resolveCanonicalFolder(String rawFolder) {
        if (!StringUtils.hasText(rawFolder)) {
            return "documents/technical";
        }
        String cleaned = rawFolder.trim().replace("\\", "/").replaceAll("^/+|/+$", "");
        if (cleaned.contains("..") || cleaned.contains("//") || cleaned.indexOf('\0') >= 0 || cleaned.length() > 180) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Invalid folder path.");
        }
        if (CANONICAL_FOLDERS.contains(cleaned) || "documents".equals(cleaned)) {
            return cleaned;
        }
        String[] parts = cleaned.split("/");
        if (parts.length > 6) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Folder nesting exceeds maximum depth of 6.");
        }
        for (String seg : parts) {
            if (!seg.matches("^[a-zA-Z0-9][a-zA-Z0-9._-]{0,63}$")) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Invalid folder segment: " + seg);
            }
        }
        String lower = cleaned.toLowerCase(Locale.ROOT);
        boolean validRoot = lower.startsWith("documents/")
                || lower.startsWith("network/assets/")
                || lower.startsWith("tasks/attachments/")
                || lower.startsWith("exports/")
                || lower.startsWith("cad-annotations/");
        if (!validRoot) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Folder must be inside a canonical tenant vault root.");
        }
        return cleaned;
    }

    static String categorizeFolder(String folder) {
        if (folder == null) return "GENERAL";
        String f = folder.toLowerCase(Locale.ROOT);
        if (f.startsWith("documents/legal")) return "LEGAL";
        if (f.startsWith("documents/technical")) return "TECHNICAL";
        if (f.startsWith("documents/compliance")) return "COMPLIANCE";
        if (f.startsWith("documents/billing")) return "BILLING";
        if (f.startsWith("cad-annotations")) return "SURVEY_PHOTOS";
        if (f.startsWith("network/assets")) return "NETWORK_ASSETS";
        if (f.startsWith("tasks/attachments")) return "TASKS";
        if (f.startsWith("exports")) return "EXPORTS";
        if (f.startsWith("users/avatars") || f.startsWith("branding")) return "BRANDING";
        return "GENERAL";
    }

    private static boolean isOrphanCandidateFolder(String folder) {
        if (!StringUtils.hasText(folder)) return false;
        String lower = folder.toLowerCase(Locale.ROOT);
        return ORPHAN_CANDIDATE_FOLDERS.stream().anyMatch(lower::startsWith);
    }

    private static boolean isPreviewable(String contentType, String key) {
        String ct = contentType == null ? "" : contentType.toLowerCase(Locale.ROOT);
        String ext = extractExtension(key);
        return ct.startsWith("image/")
                || ct.equals("application/pdf")
                || ct.startsWith("text/")
                || ct.equals("application/json")
                || Set.of(".png", ".jpg", ".jpeg", ".webp", ".gif", ".pdf", ".txt", ".md", ".csv", ".json", ".geojson").contains(ext);
    }

    private static String sanitizeOriginalFilename(String rawName) {
        String name = rawName == null ? "document.bin" : rawName.replace("\\", "/");
        int slash = name.lastIndexOf('/');
        if (slash >= 0) name = name.substring(slash + 1);
        name = name.replaceAll("[^a-zA-Z0-9._\\- ]+", "_").trim();
        return name.isEmpty() ? "document.bin" : name;
    }

    private static String sanitizeDownloadFileName(String preferred, String fallback) {
        String name = StringUtils.hasText(preferred) ? preferred : fallback;
        name = name.replaceAll("[\\r\\n\"\\\\/]+", "_").trim();
        return name.isEmpty() ? "download.bin" : name;
    }

    private static String extractExtension(String filename) {
        if (filename == null) return "";
        int dot = filename.lastIndexOf('.');
        if (dot < 0 || dot == filename.length() - 1) return "";
        return filename.substring(dot).toLowerCase(Locale.ROOT);
    }

    private static String extractFileName(String key) {
        if (key == null) return "";
        int slash = key.lastIndexOf('/');
        return slash >= 0 ? key.substring(slash + 1) : key;
    }

    private static String extractRelativeFolder(String slug, String key) {
        String prefix = "tenants/" + slug + "/";
        String rel = key.startsWith(prefix) ? key.substring(prefix.length()) : key;
        int slash = rel.lastIndexOf('/');
        return slash >= 0 ? rel.substring(0, slash) : "general";
    }

    private static String resolveSafeContentType(String ext, String storedKey, String fallback) {
        String effectiveExt = extractExtension(storedKey);
        if (effectiveExt.isEmpty()) effectiveExt = ext;
        return switch (effectiveExt) {
            case ".pdf" -> "application/pdf";
            case ".png" -> "image/png";
            case ".jpg", ".jpeg" -> "image/jpeg";
            case ".webp" -> "image/webp";
            case ".gif" -> "image/gif";
            case ".csv" -> "text/csv";
            case ".txt" -> "text/plain";
            case ".md" -> "text/markdown";
            case ".json", ".geojson" -> "application/json";
            case ".kml" -> "application/vnd.google-earth.kml+xml";
            case ".kmz" -> "application/vnd.google-earth.kmz";
            case ".gpkg" -> "application/geopackage+sqlite3";
            case ".zip" -> "application/zip";
            case ".doc" -> "application/msword";
            case ".docx" -> "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
            case ".xls" -> "application/vnd.ms-excel";
            case ".xlsx" -> "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
            default -> StringUtils.hasText(fallback) ? fallback : "application/octet-stream";
        };
    }

    private static String computeSha256Hex(byte[] bytes) {
        try {
            MessageDigest md = MessageDigest.getInstance("SHA-256");
            byte[] digest = md.digest(bytes);
            StringBuilder sb = new StringBuilder(digest.length * 2);
            for (byte b : digest) {
                sb.append(String.format("%02x", b));
            }
            return sb.toString();
        } catch (Exception e) {
            return null;
        }
    }

    private static List<String> sanitizeTags(List<String> rawTags) {
        if (rawTags == null) return List.of();
        return rawTags.stream()
                .filter(StringUtils::hasText)
                .map(s -> s.trim().replaceAll("[^a-zA-Z0-9._\\- ]+", ""))
                .filter(s -> !s.isEmpty())
                .map(s -> s.length() > 32 ? s.substring(0, 32) : s)
                .distinct()
                .limit(10)
                .toList();
    }

    private String writeTagsSafe(List<String> tags) {
        try {
            return objectMapper.writeValueAsString(tags == null ? List.of() : tags);
        } catch (Exception e) {
            return "[]";
        }
    }

    private List<String> readTagsSafe(String json) {
        if (!StringUtils.hasText(json)) return List.of();
        try {
            return objectMapper.readValue(json, new TypeReference<>() {});
        } catch (Exception e) {
            return List.of();
        }
    }

    private static boolean startsWithAscii(byte[] bytes, String prefix) {
        if (bytes.length < prefix.length()) return false;
        for (int i = 0; i < prefix.length(); i++) {
            if ((bytes[i] & 0xFF) != prefix.charAt(i)) return false;
        }
        return true;
    }

    private static boolean matchesAsciiAt(byte[] bytes, int offset, String expected) {
        if (bytes.length < offset + expected.length()) return false;
        for (int i = 0; i < expected.length(); i++) {
            if ((bytes[offset + i] & 0xFF) != expected.charAt(i)) return false;
        }
        return true;
    }

    private static String normalizeFilter(String val) {
        if (!StringUtils.hasText(val)) return null;
        return val.trim().toLowerCase(Locale.ROOT);
    }

    private static boolean containsIgnoreCase(String haystack, String needleLower) {
        return haystack != null && haystack.toLowerCase(Locale.ROOT).contains(needleLower);
    }

    private static Instant parseInstantSafe(String iso, Instant fallback) {
        if (StringUtils.hasText(iso)) {
            try {
                return Instant.parse(iso);
            } catch (Exception ignored) {
                // fallback
            }
        }
        return fallback;
    }

    private static String asString(Object o) {
        return o == null ? "" : String.valueOf(o);
    }

    private static long asLong(Object o) {
        if (o instanceof Number n) return n.longValue();
        try {
            return Long.parseLong(String.valueOf(o));
        } catch (Exception e) {
            return 0L;
        }
    }

    private static final class FolderAccumulator {
        final String folder;
        final String category;
        int count = 0;
        long bytes = 0L;

        FolderAccumulator(String folder, String category) {
            this.folder = folder;
            this.category = category;
        }
    }

    record GatewayObjectRecord(
            String key,
            String fileName,
            String folder,
            long sizeBytes,
            String lastModified,
            String contentType
    ) {}

    record GatewayUploadResult(
            String key,
            long sizeBytes
    ) {}
}
