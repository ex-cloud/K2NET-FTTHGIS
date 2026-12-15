package com.company.ftthgis.api.network;

import com.company.ftthgis.domain.ipam.dto.IpamAllocationDto;
import com.company.ftthgis.domain.ipam.dto.IpamPoolDto;
import com.company.ftthgis.domain.ipam.dto.NetworkVlanDto;
import com.company.ftthgis.domain.ipam.service.IpamVlanService;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.*;

import java.util.List;
import java.util.UUID;

@RestController
@RequestMapping("/api/v1/network")
@RequiredArgsConstructor
public class IpamVlanController {

    private final IpamVlanService ipamVlanService;

    @GetMapping("/ipam/pools")
    @PreAuthorize("hasAuthority('network.view') or hasAuthority('radius.view')")
    public ResponseEntity<List<IpamPoolDto>> listPools(@RequestParam(required = false) UUID projectId) {
        return ResponseEntity.ok(ipamVlanService.listPools(projectId));
    }

    @PostMapping("/ipam/pools")
    @PreAuthorize("hasAuthority('ipam.manage') or hasAuthority('network.manage')")
    public ResponseEntity<IpamPoolDto> createPool(@RequestBody IpamPoolDto request) {
        return ResponseEntity.status(HttpStatus.CREATED).body(ipamVlanService.createPool(request));
    }

    @DeleteMapping("/ipam/pools/{id}")
    @PreAuthorize("hasAuthority('ipam.manage') or hasAuthority('network.manage')")
    public ResponseEntity<Void> deletePool(@PathVariable UUID id) {
        ipamVlanService.deletePool(id);
        return ResponseEntity.noContent().build();
    }

    @GetMapping("/ipam/allocations")
    @PreAuthorize("hasAuthority('network.view') or hasAuthority('radius.view')")
    public ResponseEntity<List<IpamAllocationDto>> listAllocations(@RequestParam(required = false) UUID poolId) {
        return ResponseEntity.ok(ipamVlanService.listAllocations(poolId));
    }

    @PostMapping("/ipam/allocations")
    @PreAuthorize("hasAuthority('ipam.manage') or hasAuthority('network.manage')")
    public ResponseEntity<IpamAllocationDto> allocateIp(@RequestBody IpamAllocationDto request) {
        return ResponseEntity.status(HttpStatus.CREATED).body(ipamVlanService.allocateIp(request));
    }

    @DeleteMapping("/ipam/allocations/{id}")
    @PreAuthorize("hasAuthority('ipam.manage') or hasAuthority('network.manage')")
    public ResponseEntity<Void> releaseIp(@PathVariable UUID id) {
        ipamVlanService.releaseIp(id);
        return ResponseEntity.noContent().build();
    }

    @GetMapping("/vlans")
    @PreAuthorize("hasAuthority('network.view') or hasAuthority('radius.view')")
    public ResponseEntity<List<NetworkVlanDto>> listVlans(@RequestParam(required = false) UUID projectId) {
        return ResponseEntity.ok(ipamVlanService.listVlans(projectId));
    }

    @PostMapping("/vlans")
    @PreAuthorize("hasAuthority('ipam.manage') or hasAuthority('network.manage')")
    public ResponseEntity<NetworkVlanDto> createVlan(@RequestBody NetworkVlanDto request) {
        return ResponseEntity.status(HttpStatus.CREATED).body(ipamVlanService.createVlan(request));
    }

    @DeleteMapping("/vlans/{id}")
    @PreAuthorize("hasAuthority('ipam.manage') or hasAuthority('network.manage')")
    public ResponseEntity<Void> deleteVlan(@PathVariable UUID id) {
        ipamVlanService.deleteVlan(id);
        return ResponseEntity.noContent().build();
    }
}
