package com.company.ftthgis.security;

import com.company.ftthgis.api.network.MapNotificationController;
import com.company.ftthgis.api.network.MvtController;
import com.company.ftthgis.config.security.SpatialSecurityEvaluator;
import com.company.ftthgis.config.tenant.OrganizationContext;
import com.company.ftthgis.config.tenant.TenantContext;
import com.company.ftthgis.domain.task.controller.TaskNotificationController;
import jakarta.persistence.EntityManager;
import jakarta.persistence.Query;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.core.io.ClassPathResource;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.test.util.ReflectionTestUtils;
import org.springframework.web.server.ResponseStatusException;

import java.nio.charset.StandardCharsets;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.mock;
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
}
