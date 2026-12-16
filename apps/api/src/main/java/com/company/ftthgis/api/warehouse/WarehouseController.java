package com.company.ftthgis.api.warehouse;

import com.company.ftthgis.domain.warehouse.dto.CpeOntAssetDto;
import com.company.ftthgis.domain.warehouse.dto.CpeStockMovementDto;
import com.company.ftthgis.domain.warehouse.dto.WarehouseItemDto;
import com.company.ftthgis.domain.warehouse.service.WarehouseService;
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
@RequestMapping("/api/v1/warehouse")
@RequiredArgsConstructor
public class WarehouseController {

    private final WarehouseService warehouseService;

    public record StockAdjustRequest(int quantityDelta, String referenceCode, String notes) {}

    public record OntTransitionRequest(
            String targetStatus,
            String assignedTechnician,
            UUID projectId,
            UUID subscriptionId,
            String notes
    ) {}

    @GetMapping("/summary")
    @PreAuthorize("@tenantSecurity.hasEffectivePermission('warehouse.view') or @tenantSecurity.hasEffectivePermission('inventory.view')")
    public ResponseEntity<Map<String, Object>> getSummary() {
        return ResponseEntity.ok(warehouseService.getSummary());
    }

    @GetMapping("/items")
    @PreAuthorize("@tenantSecurity.hasEffectivePermission('warehouse.view') or @tenantSecurity.hasEffectivePermission('inventory.view')")
    public ResponseEntity<Page<WarehouseItemDto>> listItems(
            @RequestParam(required = false) String category,
            @RequestParam(required = false) String search,
            @PageableDefault(size = 20) Pageable pageable) {
        return ResponseEntity.ok(warehouseService.listItems(category, search, pageable));
    }

    @PostMapping("/items")
    @PreAuthorize("@tenantSecurity.hasEffectivePermission('warehouse.manage') or @tenantSecurity.hasEffectivePermission('inventory.edit')")
    public ResponseEntity<WarehouseItemDto> createItem(@RequestBody WarehouseItemDto dto) {
        return ResponseEntity.status(HttpStatus.CREATED).body(warehouseService.createItem(dto));
    }

    @PutMapping("/items/{id}")
    @PreAuthorize("@tenantSecurity.hasEffectivePermission('warehouse.manage') or @tenantSecurity.hasEffectivePermission('inventory.edit')")
    public ResponseEntity<WarehouseItemDto> updateItem(@PathVariable UUID id, @RequestBody WarehouseItemDto dto) {
        return ResponseEntity.ok(warehouseService.updateItem(id, dto));
    }

    @PostMapping("/items/{id}/adjust-stock")
    @PreAuthorize("@tenantSecurity.hasEffectivePermission('warehouse.manage') or @tenantSecurity.hasEffectivePermission('inventory.edit')")
    public ResponseEntity<WarehouseItemDto> adjustStock(@PathVariable UUID id, @RequestBody StockAdjustRequest req) {
        return ResponseEntity.ok(warehouseService.adjustStock(id, req.quantityDelta(), req.referenceCode(), req.notes()));
    }

    @DeleteMapping("/items/{id}")
    @PreAuthorize("@tenantSecurity.hasEffectivePermission('warehouse.manage') or @tenantSecurity.hasEffectivePermission('inventory.edit')")
    public ResponseEntity<Void> deleteItem(@PathVariable UUID id) {
        warehouseService.deleteItem(id);
        return ResponseEntity.noContent().build();
    }

    @GetMapping("/onts")
    @PreAuthorize("@tenantSecurity.hasEffectivePermission('warehouse.view') or @tenantSecurity.hasEffectivePermission('inventory.view')")
    public ResponseEntity<Page<CpeOntAssetDto>> listOnts(
            @RequestParam(required = false) String status,
            @RequestParam(required = false) String search,
            @PageableDefault(size = 20) Pageable pageable) {
        return ResponseEntity.ok(warehouseService.listOntAssets(status, search, pageable));
    }

    @PostMapping("/onts")
    @PreAuthorize("@tenantSecurity.hasEffectivePermission('warehouse.manage') or @tenantSecurity.hasEffectivePermission('inventory.edit')")
    public ResponseEntity<CpeOntAssetDto> registerOnt(@RequestBody CpeOntAssetDto dto) {
        return ResponseEntity.status(HttpStatus.CREATED).body(warehouseService.registerOntAsset(dto));
    }

    @PutMapping("/onts/{id}")
    @PreAuthorize("@tenantSecurity.hasEffectivePermission('warehouse.manage') or @tenantSecurity.hasEffectivePermission('inventory.edit')")
    public ResponseEntity<CpeOntAssetDto> updateOnt(@PathVariable UUID id, @RequestBody CpeOntAssetDto dto) {
        return ResponseEntity.ok(warehouseService.updateOntAsset(id, dto));
    }

    @PostMapping("/onts/{id}/transition")
    @PreAuthorize("@tenantSecurity.hasEffectivePermission('warehouse.manage') or @tenantSecurity.hasEffectivePermission('inventory.edit')")
    public ResponseEntity<CpeOntAssetDto> transitionOnt(@PathVariable UUID id, @RequestBody OntTransitionRequest req) {
        return ResponseEntity.ok(warehouseService.transitionOntLifecycle(
                id, req.targetStatus(), req.assignedTechnician(), req.projectId(), req.subscriptionId(), req.notes()));
    }

    @DeleteMapping("/onts/{id}")
    @PreAuthorize("@tenantSecurity.hasEffectivePermission('warehouse.manage') or @tenantSecurity.hasEffectivePermission('inventory.edit')")
    public ResponseEntity<Void> deleteOnt(@PathVariable UUID id) {
        warehouseService.deleteOntAsset(id);
        return ResponseEntity.noContent().build();
    }

    @GetMapping("/movements")
    @PreAuthorize("@tenantSecurity.hasEffectivePermission('warehouse.view') or @tenantSecurity.hasEffectivePermission('inventory.view')")
    public ResponseEntity<Page<CpeStockMovementDto>> listMovements(
            @RequestParam(required = false) String movementType,
            @PageableDefault(size = 30) Pageable pageable) {
        return ResponseEntity.ok(warehouseService.listMovements(movementType, pageable));
    }
}
