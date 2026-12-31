package com.company.ftthgis.api.field;

import com.company.ftthgis.domain.field.dto.FieldOpsDtos.*;
import com.company.ftthgis.domain.field.service.FieldOpsService;
import com.company.ftthgis.domain.storage.dto.TenantFileManagerDtos.FileBinaryPayload;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.http.CacheControl;
import org.springframework.http.ContentDisposition;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.*;

import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.UUID;

@RestController
@RequestMapping("/api/v1/field")
@RequiredArgsConstructor
public class FieldOpsController {

    private final FieldOpsService fieldOpsService;

    @GetMapping("/offline-pack")
    @PreAuthorize("@tenantSecurity.hasEffectivePermission('field.ops.use')")
    public ResponseEntity<FieldOfflinePackDto> getOfflinePack(
            @RequestParam(required = false) UUID projectId) {
        return ResponseEntity.ok(fieldOpsService.getOfflinePack(projectId));
    }

    @PostMapping("/sync/batch")
    @PreAuthorize("@tenantSecurity.hasEffectivePermission('field.ops.use')")
    public ResponseEntity<FieldSyncBatchResponse> syncBatch(
            @AuthenticationPrincipal Jwt jwt,
            @Valid @RequestBody FieldSyncBatchRequest request) {
        UUID actorId = resolveActorUuid(jwt);
        String actorLabel = resolveActorLabel(jwt);
        return ResponseEntity.ok(fieldOpsService.syncBatch(request, actorId, actorLabel));
    }

    @GetMapping("/work-logs")
    @PreAuthorize("@tenantSecurity.hasEffectivePermission('field.ops.use') or @tenantSecurity.hasEffectivePermission('ticket.view')")
    public ResponseEntity<List<FieldWorkLogDto>> listWorkLogs(
            @RequestParam(required = false) UUID projectId,
            @RequestParam(required = false) UUID taskId,
            @RequestParam(defaultValue = "50") int limit) {
        return ResponseEntity.ok(fieldOpsService.listWorkLogs(projectId, taskId, limit));
    }

    @GetMapping("/ont/lookup")
    @PreAuthorize("@tenantSecurity.hasEffectivePermission('field.ops.use') or @tenantSecurity.hasEffectivePermission('warehouse.view')")
    public ResponseEntity<FieldOntLookupDto> lookupOnt(@RequestParam String serial) {
        return ResponseEntity.ok(fieldOpsService.lookupOntBySerial(serial));
    }

    @GetMapping("/tasks/{taskId}/summary")
    @PreAuthorize("@tenantSecurity.hasEffectivePermission('field.ops.use') or @tenantSecurity.hasEffectivePermission('ticket.view')")
    public ResponseEntity<FieldTaskSummaryDto> getTaskSummary(@PathVariable UUID taskId) {
        return ResponseEntity.ok(fieldOpsService.getTaskSummary(taskId));
    }

    @GetMapping("/signoffs/{signoffId}/baa-pdf")
    @PreAuthorize("@tenantSecurity.hasEffectivePermission('field.ops.use') or @tenantSecurity.hasEffectivePermission('ticket.view')")
    public ResponseEntity<byte[]> downloadSignoffBaaPdf(@PathVariable UUID signoffId) {
        FileBinaryPayload payload = fieldOpsService.downloadSignoffBaaPdf(signoffId);
        HttpHeaders headers = new HttpHeaders();
        headers.setContentType(MediaType.APPLICATION_PDF);
        headers.setContentDisposition(ContentDisposition.attachment().filename(payload.fileName()).build());
        headers.set("X-Content-Type-Options", "nosniff");
        return ResponseEntity.ok()
                .cacheControl(CacheControl.noStore())
                .headers(headers)
                .body(payload.bytes());
    }

    @PostMapping("/signoffs/{signoffId}/regenerate-baa")
    @PreAuthorize("@tenantSecurity.hasEffectivePermission('field.ops.use') or @tenantSecurity.hasEffectivePermission('ticket.update')")
    public ResponseEntity<FieldCustomerSignoffDto> regenerateSignoffBaaPdf(
            @AuthenticationPrincipal Jwt jwt,
            @PathVariable UUID signoffId) {
        return ResponseEntity.ok(fieldOpsService.regenerateSignoffBaaPdf(signoffId, resolveActorLabel(jwt)));
    }

    private UUID resolveActorUuid(Jwt jwt) {
        if (jwt != null && jwt.getSubject() != null && !jwt.getSubject().isBlank()) {
            try {
                return UUID.fromString(jwt.getSubject());
            } catch (IllegalArgumentException ignored) {
                return UUID.nameUUIDFromBytes(jwt.getSubject().getBytes(StandardCharsets.UTF_8));
            }
        }
        return UUID.nameUUIDFromBytes("field-technician".getBytes(StandardCharsets.UTF_8));
    }

    private String resolveActorLabel(Jwt jwt) {
        if (jwt == null) return "field-technician";
        String email = jwt.getClaimAsString("email");
        if (email != null && !email.isBlank()) return email;
        String username = jwt.getClaimAsString("preferred_username");
        if (username != null && !username.isBlank()) return username;
        return jwt.getSubject() != null ? jwt.getSubject() : "field-technician";
    }
}
