package com.company.ftthgis.security;

import com.company.ftthgis.api.iot.IotTelemetryController;
import com.company.ftthgis.api.network.CadAnnotationController;
import com.company.ftthgis.api.network.CadWorkspaceController;
import com.company.ftthgis.api.network.NetworkAnalyticsController;
import com.company.ftthgis.api.network.OntProvisioningController;
import com.company.ftthgis.api.network.OutageSlaController;
import com.company.ftthgis.api.radius.RadiusController;
import com.company.ftthgis.config.security.SpatialSecurityEvaluator;
import com.company.ftthgis.config.tenant.OrganizationContext;
import com.company.ftthgis.config.tenant.TenantContext;
import com.company.ftthgis.domain.cad.service.CadAnnotationService;
import com.company.ftthgis.domain.cad.service.CadSpatialAutomationService;
import com.company.ftthgis.domain.cad.service.CadWorkspaceService;
import com.company.ftthgis.domain.cad.service.CadWorkspaceValidatorService;
import com.company.ftthgis.domain.cad.service.CadZoneService;
import com.company.ftthgis.domain.iot.service.IotTelemetryService;
import com.company.ftthgis.domain.network.repository.ODCRepository;
import com.company.ftthgis.domain.network.service.OntProvisioningService;
import com.company.ftthgis.domain.outage.service.OutageSlaService;
import com.company.ftthgis.domain.radius.service.RadiusService;
import com.company.ftthgis.domain.selfcare.entity.TenantSelfCareConfig;
import com.company.ftthgis.domain.selfcare.repository.SubscriberPortalSessionRepository;
import com.company.ftthgis.domain.selfcare.repository.TenantSelfCareConfigRepository;
import com.company.ftthgis.domain.selfcare.repository.WaBotInteractionLogRepository;
import com.company.ftthgis.domain.selfcare.service.SelfCareRetentionJanitorService;
import com.company.ftthgis.domain.task.controller.TaskController;
import com.company.ftthgis.domain.task.repository.TaskRepository;
import com.company.ftthgis.domain.task.service.TaskService;
import com.company.ftthgis.domain.tenant.entity.Organization;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Sort;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.test.util.ReflectionTestUtils;

import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.*;

@DisplayName("ADR-0044 / V121: Multi-Project Isolation & Self-Care Scale Governance Security Tests")
class MultiProjectIsolationSecurityTest {

    @AfterEach
    void cleanupContexts() {
        OrganizationContext.clear();
        TenantContext.clear();
    }

    @Test
    @DisplayName("CRIT-ISO-01: NetworkAnalyticsController rejects cross-tenant & unauthorized projectId")
    void networkAnalyticsRejectsUnauthorizedProject() {
        UUID callerOrg = UUID.randomUUID();
        UUID foreignProject = UUID.randomUUID();
        OrganizationContext.setOrganizationId(callerOrg);

        SpatialSecurityEvaluator evaluator = mock(SpatialSecurityEvaluator.class);
        when(evaluator.isCurrentUserPlatformAdmin()).thenReturn(false);
        when(evaluator.hasProjectPermission(foreignProject, "network.view")).thenReturn(false);

        NetworkAnalyticsController ctrl = new NetworkAnalyticsController(mock(ODCRepository.class), null);
        ReflectionTestUtils.setField(ctrl, "spatialSecurityEvaluator", evaluator);

        assertThatThrownBy(() -> ctrl.getStats(foreignProject))
                .isInstanceOf(AccessDeniedException.class);
    }

    @Test
    @DisplayName("CRIT-ISO-02: TaskController enforces hasProjectPermission on list, projectSummary, and archiveResolved")
    void taskControllerEnforcesStrictProjectIsolation() {
        UUID foreignProject = UUID.randomUUID();
        SpatialSecurityEvaluator evaluator = mock(SpatialSecurityEvaluator.class);
        when(evaluator.hasProjectPermission(eq(foreignProject), anyString())).thenReturn(false);

        TaskController ctrl = new TaskController(mock(TaskService.class));
        ReflectionTestUtils.setField(ctrl, "spatialSecurityEvaluator", evaluator);

        Jwt jwt = new Jwt("tok", Instant.now(), Instant.now().plusSeconds(300),
                Map.of("alg", "RS256"), Map.of("sub", UUID.randomUUID().toString(), "roles", List.of("noc")));

        assertThatThrownBy(() -> ctrl.list(jwt, 0, 25, "createdAt", Sort.Direction.DESC,
                "TENANT_INTERNAL", null, "ACTIVE", null, null, null, null, foreignProject))
                .isInstanceOf(AccessDeniedException.class);

        assertThatThrownBy(() -> ctrl.projectSummary(jwt, foreignProject))
                .isInstanceOf(AccessDeniedException.class);

        assertThatThrownBy(() -> ctrl.archiveResolved(jwt, foreignProject, 30))
                .isInstanceOf(AccessDeniedException.class);
    }

