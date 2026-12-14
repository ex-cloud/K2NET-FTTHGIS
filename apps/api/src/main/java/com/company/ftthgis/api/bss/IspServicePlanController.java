package com.company.ftthgis.api.bss;

import com.company.ftthgis.domain.bss.dto.IspServicePlanDto;
import com.company.ftthgis.domain.bss.service.IspServicePlanService;
import lombok.RequiredArgsConstructor;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.*;

import java.util.Map;
import java.util.UUID;

@RestController
@RequestMapping("/api/v1/bss/service-plans")
@RequiredArgsConstructor
public class IspServicePlanController {

    private final IspServicePlanService servicePlanService;

    @GetMapping
    @PreAuthorize("hasAuthority('subscribers.billing.view') or hasAuthority('billing.view') or hasAuthority('network.view')")
    public ResponseEntity<Page<IspServicePlanDto>> listPlans(
            @RequestParam(required = false) String search,
            @RequestParam(required = false) String planType,
            @RequestParam(required = false) Boolean activeOnly,
            Pageable pageable) {
        return ResponseEntity.ok(servicePlanService.listPlans(search, planType, activeOnly, pageable));
    }

    @GetMapping("/summary")
    @PreAuthorize("hasAuthority('subscribers.billing.view') or hasAuthority('billing.view') or hasAuthority('network.view')")
    public ResponseEntity<Map<String, Object>> getSummary() {
        return ResponseEntity.ok(servicePlanService.getSummary());
    }

    @PostMapping
    @PreAuthorize("hasAuthority('subscribers.billing.manage') or hasAuthority('billing.manage')")
    public ResponseEntity<IspServicePlanDto> createPlan(@RequestBody IspServicePlanDto dto) {
        return ResponseEntity.status(HttpStatus.CREATED).body(servicePlanService.createPlan(dto));
    }

    @PutMapping("/{id}")
    @PreAuthorize("hasAuthority('subscribers.billing.manage') or hasAuthority('billing.manage')")
    public ResponseEntity<IspServicePlanDto> updatePlan(
            @PathVariable UUID id,
            @RequestBody IspServicePlanDto dto) {
        return ResponseEntity.ok(servicePlanService.updatePlan(id, dto));
    }

    @DeleteMapping("/{id}")
    @PreAuthorize("hasAuthority('subscribers.billing.manage') or hasAuthority('billing.manage')")
    public ResponseEntity<Void> deletePlan(@PathVariable UUID id) {
        servicePlanService.deletePlan(id);
        return ResponseEntity.noContent().build();
    }
}
