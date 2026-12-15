package com.company.ftthgis.domain.bss.service;

import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.*;
import org.springframework.stereotype.Service;
import org.springframework.util.StringUtils;
import org.springframework.web.client.RestTemplate;

import java.math.BigDecimal;
import java.util.HashMap;
import java.util.Map;

/**
 * Internal mesh HTTP client communicating with Go payment-gateway (port 5002)
 * for multi-tenant BYO ISP customer billing checkout sessions (Xendit, Midtrans, Tripay, Duitku).
 * Strictly isolated from K2NET SaaS billing routes.
 */
@Service
@RequiredArgsConstructor
@Slf4j
public class CustomerBillingGatewayClient {

    private final RestTemplate restTemplate;

    @Value("${app.gateway.payment-url:http://ftth-payment-gateway:5002}")
    private String paymentGatewayUrl;

    @Value("${app.gateway.token:}")
    private String gatewayToken;

    public record CheckoutResult(String externalId, String checkoutUrl) {
    }

    public CheckoutResult createCustomerCheckout(
            String tenantSlug,
            String provider,
            boolean isSandbox,
            String merchantCode,
            String apiKey,
            String privateKey,
            String invoiceNumber,
            BigDecimal amount,
            String description,
            String customerName,
            String customerPhone,
            String returnUrl,
            String callbackUrl) {

        String targetUrl = paymentGatewayUrl + "/api/v1/customer-billing/checkout";
        HttpHeaders headers = new HttpHeaders();
        headers.setContentType(MediaType.APPLICATION_JSON);
        if (StringUtils.hasText(gatewayToken)) {
            headers.set("X-Gateway-Token", gatewayToken);
        }
        if (StringUtils.hasText(tenantSlug)) {
            headers.set("X-Tenant-ID", tenantSlug);
        }

        Map<String, Object> body = new HashMap<>();
        body.put("provider", provider);
        body.put("is_sandbox", isSandbox);
        body.put("merchant_code", merchantCode != null ? merchantCode : "");
        body.put("api_key", apiKey != null ? apiKey : "");
        body.put("private_key", privateKey != null ? privateKey : "");
        body.put("external_id", invoiceNumber);
        body.put("amount", amount);
        body.put("description", description);
        body.put("customer_name", customerName != null ? customerName : "Subscriber");
        body.put("customer_phone", customerPhone != null ? customerPhone : "");
        body.put("return_url", returnUrl != null ? returnUrl : "");
        body.put("callback_url", callbackUrl != null ? callbackUrl : "");

        ResponseEntity<Map> response = restTemplate.exchange(
                targetUrl,
                HttpMethod.POST,
                new HttpEntity<>(body, headers),
                Map.class
        );

        if (!response.getStatusCode().is2xxSuccessful() || response.getBody() == null) {
            throw new IllegalStateException("Payment gateway returned HTTP " + response.getStatusCode().value());
        }

        Map<?, ?> respBody = response.getBody();
        String externalId = respBody.get("external_id") != null ? String.valueOf(respBody.get("external_id")) : invoiceNumber;
        String checkoutUrl = respBody.get("checkout_url") != null ? String.valueOf(respBody.get("checkout_url")) : null;
        if (!StringUtils.hasText(checkoutUrl)) {
            throw new IllegalStateException("Payment gateway did not return a valid checkout URL.");
        }
        return new CheckoutResult(externalId, checkoutUrl);
    }
}
