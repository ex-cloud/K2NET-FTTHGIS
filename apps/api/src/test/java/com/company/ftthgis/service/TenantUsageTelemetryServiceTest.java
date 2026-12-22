package com.company.ftthgis.service;

import com.company.ftthgis.api.tenant.dto.TenantUsageTelemetryDtos.*;
import com.company.ftthgis.config.tenant.OrganizationContext;
import com.company.ftthgis.domain.storage.service.TenantFileManagerService;
import com.company.ftthgis.domain.tenant.entity.Organization;
import com.company.ftthgis.domain.tenant.entity.Project;
import com.company.ftthgis.domain.tenant.entity.SubscriptionPlan;
import com.company.ftthgis.domain.tenant.repository.OrganizationRepository;
import com.company.ftthgis.domain.tenant.repository.ProjectRepository;
import com.company.ftthgis.domain.tenant.repository.TenantSubscriptionRepository;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;

import java.util.List;
import java.util.Optional;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.*;

@ExtendWith(MockitoExtension.class)
class TenantUsageTelemetryServiceTest {

    @Mock private OrganizationRepository organizationRepository;
    @Mock private ProjectRepository projectRepository;
    @Mock private TenantSubscriptionRepository tenantSubscriptionRepository;
    @Mock private ProjectQuotaService projectQuotaService;
    @Mock private TenantPackageSubscriptionService packageSubscriptionService;
    @Mock private FileStorageService fileStorageService;
    @Mock private TenantFileManagerService fileManagerService;

    private UUID orgId;
    private Organization org;

    @BeforeEach
    void setUp() {
        orgId = UUID.randomUUID();
        OrganizationContext.setOrganizationId(orgId);
        SubscriptionPlan plan = new SubscriptionPlan();
        plan.setName("PRO");
        plan.setApiRateLimitRpm(8000);
        plan.setHasSso(false);

        org = new Organization();
        org.setId(orgId);
        org.setSlug("isp-bandung");
        org.setIsPlatformRoot(false);
        org.setSubscriptionPlan(plan);
    }

    @AfterEach
    void tearDown() {
        OrganizationContext.clear();
    }

    @Test
    void getUsageTelemetry_blocksCrossTenantSlugMismatchWith403() {
        when(organizationRepository.findById(orgId)).thenReturn(Optional.of(org));

        TenantUsageTelemetryService svc = new TenantUsageTelemetryService(
                organizationRepository, projectRepository, tenantSubscriptionRepository,
                projectQuotaService, packageSubscriptionService, fileStorageService, fileManagerService, null
        );

        assertThatThrownBy(() -> svc.getUsageTelemetry("other-isp", "current_cycle", null))
                .isInstanceOf(ResponseStatusException.class)
                .satisfies(e -> assertThat(((ResponseStatusException) e).getStatusCode()).isEqualTo(HttpStatus.FORBIDDEN));
    }

    @Test
    void getUsageTelemetry_blocksCrossTenantProjectIdWith404() {
        UUID otherOrgId = UUID.randomUUID();
        Organization otherOrg = new Organization();
        otherOrg.setId(otherOrgId);
        UUID foreignProjectId = UUID.randomUUID();
        Project foreignProject = new Project();
        foreignProject.setId(foreignProjectId);
        foreignProject.setOrganization(otherOrg);

        when(organizationRepository.findById(orgId)).thenReturn(Optional.of(org));
        when(projectRepository.findById(foreignProjectId)).thenReturn(Optional.of(foreignProject));

        TenantUsageTelemetryService svc = new TenantUsageTelemetryService(
                organizationRepository, projectRepository, tenantSubscriptionRepository,
                projectQuotaService, packageSubscriptionService, fileStorageService, fileManagerService, null
        );

        assertThatThrownBy(() -> svc.getUsageTelemetry("isp-bandung", "last_7d", foreignProjectId))
                .isInstanceOf(ResponseStatusException.class)
                .satisfies(e -> assertThat(((ResponseStatusException) e).getStatusCode()).isEqualTo(HttpStatus.NOT_FOUND));
    }

    @Test
    void getUsageTelemetry_returnsStructuredMetricsAndEntitlements() {
        when(organizationRepository.findById(orgId)).thenReturn(Optional.of(org));
        when(tenantSubscriptionRepository.findActiveSubscriptionByOrganizationId(orgId)).thenReturn(Optional.empty());
        when(projectQuotaService.getEffectiveMaxProjects(org)).thenReturn(20);
        when(projectQuotaService.getEffectiveMaxPops(org)).thenReturn(15);
        when(projectQuotaService.getEffectiveMaxOlts(org)).thenReturn(12);
        when(projectQuotaService.getEffectiveMaxOdcs(org)).thenReturn(500);
        when(projectQuotaService.getEffectiveMaxOdps(org)).thenReturn(5000);
        when(projectQuotaService.getEffectiveMaxRadiusNas(org)).thenReturn(15);
        when(projectQuotaService.getEffectiveMaxCustomers(org)).thenReturn(5000);
        when(projectQuotaService.getEffectiveMaxMembers(org)).thenReturn(50);
        when(projectQuotaService.getEffectiveMaxStorageGb(org)).thenReturn(100);
        when(fileStorageService.getTenantStorageUsageBytes("isp-bandung")).thenReturn(1024L * 1024L * 512L);
        when(fileManagerService.getSummary()).thenThrow(new RuntimeException("stub fallback"));
        when(packageSubscriptionService.hasActiveFeature(orgId, "feature.gis.qgis_sync")).thenReturn(true);

        TenantUsageTelemetryService svc = new TenantUsageTelemetryService(
                organizationRepository, projectRepository, tenantSubscriptionRepository,
                projectQuotaService, packageSubscriptionService, fileStorageService, fileManagerService, null
        );

        TenantUsageTelemetryResponse resp = svc.getUsageTelemetry("isp-bandung", "last_7d", null);

        assertThat(resp.organizationSlug()).isEqualTo("isp-bandung");
        assertThat(resp.planTier()).isEqualTo("PRO");
        assertThat(resp.periodKey()).isEqualTo("last_7d");
        assertThat(resp.totalStorageBytes()).isEqualTo(512L * 1024L * 1024L);
        assertThat(resp.metrics()).hasSize(10);
        assertThat(resp.gatedFeatures()).anyMatch(f -> f.key().equals("enterprise_sso") && !f.included() && "/settings/sso".equals(f.actionRoute()));
        assertThat(resp.gatedFeatures()).anyMatch(f -> f.key().equals("qgis_desktop_sync") && f.included() && "/developer/api-keys".equals(f.actionRoute()));
    }
}
