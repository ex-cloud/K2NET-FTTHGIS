package com.company.ftthgis.domain.storage.service;

import com.company.ftthgis.config.logging.AuditRequired;
import com.company.ftthgis.config.tenant.AuditContext;
import com.company.ftthgis.config.tenant.OrganizationContext;
import com.company.ftthgis.domain.common.JpaProxyUtils;
import com.company.ftthgis.domain.storage.dto.TenantFileManagerDtos.*;
import com.company.ftthgis.domain.storage.entity.TenantFileMetadata;
import com.company.ftthgis.domain.storage.entity.TenantFileTrash;
import com.company.ftthgis.domain.storage.entity.TenantVaultRetentionPolicy;
import com.company.ftthgis.domain.storage.repository.TenantFileMetadataRepository;
import com.company.ftthgis.domain.storage.repository.TenantFileTrashRepository;
import com.company.ftthgis.domain.storage.repository.TenantVaultRetentionPolicyRepository;
import com.company.ftthgis.domain.tenant.entity.Organization;
import com.company.ftthgis.domain.tenant.entity.Project;
import com.company.ftthgis.domain.tenant.repository.OrganizationRepository;
import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.dao.OptimisticLockingFailureException;
import org.springframework.http.*;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.util.StringUtils;
import org.springframework.web.client.HttpStatusCodeException;
import org.springframework.web.client.RestTemplate;
import org.springframework.web.server.ResponseStatusException;
import org.springframework.web.util.UriComponentsBuilder;

import java.net.URI;
import java.time.Duration;
import java.time.Instant;
import java.util.*;

@Service
@Slf4j
@RequiredArgsConstructor
@Transactional
public class TenantFileTrashService {

    public static final String STATUS_IN_TRASH = "IN_TRASH";
    public static final String STATUS_RESTORED = "RESTORED";
    public static final String STATUS_PURGED = "PURGED";

    private static final int MIN_LEGAL_DAYS = 30;
    private static final int MAX_LEGAL_DAYS = 365;
    private static final int MIN_TECH_DAYS = 14;
    private static final int MAX_TECH_DAYS = 180;
    private static final int MIN_MEDIA_DAYS = 7;
    private static final int MAX_MEDIA_DAYS = 90;

    private final TenantFileTrashRepository trashRepository;
    private final TenantVaultRetentionPolicyRepository policyRepository;
    private final TenantFileMetadataRepository metadataRepository;
    private final OrganizationRepository organizationRepository;
    private final RestTemplate restTemplate;
    private final ObjectMapper objectMapper;

    @Value("${app.gateway.storage-url:http://ftth-storage-gateway:5004}")
    private String storageGatewayUrl;

    @Value("${app.gateway.token:}")
    private String gatewayToken;

    public record TrashUsageSummary(int count, long totalBytes) {}

    record GatewayMoveTrashResult(
            String originalKey,
            String trashKey,
            String fileName,
            String originalFolder,
            long sizeBytes,
            String contentType,
            String sha256Checksum
    ) {}

    record GatewayRestoreTrashResult(
            String trashKey,
            String restoredKey,
            String restoredFolder,
            String fileName,
            String sha256Checksum,
            boolean sha256Verified,
            boolean renamed
    ) {}

    // -------------------------------------------------------------------------
    // Summary & Listing
    // -------------------------------------------------------------------------

    @org.springframework.beans.factory.annotation.Autowired(required = false)
    private com.company.ftthgis.domain.ai.service.AiKnowledgeEventPublisher aiKnowledgeEventPublisher;

    @Transactional(readOnly = true)
    public TrashUsageSummary getTrashUsageSummary(UUID orgId) {
        if (orgId == null) {
            return new TrashUsageSummary(0, 0L);
        }
        List<Object[]> rows = trashRepository.summarizeActiveTrash(orgId);
        if (rows == null || rows.isEmpty() || rows.get(0) == null) {
            return new TrashUsageSummary(0, 0L);
        }
        Object[] row = rows.get(0);
        int cnt = row[0] instanceof Number n ? n.intValue() : 0;
        long bytes = row[1] instanceof Number n ? n.longValue() : 0L;
        return new TrashUsageSummary(cnt, bytes);
    }

