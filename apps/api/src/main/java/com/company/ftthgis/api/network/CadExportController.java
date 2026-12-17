package com.company.ftthgis.api.network;

import com.company.ftthgis.domain.cad.service.CadExportService;
import com.company.ftthgis.domain.cad.service.CadExportService.ExportPayload;
import lombok.RequiredArgsConstructor;
import org.springframework.http.ContentDisposition;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.nio.charset.StandardCharsets;
import java.util.UUID;

@RestController
@RequestMapping("/api/v1/network/cad/export")
@RequiredArgsConstructor
public class CadExportController {

    private final CadExportService cadExportService;

    @GetMapping
    @PreAuthorize("@tenantSecurity.hasEffectivePermission('network.view')")
    public ResponseEntity<byte[]> export(
            @RequestParam UUID projectId,
            @RequestParam(required = false) UUID workspaceId,
            @RequestParam(defaultValue = "geojson") String format,
            @RequestParam(defaultValue = "true") boolean includeLive,
            @RequestParam(defaultValue = "true") boolean includeDraft) {
        ExportPayload payload = cadExportService.exportProject(projectId, workspaceId, format, includeLive, includeDraft);
        HttpHeaders headers = new HttpHeaders();
        headers.setContentType(MediaType.parseMediaType(payload.contentType()));
        headers.setContentDisposition(ContentDisposition.attachment().filename(payload.filename(), StandardCharsets.UTF_8).build());
        headers.set("X-Content-Type-Options", "nosniff");
        return ResponseEntity.ok().headers(headers).body(payload.bytes());
    }
}
