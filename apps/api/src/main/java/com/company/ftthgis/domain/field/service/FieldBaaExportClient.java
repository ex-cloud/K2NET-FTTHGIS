package com.company.ftthgis.domain.field.service;

import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.*;
import org.springframework.stereotype.Service;
import org.springframework.util.StringUtils;
import org.springframework.web.client.RestTemplate;

import java.util.List;
import java.util.Map;

/**
 * Internal mesh client invoking Go gateway-export (:5007) to render white-label
 * Berita Acara Aktivasi (BAA) PDF documents synchronously.
 */
@Service
@RequiredArgsConstructor
@Slf4j
public class FieldBaaExportClient {

    private final RestTemplate restTemplate;

    @Value("${app.gateway.export-url:http://ftth-export-gateway:5007}")
    private String exportGatewayUrl;

    @Value("${app.gateway.token:}")
    private String gatewayToken;

    public byte[] renderFieldBaaPdf(String tenantSlug, Map<String, Object> payload) {
        if (!StringUtils.hasText(tenantSlug) || payload == null) {
            return null;
        }
        try {
            String baseUrl = StringUtils.hasText(exportGatewayUrl)
                    ? exportGatewayUrl.replaceAll("/+$", "")
                    : "http://ftth-export-gateway:5007";
            String url = baseUrl + "/api/v1/export/field-baa-pdf";

            HttpHeaders headers = new HttpHeaders();
            headers.setContentType(MediaType.APPLICATION_JSON);
            headers.setAccept(List.of(MediaType.APPLICATION_PDF));
            if (StringUtils.hasText(gatewayToken)) {
                headers.set("X-Gateway-Token", gatewayToken);
            }
            headers.set("X-Tenant-ID", tenantSlug);
            headers.set("X-Tenant-Slug", tenantSlug);

            HttpEntity<Map<String, Object>> entity = new HttpEntity<>(payload, headers);
            ResponseEntity<byte[]> response = restTemplate.exchange(url, HttpMethod.POST, entity, byte[].class);
            if (response.getStatusCode().is2xxSuccessful() && response.getBody() != null && response.getBody().length > 100) {
                return response.getBody();
            }
            log.warn("gateway-export returned non-PDF or empty response ({}) for tenant '{}'", response.getStatusCode(), tenantSlug);
            return null;
        } catch (Exception ex) {
            log.warn("Non-fatal: Failed to render BAA PDF via gateway-export for tenant '{}': {}", tenantSlug, ex.getMessage());
            return null;
        }
    }
}