    @Transactional(readOnly = true)
    public TrashListResponse listTrash(String search) {
        Organization org = requireCurrentOrg();
        String slug = requireTenantSlug(org);
        String q = StringUtils.hasText(search) ? search.trim().toLowerCase(Locale.ROOT) : null;

        List<TenantFileTrash> rows = trashRepository.findByOrganizationIdAndStatusOrderByDeletedAtDesc(
                org.getId(), STATUS_IN_TRASH
        );

        Instant now = Instant.now();
        List<TrashItemDto> items = rows.stream()
                .map(row -> toDto(row, now))
                .filter(dto -> {
                    if (q == null) return true;
                    return containsIgnoreCase(dto.displayName(), q)
                            || containsIgnoreCase(dto.fileName(), q)
                            || containsIgnoreCase(dto.originalFolder(), q)
                            || containsIgnoreCase(dto.batchRootFolder(), q)
                            || containsIgnoreCase(dto.deletedBy(), q)
                            || containsIgnoreCase(dto.category(), q);
                })
                .toList();

        long totalBytes = items.stream().mapToLong(TrashItemDto::sizeBytes).sum();
        return new TrashListResponse(slug, items.size(), totalBytes, items);
    }

    // -------------------------------------------------------------------------
    // Quarantine (Move Active File -> .trash/) with Tiered Retention
    // -------------------------------------------------------------------------

    public TenantFileTrash quarantineObjectToTrash(
            Organization org,
            String slug,
            String cleanObjectKey,
            Optional<TenantFileMetadata> existingMetaOpt,
            UUID trashBatchId,
            String batchRootFolder,
            String itemType,
            String deleteReason
    ) {
        String trashIdToken = UUID.randomUUID().toString().replace("-", "");
        GatewayMoveTrashResult moved = moveObjectToTrashInGateway(slug, cleanObjectKey, trashIdToken);

        TenantFileMetadata meta = existingMetaOpt.orElse(null);
        String originalFolder = meta != null && StringUtils.hasText(meta.getFolder())
                ? meta.getFolder()
                : moved.originalFolder();
        String category = categorizeFolder(originalFolder);
        TenantVaultRetentionPolicy policy = getOrDefaultPolicy(org);
        int retentionDays = resolveRetentionDays(category, policy);

        Instant now = Instant.now();
        Instant purgeAfter = now.plus(Duration.ofDays(retentionDays));
        String actor = resolveCurrentActor();

        String displayName = meta != null && StringUtils.hasText(meta.getDisplayName())
                ? meta.getDisplayName()
                : moved.fileName();
        String checksum = StringUtils.hasText(moved.sha256Checksum())
                ? moved.sha256Checksum()
                : (meta != null ? meta.getSha256Checksum() : null);
        String contentType = meta != null && StringUtils.hasText(meta.getContentType())
                ? meta.getContentType()
                : moved.contentType();
        long sizeBytes = moved.sizeBytes() > 0
                ? moved.sizeBytes()
                : (meta != null && meta.getSizeBytes() != null ? meta.getSizeBytes() : 0L);

        TenantFileTrash trashRow = TenantFileTrash.builder()
                .organization(org)
                .trashBatchId(trashBatchId)
                .batchRootFolder(StringUtils.hasText(batchRootFolder) ? batchRootFolder : null)
                .itemType(StringUtils.hasText(itemType) ? itemType : "FILE")
                .originalObjectKey(cleanObjectKey)
                .trashObjectKey(moved.trashKey())
                .originalFolder(originalFolder)
                .displayName(displayName)
                .fileName(moved.fileName())
                .category(category)
                .contentType(StringUtils.hasText(contentType) ? contentType : "application/octet-stream")
                .sizeBytes(sizeBytes)
                .sha256Checksum(checksum)
                .tagsJson(meta != null ? meta.getTagsJson() : "[]")
                .description(meta != null ? meta.getDescription() : null)
                .project(meta != null ? meta.getProject() : null)
                .deletedBy(actor)
                .deletedAt(now)
                .deleteReason(StringUtils.hasText(deleteReason) ? deleteReason.trim() : null)
                .retentionDays(retentionDays)
                .purgeAfterAt(purgeAfter)
                .status(STATUS_IN_TRASH)
                .build();

        try {
            TenantFileTrash saved = trashRepository.saveAndFlush(trashRow);
            if (meta != null) {
                metadataRepository.delete(meta);
            }
            if (aiKnowledgeEventPublisher != null) {
                aiKnowledgeEventPublisher.publishFileDelete(org.getId(), cleanObjectKey);
            }
            return saved;
        } catch (RuntimeException ex) {
            // Compensation: best-effort restore object out of .trash/ if DB commit fails
            try {
                restoreObjectFromTrashInGateway(slug, moved.trashKey(), originalFolder, moved.fileName(), checksum);
            } catch (Exception compEx) {
                log.warn("Best-effort trash rollback compensation failed for {}: {}", moved.trashKey(), compEx.getMessage());
            }
            throw ex;
        }
    }

