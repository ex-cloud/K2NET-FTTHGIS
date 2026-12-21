package com.company.ftthgis.domain.cad.service;

import com.company.ftthgis.config.tenant.OrganizationContext;
import com.company.ftthgis.domain.cad.dto.AiFtthDesignerDtos.*;
import com.company.ftthgis.domain.cad.entity.AiFtthDesignRun;
import com.company.ftthgis.domain.cad.entity.CadDesignWorkspace;
import com.company.ftthgis.domain.cad.entity.CadZone;
import com.company.ftthgis.domain.cad.repository.AiFtthDesignRunRepository;
import com.company.ftthgis.domain.cad.repository.CadDesignWorkspaceRepository;
import com.company.ftthgis.domain.cad.repository.CadZoneRepository;
import com.company.ftthgis.domain.network.repository.HomepassRepository;
import com.company.ftthgis.domain.network.repository.ODCRepository;
import com.company.ftthgis.domain.tenant.entity.Organization;
import com.company.ftthgis.domain.tenant.entity.Project;
import com.company.ftthgis.domain.tenant.repository.OrganizationRepository;
import com.company.ftthgis.domain.tenant.repository.ProjectRepository;
import com.company.ftthgis.service.TenantPackageSubscriptionService;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.locationtech.jts.geom.Coordinate;
import org.locationtech.jts.geom.GeometryFactory;
import org.locationtech.jts.geom.Polygon;
import org.locationtech.jts.geom.PrecisionModel;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.http.HttpStatus;
import org.springframework.test.util.ReflectionTestUtils;
import org.springframework.web.server.ResponseStatusException;

import java.math.BigDecimal;
import java.util.*;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

@ExtendWith(MockitoExtension.class)
class AiFtthDesignerServiceTest {

    @Mock private AiFtthDesignRunRepository runRepository;
    @Mock private CadZoneRepository zoneRepository;
    @Mock private CadDesignWorkspaceRepository workspaceRepository;
    @Mock private HomepassRepository homepassRepository;
    @Mock private ODCRepository odcRepository;
    @Mock private ProjectRepository projectRepository;
    @Mock private OrganizationRepository organizationRepository;
    @Mock private TenantPackageSubscriptionService packageSubscriptionService;

    private final ObjectMapper objectMapper = new ObjectMapper();
    private final GeometryFactory gf = new GeometryFactory(new PrecisionModel(), 4326);

    private UUID orgId;
    private UUID projectId;
    private Organization org;
    private Project project;

    @BeforeEach
    void setUp() {
        orgId = UUID.randomUUID();
        projectId = UUID.randomUUID();
        OrganizationContext.setOrganizationId(orgId);

        org = new Organization();
        org.setId(orgId);
        org.setSlug("isp-test");
        org.setIsPlatformRoot(false);

        project = new Project();
        project.setId(projectId);
        project.setName("Bandung FTTH Cluster");
        project.setOrganization(org);
    }

    @AfterEach
    void tearDown() {
        OrganizationContext.clear();
    }

    private AiFtthDesignerService buildService(Map<String, Object> stubGatewayResponse) {
        return new AiFtthDesignerService(
                runRepository,
                zoneRepository,
                workspaceRepository,
                homepassRepository,
                odcRepository,
                projectRepository,
                organizationRepository,
                packageSubscriptionService,
                objectMapper
        ) {
            @Override
            Map<String, Object> callAiPlannerGateway(UUID tenantOrgId, Map<String, Object> requestBody) {
                return stubGatewayResponse;
            }
        };
    }

    @Test
    void runSimulation_blocksNonEntitledTenantWith403() {
        when(organizationRepository.findById(orgId)).thenReturn(Optional.of(org));
        when(packageSubscriptionService.hasActiveFeature(orgId, AiFtthDesignerService.AI_DESIGNER_FEATURE_KEY))
                .thenReturn(false);

        AiFtthDesignerService svc = buildService(Map.of());
        RunAiPlanRequest req = new RunAiPlanRequest(
                "Test Plan", null, null, "EXISTING_HOMEPASSES", 24, 8, 2, 150.0, 45.0, "CLASS_B_PLUS", "AI", null
        );

        assertThatThrownBy(() -> svc.runSimulation(projectId, req))
                .isInstanceOf(ResponseStatusException.class)
                .satisfies(ex -> assertThat(((ResponseStatusException) ex).getStatusCode()).isEqualTo(HttpStatus.FORBIDDEN));
    }

