package com.company.ftthgis.api.network;

import com.company.ftthgis.domain.acs.dto.CpeAcsCommandLogDto;
import com.company.ftthgis.domain.acs.dto.TenantAcsConfigDto;
import com.company.ftthgis.domain.acs.service.Tr069AcsService;
import lombok.RequiredArgsConstructor;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.web.PageableDefault;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.*;

import java.util.UUID;

@RestController
@RequestMapping("/api/v1/network/tr069")
@RequiredArgsConstructor
public class Tr069AcsController {

    private final Tr069AcsService tr069AcsService;

    public record ExecuteCommandRequest(
            String ontSerialNumber,
            UUID customerId,
            UUID subscriptionId,
            String commandType,
            String wifiSsid,
            String wifiPassword
    ) {}

    @GetMapping("/config")
    @PreAuthorize("@tenantSecurity.hasEffectivePermission('cpe.acs.view') or @tenantSecurity.hasEffectivePermission('network.view')")
    public ResponseEntity<TenantAcsConfigDto> getConfig() {
        return ResponseEntity.ok(tr069AcsService.getConfig());
    }

    @PutMapping("/config")
    @PreAuthorize("@tenantSecurity.hasEffectivePermission('cpe.acs.execute') or @tenantSecurity.hasEffectivePermission('network.manage')")
    public ResponseEntity<TenantAcsConfigDto> saveConfig(@RequestBody TenantAcsConfigDto dto) {
        return ResponseEntity.ok(tr069AcsService.saveConfig(dto));
    }

    @PostMapping("/config/test")
    @PreAuthorize("@tenantSecurity.hasEffectivePermission('cpe.acs.execute') or @tenantSecurity.hasEffectivePermission('network.manage')")
    public ResponseEntity<TenantAcsConfigDto> testConnection() {
        return ResponseEntity.ok(tr069AcsService.testConnection());
    }

    @PostMapping("/commands")
    @PreAuthorize("@tenantSecurity.hasEffectivePermission('cpe.acs.execute') or @tenantSecurity.hasEffectivePermission('olt.provision')")
    public ResponseEntity<CpeAcsCommandLogDto> executeCommand(@RequestBody ExecuteCommandRequest req) {
        return ResponseEntity.ok(tr069AcsService.executeCommand(
                req.ontSerialNumber(), req.customerId(), req.subscriptionId(),
                req.commandType(), req.wifiSsid(), req.wifiPassword()));
    }

    @GetMapping("/commands")
    @PreAuthorize("@tenantSecurity.hasEffectivePermission('cpe.acs.view') or @tenantSecurity.hasEffectivePermission('network.view')")
    public ResponseEntity<Page<CpeAcsCommandLogDto>> listCommands(
            @RequestParam(required = false) String serialNumber,
            @RequestParam(required = false) String commandType,
            @PageableDefault(size = 50) Pageable pageable) {
        return ResponseEntity.ok(tr069AcsService.listCommandLogs(serialNumber, commandType, pageable));
    }
}
