package com.company.ftthgis.domain.storage.service;

import com.company.ftthgis.config.tenant.OrganizationContext;
import com.company.ftthgis.domain.storage.dto.TenantFileManagerDtos.*;
import com.company.ftthgis.domain.storage.entity.TenantFileMetadata;
import com.company.ftthgis.domain.storage.repository.TenantFileMetadataRepository;
import com.company.ftthgis.domain.tenant.entity.Organization;
import com.company.ftthgis.domain.tenant.repository.OrganizationRepository;
import com.company.ftthgis.domain.tenant.repository.ProjectRepository;
import com.company.ftthgis.service.FileStorageService;
import com.company.ftthgis.service.ProjectQuotaService;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.web.client.RestTemplate;
import org.springframework.web.server.ResponseStatusException;

import java.io.ByteArrayOutputStream;
import java.nio.charset.StandardCharsets;
import java.util.*;
import java.util.zip.ZipEntry;
import java.util.zip.ZipOutputStream;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.*;

@ExtendWith(MockitoExtension.class)
class TenantFileManagerServiceTest {

    @Mock private TenantFileMetadataRepository metadataRepository;
    @Mock private OrganizationRepository organizationRepository;
    @Mock private ProjectRepository projectRepository;
    @Mock private ProjectQuotaService projectQuotaService;
    @Mock private FileStorageService fileStorageService;
    @Mock private RestTemplate restTemplate;
    @Mock private JdbcTemplate jdbcTemplate;

    private final ObjectMapper objectMapper = new ObjectMapper();
    private UUID orgId;
    private Organization org;

    @BeforeEach
    void setUp() {
        orgId = UUID.randomUUID();
        OrganizationContext.setOrganizationId(orgId);
        org = new Organization();
        org.setId(orgId);
        org.setSlug("ops");
    }

    @AfterEach
    void tearDown() {
        OrganizationContext.clear();
    }

    private TenantFileManagerService buildStubService(
            List<TenantFileManagerService.GatewayObjectRecord> gatewayObjects,
            Map<String, String> activeRefs,
            List<String> deletedCapture
    ) {
        return new TenantFileManagerService(
                metadataRepository,
                organizationRepository,
                projectRepository,
                projectQuotaService,
                fileStorageService,
                restTemplate,
                objectMapper,
                jdbcTemplate,
                null
        ) {
            @Override
            List<GatewayObjectRecord> fetchObjectsFromGateway(String slug) {
                return gatewayObjects;
            }

            @Override
            Map<String, String> loadActiveDbReferences(UUID oId) {
                return activeRefs;
            }

            @Override
            GatewayUploadResult forwardUploadToGateway(String slug, String gatewayFolder, String originalName, byte[] rawBytes) {
                return new GatewayUploadResult(gatewayFolder + "/123_" + originalName, rawBytes.length);
            }

            @Override
            void deleteSingleFromGateway(String slug, String cleanKey) {
                deletedCapture.add(cleanKey);
            }

            @Override
            void batchDeleteFromGateway(String slug, List<String> cleanKeys) {
                deletedCapture.addAll(cleanKeys);
            }

            @Override
            String createFolderInGateway(String slug, String folder) {
                return folder;
            }

            @Override
            String moveSingleInGateway(String slug, String sourceKey, String targetFolder) {
                String name = sourceKey.substring(sourceKey.lastIndexOf('/') + 1);
                return "tenants/" + slug + "/" + targetFolder + "/" + name;
            }
        };
    }

