package com.company.ftthgis.domain.storage.service;

import com.company.ftthgis.config.tenant.OrganizationContext;
import com.company.ftthgis.domain.storage.dto.TenantFileManagerDtos.*;
import com.company.ftthgis.domain.storage.entity.TenantFileMetadata;
import com.company.ftthgis.domain.storage.entity.TenantFileTrash;
import com.company.ftthgis.domain.storage.entity.TenantVaultRetentionPolicy;
import com.company.ftthgis.domain.storage.repository.TenantFileMetadataRepository;
import com.company.ftthgis.domain.storage.repository.TenantFileTrashRepository;
import com.company.ftthgis.domain.storage.repository.TenantVaultRetentionPolicyRepository;
import com.company.ftthgis.domain.tenant.entity.Organization;
import com.company.ftthgis.domain.tenant.repository.OrganizationRepository;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.http.HttpStatus;
import org.springframework.web.client.RestTemplate;
import org.springframework.web.server.ResponseStatusException;

import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.*;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.*;

@ExtendWith(MockitoExtension.class)
class TenantFileTrashServiceTest {

    @Mock private TenantFileTrashRepository trashRepository;
    @Mock private TenantVaultRetentionPolicyRepository policyRepository;
    @Mock private TenantFileMetadataRepository metadataRepository;
    @Mock private OrganizationRepository organizationRepository;
    @Mock private RestTemplate restTemplate;

    private final ObjectMapper objectMapper = new ObjectMapper();
    private UUID orgId;
    private Organization org;

    @BeforeEach
    void setUp() {
        orgId = UUID.randomUUID();
        OrganizationContext.setOrganizationId(orgId);
        org = Organization.builder().id(orgId).slug("ops").name("K2NET OPS").build();
    }

    @AfterEach
    void tearDown() {
        OrganizationContext.clear();
    }

    private TenantFileTrashService buildStubService(List<String> purgedCapture) {
        return new TenantFileTrashService(
                trashRepository,
                policyRepository,
                metadataRepository,
                organizationRepository,
                restTemplate,
                objectMapper
        ) {
            @Override
            GatewayMoveTrashResult moveObjectToTrashInGateway(String slug, String sourceKey, String trashId) {
                String fileName = sourceKey.substring(sourceKey.lastIndexOf('/') + 1);
                String folder = sourceKey.substring(("tenants/" + slug + "/").length(), sourceKey.lastIndexOf('/'));
                return new GatewayMoveTrashResult(
                        sourceKey,
                        "tenants/" + slug + "/.trash/" + trashId + "/" + fileName,
                        fileName,
                        folder,
                        4096L,
                        "application/pdf",
                        "sha256deadbeef00112233445566778899"
                );
            }

            @Override
            GatewayRestoreTrashResult restoreObjectFromTrashInGateway(
                    String slug, String trashKey, String targetFolder, String preferredFileName, String expectedSha256
            ) {
                return new GatewayRestoreTrashResult(
                        trashKey,
                        "tenants/" + slug + "/" + targetFolder + "/" + preferredFileName,
                        targetFolder,
                        preferredFileName,
                        expectedSha256 != null ? expectedSha256 : "sha256deadbeef00112233445566778899",
                        true,
                        false
                );
            }

            @Override
            void purgeTrashObjectInGateway(String slug, String trashKey) {
                purgedCapture.add(trashKey);
            }
        };
    }

    @Test
    void quarantineObjectToTrash_appliesTieredRetentionByCategory() {
        TenantFileTrashService service = buildStubService(new ArrayList<>());
        TenantVaultRetentionPolicy policy = TenantVaultRetentionPolicy.builder()
                .organization(org)
                .legalComplianceDays(90)
                .technicalBillingDays(30)
                .mediaExportsDays(14)
                .build();
        when(policyRepository.findByOrganizationId(orgId)).thenReturn(Optional.of(policy));
        when(trashRepository.saveAndFlush(any())).thenAnswer(inv -> inv.getArgument(0));

        TenantFileTrash legalTrash = service.quarantineObjectToTrash(
                org, "ops", "tenants/ops/documents/legal/pks.pdf", Optional.empty(), null, null, "FILE", "Test"
        );
        assertThat(legalTrash.getRetentionDays()).isEqualTo(90);
        assertThat(legalTrash.getCategory()).isEqualTo("LEGAL");
        assertThat(legalTrash.getTrashObjectKey()).startsWith("tenants/ops/.trash/");

        TenantFileTrash mediaTrash = service.quarantineObjectToTrash(
                org, "ops", "tenants/ops/exports/report.csv", Optional.empty(), null, null, "FILE", "Test"
        );
        assertThat(mediaTrash.getRetentionDays()).isEqualTo(14);
        assertThat(mediaTrash.getCategory()).isEqualTo("EXPORTS");
    }

