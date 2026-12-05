package com.company.ftthgis.security;

import com.company.ftthgis.api.network.MapNotificationController;
import com.company.ftthgis.api.network.MvtController;
import com.company.ftthgis.config.security.RateLimitingConfiguration;
import com.company.ftthgis.config.security.RateLimitingFilter;
import com.company.ftthgis.config.security.SpatialSecurityEvaluator;
import com.company.ftthgis.config.tenant.OrganizationContext;
import com.company.ftthgis.config.tenant.TenantContext;
import com.company.ftthgis.domain.task.controller.TaskNotificationController;
import com.company.ftthgis.service.AuditLoggingService;
import jakarta.persistence.EntityManager;
import jakarta.persistence.Query;
import jakarta.servlet.FilterChain;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.core.io.ClassPathResource;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.test.util.ReflectionTestUtils;
import org.springframework.web.server.ResponseStatusException;
import org.springframework.web.servlet.mvc.method.annotation.SseEmitter;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/**
 * Fase 7 Security Regression Tests (BUG-SEC-F7-01 & BUG-SEC-F7-03):
 * Verifies L7 anti-DoS caps on SSE streams, MVT spatial query timeout/row limits,
 * and PostgreSQL/Hikari statement, lock, and idle transaction timeouts.
 */
class Fase7L7ResilienceSecurityTest {

    @AfterEach
    void cleanupContexts() {
        OrganizationContext.clear();
        TenantContext.clear();
    }

    @Test
    void mapNotificationController_enforcesPerProjectSseLimit() {
        MapNotificationController controller = new MapNotificationController();
        UUID projectId = UUID.randomUUID();

        for (int i = 0; i < 50; i++) {
            assertThat(controller.subscribeToMapUpdates(projectId)).isNotNull();
        }

        assertThatThrownBy(() -> controller.subscribeToMapUpdates(projectId))
                .isInstanceOf(ResponseStatusException.class)
                .satisfies(ex -> assertThat(((ResponseStatusException) ex).getStatusCode())
                        .isEqualTo(HttpStatus.TOO_MANY_REQUESTS));
    }

    @Test
    void taskNotificationController_enforcesGlobalSseLimit() {
        TaskNotificationController controller = new TaskNotificationController();

        for (int i = 0; i < 200; i++) {
            assertThat(controller.subscribe()).isNotNull();
        }

        assertThatThrownBy(controller::subscribe)
                .isInstanceOf(ResponseStatusException.class)
                .satisfies(ex -> assertThat(((ResponseStatusException) ex).getStatusCode())
                        .isEqualTo(HttpStatus.TOO_MANY_REQUESTS));
    }

    @Test
    void mvtController_enforcesQueryTimeoutAndRowLimitPerLayer() {
        MvtController controller = new MvtController();
        EntityManager entityManager = mock(EntityManager.class);
        SpatialSecurityEvaluator evaluator = mock(SpatialSecurityEvaluator.class);
        Query query = mock(Query.class);

        UUID projectId = UUID.randomUUID();
        when(evaluator.isCurrentUserPlatformAdmin()).thenReturn(false);
        when(evaluator.hasProjectPermission(projectId, "network.view")).thenReturn(true);
        when(entityManager.createNativeQuery(anyString())).thenReturn(query);
        when(query.setHint(anyString(), any())).thenReturn(query);
        when(query.setParameter(anyInt(), any())).thenReturn(query);
        when(query.getSingleResult()).thenReturn(new byte[]{1, 2, 3});

        ReflectionTestUtils.setField(controller, "entityManager", entityManager);
        ReflectionTestUtils.setField(controller, "spatialSecurityEvaluator", evaluator);

        ResponseEntity<byte[]> response = controller.getMvt(12, 100, 200, projectId, null);

        assertThat(response.getStatusCode()).isEqualTo(HttpStatus.OK);
        ArgumentCaptor<String> sqlCaptor = ArgumentCaptor.forClass(String.class);
        verify(entityManager).createNativeQuery(sqlCaptor.capture());
        String executedSql = sqlCaptor.getValue();

        // Must cap both mvt_nodes and mvt_edges layers with LIMIT 5000
        int firstLimit = executedSql.indexOf("LIMIT 5000");
        int secondLimit = executedSql.indexOf("LIMIT 5000", firstLimit + 1);
        assertThat(firstLimit).isGreaterThan(-1);
        assertThat(secondLimit).isGreaterThan(firstLimit);

        // Must set JPA query timeout hint (10 seconds)
        verify(query).setHint("jakarta.persistence.query.timeout", 10000);
    }