    @Test
    void validateTenantObjectKey_enforcesIsolationAndTraversal() {
        assertThat(TenantFileManagerService.validateTenantObjectKey("ops", "tenants/ops/documents/legal/pks.pdf", false))
                .isEqualTo("tenants/ops/documents/legal/pks.pdf");

        assertThatThrownBy(() -> TenantFileManagerService.validateTenantObjectKey("ops", "tenants/victim/documents/pks.pdf", false))
                .isInstanceOf(ResponseStatusException.class)
                .satisfies(e -> assertThat(((ResponseStatusException) e).getStatusCode()).isEqualTo(HttpStatus.FORBIDDEN));

        assertThatThrownBy(() -> TenantFileManagerService.validateTenantObjectKey("ops", "tenants/ops-evil/documents/pks.pdf", false))
                .isInstanceOf(ResponseStatusException.class)
                .satisfies(e -> assertThat(((ResponseStatusException) e).getStatusCode()).isEqualTo(HttpStatus.FORBIDDEN));

        assertThatThrownBy(() -> TenantFileManagerService.validateTenantObjectKey("ops", "tenants/ops/../../db-backups/a.sql", false))
                .isInstanceOf(ResponseStatusException.class)
                .satisfies(e -> assertThat(((ResponseStatusException) e).getStatusCode()).isEqualTo(HttpStatus.BAD_REQUEST));

        assertThatThrownBy(() -> TenantFileManagerService.validateTenantObjectKey("ops", "tenants/ops/documents/legal/.keep", false))
                .isInstanceOf(ResponseStatusException.class)
                .satisfies(e -> assertThat(((ResponseStatusException) e).getStatusCode()).isEqualTo(HttpStatus.BAD_REQUEST));
    }

    @Test
    void validateUploadedFileSecurity_blocksMaliciousAndAcceptsValidPdf() throws Exception {
        assertThatThrownBy(() -> TenantFileManagerService.validateUploadedFileSecurity(
                "evil.html", ".html", "text/html", "<html><script>alert(1)</script></html>".getBytes(StandardCharsets.UTF_8)))
                .isInstanceOf(ResponseStatusException.class);

        assertThatThrownBy(() -> TenantFileManagerService.validateUploadedFileSecurity(
                "fake.pdf", ".pdf", "application/pdf", "NOT_A_PDF_HEADER".getBytes(StandardCharsets.UTF_8)))
                .isInstanceOf(ResponseStatusException.class);

        // Zip-Slip archive test
        ByteArrayOutputStream baos = new ByteArrayOutputStream();
        try (ZipOutputStream zos = new ZipOutputStream(baos)) {
            zos.putNextEntry(new ZipEntry("../../evil.sh"));
            zos.write("echo pwn".getBytes(StandardCharsets.UTF_8));
            zos.closeEntry();
        }
        assertThatThrownBy(() -> TenantFileManagerService.validateUploadedFileSecurity(
                "slip.zip", ".zip", "application/zip", baos.toByteArray()))
                .isInstanceOf(ResponseStatusException.class);

        // Valid PDF passes
        TenantFileManagerService.validateUploadedFileSecurity(
                "contract.pdf", ".pdf", "application/pdf", "%PDF-1.7\n1 0 obj".getBytes(StandardCharsets.UTF_8));
    }

    @Test
    void listAndDelete_detectsInUseAndOrphanCorrectly() {
        when(organizationRepository.findById(orgId)).thenReturn(Optional.of(org));
        when(metadataRepository.findByOrganizationIdOrderByCreatedAtDesc(orgId)).thenReturn(List.of());

        String inUseKey = "tenants/ops/cad-annotations/pin1.webp";
        String orphanKey = "tenants/ops/cad-annotations/orphan.webp";
        String docKey = "tenants/ops/documents/legal/pks.pdf";

        List<TenantFileManagerService.GatewayObjectRecord> objects = List.of(
                new TenantFileManagerService.GatewayObjectRecord(inUseKey, "pin1.webp", "cad-annotations", 4096, "2026-12-21T10:00:00Z", "image/webp"),
                new TenantFileManagerService.GatewayObjectRecord(orphanKey, "orphan.webp", "cad-annotations", 2048, "2026-12-20T10:00:00Z", "image/webp"),
                new TenantFileManagerService.GatewayObjectRecord(docKey, "pks.pdf", "documents/legal", 8192, "2026-12-19T10:00:00Z", "application/pdf")
        );
        Map<String, String> refs = Map.of(inUseKey, "Survey Pin NOTE-1587");
        List<String> deleted = new ArrayList<>();

        TenantFileManagerService svc = buildStubService(objects, refs, deleted);

        VaultObjectListResponse listResp = svc.listObjects(null, null, null, null, false);
        assertThat(listResp.totalCount()).isEqualTo(3);
        assertThat(listResp.items()).anyMatch(i -> i.key().equals(inUseKey) && i.inUse() && !i.orphan() && "Survey Pin NOTE-1587".equals(i.referencedBy()));
        assertThat(listResp.items()).anyMatch(i -> i.key().equals(orphanKey) && !i.inUse() && i.orphan());
        assertThat(listResp.items()).anyMatch(i -> i.key().equals(docKey) && !i.inUse() && !i.orphan());

        // Single delete blocks inUse unless force=true
        assertThatThrownBy(() -> svc.deleteObject(inUseKey, false))
                .isInstanceOf(ResponseStatusException.class)
                .satisfies(e -> assertThat(((ResponseStatusException) e).getStatusCode()).isEqualTo(HttpStatus.CONFLICT));

        // Bulk delete with force=false skips inUse and deletes orphan
        when(metadataRepository.findByOrganizationIdAndObjectKeyIn(eq(orgId), any())).thenReturn(List.of());
        BulkDeleteFilesResponse bulkResp = svc.bulkDeleteObjects(new BulkDeleteFilesRequest(List.of(inUseKey, orphanKey), false));
        assertThat(bulkResp.deletedCount()).isEqualTo(1);
        assertThat(bulkResp.deletedKeys()).containsExactly(orphanKey);
        assertThat(bulkResp.skippedInUseKeys()).containsExactly(inUseKey);
        assertThat(deleted).containsExactly(orphanKey);
    }

