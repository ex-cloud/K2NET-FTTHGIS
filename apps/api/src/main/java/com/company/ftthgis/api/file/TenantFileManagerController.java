package com.company.ftthgis.api.file;

import com.company.ftthgis.api.exception.QuotaExceededException;
import com.company.ftthgis.domain.storage.dto.TenantFileManagerDtos.*;
import com.company.ftthgis.domain.storage.service.TenantFileManagerService;
import com.company.ftthgis.domain.storage.service.TenantFileTrashService;
import lombok.RequiredArgsConstructor;
import org.springframework.http.*;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.util.StringUtils;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.multipart.MultipartFile;

import java.nio.charset.StandardCharsets;
import java.util.Arrays;
import java.util.List;
import java.util.Map;
import java.util.UUID;

@RestController
@RequestMapping("/api/v1/files")
@RequiredArgsConstructor
public class TenantFileManagerController {

    private final TenantFileManagerService fileManagerService;
    private final TenantFileTrashService trashService;

    @GetMapping("/summary")
    @PreAuthorize("@tenantSecurity.hasEffectivePermission('storage.files.view')")
    public ResponseEntity<StorageVaultSummaryResponse> getSummary() {
        return ResponseEntity.ok(fileManagerService.getSummary());
    }

    @GetMapping("/objects")
    @PreAuthorize("@tenantSecurity.hasEffectivePermission('storage.files.view')")
    public ResponseEntity<VaultObjectListResponse> listObjects(
            @RequestParam(required = false) String folder,
            @RequestParam(required = false) String category,
            @RequestParam(required = false) UUID projectId,
            @RequestParam(required = false) String search,
            @RequestParam(defaultValue = "false") boolean orphanOnly
    ) {
        return ResponseEntity.ok(fileManagerService.listObjects(folder, category, projectId, search, orphanOnly));
    }