    // -------------------------------------------------------------------------
    // Verified Restore (Single Item & Folder Bundle) with SHA-256 Re-Verification
    // -------------------------------------------------------------------------

    @AuditRequired(
            action = "FILE_RESTORED",
            resourceType = "TENANT_FILE_TRASH",
            scope = "ORGANIZATION",
            category = "STORAGE_VAULT"
    )
    public RestoreTrashResponse restoreItem(UUID trashId) {
        Organization org = requireCurrentOrg();
        String slug = requireTenantSlug(org);

        TenantFileTrash trash = trashRepository.findByIdAndOrganizationIdAndStatus(trashId, org.getId(), STATUS_IN_TRASH)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Recycle Bin item not found or already processed."));

        RestoreTrashResponse restored = restoreSingleInternal(org, slug, trash, resolveCurrentActor());
        AuditContext.setResource(trash.getDisplayName() + " -> " + restored.restoredKey(), trash.getId().toString());
        return restored;
    }

    @AuditRequired(
            action = "FILE_FOLDER_RESTORED",
            resourceType = "TENANT_FILE_TRASH_BATCH",
            scope = "ORGANIZATION",
            category = "STORAGE_VAULT"
    )
    public RestoreBatchResponse restoreFolderBatch(UUID batchId) {
        Organization org = requireCurrentOrg();
        String slug = requireTenantSlug(org);
        String actor = resolveCurrentActor();

        List<TenantFileTrash> items = trashRepository
                .findByOrganizationIdAndTrashBatchIdAndStatusOrderByOriginalObjectKeyAsc(org.getId(), batchId, STATUS_IN_TRASH);
        if (items.isEmpty()) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Folder bundle in Recycle Bin not found or already restored.");
        }

        String rootFolder = items.get(0).getBatchRootFolder() != null
                ? items.get(0).getBatchRootFolder()
                : items.get(0).getOriginalFolder();

        List<RestoreTrashResponse> restoredList = new ArrayList<>(items.size());
        for (TenantFileTrash row : items) {
            restoredList.add(restoreSingleInternal(org, slug, row, actor));
        }