    @Test
    void uploadObject_persistsMetadataWithSha256AndEnforcesQuota() {
        when(organizationRepository.findById(orgId)).thenReturn(Optional.of(org));
        when(fileStorageService.getTenantStorageUsageBytes("ops")).thenReturn(1024L);
        when(metadataRepository.findByOrganizationIdAndObjectKey(eq(orgId), any())).thenReturn(Optional.empty());
        when(metadataRepository.save(any(TenantFileMetadata.class))).thenAnswer(inv -> {
            TenantFileMetadata m = inv.getArgument(0);
            m.setId(UUID.randomUUID());
            return m;
        });

        TenantFileManagerService svc = buildStubService(List.of(), Map.of(), new ArrayList<>());
        byte[] pdfBytes = "%PDF-1.7\ncontract content".getBytes(StandardCharsets.UTF_8);
        MockMultipartFile file = new MockMultipartFile("file", "PKS-2026.pdf", "application/pdf", pdfBytes);

        VaultFileItemResponse resp = svc.uploadObject(file, "documents/legal", null, "PKS Dark Fiber 2026", "Kontrak resmi", List.of("legal", "pks"));

        assertThat(resp.key()).startsWith("tenants/ops/documents/legal/");
        assertThat(resp.displayName()).isEqualTo("PKS Dark Fiber 2026");
        assertThat(resp.sha256Checksum()).hasSize(64);
        assertThat(resp.tags()).containsExactly("legal", "pks");
        verify(projectQuotaService).assertCanUploadBytes(org, pdfBytes.length, 1024L);
    }

    @Test
    void createFolderAndMoveObjects_enforceCanonicalRootsAndBlockInUseMove() {
        when(organizationRepository.findById(orgId)).thenReturn(Optional.of(org));
        when(metadataRepository.findByOrganizationIdAndObjectKey(eq(orgId), any())).thenReturn(Optional.empty());

        String inUseKey = "tenants/ops/cad-annotations/pin1.webp";
        String docKey = "tenants/ops/documents/legal/pks.pdf";
        TenantFileManagerService svc = buildStubService(List.of(), Map.of(inUseKey, "Survey Pin NOTE-9578"), new ArrayList<>());

        CreateFolderResponse folderResp = svc.createFolder(new CreateFolderRequest("documents/legal", "PKS 2026"));
        assertThat(folderResp.folder()).isEqualTo("documents/legal/PKS-2026");
        assertThat(folderResp.category()).isEqualTo("LEGAL");

        // Single move of In-Use file must be blocked with 409 CONFLICT
        assertThatThrownBy(() -> svc.moveObjects(new MoveFilesRequest(List.of(inUseKey), "documents/technical")))
                .isInstanceOf(ResponseStatusException.class)
                .satisfies(e -> assertThat(((ResponseStatusException) e).getStatusCode()).isEqualTo(HttpStatus.CONFLICT));

        // Valid move of regular document succeeds
        MoveFilesResponse moveResp = svc.moveObjects(new MoveFilesRequest(List.of(docKey), "documents/legal/PKS-2026"));
        assertThat(moveResp.movedCount()).isEqualTo(1);
        assertThat(moveResp.newKeys()).containsExactly("tenants/ops/documents/legal/PKS-2026/pks.pdf");
    }
}
