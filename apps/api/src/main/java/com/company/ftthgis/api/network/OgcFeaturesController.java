package com.company.ftthgis.api.network;

import com.company.ftthgis.domain.cad.service.QgisSyncService;
import jakarta.servlet.http.HttpServletRequest;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.*;

import java.util.Map;
import java.util.UUID;

/**
 * OGC API - Features Core (WFS 3.0) read-only live stream per project.
 * Authenticated via {@code X-API-Key} / PAT ({@code k2net_pat_} / {@code k2_live_}) or Bearer JWT.
 */
@RestController
@RequestMapping("/api/v1/ogc/projects/{projectId}")
@RequiredArgsConstructor
public class OgcFeaturesController {

    private final QgisSyncService qgisSyncService;

    @GetMapping({"", "/"})
    @PreAuthorize("@tenantSecurity.hasEffectivePermission('network.view')")
    public ResponseEntity<Map<String, Object>> landingPage(
            @PathVariable UUID projectId, HttpServletRequest request) {
        return ResponseEntity.ok()
                .contentType(MediaType.APPLICATION_JSON)
                .body(qgisSyncService.getLandingPage(projectId, resolveBaseUrl(request, projectId)));
    }

    @GetMapping("/api")
    @PreAuthorize("@tenantSecurity.hasEffectivePermission('network.view')")
    public ResponseEntity<Map<String, Object>> openApiSpec(
            @PathVariable UUID projectId, HttpServletRequest request) {
        return ResponseEntity.ok()
                .header(HttpHeaders.CONTENT_TYPE, "application/vnd.oai.openapi+json;version=3.0")
                .body(qgisSyncService.getOpenApiSpec(projectId, resolveBaseUrl(request, projectId)));
    }

    @GetMapping("/conformance")
    @PreAuthorize("@tenantSecurity.hasEffectivePermission('network.view')")
    public ResponseEntity<Map<String, Object>> conformance(@PathVariable UUID projectId) {
        return ResponseEntity.ok()
                .contentType(MediaType.APPLICATION_JSON)
                .body(qgisSyncService.getConformance(projectId));
    }

    @GetMapping("/collections")
    @PreAuthorize("@tenantSecurity.hasEffectivePermission('network.view')")
    public ResponseEntity<Map<String, Object>> collections(
            @PathVariable UUID projectId, HttpServletRequest request) {
        return ResponseEntity.ok()
                .contentType(MediaType.APPLICATION_JSON)
                .body(qgisSyncService.getCollections(projectId, resolveBaseUrl(request, projectId)));
    }

    @GetMapping("/collections/{collectionId}")
    @PreAuthorize("@tenantSecurity.hasEffectivePermission('network.view')")
    public ResponseEntity<Map<String, Object>> collection(
            @PathVariable UUID projectId, @PathVariable String collectionId, HttpServletRequest request) {
        return ResponseEntity.ok()
                .contentType(MediaType.APPLICATION_JSON)
                .body(qgisSyncService.getCollection(projectId, collectionId, resolveBaseUrl(request, projectId)));
    }

    @GetMapping("/collections/{collectionId}/items")
    @PreAuthorize("@tenantSecurity.hasEffectivePermission('network.view')")
    public ResponseEntity<Map<String, Object>> items(
            @PathVariable UUID projectId,
            @PathVariable String collectionId,
            @RequestParam(required = false) String bbox,
            @RequestParam(required = false) Integer limit,
            @RequestParam(required = false) Integer offset,
            HttpServletRequest request) {
        Map<String, Object> body = qgisSyncService.getCollectionItems(
                projectId, collectionId, bbox, limit, offset, resolveBaseUrl(request, projectId));
        return ResponseEntity.ok()
                .header(HttpHeaders.CONTENT_TYPE, "application/geo+json")
                .body(body);
    }

    private String resolveBaseUrl(HttpServletRequest req, UUID projectId) {
        String proto = req.getHeader("X-Forwarded-Proto");
        if (proto == null || proto.isBlank()) proto = req.getScheme();
        String host = req.getHeader("X-Forwarded-Host");
        if (host == null || host.isBlank()) host = req.getHeader("Host");
        if (host == null || host.isBlank()) host = req.getServerName();
        return proto + "://" + host + "/api/v1/ogc/projects/" + projectId;
    }
}