    @Test
    void runSimulation_persistsSyntheticPolygonPlanAndScenarios() {
        UUID zoneId = UUID.randomUUID();
        Polygon poly = gf.createPolygon(new Coordinate[]{
                new Coordinate(107.630, -6.904),
                new Coordinate(107.633, -6.904),
                new Coordinate(107.633, -6.901),
                new Coordinate(107.630, -6.901),
                new Coordinate(107.630, -6.904)
        });
        CadZone zone = CadZone.builder()
                .id(zoneId)
                .organization(org)
                .project(project)
                .code("ZN-9765")
                .name("Cluster Dago")
                .geom(poly)
                .areaSqm(43821.0)
                .build();

        when(organizationRepository.findById(orgId)).thenReturn(Optional.of(org));
        when(packageSubscriptionService.hasActiveFeature(orgId, AiFtthDesignerService.AI_DESIGNER_FEATURE_KEY))
                .thenReturn(true);
        when(projectRepository.findById(projectId)).thenReturn(Optional.of(project));
        when(zoneRepository.findByIdAndOrganizationId(zoneId, orgId)).thenReturn(Optional.of(zone));
        when(runRepository.save(any(AiFtthDesignRun.class))).thenAnswer(inv -> {
            AiFtthDesignRun r = inv.getArgument(0);
            r.setId(UUID.randomUUID());
            return r;
        });

        Map<String, Object> primaryMap = Map.ofEntries(
                Map.entry("homepassCount", 24),
                Map.entry("odcCount", 1),
                Map.entry("odpCount", 4),
                Map.entry("poleCount", 6),
                Map.entry("distributionCableMeters", 320.5),
                Map.entry("dropCableMeters", 840.0),
                Map.entry("worstAttenuationDb", 20.1),
                Map.entry("worstOntRxDbm", -17.1),
                Map.entry("linkBudgetStatus", "PASS"),
                Map.entry("estimatedCapexIdr", 28950000),
                Map.entry("capexPerHomepassIdr", 1206250)
        );
        Map<String, Object> stubResp = Map.of(
                "inputMode", "SYNTHETIC_POLYGON_GRID",
                "recommendedRatio", "1:16",
                "recommendationReason", "1:16 saves Capex",
                "primary", primaryMap,
                "scenarios", Map.of("ratio_1_8", Map.of("odpCount", 4), "ratio_1_16", Map.of("odpCount", 2)),
                "draftItems", List.of(
                        Map.of("id", "ai-odc-1", "kind", "odc", "code", "ODC-ZN-001"),
                        Map.of("id", "ai-dist-1", "kind", "cable", "lengthMeters", 120.0)
                )
        );

        AiFtthDesignerService svc = buildService(stubResp);
        RunAiPlanRequest req = new RunAiPlanRequest(
                "Cluster Dago HLD", zoneId, null, "SYNTHETIC_POLYGON_GRID", 24, 8, 2, 150.0, 45.0, "CLASS_B_PLUS", "DGO", null
        );

        AiDesignRunDetail detail = svc.runSimulation(projectId, req);

        assertThat(detail.summary().homepassCount()).isEqualTo(24);
        assertThat(detail.summary().odpCount()).isEqualTo(4);
        assertThat(detail.summary().linkBudgetStatus()).isEqualTo("PASS");
        assertThat(detail.summary().recommendedRatio()).isEqualTo("1:16");
        assertThat(detail.draftItemCount()).isEqualTo(2);
    }

    @Test
    void openInCadDraft_createsDraftWorkspaceAndLinksRun() throws Exception {
        UUID runId = UUID.randomUUID();
        String draftJson = objectMapper.writeValueAsString(List.of(
                Map.of("id", "ai-odc-1", "kind", "odc", "code", "ODC-AI-001"),
                Map.of("id", "ai-odp-1", "kind", "odp", "code", "ODP-AI-001"),
                Map.of("id", "ai-dist-1", "kind", "cable", "code", "CAB-DIST-AI-001", "lengthMeters", 180.5)
        ));
        AiFtthDesignRun run = AiFtthDesignRun.builder()
                .id(runId)
                .organization(org)
                .project(project)
                .runCode("AIPLAN-2026-ABC123")
                .name("Cluster Dago HLD")
                .splitterRatio(8)
                .maxDropMeters(150.0)
                .poleSpacingMeters(45.0)
                .opticalBudgetClass("CLASS_B_PLUS")
                .homepassCount(24)
                .odpCount(4)
                .worstOntRxDbm(-17.1)
                .linkBudgetStatus("PASS")
                .estimatedCapexIdr(BigDecimal.valueOf(28950000))
                .draftItemsJson(draftJson)
                .build();

        when(organizationRepository.findById(orgId)).thenReturn(Optional.of(org));
        when(packageSubscriptionService.hasActiveFeature(orgId, AiFtthDesignerService.AI_DESIGNER_FEATURE_KEY))
                .thenReturn(true);
        when(runRepository.findByIdAndOrganizationId(runId, orgId)).thenReturn(Optional.of(run));
        when(workspaceRepository.existsByOrganizationIdAndProjectIdAndCodeIgnoreCase(eq(orgId), eq(projectId), anyString()))
                .thenReturn(false);
        when(workspaceRepository.save(any(CadDesignWorkspace.class))).thenAnswer(inv -> {
            CadDesignWorkspace ws = inv.getArgument(0);
            ws.setId(UUID.randomUUID());
            return ws;
        });

        AiFtthDesignerService svc = buildService(Map.of());
        OpenInCadDraftResponse resp = svc.openInCadDraft(runId, new OpenInCadDraftRequest("Dago Draft AI", "DES-DGO-AI"));

        assertThat(resp.workspaceId()).isNotNull();
        assertThat(resp.workspaceCode()).isEqualTo("DES-DGO-AI");
        assertThat(resp.plannedNodesCount()).isEqualTo(2);
        assertThat(resp.plannedCablesCount()).isEqualTo(1);
        assertThat(run.getWorkspaceId()).isEqualTo(resp.workspaceId());
        assertThat(run.getStatus()).isEqualTo("HANDED_OFF_TO_CAD");
    }

    @Test
    void httpClient_forcesHttp11ForUvicornGatewayCompatibility() {
        AiFtthDesignerService svc = buildService(Map.of());
        java.net.http.HttpClient client = (java.net.http.HttpClient)
                ReflectionTestUtils.getField(svc, "httpClient");
        assertThat(client).isNotNull();
        assertThat(client.version()).isEqualTo(java.net.http.HttpClient.Version.HTTP_1_1);
    }
}
