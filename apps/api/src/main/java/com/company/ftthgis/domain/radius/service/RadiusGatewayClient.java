package com.company.ftthgis.domain.radius.service;

import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.*;
import org.springframework.stereotype.Service;
import org.springframework.web.client.RestTemplate;

import java.security.SecureRandom;
import java.util.*;

@Service
@Slf4j
public class RadiusGatewayClient {

    private static final SecureRandom SECURE_RANDOM = new SecureRandom();
    private final RestTemplate restTemplate;

    public RadiusGatewayClient(@Qualifier("networkGatewayRestTemplate") RestTemplate restTemplate) {
        this.restTemplate = restTemplate;
    }

    @Value("${app.gateway.radius-url:http://ftth-radius-gateway:5015}")
    private String radiusGatewayUrl;

    @Value("${app.gateway.token:}")
    private String gatewayToken;

    public record CoaExecutionResult(String status, int responseCode, String responseMessage, long latencyMs) {
    }

    public record WireGuardKeys(String privateKey, String publicKey) {
    }

    public CoaExecutionResult executeCoaOrDisconnect(
            String tenantSlug,
            String targetIp,
            int coaPort,
            String sharedSecret,
            String action,
            String username,
            String acctSessionId,
            String framedIp,
            String rateLimit,
            String addressList) {
        String url = radiusGatewayUrl + "/api/v1/radius/coa";
        long start = System.currentTimeMillis();
        try {
            HttpHeaders headers = buildHeaders(tenantSlug);
            Map<String, Object> body = new LinkedHashMap<>();
            body.put("targetIp", targetIp);
            body.put("coaPort", coaPort > 0 ? coaPort : 3799);
            body.put("sharedSecret", sharedSecret);
            body.put("action", action != null ? action : "DISCONNECT");
            body.put("username", username);
            if (acctSessionId != null && !acctSessionId.isBlank()) body.put("acctSessionId", acctSessionId);
            if (framedIp != null && !framedIp.isBlank()) body.put("framedIp", framedIp);
            if (rateLimit != null && !rateLimit.isBlank()) body.put("rateLimit", rateLimit);
            if (addressList != null && !addressList.isBlank()) body.put("addressList", addressList);

            @SuppressWarnings("rawtypes")
            ResponseEntity<Map> resp = restTemplate.exchange(url, HttpMethod.POST, new HttpEntity<>(body, headers), Map.class);
            if (resp.getStatusCode().is2xxSuccessful() && resp.getBody() != null) {
                Object dataObj = resp.getBody().get("data");
                if (dataObj instanceof Map<?, ?> data) {
                    String status = String.valueOf(data.get("status"));
                    int code = data.get("responseCode") instanceof Number n ? n.intValue() : 0;
                    String msg = data.get("responseMessage") != null ? String.valueOf(data.get("responseMessage")) : "";
                    long latency = data.get("latencyMs") instanceof Number n ? n.longValue() : (System.currentTimeMillis() - start);
                    return new CoaExecutionResult(status, code, msg, latency);
                }
            }
            return new CoaExecutionResult("UNREACHABLE", 0, "Unexpected response from gateway-radius", System.currentTimeMillis() - start);
        } catch (Exception ex) {
            log.warn("⚠️ gateway-radius CoA call failed for target={}: {}", targetIp, ex.getMessage());
            String cleanReason = ex.getMessage() != null && ex.getMessage().contains("Read timed out")
                    ? "NAS " + targetIp + ":" + (coaPort > 0 ? coaPort : 3799) + " did not respond in time (verify WireGuard tunnel & /radius/incoming)."
                    : "RADIUS gateway connection error for NAS " + targetIp + ".";
            return new CoaExecutionResult("UNREACHABLE", 0, cleanReason, System.currentTimeMillis() - start);
        }
    }

    public WireGuardKeys generateWireGuardKeys(String tenantSlug) {
        String url = radiusGatewayUrl + "/api/v1/radius/wireguard/keygen";
        try {
            HttpHeaders headers = buildHeaders(tenantSlug);
            @SuppressWarnings("rawtypes")
            ResponseEntity<Map> resp = restTemplate.exchange(url, HttpMethod.POST, new HttpEntity<>(Map.of(), headers), Map.class);
            if (resp.getStatusCode().is2xxSuccessful() && resp.getBody() != null) {
                Object dataObj = resp.getBody().get("data");
                if (dataObj instanceof Map<?, ?> data) {
                    String priv = data.get("privateKey") != null ? String.valueOf(data.get("privateKey")) : "";
                    String pub = data.get("publicKey") != null ? String.valueOf(data.get("publicKey")) : "";
                    if (!priv.isBlank() && !pub.isBlank()) {
                        return new WireGuardKeys(priv, pub);
                    }
                }
            }
        } catch (Exception ex) {
            log.warn("⚠️ gateway-radius WireGuard keygen fallback triggered: {}", ex.getMessage());
        }
        // Fallback: generate genuine RFC 7748 X25519 keypair via JDK 21 KeyPairGenerator
        try {
            var kpg = java.security.KeyPairGenerator.getInstance("X25519");
            var kp = kpg.generateKeyPair();
            byte[] privRaw = extractLast32(kp.getPrivate().getEncoded());
            byte[] pubRaw = extractLast32(kp.getPublic().getEncoded());
            return new WireGuardKeys(
                    Base64.getEncoder().encodeToString(privRaw),
                    Base64.getEncoder().encodeToString(pubRaw)
            );
        } catch (Exception ex) {
            byte[] priv = new byte[32];
            byte[] pub = new byte[32];
            SECURE_RANDOM.nextBytes(priv);
            SECURE_RANDOM.nextBytes(pub);
            return new WireGuardKeys(
                    Base64.getEncoder().encodeToString(priv),
                    Base64.getEncoder().encodeToString(pub)
            );
        }
    }

    private static byte[] extractLast32(byte[] encoded) {
        if (encoded.length <= 32) return encoded;
        return Arrays.copyOfRange(encoded, encoded.length - 32, encoded.length);
    }

    private HttpHeaders buildHeaders(String tenantSlug) {
        HttpHeaders headers = new HttpHeaders();
        headers.setContentType(MediaType.APPLICATION_JSON);
        if (gatewayToken != null && !gatewayToken.isBlank()) {
            headers.set("X-Gateway-Token", gatewayToken);
        }
        if (tenantSlug != null && !tenantSlug.isBlank()) {
            headers.set("X-Tenant-ID", tenantSlug);
        }
        return headers;
    }
}
