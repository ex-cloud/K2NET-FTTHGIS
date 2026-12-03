package com.company.ftthgis.security;

import com.company.ftthgis.api.file.FileController;
import com.company.ftthgis.api.network.MvtController;
import com.company.ftthgis.config.security.WebhookSecurityValidator;
import com.company.ftthgis.domain.network.entity.ODP;
import com.company.ftthgis.domain.network.repository.NetworkNodeRepository;
import com.company.ftthgis.domain.network.repository.ODPRepository;
import com.company.ftthgis.domain.network.service.OLTService;
import com.company.ftthgis.domain.tenant.entity.Project;
import com.company.ftthgis.domain.tenant.repository.ProjectRepository;
import com.company.ftthgis.service.ProjectQuotaService;
import com.company.ftthgis.service.SsoIdpHealthProbeService;
import com.company.ftthgis.service.SsoUrlSafetyValidator;
import com.company.ftthgis.service.network.ImportService;
import com.company.ftthgis.service.organization.OrganizationDataExportService;
import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.persistence.EntityManager;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.test.util.ReflectionTestUtils;
import org.springframework.web.client.RestTemplate;

import java.io.ByteArrayInputStream;
import java.net.InetAddress;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.*;

/**
 * Fase 5 Security Regression Tests (`BUG-SEC-F5-04`..`F5-10`):
 * Covers MVT bounds & cross-project checks, GeoJSON cross-project overwrite & SRID allowlist,
 * IPv6 SSRF special ranges, Keycloak internal URL path confinement, OLT mesh IP policy,
 * legacy SVG sandbox CSP, and KML XML escaping.
 */
@ExtendWith(MockitoExtension.class)
class Fase5InjectionSsrfUploadSecurityTest {

    @Mock private NetworkNodeRepository nodeRepository;
    @Mock private ODPRepository odpRepository;
    @Mock private ProjectRepository projectRepository;
    @Mock private ProjectQuotaService projectQuotaService;
    @Mock private EntityManager entityManager;
    @Mock private RestTemplate restTemplate;

    @Test
    void webhookAndSsoValidatorsBlockSpecialIpv6Ranges() throws Exception {
        WebhookSecurityValidator webhookValidator = new WebhookSecurityValidator();
        SsoUrlSafetyValidator ssoValidator = new SsoUrlSafetyValidator();

        String[] restrictedIpv6 = {
                "::1",
                "fc00::1",
                "fe80::1",
                "64:ff9b::7f00:1",      // NAT64 -> 127.0.0.1
                "2002:7f00:0001::1",    // 6to4 -> 127.0.0.1
                "2001:0000::1",         // Teredo
                "100::1",               // Discard-only
                "::ffff:0:127.0.0.1"    // SIIT
        };

        for (String addrStr : restrictedIpv6) {
            InetAddress addr = InetAddress.getByName(addrStr);
            assertTrue(webhookValidator.isRestrictedIp(addr),
                    "WebhookSecurityValidator must block restricted IPv6: " + addrStr);
            assertThrows(IllegalArgumentException.class,
                    () -> ssoValidator.validateAndResolve("https://[" + addrStr + "]/oidc", false, null),
                    "SsoUrlSafetyValidator must reject restricted IPv6: " + addrStr);
        }
    }

    @Test
    void ssoHealthProbeOnlyMapsKeycloakRealmsPathNotAdminOrPrefixSpoof() {
        SsoIdpHealthProbeService probeService = new SsoIdpHealthProbeService(
                null, new SsoUrlSafetyValidator(), new ObjectMapper(), null, null, null, null, null
        );
        ReflectionTestUtils.setField(probeService, "keycloakPublicUrl", "https://auth-gis.kdua.net");
        ReflectionTestUtils.setField(probeService, "keycloakInternalUrl", "http://keycloak:8081");

        // Legitimate realm OIDC discovery path -> mapped internally
        assertEquals("http://keycloak:8081/realms/k2net-tenants/.well-known/openid-configuration",
                probeService.toInternalKeycloakUrl("https://auth-gis.kdua.net/realms/k2net-tenants/.well-known/openid-configuration"));

        // Admin API path -> MUST NOT be mapped internally
        String adminUrl = "https://auth-gis.kdua.net/admin/realms/master/users";
        assertEquals(adminUrl, probeService.toInternalKeycloakUrl(adminUrl));

        // Prefix spoofed host -> MUST NOT be mapped internally
        String spoofUrl = "https://auth-gis.kdua.net.evil.com/realms/k2net-tenants/.well-known/openid-configuration";
        assertEquals(spoofUrl, probeService.toInternalKeycloakUrl(spoofUrl));
    }

