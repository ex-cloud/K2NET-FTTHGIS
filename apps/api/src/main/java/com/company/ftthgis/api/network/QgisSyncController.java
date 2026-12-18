package com.company.ftthgis.api.network;

import com.company.ftthgis.domain.cad.service.QgisSyncService;
import lombok.RequiredArgsConstructor;
import org.springframework.http.ContentDisposition;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.*;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.Map;
import java.util.UUID;

/**
 * QGIS Desktop Sync endpoints: entitlement status, workspace pull bundle, QML styles, & PyQGIS plugin ZIP.
 */
@RestController
@RequestMapping("/api/v1/network/qgis")
@RequiredArgsConstructor
public class QgisSyncController {

    private final QgisSyncService qgisSyncService;

    @GetMapping("/status")
    @PreAuthorize("@tenantSecurity.hasEffectivePermission('network.view')")
    public ResponseEntity<Map<String, Object>> status(@RequestParam UUID projectId) {
        return ResponseEntity.ok(qgisSyncService.getSyncStatus(projectId));
    }

    @GetMapping("/projects")
    @PreAuthorize("@tenantSecurity.hasEffectivePermission('network.view')")
    public ResponseEntity<List<Map<String, Object>>> listProjects() {
        return ResponseEntity.ok(qgisSyncService.listProjects());
    }

    @GetMapping("/projects/{projectId}/workspaces/{workspaceId}/pull")
    @PreAuthorize("@tenantSecurity.hasEffectivePermission('network.view')")
    public ResponseEntity<Map<String, Object>> pullWorkspace(
            @PathVariable UUID projectId, @PathVariable UUID workspaceId) {
        return ResponseEntity.ok(qgisSyncService.pullWorkspaceBundle(projectId, workspaceId));
    }

    @GetMapping("/styles/{collectionId}")
    @PreAuthorize("@tenantSecurity.hasEffectivePermission('network.view')")
    public ResponseEntity<byte[]> styleQml(@PathVariable String collectionId) {
        String qml = qgisSyncService.getLayerQml(collectionId);
        String name = collectionId.endsWith(".qml") ? collectionId : collectionId + ".qml";
        HttpHeaders headers = new HttpHeaders();
        headers.setContentType(MediaType.APPLICATION_XML);
        headers.setContentDisposition(ContentDisposition.attachment().filename(name, StandardCharsets.UTF_8).build());
        headers.set("X-Content-Type-Options", "nosniff");
        return ResponseEntity.ok().headers(headers).body(qml.getBytes(StandardCharsets.UTF_8));
    }

    @GetMapping("/styles.zip")
    @PreAuthorize("@tenantSecurity.hasEffectivePermission('network.view')")
    public ResponseEntity<byte[]> stylesZip() throws IOException {
        return zipResponse("k2net_qgis_styles.zip", qgisSyncService.buildStylesZip());
    }

    @GetMapping("/plugin-bundle.zip")
    @PreAuthorize("@tenantSecurity.hasEffectivePermission('network.view')")
    public ResponseEntity<byte[]> pluginBundleZip() throws IOException {
        return zipResponse("k2net_sync.zip", qgisSyncService.buildPluginZip());
    }

    private ResponseEntity<byte[]> zipResponse(String filename, byte[] bytes) {
        HttpHeaders headers = new HttpHeaders();
        headers.setContentType(MediaType.parseMediaType("application/zip"));
        headers.setContentDisposition(ContentDisposition.attachment().filename(filename, StandardCharsets.UTF_8).build());
        headers.set("X-Content-Type-Options", "nosniff");
        return ResponseEntity.ok().headers(headers).body(bytes);
    }
}
