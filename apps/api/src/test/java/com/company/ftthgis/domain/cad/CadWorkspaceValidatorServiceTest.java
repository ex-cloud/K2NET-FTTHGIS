package com.company.ftthgis.domain.cad;

import com.company.ftthgis.config.tenant.OrganizationContext;
import com.company.ftthgis.domain.cad.dto.CadCommitRequestDto;
import com.company.ftthgis.domain.cad.dto.CadValidationDto;
import com.company.ftthgis.domain.cad.entity.CadDesignWorkspace;
import com.company.ftthgis.domain.cad.repository.CadDesignWorkspaceRepository;
import com.company.ftthgis.domain.cad.service.CadWorkspaceValidatorService;
import com.company.ftthgis.domain.tenant.entity.Organization;
import com.company.ftthgis.domain.tenant.entity.Project;
import com.company.ftthgis.domain.tenant.repository.ProjectRepository;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

import java.util.List;
import java.util.Optional;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.lenient;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
class CadWorkspaceValidatorServiceTest {

    @Mock private CadDesignWorkspaceRepository workspaceRepository;
    @Mock private ProjectRepository projectRepository;

    @InjectMocks
    private CadWorkspaceValidatorService service;

    private UUID orgId;
    private UUID projectId;
    private UUID wsId;

    @BeforeEach
    void setUp() {
        orgId = UUID.randomUUID();
        projectId = UUID.randomUUID();
        wsId = UUID.randomUUID();
        Organization org = new Organization();
        org.setId(orgId);
        Project project = new Project();
        project.setId(projectId);
        project.setOrganization(org);
        CadDesignWorkspace ws = CadDesignWorkspace.builder().id(wsId).organization(org).project(project).code("DES-1").name("Test").build();
        OrganizationContext.setOrganizationId(orgId);
        lenient().when(workspaceRepository.findByIdAndOrganizationId(wsId, orgId)).thenReturn(Optional.of(ws));
        lenient().when(projectRepository.findById(projectId)).thenReturn(Optional.of(project));
    }

    @AfterEach
    void tearDown() {
        OrganizationContext.clear();
    }

    @Test
    void validateBatch_detectsDuplicateCodesAndMissingParent() {
        CadCommitRequestDto req = CadCommitRequestDto.builder()
                .nodes(List.of(
                        CadCommitRequestDto.CadDraftNodePayload.builder().clientTempId("p1").kind("POLE").code("POLE-01").lng(107.6).lat(-6.9).build(),
                        CadCommitRequestDto.CadDraftNodePayload.builder().clientTempId("p2").kind("POLE").code("pole-01").lng(107.61).lat(-6.91).build(),
                        CadCommitRequestDto.CadDraftNodePayload.builder().clientTempId("o1").kind("ODP").code("ODP-01").lng(107.62).lat(-6.92)
                                .parentRefId("deleted-temp-id").parentRefCode("ODC-OLD").build()
                ))
                .build();

        CadValidationDto res = service.validateBatch(wsId, req);

        assertFalse(res.isValid());
        assertEquals(1, res.getErrorCount());
        assertEquals(1, res.getWarningCount());
        assertTrue(res.getIssues().stream().anyMatch(i -> "DUPLICATE_IN_BATCH".equals(i.getCategory()) && "p2".equals(i.getClientTempId())));
        assertTrue(res.getIssues().stream().anyMatch(i -> "MISSING_PARENT".equals(i.getCategory()) && "o1".equals(i.getClientTempId())));
    }

    @Test
    void validateBatch_passesCleanBatch() {
        CadCommitRequestDto req = CadCommitRequestDto.builder()
                .nodes(List.of(
                        CadCommitRequestDto.CadDraftNodePayload.builder().clientTempId("p1").kind("POLE").code("POLE-01").lng(107.6).lat(-6.9).build()
                ))
                .zones(List.of(
                        CadCommitRequestDto.CadDraftZonePayload.builder().clientTempId("z1").code("ZN-01")
                                .coordinates(List.of(new double[]{0, 0}, new double[]{1, 0}, new double[]{1, 1})).build()
                ))
                .build();

        CadValidationDto res = service.validateBatch(wsId, req);
        assertTrue(res.isValid());
        assertEquals(0, res.getErrorCount());
    }

    @Test
    void validateBatch_warnsOnIncompatibleParentKind() {
        CadCommitRequestDto req = CadCommitRequestDto.builder()
                .nodes(List.of(
                        CadCommitRequestDto.CadDraftNodePayload.builder().clientTempId("p1").kind("POLE").code("POLE-01").lng(107.6).lat(-6.9).build(),
                        CadCommitRequestDto.CadDraftNodePayload.builder().clientTempId("o1").kind("ODP").code("ODP-01").lng(107.6).lat(-6.9)
                                .parentRefId("p1").parentRefCode("POLE-01").build()
                ))
                .build();

        CadValidationDto res = service.validateBatch(wsId, req);
        assertTrue(res.isValid());
        assertEquals(0, res.getErrorCount());
        assertEquals(1, res.getWarningCount());
        assertTrue(res.getIssues().stream().anyMatch(i -> "INVALID_PARENT".equals(i.getCategory()) && "o1".equals(i.getClientTempId())));
    }

    @Test
    void findWorkflowBlockingConflicts_blocksEmptyAndCrossWorkspaceDuplicate() {
        Organization org = new Organization();
        org.setId(orgId);
        Project project = new Project();
        project.setId(projectId);

        CadDesignWorkspace emptyWs = CadDesignWorkspace.builder()
                .id(wsId).organization(org).project(project).code("DES-EMPTY").draftJson("[]").build();
        assertFalse(service.findWorkflowBlockingConflicts(emptyWs).isEmpty());

        CadDesignWorkspace otherApproved = CadDesignWorkspace.builder()
                .id(UUID.randomUUID()).organization(org).project(project).code("DES-ORIG").status("APPROVED")
                .draftJson("[{\"kind\":\"odp\",\"code\":\"ODP-CAD-2012\"}]").build();
        when(workspaceRepository.findByOrganizationIdAndProjectIdOrderByUpdatedAtDesc(orgId, projectId))
                .thenReturn(List.of(otherApproved));

        CadDesignWorkspace cloneWs = CadDesignWorkspace.builder()
                .id(wsId).organization(org).project(project).code("DES-CLONE").status("DRAFT")
                .draftJson("[{\"kind\":\"odp\",\"code\":\"ODP-CAD-2012\"}]").build();
        List<String> conflicts = service.findWorkflowBlockingConflicts(cloneWs);
        assertEquals(1, conflicts.size());
        assertTrue(conflicts.get(0).contains("DES-ORIG"));
    }
}