    @Test
    void oltTargetValidatorBlocksInternalMeshAndAllowsIspPrivateIps() {
        for (String blocked : new String[]{
                "127.0.0.1", "::1", "169.254.169.254", "172.18.0.5", "172.17.0.1",
                "ftth-postgres", "postgres", "keycloak", "kong", "localhost", "storage-gateway"
        }) {
            assertThrows(IllegalArgumentException.class, () -> OLTService.validateOltTargetHost(blocked),
                    "OLT target validator must block: " + blocked);
        }

        for (String allowed : new String[]{
                "10.10.20.5", "192.168.100.2", "100.110.205.50", "8.8.8.8", null, ""
        }) {
            assertDoesNotThrow(() -> OLTService.validateOltTargetHost(allowed),
                    "OLT target validator must permit ISP management IP: " + allowed);
        }
    }

    @Test
    void importServiceBlocksCrossProjectOverwriteAndInvalidSrid() throws Exception {
        UUID attackerProjectId = UUID.randomUUID();
        UUID victimProjectId = UUID.randomUUID();

        Project attackerProject = new Project();
        attackerProject.setId(attackerProjectId);
        attackerProject.setName("Attacker Project");

        Project victimProject = new Project();
        victimProject.setId(victimProjectId);

        ODP victimOdp = new ODP();
        victimOdp.setId(UUID.randomUUID());
        victimOdp.setCode("ODP-VICTIM-01");
        victimOdp.setProject(victimProject);
        victimOdp.setStatus("UP");

        when(projectRepository.findById(attackerProjectId)).thenReturn(Optional.of(attackerProject));
        when(nodeRepository.findByCode("ODP-VICTIM-01")).thenReturn(Optional.of(victimOdp));

        ImportService importService = new ImportService(
                nodeRepository, odpRepository, projectRepository, projectQuotaService, new ObjectMapper(), entityManager
        );

        String geoJson = """
                {
                  "type": "FeatureCollection",
                  "features": [{
                    "type": "Feature",
                    "geometry": { "type": "Point", "coordinates": [107.6, -6.9] },
                    "properties": { "code": "ODP-VICTIM-01" }
                  }]
                }
                """;
        Map<String, Object> summary = importService.processGeoJsonFromStream(
                attackerProjectId,
                new ByteArrayInputStream(geoJson.getBytes(StandardCharsets.UTF_8)),
                false,
                "{\"ODP-VICTIM-01\":\"OVERWRITE\"}"
        );

        verify(nodeRepository, never()).delete(any());
        assertEquals(0, summary.get("importedNodes"));
        assertEquals(1, summary.get("ignoredNodes"));

        String badSridGeoJson = """
                {
                  "type": "FeatureCollection",
                  "crs": { "properties": { "name": "urn:ogc:def:crs:EPSG::999999" } },
                  "features": []
                }
                """;
        assertThrows(IllegalArgumentException.class, () -> importService.processGeoJsonFromStream(
                attackerProjectId,
                new ByteArrayInputStream(badSridGeoJson.getBytes(StandardCharsets.UTF_8)),
                true,
                null
        ));
    }

    @Test
    void mvtControllerRejectsInvalidZoomAndTileCoords() {
        MvtController controller = new MvtController();
        assertEquals(HttpStatus.BAD_REQUEST, controller.getMvt(-1, 0, 0, null, null).getStatusCode());
        assertEquals(HttpStatus.BAD_REQUEST, controller.getMvt(25, 0, 0, null, null).getStatusCode());
        assertEquals(HttpStatus.BAD_REQUEST, controller.getMvt(2, 10, 0, null, null).getStatusCode());
    }

    @Test
    void legacyFileControllerEnforcesSandboxCspOnSvg() {
        FileController fileController = new FileController(restTemplate, null, null, null);
        ReflectionTestUtils.setField(fileController, "minioEndpoint", "http://minio:9000");

        when(restTemplate.getForEntity(any(URI.class), eq(byte[].class)))
                .thenReturn(ResponseEntity.ok("<svg></svg>".getBytes(StandardCharsets.UTF_8)));

        ResponseEntity<byte[]> resp = fileController.viewPublicFile("public-contents", "tenants/ops/logo.svg");
        assertEquals(HttpStatus.OK, resp.getStatusCode());
        assertEquals("nosniff", resp.getHeaders().getFirst("X-Content-Type-Options"));
        String csp = resp.getHeaders().getFirst("Content-Security-Policy");
        assertNotNull(csp);
        assertTrue(csp.contains("sandbox"), "SVG response must enforce CSP sandbox");
    }

    @Test
    void kmlXmlEscapingNeutralizesTagInjection() {
        String escaped = OrganizationDataExportService.escapeXml("ISP <script>alert('x')</script> & \"co\"");
        assertEquals("ISP &lt;script&gt;alert(&apos;x&apos;)&lt;/script&gt; &amp; &quot;co&quot;", escaped);
    }
}
