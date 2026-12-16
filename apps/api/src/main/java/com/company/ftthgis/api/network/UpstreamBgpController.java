package com.company.ftthgis.api.network;

import com.company.ftthgis.domain.upstream.dto.UpstreamBgpPeerDto;
import com.company.ftthgis.domain.upstream.service.UpstreamBgpService;
import lombok.RequiredArgsConstructor;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.web.PageableDefault;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.*;

import java.util.Map;
import java.util.UUID;

@RestController
@RequestMapping("/api/v1/network/upstream")
@RequiredArgsConstructor
public class UpstreamBgpController {

    private final UpstreamBgpService upstreamBgpService;

    @GetMapping("/summary")
    @PreAuthorize("@tenantSecurity.hasEffectivePermission('network.upstream.view') or @tenantSecurity.hasEffectivePermission('network.view')")
    public ResponseEntity<Map<String, Object>> getSummary() {
        return ResponseEntity.ok(upstreamBgpService.getSummary());
    }

    @GetMapping("/peers")
    @PreAuthorize("@tenantSecurity.hasEffectivePermission('network.upstream.view') or @tenantSecurity.hasEffectivePermission('network.view')")
    public ResponseEntity<Page<UpstreamBgpPeerDto>> listPeers(
            @RequestParam(required = false) String peerType,
            @RequestParam(required = false) String search,
            @PageableDefault(size = 50) Pageable pageable) {
        return ResponseEntity.ok(upstreamBgpService.listPeers(peerType, search, pageable));
    }

    @PostMapping("/peers")
    @PreAuthorize("@tenantSecurity.hasEffectivePermission('network.upstream.manage') or @tenantSecurity.hasEffectivePermission('network.manage')")
    public ResponseEntity<UpstreamBgpPeerDto> createPeer(@RequestBody UpstreamBgpPeerDto dto) {
        return ResponseEntity.status(HttpStatus.CREATED).body(upstreamBgpService.createPeer(dto));
    }

    @PutMapping("/peers/{id}")
    @PreAuthorize("@tenantSecurity.hasEffectivePermission('network.upstream.manage') or @tenantSecurity.hasEffectivePermission('network.manage')")
    public ResponseEntity<UpstreamBgpPeerDto> updatePeer(@PathVariable UUID id, @RequestBody UpstreamBgpPeerDto dto) {
        return ResponseEntity.ok(upstreamBgpService.updatePeer(id, dto));
    }

    @PostMapping("/peers/{id}/probe")
    @PreAuthorize("@tenantSecurity.hasEffectivePermission('network.upstream.manage') or @tenantSecurity.hasEffectivePermission('network.manage')")
    public ResponseEntity<UpstreamBgpPeerDto> probePeer(@PathVariable UUID id) {
        return ResponseEntity.ok(upstreamBgpService.probePeerNow(id));
    }

    @DeleteMapping("/peers/{id}")
    @PreAuthorize("@tenantSecurity.hasEffectivePermission('network.upstream.manage') or @tenantSecurity.hasEffectivePermission('network.manage')")
    public ResponseEntity<Void> deletePeer(@PathVariable UUID id) {
        upstreamBgpService.deletePeer(id);
        return ResponseEntity.noContent().build();
    }
}
