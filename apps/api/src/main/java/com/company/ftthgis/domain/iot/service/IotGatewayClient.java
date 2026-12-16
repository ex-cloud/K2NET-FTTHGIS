package com.company.ftthgis.domain.iot.service;

import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.*;
import org.springframework.stereotype.Component;
import org.springframework.util.StringUtils;
import org.springframework.web.client.RestTemplate;

import java.util.LinkedHashMap;
import java.util.Map;
import java.util.UUID;

@Component
@Slf4j
public class IotGatewayClient {

    private final RestTemplate restTemplate;

    @Value("${app.iot.gateway-url:http://ftth-iot-gateway:5016}")
    private String iotGatewayUrl;

    @Value("${app.gateway.token:}")
    private String gatewayToken;

    public IotGatewayClient(@Qualifier("networkGatewayRestTemplate") RestTemplate restTemplate) {
        this.restTemplate = restTemplate;
    }

    @SuppressWarnings("unchecked")
    public Map<String, Object> pollSnmpPower(UUID orgId, String host, int port, String community) {
        Map<String, Object> payload = new LinkedHashMap<>();
        payload.put("host", host);
        payload.put("port", port > 0 ? port : 161);
        payload.put("community", community);
        payload.put("timeoutMs", 2500);
        return postToGateway(orgId, "/api/v1/iot/snmp/poll", payload);
    }

    @SuppressWarnings("unchecked")
    public Map<String, Object> probeBgpPeer(UUID orgId, String routerHost, int port, String community, String peerIp, Integer ifIndex) {
        Map<String, Object> payload = new LinkedHashMap<>();
        payload.put("routerHost", routerHost);
        payload.put("port", port > 0 ? port : 161);
        payload.put("community", community);
        payload.put("peerIp", peerIp);
        if (ifIndex != null && ifIndex > 0) {
            payload.put("interfaceIndex", ifIndex);
        }
        payload.put("timeoutMs", 2500);
        return postToGateway(orgId, "/api/v1/iot/bgp/probe", payload);
    }

    @SuppressWarnings("unchecked")
    private Map<String, Object> postToGateway(UUID orgId, String path, Map<String, Object> payload) {
        HttpHeaders headers = new HttpHeaders();
        headers.setContentType(MediaType.APPLICATION_JSON);
        headers.set("X-Tenant-ID", orgId.toString());
        if (StringUtils.hasText(gatewayToken)) {
            headers.set("X-Gateway-Token", gatewayToken);
        }
        String url = iotGatewayUrl.replaceAll("/+$", "") + path;
        try {
            ResponseEntity<Map> resp = restTemplate.exchange(url, HttpMethod.POST, new HttpEntity<>(payload, headers), Map.class);
            if (resp.getStatusCode().is2xxSuccessful() && resp.getBody() != null) {
                return (Map<String, Object>) resp.getBody();
            }
            return Map.of("reachable", false, "error", "Unexpected response from gateway-iot: HTTP " + resp.getStatusCode().value());
        } catch (Exception ex) {
            log.warn("gateway-iot call failed ({}): {}", path, ex.getMessage());
            return Map.of("reachable", false, "error", "gateway-iot unreachable: " + ex.getMessage());
        }
    }
}