    @Test
    @DisplayName("HIGH-ISO-04: Layer-2 Controllers reject unauthorized projectId in Strict Project Isolation Mode")
    void layer2ControllersEnforceProjectPermission() {
        UUID foreignProject = UUID.randomUUID();
        SpatialSecurityEvaluator evaluator = mock(SpatialSecurityEvaluator.class);
        when(evaluator.hasProjectPermission(eq(foreignProject), anyString())).thenReturn(false);

        OutageSlaController outageCtrl = new OutageSlaController(mock(OutageSlaService.class));
        ReflectionTestUtils.setField(outageCtrl, "spatialSecurityEvaluator", evaluator);
        assertThatThrownBy(() -> outageCtrl.listOutages(foreignProject, null, PageRequest.of(0, 20)))
                .isInstanceOf(AccessDeniedException.class);

        IotTelemetryController iotCtrl = new IotTelemetryController(mock(IotTelemetryService.class));
        ReflectionTestUtils.setField(iotCtrl, "spatialSecurityEvaluator", evaluator);
        assertThatThrownBy(() -> iotCtrl.listDevices(foreignProject, null, null, PageRequest.of(0, 20)))
                .isInstanceOf(AccessDeniedException.class);

        OntProvisioningController ontCtrl = new OntProvisioningController(mock(OntProvisioningService.class));
        ReflectionTestUtils.setField(ontCtrl, "spatialSecurityEvaluator", evaluator);
        assertThatThrownBy(() -> ontCtrl.listJobs(foreignProject, PageRequest.of(0, 20)))
                .isInstanceOf(AccessDeniedException.class);

        CadWorkspaceController cadCtrl = new CadWorkspaceController(
                mock(CadWorkspaceService.class),
                mock(CadSpatialAutomationService.class),
                mock(CadWorkspaceValidatorService.class),
                mock(CadZoneService.class)
        );
        ReflectionTestUtils.setField(cadCtrl, "spatialSecurityEvaluator", evaluator);
        assertThatThrownBy(() -> cadCtrl.listWorkspaces(foreignProject, null, null, null, PageRequest.of(0, 20)))
                .isInstanceOf(AccessDeniedException.class);

        CadAnnotationController annCtrl = new CadAnnotationController(mock(CadAnnotationService.class));
        ReflectionTestUtils.setField(annCtrl, "spatialSecurityEvaluator", evaluator);
        assertThatThrownBy(() -> annCtrl.list(foreignProject))
                .isInstanceOf(AccessDeniedException.class);

        RadiusController radiusCtrl = new RadiusController(mock(RadiusService.class));
        ReflectionTestUtils.setField(radiusCtrl, "spatialSecurityEvaluator", evaluator);
        assertThatThrownBy(() -> radiusCtrl.listNas(foreignProject))
                .isInstanceOf(AccessDeniedException.class);
    }

    @Test
    @DisplayName("Pilar 3: SelfCareRetentionJanitorService purges only inactive sessions & honors autoArchiveResolvedTickets")
    void retentionJanitorHonorsPerTenantPolicy() {
        UUID orgId = UUID.randomUUID();
        Organization org = new Organization();
        org.setId(orgId);

        TenantSelfCareConfig cfg = TenantSelfCareConfig.builder()
                .organization(org)
                .sessionRetentionDays(30)
                .botLogRetentionDays(45)
                .resolvedTicketArchiveDays(90)
                .autoArchiveResolvedTickets(true)
                .build();

        TenantSelfCareConfigRepository cfgRepo = mock(TenantSelfCareConfigRepository.class);
        SubscriberPortalSessionRepository sessRepo = mock(SubscriberPortalSessionRepository.class);
        WaBotInteractionLogRepository logRepo = mock(WaBotInteractionLogRepository.class);
        TaskRepository taskRepo = mock(TaskRepository.class);

        when(sessRepo.purgeInactiveSessionsBefore(eq(orgId), any(), any())).thenReturn(4);
        when(logRepo.purgeLogsBefore(eq(orgId), any())).thenReturn(19);
        when(taskRepo.archiveResolvedTicketsBefore(eq(orgId), isNull(), any(), any(), anyString())).thenReturn(3);

        SelfCareRetentionJanitorService janitor = new SelfCareRetentionJanitorService(cfgRepo, sessRepo, logRepo, taskRepo);
        int[] counts = janitor.purgeForTenantConfig(cfg);

        assertThat(counts).containsExactly(4, 19, 3);
        verify(sessRepo, times(1)).purgeInactiveSessionsBefore(eq(orgId), any(), any());
        verify(logRepo, times(1)).purgeLogsBefore(eq(orgId), any());
        verify(taskRepo, times(1)).archiveResolvedTicketsBefore(eq(orgId), isNull(), any(), any(), eq("self-care-retention-janitor"));
    }
}
