package com.company.ftthgis.api.bss;

import com.company.ftthgis.config.security.RequireSudoMode;
import com.company.ftthgis.domain.bss.dto.TenantPaymentConfigDto;
import com.company.ftthgis.domain.bss.service.TenantPaymentConfigService;
import lombok.RequiredArgsConstructor;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/v1/bss/billing-config")
@RequiredArgsConstructor
public class CustomerBillingConfigController {

    private final TenantPaymentConfigService configService;

    @GetMapping
    @PreAuthorize("@tenantSecurity.hasEffectivePermission('subscribers.billing.view') or @tenantSecurity.hasEffectivePermission('billing.view')")
    public ResponseEntity<TenantPaymentConfigDto> getConfig() {
        return ResponseEntity.ok(configService.getConfig());
    }

    @PutMapping
    @RequireSudoMode(action = "tenant.bss_payment_config.update")
    @PreAuthorize("@tenantSecurity.hasEffectivePermission('subscribers.billing.manage') or @tenantSecurity.hasEffectivePermission('billing.manage')")
    public ResponseEntity<TenantPaymentConfigDto> saveConfig(@RequestBody TenantPaymentConfigDto dto) {
        return ResponseEntity.ok(configService.saveConfig(dto));
    }
}