    @Test
    void restoreItem_verifiesSha256AndRestoresMetadata() {
        TenantFileTrashService service = buildStubService(new ArrayList<>());
        UUID trashId = UUID.randomUUID();
        TenantFileTrash row = TenantFileTrash.builder()
                .id(trashId)
                .organization(org)
                .originalObjectKey("tenants/ops/documents/technical/hld.pdf")
                .trashObjectKey("tenants/ops/.trash/abc12345/hld.pdf")
                .originalFolder("documents/technical")
                .displayName("HLD Cluster Dago")
                .fileName("hld.pdf")
                .category("TECHNICAL")
                .contentType("application/pdf")
                .sizeBytes(2048L)
                .sha256Checksum("sha256deadbeef00112233445566778899")
                .status("IN_TRASH")
                .deletedBy("admin@kdua.net")
                .deletedAt(Instant.now())
                .purgeAfterAt(Instant.now().plus(30, ChronoUnit.DAYS))
                .build();

        when(organizationRepository.findById(orgId)).thenReturn(Optional.of(org));
        when(trashRepository.findByIdAndOrganizationIdAndStatus(trashId, orgId, "IN_TRASH"))
                .thenReturn(Optional.of(row));
        when(trashRepository.saveAndFlush(any())).thenAnswer(inv -> inv.getArgument(0));
        when(metadataRepository.findByOrganizationIdAndObjectKey(eq(orgId), any()))
                .thenReturn(Optional.empty());
        when(metadataRepository.save(any())).thenAnswer(inv -> inv.getArgument(0));

        RestoreTrashResponse res = service.restoreItem(trashId);
        assertThat(res.sha256Verified()).isTrue();
        assertThat(res.restoredKey()).isEqualTo("tenants/ops/documents/technical/hld.pdf");
        assertThat(row.getStatus()).isEqualTo("RESTORED");
        verify(metadataRepository).save(any(TenantFileMetadata.class));
    }

    @Test
    void updateRetentionPolicy_validatesMinMaxBoundsAndPersists() {
        TenantFileTrashService service = buildStubService(new ArrayList<>());
        when(organizationRepository.findById(orgId)).thenReturn(Optional.of(org));

        assertThatThrownBy(() -> service.updateRetentionPolicy(new UpdateVaultRetentionPolicyRequest(10, 30, 14)))
                .isInstanceOf(ResponseStatusException.class)
                .satisfies(e -> assertThat(((ResponseStatusException) e).getStatusCode()).isEqualTo(HttpStatus.BAD_REQUEST));

        when(policyRepository.findByOrganizationId(orgId)).thenReturn(Optional.empty());
        when(policyRepository.saveAndFlush(any())).thenAnswer(inv -> inv.getArgument(0));

        VaultRetentionPolicyDto updated = service.updateRetentionPolicy(new UpdateVaultRetentionPolicyRequest(120, 45, 21));
        assertThat(updated.legalComplianceDays()).isEqualTo(120);
        assertThat(updated.technicalBillingDays()).isEqualTo(45);
        assertThat(updated.mediaExportsDays()).isEqualTo(21);
    }

    @Test
    void purgeExpiredTrashItems_purgesOnlyDueItems() {
        List<String> purgedCapture = new ArrayList<>();
        TenantFileTrashService service = buildStubService(purgedCapture);
        TenantFileTrash due = TenantFileTrash.builder()
                .id(UUID.randomUUID())
                .organization(org)
                .trashObjectKey("tenants/ops/.trash/exp12345/old.pdf")
                .originalObjectKey("tenants/ops/exports/old.pdf")
                .originalFolder("exports")
                .displayName("old.pdf")
                .fileName("old.pdf")
                .sizeBytes(1024L)
                .status("IN_TRASH")
                .deletedBy("admin@kdua.net")
                .deletedAt(Instant.now().minus(20, ChronoUnit.DAYS))
                .purgeAfterAt(Instant.now().minus(1, ChronoUnit.HOURS))
                .build();

        when(trashRepository.findExpiredInTrashWithOrg(any())).thenReturn(List.of(due));
        when(trashRepository.saveAndFlush(any())).thenAnswer(inv -> inv.getArgument(0));

        int count = service.purgeExpiredTrashItems();
        assertThat(count).isEqualTo(1);
        assertThat(due.getStatus()).isEqualTo("PURGED");
        assertThat(due.getPurgedBy()).isEqualTo("system-trash-janitor");
        assertThat(purgedCapture).containsExactly("tenants/ops/.trash/exp12345/old.pdf");
    }
}