    @Test
    void applicationYml_configuresPostgresStatementLockAndIdleTimeouts() throws Exception {
        ClassPathResource resource = new ClassPathResource("application.yml");
        String yaml = new String(resource.getInputStream().readAllBytes(), StandardCharsets.UTF_8);

        assertThat(yaml).contains("statement_timeout=30000");
        assertThat(yaml).contains("idle_in_transaction_session_timeout=60000");
        assertThat(yaml).contains("lock_timeout=10000");
    }

    @Test
    void rateLimitingConfiguration_isolatesAuthAdminAndApiBucketsPerClient() {
        RateLimitingConfiguration config = new RateLimitingConfiguration();
        ReflectionTestUtils.setField(config, "rateLimitingEnabled", true);
        ReflectionTestUtils.setField(config, "authRequestsPerMinute", 2);
        ReflectionTestUtils.setField(config, "authRequestsPerHour", 10);
        ReflectionTestUtils.setField(config, "adminRequestsPerMinute", 60);
        ReflectionTestUtils.setField(config, "apiRequestsPerMinute", 120);

        String clientKey = "user:super-admin-bucket-isolation-test";

        // Exhaust the strict auth bucket (2/min)
        assertThat(config.tryConsumeAuthToken(clientKey)).isTrue();
        assertThat(config.tryConsumeAuthToken(clientKey)).isTrue();
        assertThat(config.tryConsumeAuthToken(clientKey)).isFalse();

        // Admin and API buckets for the same client MUST remain completely unaffected
        assertThat(config.tryConsumeAdminToken(clientKey)).isTrue();
        assertThat(config.tryConsumeApiToken(clientKey)).isTrue();
    }

    @Test
    void rateLimitingFilter_exemptsTaskSseAndRoutesStreamTicketToApiBucket() throws Exception {
        RateLimitingConfiguration config = new RateLimitingConfiguration();
        ReflectionTestUtils.setField(config, "rateLimitingEnabled", true);
        ReflectionTestUtils.setField(config, "authRequestsPerMinute", 2);
        ReflectionTestUtils.setField(config, "authRequestsPerHour", 10);
        ReflectionTestUtils.setField(config, "adminRequestsPerMinute", 60);
        ReflectionTestUtils.setField(config, "apiRequestsPerMinute", 120);

        AuditLoggingService auditLoggingService = mock(AuditLoggingService.class);
        RateLimitingFilter filter = new RateLimitingFilter(config, auditLoggingService);
        ReflectionTestUtils.setField(filter, "rateLimitingEnabled", true);

        FilterChain chain = mock(FilterChain.class);

        // Exhaust auth bucket for 10.0.0.99 first
        assertThat(config.tryConsumeAuthToken("ip:10.0.0.99")).isTrue();
        assertThat(config.tryConsumeAuthToken("ip:10.0.0.99")).isTrue();
        assertThat(config.tryConsumeAuthToken("ip:10.0.0.99")).isFalse();

        // /api/v1/auth/stream-ticket must use API bucket (NOT blocked by exhausted auth bucket)
        MockHttpServletRequest ticketReq = new MockHttpServletRequest("POST", "/api/v1/auth/stream-ticket");
        ticketReq.setRemoteAddr("10.0.0.99");
        MockHttpServletResponse ticketRes = new MockHttpServletResponse();
        filter.doFilter(ticketReq, ticketRes, chain);
        assertThat(ticketRes.getStatus()).isEqualTo(200);

        // /api/v1/tasks/stream must be exempted from RateLimitingFilter (capped by TaskNotificationController)
        MockHttpServletRequest streamReq = new MockHttpServletRequest("GET", "/api/v1/tasks/stream");
        streamReq.setRemoteAddr("10.0.0.99");
        MockHttpServletResponse streamRes = new MockHttpServletResponse();
        filter.doFilter(streamReq, streamRes, chain);
        assertThat(streamRes.getStatus()).isEqualTo(200);

        verify(chain, times(2)).doFilter(any(), any());
    }

    @Test
    @SuppressWarnings("unchecked")
    void taskNotificationController_heartbeatPrunesDeadEmitters() throws Exception {
        TaskNotificationController controller = new TaskNotificationController();
        SseEmitter deadEmitter = mock(SseEmitter.class);
        doThrow(new IOException("Broken pipe")).when(deadEmitter).send(any(SseEmitter.SseEventBuilder.class));

        List<SseEmitter> emitters = (List<SseEmitter>) ReflectionTestUtils.getField(controller, "emitters");
        assertThat(emitters).isNotNull();
        emitters.add(deadEmitter);
        assertThat(emitters).hasSize(1);

        controller.sendHeartbeat();
        assertThat(emitters).isEmpty();
    }
}