        AuditContext.setResource(rootFolder + " (" + restoredList.size() + " files)", batchId.toString());
        return new RestoreBatchResponse(batchId, rootFolder, restoredList.size(), restoredList);
    }

    private RestoreTrashResponse restoreSingleInternal(
            Organization org,
            String slug,
            TenantFileTrash trash,
            String actor
    ) {
        GatewayRestoreTrashResult restored = restoreObjectFromTrashInGateway(
                slug,
                trash.getTrashObjectKey(),
                trash.getOriginalFolder(),
                trash.getFileName(),
                trash.getSha256Checksum()
        );

        Instant now = Instant.now();
        trash.setStatus(STATUS_RESTORED);
        trash.setRestoredBy(actor);
        trash.setRestoredAt(now);
        trash.setRestoredObjectKey(restored.restoredKey());

        try {
            trashRepository.saveAndFlush(trash);
        } catch (OptimisticLockingFailureException e) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "Recycle Bin item was modified concurrently. Please refresh.");
        }

        TenantFileMetadata meta = metadataRepository.findByOrganizationIdAndObjectKey(org.getId(), restored.restoredKey())
                .orElseGet(() -> TenantFileMetadata.builder()
                        .organization(org)
                        .objectKey(restored.restoredKey())
                        .bucket(TenantFileManagerService.TENANT_ASSETS_BUCKET)
                        .build());
        meta.setFolder(restored.restoredFolder());
        meta.setDisplayName(restored.renamed() ? restored.fileName() : trash.getDisplayName());
        meta.setDescription(trash.getDescription());
        meta.setTagsJson(StringUtils.hasText(trash.getTagsJson()) ? trash.getTagsJson() : "[]");
        meta.setContentType(trash.getContentType());
        meta.setSizeBytes(trash.getSizeBytes());
        meta.setSha256Checksum(StringUtils.hasText(restored.sha256Checksum()) ? restored.sha256Checksum() : trash.getSha256Checksum());
        meta.setProject(trash.getProject());
        metadataRepository.save(meta);
        if (aiKnowledgeEventPublisher != null) {
            aiKnowledgeEventPublisher.publishFileUpsert(
                    org.getId(),
                    restored.restoredKey(),
                    trash.getProject() != null ? trash.getProject().getId() : null
            );
        }

        return new RestoreTrashResponse(
                trash.getId(),
                restored.restoredKey(),
                restored.restoredFolder(),
                restored.fileName(),
                restored.sha256Checksum(),
                restored.sha256Verified(),
                restored.renamed()
        );
    }

    // -------------------------------------------------------------------------
    // Permanent Purge & Empty Trash (Reclaims MinIO S3 Quota Immediately)
    // -------------------------------------------------------------------------

    @AuditRequired(
            action = "FILE_PURGED_PERMANENTLY",
            resourceType = "TENANT_FILE_TRASH",
            scope = "ORGANIZATION",
            category = "STORAGE_VAULT"
    )
    public PurgeTrashResponse purgeItem(UUID trashId) {
        Organization org = requireCurrentOrg();
        String slug = requireTenantSlug(org);

        TenantFileTrash trash = trashRepository.findByIdAndOrganizationIdAndStatus(trashId, org.getId(), STATUS_IN_TRASH)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Recycle Bin item not found."));

        PurgeTrashResponse res = purgeSingleInternal(slug, trash, resolveCurrentActor());
        AuditContext.setResource(trash.getDisplayName(), trash.getTrashObjectKey());
        return res;
    }

    @AuditRequired(
            action = "FILE_TRASH_EMPTIED",
            resourceType = "TENANT_FILE_TRASH",
            scope = "ORGANIZATION",
            category = "STORAGE_VAULT"
    )
    public EmptyTrashResponse emptyTrash() {
        Organization org = requireCurrentOrg();
        String slug = requireTenantSlug(org);
        String actor = resolveCurrentActor();

        List<TenantFileTrash> items = trashRepository.findByOrganizationIdAndStatusOrderByDeletedAtDesc(
                org.getId(), STATUS_IN_TRASH
        );

        long reclaimed = 0L;
        int purged = 0;
        for (TenantFileTrash row : items) {
            PurgeTrashResponse res = purgeSingleInternal(slug, row, actor);
            reclaimed += res.reclaimedBytes();
            purged++;
        }

        AuditContext.setResource(slug + " (" + purged + " files purged)", slug);
        return new EmptyTrashResponse(purged, reclaimed);
    }

    /**
     * Executed daily by TenantVaultTrashJanitorJob to automatically purge expired IN_TRASH records.
     */
    public int purgeExpiredTrashItems() {
        List<TenantFileTrash> expired = trashRepository.findExpiredInTrashWithOrg(Instant.now());
        int purged = 0;
        for (TenantFileTrash row : expired) {
            try {
                String slug = row.getOrganization() != null ? row.getOrganization().getSlug() : null;
                if (!StringUtils.hasText(slug)) {
                    continue;
                }
                purgeSingleInternal(slug, row, "system-trash-janitor");
                purged++;
            } catch (Exception e) {
                log.warn("Auto-purge skipped for trash item {}: {}", row.getId(), e.getMessage());
            }
        }
        return purged;
    }

    private PurgeTrashResponse purgeSingleInternal(String slug, TenantFileTrash trash, String actor) {
        trash.setStatus(STATUS_PURGED);
        trash.setPurgedBy(actor);
        trash.setPurgedAt(Instant.now());
        try {
            trashRepository.saveAndFlush(trash);
        } catch (OptimisticLockingFailureException e) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "Recycle Bin item was modified concurrently. Please refresh.");
        }

        purgeTrashObjectInGateway(slug, trash.getTrashObjectKey());
        long bytes = trash.getSizeBytes() != null ? trash.getSizeBytes() : 0L;
        return new PurgeTrashResponse(trash.getId(), trash.getTrashObjectKey(), bytes);
    }

    // -------------------------------------------------------------------------
    // Tiered Retention Policy (GET / PUT)
    // -------------------------------------------------------------------------

    @Transactional(readOnly = true)
    public VaultRetentionPolicyDto getRetentionPolicy() {
        Organization org = requireCurrentOrg();
        TenantVaultRetentionPolicy policy = getOrDefaultPolicy(org);
        return new VaultRetentionPolicyDto(
                policy.getLegalComplianceDays(),
                policy.getTechnicalBillingDays(),
                policy.getMediaExportsDays(),
                policy.getUpdatedBy(),
                policy.getUpdatedAt()
        );
    }

    @AuditRequired(
            action = "VAULT_RETENTION_POLICY_UPDATED",
            resourceType = "TENANT_VAULT_RETENTION_POLICY",
            scope = "ORGANIZATION",
            category = "STORAGE_VAULT"
    )
    public VaultRetentionPolicyDto updateRetentionPolicy(UpdateVaultRetentionPolicyRequest req) {
        Organization org = requireCurrentOrg();
        if (req == null) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Retention policy payload is required.");
        }
        if (req.legalComplianceDays() < MIN_LEGAL_DAYS || req.legalComplianceDays() > MAX_LEGAL_DAYS) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Legal & Compliance retention must be between 30 and 365 days.");
        }
        if (req.technicalBillingDays() < MIN_TECH_DAYS || req.technicalBillingDays() > MAX_TECH_DAYS) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Technical & Billing retention must be between 14 and 180 days.");
        }
        if (req.mediaExportsDays() < MIN_MEDIA_DAYS || req.mediaExportsDays() > MAX_MEDIA_DAYS) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Media & Exports retention must be between 7 and 90 days.");
        }

        TenantVaultRetentionPolicy policy = policyRepository.findByOrganizationId(org.getId())
                .orElseGet(() -> TenantVaultRetentionPolicy.builder().organization(org).build());
        policy.setLegalComplianceDays(req.legalComplianceDays());
        policy.setTechnicalBillingDays(req.technicalBillingDays());
        policy.setMediaExportsDays(req.mediaExportsDays());
        policy.setUpdatedBy(resolveCurrentActor());

        TenantVaultRetentionPolicy saved = policyRepository.saveAndFlush(policy);
        AuditContext.setResource(
                String.format("Legal:%dd / Tech:%dd / Media:%dd", saved.getLegalComplianceDays(), saved.getTechnicalBillingDays(), saved.getMediaExportsDays()),
                org.getSlug()
        );

        return new VaultRetentionPolicyDto(
                saved.getLegalComplianceDays(),
                saved.getTechnicalBillingDays(),
                saved.getMediaExportsDays(),
                saved.getUpdatedBy(),
                saved.getUpdatedAt()
        );
    }

    static int resolveRetentionDays(String category, TenantVaultRetentionPolicy policy) {
        String c = category == null ? "" : category.trim().toUpperCase(Locale.ROOT);
        if ("LEGAL".equals(c) || "COMPLIANCE".equals(c)) {
            return policy.getLegalComplianceDays();
        }
        if ("TECHNICAL".equals(c) || "BILLING".equals(c)) {
            return policy.getTechnicalBillingDays();
        }
        return policy.getMediaExportsDays();
    }

    private TenantVaultRetentionPolicy getOrDefaultPolicy(Organization org) {
        return policyRepository.findByOrganizationId(org.getId())
                .orElseGet(() -> TenantVaultRetentionPolicy.builder()
                        .organization(org)
                        .legalComplianceDays(TenantVaultRetentionPolicy.DEFAULT_LEGAL_COMPLIANCE_DAYS)
                        .technicalBillingDays(TenantVaultRetentionPolicy.DEFAULT_TECHNICAL_BILLING_DAYS)
                        .mediaExportsDays(TenantVaultRetentionPolicy.DEFAULT_MEDIA_EXPORTS_DAYS)
                        .build());
    }

    // -------------------------------------------------------------------------
    // Gateway HTTP Bridges (Package-private hooks for unit testing)
    // -------------------------------------------------------------------------

    GatewayMoveTrashResult moveObjectToTrashInGateway(String slug, String sourceKey, String trashId) {
        String url = storageGatewayUrl + "/api/v1/trash/move";
        HttpHeaders headers = buildGatewayHeaders(slug);
        headers.setContentType(MediaType.APPLICATION_JSON);
        Map<String, Object> body = Map.of("slug", slug, "source_key", sourceKey, "trash_id", trashId);
        try {
            ResponseEntity<Map> resp = restTemplate.exchange(url, HttpMethod.POST, new HttpEntity<>(body, headers), Map.class);
            Map<?, ?> res = resp.getBody();
            if (res == null || res.get("trash_key") == null) {
                throw new ResponseStatusException(HttpStatus.BAD_GATEWAY, "Storage gateway did not return quarantine key.");
            }
            return new GatewayMoveTrashResult(
                    asString(res.get("original_key"), sourceKey),
                    asString(res.get("trash_key"), ""),
                    asString(res.get("file_name"), ""),
                    asString(res.get("original_folder"), ""),
                    asLong(res.get("size_bytes")),
                    asString(res.get("content_type"), "application/octet-stream"),
                    asString(res.get("sha256_checksum"), "")
            );
        } catch (HttpStatusCodeException ex) {
            throw translateGatewayError(ex, "Failed to move file to Recycle Bin");
        }
    }

    GatewayRestoreTrashResult restoreObjectFromTrashInGateway(
            String slug,
            String trashKey,
            String targetFolder,
            String preferredFileName,
            String expectedSha256
    ) {
        String url = storageGatewayUrl + "/api/v1/trash/restore";
        HttpHeaders headers = buildGatewayHeaders(slug);
        headers.setContentType(MediaType.APPLICATION_JSON);
        Map<String, Object> body = new LinkedHashMap<>();
        body.put("slug", slug);
        body.put("trash_key", trashKey);
        body.put("target_folder", targetFolder);
        if (StringUtils.hasText(preferredFileName)) {
            body.put("preferred_file_name", preferredFileName);
        }
        if (StringUtils.hasText(expectedSha256)) {
            body.put("expected_sha256", expectedSha256);
        }
        try {
            ResponseEntity<Map> resp = restTemplate.exchange(url, HttpMethod.POST, new HttpEntity<>(body, headers), Map.class);
            Map<?, ?> res = resp.getBody();
            if (res == null || res.get("restored_key") == null) {
                throw new ResponseStatusException(HttpStatus.BAD_GATEWAY, "Storage gateway did not return restored key.");
            }
            return new GatewayRestoreTrashResult(
                    asString(res.get("trash_key"), trashKey),
                    asString(res.get("restored_key"), ""),
                    asString(res.get("restored_folder"), targetFolder),
                    asString(res.get("file_name"), preferredFileName),
                    asString(res.get("sha256_checksum"), expectedSha256),
                    Boolean.TRUE.equals(res.get("sha256_verified")),
                    Boolean.TRUE.equals(res.get("renamed"))
            );
        } catch (HttpStatusCodeException ex) {
            throw translateGatewayError(ex, "Failed to restore file from Recycle Bin");
        }
    }

    void purgeTrashObjectInGateway(String slug, String trashKey) {
        URI uri = UriComponentsBuilder.fromHttpUrl(storageGatewayUrl + "/api/v1/trash/purge")
                .queryParam("slug", slug)
                .queryParam("key", trashKey)
                .build()
                .encode()
                .toUri();
        try {
            restTemplate.exchange(uri, HttpMethod.DELETE, new HttpEntity<>(buildGatewayHeaders(slug)), Map.class);
        } catch (HttpStatusCodeException ex) {
            throw translateGatewayError(ex, "Failed to purge file permanently");
        }
    }

    // -------------------------------------------------------------------------
    // Helpers
    // -------------------------------------------------------------------------

    private TrashItemDto toDto(TenantFileTrash row, Instant now) {
        UUID projectId = JpaProxyUtils.safeGet(() -> row.getProject() != null ? row.getProject().getId() : null);
        String projectName = projectId != null ? JpaProxyUtils.safeGet(() -> row.getProject().getName()) : null;
        long secondsLeft = row.getPurgeAfterAt() != null
                ? Math.max(0L, Duration.between(now, row.getPurgeAfterAt()).getSeconds())
                : 0L;
        long daysRemaining = secondsLeft == 0L ? 0L : (long) Math.ceil(secondsLeft / 86400.0);

        return new TrashItemDto(
                row.getId(),
                row.getTrashBatchId(),
                row.getBatchRootFolder(),
                row.getItemType(),
                row.getOriginalObjectKey(),
                row.getTrashObjectKey(),
                row.getOriginalFolder(),
                row.getDisplayName(),
                row.getFileName(),
                row.getCategory(),
                row.getContentType(),
                row.getSizeBytes() != null ? row.getSizeBytes() : 0L,
                row.getSha256Checksum(),
                readTagsSafe(row.getTagsJson()),
                row.getDescription(),
                projectId,
                projectName,
                row.getDeletedBy(),
                row.getDeletedAt(),
                row.getDeleteReason(),
                row.getRetentionDays() != null ? row.getRetentionDays() : 30,
                row.getPurgeAfterAt(),
                daysRemaining
        );
    }

    private HttpHeaders buildGatewayHeaders(String slug) {
        HttpHeaders headers = new HttpHeaders();
        headers.set("X-Tenant-ID", slug);
        headers.set("X-Actor-ID", resolveCurrentActor());
        if (StringUtils.hasText(gatewayToken)) {
            headers.set("X-Gateway-Token", gatewayToken);
        }
        return headers;
    }

    private ResponseStatusException translateGatewayError(HttpStatusCodeException ex, String fallback) {
        HttpStatus status = HttpStatus.resolve(ex.getStatusCode().value());
        if (status == null) status = HttpStatus.BAD_GATEWAY;
        String msg = fallback;
        try {
            Map<?, ?> parsed = objectMapper.readValue(ex.getResponseBodyAsString(), Map.class);
            if (parsed.get("error") != null) {
                msg = parsed.get("error").toString();
            }
        } catch (Exception ignored) {
            // keep fallback
        }
        return new ResponseStatusException(status, msg);
    }

    private Organization requireCurrentOrg() {
        UUID orgId = OrganizationContext.getOrganizationId();
        if (orgId == null) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Active tenant organization context is required.");
        }
        return organizationRepository.findById(orgId)
                .filter(o -> o.getDeletedAt() == null)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.FORBIDDEN, "Organization not found."));
    }

    private static String requireTenantSlug(Organization org) {
        if (org == null || !StringUtils.hasText(org.getSlug())) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Invalid tenant organization slug.");
        }
        return org.getSlug().trim().toLowerCase(Locale.ROOT);
    }

    private static String resolveCurrentActor() {
        Authentication auth = SecurityContextHolder.getContext().getAuthentication();
        if (auth == null) return "system";
        if (auth.getPrincipal() instanceof Jwt jwt) {
            String email = jwt.getClaimAsString("email");
            if (StringUtils.hasText(email)) return email;
            String preferred = jwt.getClaimAsString("preferred_username");
            if (StringUtils.hasText(preferred)) return preferred;
            return jwt.getSubject();
        }
        return StringUtils.hasText(auth.getName()) ? auth.getName() : "system";
    }

    private List<String> readTagsSafe(String raw) {
        if (!StringUtils.hasText(raw)) return List.of();
        try {
            return objectMapper.readValue(raw, new TypeReference<>() {});
        } catch (Exception e) {
            return List.of();
        }
    }

    private static String categorizeFolder(String folder) {
        if (!StringUtils.hasText(folder)) return "OTHER";
        String f = folder.toLowerCase(Locale.ROOT);
        if (f.startsWith("documents/legal")) return "LEGAL";
        if (f.startsWith("documents/compliance")) return "COMPLIANCE";
        if (f.startsWith("documents/technical")) return "TECHNICAL";
        if (f.startsWith("documents/billing")) return "BILLING";
        if (f.startsWith("cad-annotations")) return "SURVEY_PHOTOS";
        if (f.startsWith("network/assets")) return "NETWORK_ASSETS";
        if (f.startsWith("tasks/attachments")) return "TASKS";
        if (f.startsWith("exports")) return "EXPORTS";
        if (f.startsWith("branding") || f.startsWith("users/avatars")) return "BRANDING";
        return "OTHER";
    }

    private static boolean containsIgnoreCase(String value, String needle) {
        return value != null && value.toLowerCase(Locale.ROOT).contains(needle);
    }

    private static String asString(Object val, String fallback) {
        return val != null ? val.toString() : fallback;
    }

    private static long asLong(Object val) {
        if (val instanceof Number n) return n.longValue();
        if (val != null) {
            try {
                return Long.parseLong(val.toString());
            } catch (NumberFormatException ignored) {
                return 0L;
            }
        }
        return 0L;
    }
}
