package com.company.ftthgis.domain.cad;

import com.company.ftthgis.config.tenant.OrganizationContext;
import com.company.ftthgis.domain.cad.repository.CadDesignWorkspaceRepository;
import com.company.ftthgis.domain.cad.service.CadExportService;
import com.company.ftthgis.domain.cad.service.CadGeoPackageWriter.ExportFeature;
import com.company.ftthgis.domain.cad.service.QgisSyncService;
import com.company.ftthgis.domain.tenant.entity.Project;
import com.company.ftthgis.service.TenantPackageSubscriptionService;
import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.persistence.EntityNotFoundException;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.locationtech.jts.geom.Coordinate;
import org.locationtech.jts.geom.GeometryFactory;
import org.locationtech.jts.geom.PrecisionModel;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.http.HttpStatus;
import org.springframework.test.util.ReflectionTestUtils;
import org.springframework.web.server.ResponseStatusException;

import java.io.ByteArrayInputStream;
import java.util.*;
import java.util.zip.ZipEntry;
import java.util.zip.ZipInputStream;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
class QgisSyncServiceTest {

    private static final GeometryFactory GF = new GeometryFactory(new PrecisionModel(), 4326);

    @Mock private CadExportService cadExportService;
    @Mock private CadDesignWorkspaceRepository workspaceRepository;
    @Mock private TenantPackageSubscriptionService packageSubscriptionService;

    private QgisSyncService service;
    private UUID orgId;
    private UUID projectId;

    @BeforeEach
    void setUp() {
        orgId = UUID.randomUUID();
        projectId = UUID.randomUUID();
        OrganizationContext.setOrganizationId(orgId);
        service = new QgisSyncService(cadExportService, workspaceRepository, new ObjectMapper());
        ReflectionTestUtils.setField(service, "packageSubscriptionService", packageSubscriptionService);
    }

    @AfterEach
    void tearDown() {
        OrganizationContext.clear();
    }

    @Test
    void returns402WhenQgisSyncFeatureNotActive() {
        when(packageSubscriptionService.hasActiveFeature(orgId, QgisSyncService.QGIS_FEATURE_KEY)).thenReturn(false);
        assertThatThrownBy(() -> service.getCollections(projectId, "https://ops.kdua.net/api/v1/ogc/projects/" + projectId))
                .isInstanceOf(ResponseStatusException.class)
                .extracting(e -> ((ResponseStatusException) e).getStatusCode())
                .isEqualTo(HttpStatus.PAYMENT_REQUIRED);
    }

    @Test
    void blocksCrossTenantProjectAccess() {
        when(packageSubscriptionService.hasActiveFeature(orgId, QgisSyncService.QGIS_FEATURE_KEY)).thenReturn(true);
        when(cadExportService.resolveAuthorizedProject(orgId, projectId))
                .thenThrow(new EntityNotFoundException("Project not found"));
        assertThatThrownBy(() -> service.getConformance(projectId))
                .isInstanceOf(EntityNotFoundException.class);
    }

    @Test
    @SuppressWarnings("unchecked")
    void filtersCollectionItemsByBboxAndPaginates() {
        when(packageSubscriptionService.hasActiveFeature(orgId, QgisSyncService.QGIS_FEATURE_KEY)).thenReturn(true);
        when(cadExportService.resolveAuthorizedProject(orgId, projectId)).thenReturn(Project.builder().id(projectId).name("P1").build());

        ExportFeature inside = new ExportFeature("1", "odps", "LIVE", "ODP-1", "ODP 1", "ACTIVE", "ODP", null, 8, null, null,
                GF.createPoint(new Coordinate(107.63, -6.90)), "{}");
        ExportFeature outside = new ExportFeature("2", "odps", "LIVE", "ODP-2", "ODP 2", "ACTIVE", "ODP", null, 8, null, null,
                GF.createPoint(new Coordinate(110.00, -7.00)), "{}");
        when(cadExportService.collectProjectBuckets(eq(orgId), eq(projectId), any(), eq(true), eq(false)))
                .thenReturn(Map.of("odps", List.of(inside, outside)));

        Map<String, Object> fc = service.getCollectionItems(
                projectId, "odps", "107.5,-7.0,107.8,-6.8", 10, 0, "https://ops.kdua.net/api/v1/ogc/projects/" + projectId);
        assertThat(fc.get("numberMatched")).isEqualTo(1);
        assertThat(fc.get("numberReturned")).isEqualTo(1);
        List<Map<String, Object>> feats = (List<Map<String, Object>>) fc.get("features");
        assertThat(((Map<String, Object>) feats.get(0).get("properties")).get("code")).isEqualTo("ODP-1");
    }

