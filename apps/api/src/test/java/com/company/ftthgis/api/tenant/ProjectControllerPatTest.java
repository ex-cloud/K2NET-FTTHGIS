package com.company.ftthgis.api.tenant;

import com.company.ftthgis.config.security.ApiTokenPrincipal;
import com.company.ftthgis.domain.tenant.entity.Project;
import com.company.ftthgis.domain.tenant.repository.ProjectRepository;
import com.company.ftthgis.domain.user.repository.UserRepository;
import com.company.ftthgis.service.ProjectService;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.context.SecurityContextHolder;

import java.util.List;
import java.util.Set;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
class ProjectControllerPatTest {

    @Mock
    private ProjectRepository projectRepository;
    @Mock
    private ProjectService projectService;
    @Mock
    private UserRepository userRepository;

    @AfterEach
    void tearDown() {
        SecurityContextHolder.clearContext();
    }

    @Test
    void getProjectsByOrgSupportsPatAndServiceAccountPrincipals() {
        ProjectController controller = new ProjectController(projectRepository, projectService, userRepository);
        UUID orgId = UUID.randomUUID();
        UUID ownerId = UUID.randomUUID();
        Project p = new Project();
        p.setName("FTTH Cluster A");

        when(projectRepository.findByOrganizationSlugAndUserId("ops", ownerId)).thenReturn(List.of(p));
        when(projectRepository.findByOrganizationSlug("ops")).thenReturn(List.of(p));

        ApiTokenPrincipal patPrincipal = new ApiTokenPrincipal(
                UUID.randomUUID(), "PAT", orgId, "ops", ownerId, "CLI PAT", Set.of("projects:read"), null
        );
        SecurityContextHolder.getContext().setAuthentication(
                new UsernamePasswordAuthenticationToken(patPrincipal, null, List.of(() -> "projects.view"))
        );

        ResponseEntity<List<Project>> patResp = controller.getProjectsByOrg("ops");
        assertEquals(HttpStatus.OK, patResp.getStatusCode());
        assertNotNull(patResp.getBody());
        assertEquals(1, patResp.getBody().size());

        ApiTokenPrincipal svcPrincipal = new ApiTokenPrincipal(
                UUID.randomUUID(), "SERVICE_ACCOUNT", orgId, "ops", null, "Billing Key", Set.of("projects:read"), null
        );
        SecurityContextHolder.getContext().setAuthentication(
                new UsernamePasswordAuthenticationToken(svcPrincipal, null, List.of(() -> "projects.view"))
        );

        ResponseEntity<List<Project>> svcResp = controller.getProjectsByOrg("ops");
        assertEquals(HttpStatus.OK, svcResp.getStatusCode());
        assertNotNull(svcResp.getBody());
        assertEquals(1, svcResp.getBody().size());
    }
}
