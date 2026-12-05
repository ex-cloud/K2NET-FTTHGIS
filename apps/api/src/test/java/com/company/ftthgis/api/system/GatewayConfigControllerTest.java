package com.company.ftthgis.api.system;

import com.company.ftthgis.service.SystemSettingService;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.http.HttpEntity;
import org.springframework.http.HttpMethod;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.test.util.ReflectionTestUtils;
import org.springframework.web.client.RestTemplate;

import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class GatewayConfigControllerTest {

    private RestTemplate restTemplate;
    private SystemSettingService systemSettingService;
    private GatewayConfigController controller;

    @BeforeEach
    void setUp() {
        restTemplate = mock(RestTemplate.class);
        systemSettingService = mock(SystemSettingService.class);
        controller = new GatewayConfigController(restTemplate, systemSettingService);
        ReflectionTestUtils.setField(controller, "gatewayToken", "test-internal-token");
        ReflectionTestUtils.setField(controller, "aiUrl", "http://ftth-ai-gateway:5012");
        ReflectionTestUtils.setField(controller, "notificationUrl", "http://ftth-notification-gateway:5001");
    }

    @Test
    void getConfigProxiesAiGatewayAndInjectsInternalToken() {
        Map<String, Object> upstreamBody = Map.of("status", "ok", "sections", Map.of());
        when(restTemplate.exchange(
                eq("http://ftth-ai-gateway:5012/api/v1/config"),
                eq(HttpMethod.GET),
                any(HttpEntity.class),
                eq(Map.class)
        )).thenReturn(ResponseEntity.ok(upstreamBody));

        ResponseEntity<?> response = controller.getConfig("ai");

        assertEquals(HttpStatus.OK, response.getStatusCode());
        assertEquals(upstreamBody, response.getBody());

        ArgumentCaptor<HttpEntity<?>> captor = ArgumentCaptor.forClass(HttpEntity.class);
        verify(restTemplate).exchange(
                eq("http://ftth-ai-gateway:5012/api/v1/config"),
                eq(HttpMethod.GET),
                captor.capture(),
                eq(Map.class)
        );
        assertEquals("test-internal-token", captor.getValue().getHeaders().getFirst("X-Gateway-Token"));
    }

    @Test
    void updateConfigProxiesAiGatewayUpdates() {
        Map<String, Object> payload = Map.of("updates", Map.of("DEFAULT_LLM_PROVIDER", "gemini"));
        Map<String, Object> upstreamBody = Map.of("status", "ok", "keys_updated", 1);
        when(restTemplate.exchange(
                eq("http://ftth-ai-gateway:5012/api/v1/config"),
                eq(HttpMethod.POST),
                any(HttpEntity.class),
                eq(Map.class)
        )).thenReturn(ResponseEntity.ok(upstreamBody));

        ResponseEntity<?> response = controller.updateConfig("AI", payload);

        assertEquals(HttpStatus.OK, response.getStatusCode());
        assertNotNull(response.getBody());
    }

    @Test
    void unknownGatewayKeyReturnsBadRequest() {
        ResponseEntity<?> response = controller.getConfig("nonexistent");
        assertEquals(HttpStatus.BAD_REQUEST, response.getStatusCode());
    }
}