    @Test
    void buildsValidStylesAndPluginZipBundles() throws Exception {
        when(packageSubscriptionService.hasActiveFeature(orgId, QgisSyncService.QGIS_FEATURE_KEY)).thenReturn(true);

        Set<String> styleEntries = unzipNames(service.buildStylesZip());
        assertThat(styleEntries).contains("k2net_styles/odps.qml", "k2net_styles/cables.qml", "k2net_styles/annotations.qml");
        assertThat(styleEntries).hasSize(10);

        Set<String> pluginEntries = unzipNames(service.buildPluginZip());
        assertThat(pluginEntries).contains("k2net_sync/metadata.txt", "k2net_sync/__init__.py", "k2net_sync/k2net_sync.py",
                "k2net_sync/api_client.py", "k2net_sync/dock_widget.py", "k2net_sync/layer_mapper.py");
    }

    @Test
    void listsAuthorizedProjectsForEntitledTenant() {
        when(packageSubscriptionService.hasActiveFeature(orgId, QgisSyncService.QGIS_FEATURE_KEY)).thenReturn(true);
        when(cadExportService.listAuthorizedProjects(orgId)).thenReturn(List.of(
                Project.builder().id(projectId).code("PRJ-1").name("Alpha FTTH").status(Project.ProjectStatus.ACTIVE).build()
        ));
        List<Map<String, Object>> projects = service.listProjects();
        assertThat(projects).hasSize(1);
        assertThat(projects.get(0).get("id")).isEqualTo(projectId);
        assertThat(projects.get(0).get("name")).isEqualTo("Alpha FTTH");
        assertThat(projects.get(0).get("code")).isEqualTo("PRJ-1");
    }

    @Test
    @SuppressWarnings("unchecked")
    void landingPageIncludesServiceDescAndOpenApi3Spec() {
        when(packageSubscriptionService.hasActiveFeature(orgId, QgisSyncService.QGIS_FEATURE_KEY)).thenReturn(true);
        when(cadExportService.resolveAuthorizedProject(orgId, projectId))
                .thenReturn(Project.builder().id(projectId).name("Alpha FTTH").build());
        String base = "https://ops.kdua.net/api/v1/ogc/projects/" + projectId;
        Map<String, Object> landing = service.getLandingPage(projectId, base);
        List<Map<String, String>> links = (List<Map<String, String>>) landing.get("links");
        assertThat(links).anyMatch(l -> "service-desc".equals(l.get("rel"))
                && "application/vnd.oai.openapi+json;version=3.0".equals(l.get("type"))
                && (base + "/api").equals(l.get("href")));

        Map<String, Object> spec = service.getOpenApiSpec(projectId, base);
        assertThat(spec.get("openapi")).isEqualTo("3.0.3");
        assertThat((Map<String, Object>) spec.get("paths")).containsKey("/collections/odps/items");
    }

    private Set<String> unzipNames(byte[] bytes) throws Exception {
        Set<String> names = new HashSet<>();
        try (ZipInputStream zis = new ZipInputStream(new ByteArrayInputStream(bytes))) {
            ZipEntry e;
            while ((e = zis.getNextEntry()) != null) names.add(e.getName());
        }
        return names;
    }
}