    @PostMapping(value = "/objects/upload", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    @PreAuthorize("@tenantSecurity.hasEffectivePermission('storage.files.upload')")
    public ResponseEntity<?> uploadObject(
            @RequestParam("file") MultipartFile file,
            @RequestParam(value = "folder", defaultValue = "documents/technical") String folder,
            @RequestParam(value = "projectId", required = false) UUID projectId,
            @RequestParam(value = "displayName", required = false) String displayName,
            @RequestParam(value = "description", required = false) String description,
            @RequestParam(value = "tags", required = false) String tagsCsv
    ) {
        List<String> tags = StringUtils.hasText(tagsCsv)
                ? Arrays.stream(tagsCsv.split(",")).map(String::trim).filter(StringUtils::hasText).toList()
                : List.of();
        try {
            VaultFileItemResponse created = fileManagerService.uploadObject(file, folder, projectId, displayName, description, tags);
            return ResponseEntity.status(HttpStatus.CREATED).body(created);
        } catch (QuotaExceededException qe) {
            return ResponseEntity.status(HttpStatus.CONFLICT).body(Map.of(
                    "errorCode", qe.getErrorCode(),
                    "message", qe.getMessage(),
                    "current", qe.getCurrent(),
                    "max", qe.getMax()
            ));
        }
    }

    @PutMapping("/objects/metadata")
    @PreAuthorize("@tenantSecurity.hasEffectivePermission('storage.files.upload')")
    public ResponseEntity<VaultFileItemResponse> updateMetadata(@RequestBody UpdateFileMetadataRequest request) {
        return ResponseEntity.ok(fileManagerService.updateMetadata(request));
    }

    @GetMapping("/download")
    @PreAuthorize("@tenantSecurity.hasEffectivePermission('storage.files.view')")
    public ResponseEntity<byte[]> downloadObject(@RequestParam("key") String key) {
        FileBinaryPayload payload = fileManagerService.fetchObjectBinary(key);
        MediaType mediaType = parseMediaTypeSafe(payload.contentType());
        ContentDisposition disposition = ContentDisposition.attachment()
                .filename(payload.fileName(), StandardCharsets.UTF_8)
                .build();

        return ResponseEntity.ok()
                .contentType(mediaType)
                .header(HttpHeaders.CONTENT_DISPOSITION, disposition.toString())
                .header("X-Content-Type-Options", "nosniff")
                .header(HttpHeaders.CACHE_CONTROL, "private, no-store")
                .body(payload.bytes());
    }

    @GetMapping("/preview")
    @PreAuthorize("@tenantSecurity.hasEffectivePermission('storage.files.view')")
    public ResponseEntity<byte[]> previewObject(@RequestParam("key") String key) {
        FileBinaryPayload payload = fileManagerService.fetchObjectBinary(key);
        MediaType mediaType = parseMediaTypeSafe(payload.contentType());
        boolean inlineSafe = mediaType.getType().equalsIgnoreCase("image")
                || mediaType.equalsTypeAndSubtype(MediaType.APPLICATION_PDF)
                || mediaType.getType().equalsIgnoreCase("text")
                || mediaType.equalsTypeAndSubtype(MediaType.APPLICATION_JSON);

        ContentDisposition disposition = (inlineSafe ? ContentDisposition.inline() : ContentDisposition.attachment())
                .filename(payload.fileName(), StandardCharsets.UTF_8)
                .build();

        ResponseEntity.BodyBuilder builder = ResponseEntity.ok()
                .contentType(inlineSafe ? mediaType : MediaType.APPLICATION_OCTET_STREAM)
                .header(HttpHeaders.CONTENT_DISPOSITION, disposition.toString())
                .header("X-Content-Type-Options", "nosniff")
                .header(HttpHeaders.CACHE_CONTROL, "private, no-store");

        if (!mediaType.equalsTypeAndSubtype(MediaType.APPLICATION_PDF)) {
            builder.header("Content-Security-Policy", "sandbox; default-src 'none'; img-src 'self' blob: data:;");
        }
        return builder.body(payload.bytes());
    }

    @DeleteMapping("/objects")
    @PreAuthorize("@tenantSecurity.hasEffectivePermission('storage.files.delete')")
    public ResponseEntity<Map<String, Object>> deleteObject(
            @RequestParam("key") String key,
            @RequestParam(value = "force", defaultValue = "false") boolean force
    ) {
        fileManagerService.deleteObject(key, force);
        return ResponseEntity.ok(Map.of("status", "deleted", "key", key));
    }

    @PostMapping("/objects/bulk-delete")
    @PreAuthorize("@tenantSecurity.hasEffectivePermission('storage.files.delete')")
    public ResponseEntity<BulkDeleteFilesResponse> bulkDeleteObjects(@RequestBody BulkDeleteFilesRequest request) {
        return ResponseEntity.ok(fileManagerService.bulkDeleteObjects(request));
    }

    @GetMapping("/folders")
    @PreAuthorize("@tenantSecurity.hasEffectivePermission('storage.files.view')")
    public ResponseEntity<VaultFolderListResponse> listFolders() {
        return ResponseEntity.ok(fileManagerService.listFolders());
    }

    @PostMapping("/folders")
    @PreAuthorize("@tenantSecurity.hasEffectivePermission('storage.files.upload')")
    public ResponseEntity<CreateFolderResponse> createFolder(@RequestBody CreateFolderRequest request) {
        return ResponseEntity.status(HttpStatus.CREATED).body(fileManagerService.createFolder(request));
    }

    @PatchMapping("/folders/rename")
    @PreAuthorize("@tenantSecurity.hasEffectivePermission('storage.files.upload')")
    public ResponseEntity<RenameFolderResponse> renameFolder(@RequestBody RenameFolderRequest request) {
        return ResponseEntity.ok(fileManagerService.renameFolder(request));
    }

    @DeleteMapping("/folders")
    @PreAuthorize("@tenantSecurity.hasEffectivePermission('storage.files.delete')")
    public ResponseEntity<DeleteFolderResponse> deleteFolder(@RequestParam("folder") String folder) {
        return ResponseEntity.ok(fileManagerService.deleteFolder(folder));
    }

    @PostMapping("/objects/move")
    @PreAuthorize("@tenantSecurity.hasEffectivePermission('storage.files.upload')")
    public ResponseEntity<MoveFilesResponse> moveObjects(@RequestBody MoveFilesRequest request) {
        return ResponseEntity.ok(fileManagerService.moveObjects(request));
    }

    // -------------------------------------------------------------------------
    // Tenant Vault Recycle Bin & Tiered Retention Policy (V116 / ADR-0041)
    // -------------------------------------------------------------------------

    @GetMapping("/trash")
    @PreAuthorize("@tenantSecurity.hasEffectivePermission('storage.files.view')")
    public ResponseEntity<TrashListResponse> listTrash(@RequestParam(required = false) String search) {
        return ResponseEntity.ok(trashService.listTrash(search));
    }

    @PostMapping("/trash/{id}/restore")
    @PreAuthorize("@tenantSecurity.hasEffectivePermission('storage.files.delete')")
    public ResponseEntity<RestoreTrashResponse> restoreTrashItem(@PathVariable("id") UUID id) {
        return ResponseEntity.ok(trashService.restoreItem(id));
    }

    @PostMapping("/trash/batches/{batchId}/restore")
    @PreAuthorize("@tenantSecurity.hasEffectivePermission('storage.files.delete')")
    public ResponseEntity<RestoreBatchResponse> restoreTrashBatch(@PathVariable("batchId") UUID batchId) {
        return ResponseEntity.ok(trashService.restoreFolderBatch(batchId));
    }

    @DeleteMapping("/trash/{id}")
    @PreAuthorize("@tenantSecurity.hasEffectivePermission('storage.files.delete')")
    public ResponseEntity<PurgeTrashResponse> purgeTrashItem(@PathVariable("id") UUID id) {
        return ResponseEntity.ok(trashService.purgeItem(id));
    }

    @DeleteMapping("/trash/empty")
    @PreAuthorize("@tenantSecurity.hasEffectivePermission('storage.files.delete')")
    public ResponseEntity<EmptyTrashResponse> emptyTrash() {
        return ResponseEntity.ok(trashService.emptyTrash());
    }

    @GetMapping("/retention-policy")
    @PreAuthorize("@tenantSecurity.hasEffectivePermission('storage.files.view')")
    public ResponseEntity<VaultRetentionPolicyDto> getRetentionPolicy() {
        return ResponseEntity.ok(trashService.getRetentionPolicy());
    }

    @PutMapping("/retention-policy")
    @PreAuthorize("@tenantSecurity.hasEffectivePermission('storage.files.delete') or @tenantSecurity.hasEffectivePermission('organizations.update')")
    public ResponseEntity<VaultRetentionPolicyDto> updateRetentionPolicy(
            @RequestBody UpdateVaultRetentionPolicyRequest request
    ) {
        return ResponseEntity.ok(trashService.updateRetentionPolicy(request));
    }

    private static MediaType parseMediaTypeSafe(String raw) {
        if (!StringUtils.hasText(raw)) {
            return MediaType.APPLICATION_OCTET_STREAM;
        }
        try {
            return MediaType.parseMediaType(raw);
        } catch (Exception e) {
            return MediaType.APPLICATION_OCTET_STREAM;
        }
    }
}
