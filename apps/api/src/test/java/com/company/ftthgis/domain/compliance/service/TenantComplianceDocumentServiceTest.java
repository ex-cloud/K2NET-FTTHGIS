package com.company.ftthgis.domain.compliance.service;

import com.company.ftthgis.config.tenant.OrganizationContext;
import com.company.ftthgis.domain.compliance.dto.ComplianceDocumentDtos.*;
import com.company.ftthgis.domain.compliance.entity.TenantComplianceDocument;
import com.company.ftthgis.domain.compliance.entity.TenantComplianceDocumentVersion;
import com.company.ftthgis.domain.compliance.repository.TenantComplianceDocumentRepository;
import com.company.ftthgis.domain.compliance.repository.TenantComplianceDocumentVersionRepository;
import com.company.ftthgis.domain.storage.dto.TenantFileManagerDtos.VaultFileItemResponse;
import com.company.ftthgis.domain.storage.service.TenantFileManagerService;
import com.company.ftthgis.domain.tenant.entity.Organization;
import com.company.ftthgis.domain.tenant.repository.OrganizationRepository;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.http.HttpStatus;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.web.server.ResponseStatusException;

import java.time.Instant;
import java.time.LocalDate;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

@ExtendWith(MockitoExtension.class)
class TenantComplianceDocumentServiceTest {

    @Mock private TenantComplianceDocumentRepository documentRepository;
    @Mock private TenantComplianceDocumentVersionRepository versionRepository;
    @Mock private OrganizationRepository organizationRepository;
    @Mock private TenantFileManagerService fileManagerService;

    private TenantComplianceDocumentService service;
    private UUID orgId;
    private Organization org;

    @BeforeEach
    void setUp() {
        service = new TenantComplianceDocumentService(
                documentRepository, versionRepository, organizationRepository, fileManagerService
        );
        orgId = UUID.randomUUID();
        org = Organization.builder()
                .id(orgId)
                .slug("isp-bandung")
                .name("ISP Bandung Fiber")
                .kycStatus("UNVERIFIED")
                .build();
        OrganizationContext.setOrganizationId(orgId);
    }

    @AfterEach
    void tearDown() {
        OrganizationContext.clear();
    }

    @Test
    void uploadByTenant_blocksPlatformOnlySlotWith403() {
        UUID docId = UUID.randomUUID();
        TenantComplianceDocument platformSlot = TenantComplianceDocument.builder()
                .id(docId)
                .organization(org)
                .docCode("SLA_COMMITMENT")
                .title("SLA Certificate")
                .category("LEGAL")
                .sourceParty("PLATFORM")
                .status("REQUIRED")
                .build();

        when(organizationRepository.findById(orgId)).thenReturn(Optional.of(org));
        when(documentRepository.findByIdAndOrganizationIdAndDeletedAtIsNull(docId, orgId))
                .thenReturn(Optional.of(platformSlot));

        MockMultipartFile pdf = new MockMultipartFile("file", "sla.pdf", "application/pdf", "%PDF-1.7 test".getBytes());

        assertThatThrownBy(() -> service.uploadByTenant(docId, pdf, null))
                .isInstanceOf(ResponseStatusException.class)
                .satisfies(e -> assertThat(((ResponseStatusException) e).getStatusCode()).isEqualTo(HttpStatus.FORBIDDEN));

        verifyNoInteractions(fileManagerService);
    }

    @Test
    void uploadByTenant_transitionsToPendingReviewAndRecordsImmutableVersion() {
        UUID docId = UUID.randomUUID();
        TenantComplianceDocument slot = TenantComplianceDocument.builder()
                .id(docId)
                .organization(org)
                .docCode("NIB_NPWP")
                .title("NIB & NPWP")
                .category("COMPLIANCE")
                .isMandatory(true)
                .sourceParty("TENANT")
                .status("REQUIRED")
                .currentVersion(0)
                .build();

        VaultFileItemResponse uploaded = new VaultFileItemResponse(
                UUID.randomUUID(),
                "tenants/isp-bandung/documents/compliance/123_nib.pdf",
                "123_nib.pdf",
                "NIB & NPWP",
                "documents/compliance",
                "COMPLIANCE",
                "application/pdf",
                2048L,
                "abcdef0123456789",
                null,
                List.of("b2b-kyc"),
                null,
                null,
                true,
                "B2B Compliance",
                false,
                true,
                "admin@isp.id",
                Instant.now()
        );

        when(organizationRepository.findById(orgId)).thenReturn(Optional.of(org));
        when(documentRepository.findByIdAndOrganizationIdAndDeletedAtIsNull(docId, orgId))
                .thenReturn(Optional.of(slot));
        when(fileManagerService.uploadObjectForOrganization(eq(org), any(), eq("documents/compliance"), any(), any(), anyList(), eq(true)))
                .thenReturn(uploaded);
        when(documentRepository.saveAndFlush(any())).thenAnswer(inv -> inv.getArgument(0));
        when(documentRepository.findByOrganizationIdAndDeletedAtIsNullOrderByIsMandatoryDescCreatedAtAscDocCodeAsc(orgId))
                .thenReturn(List.of(slot));
        when(versionRepository.findByDocumentIdOrderByVersionNumberDesc(docId)).thenReturn(List.of());

        MockMultipartFile pdf = new MockMultipartFile("file", "nib.pdf", "application/pdf", "%PDF-1.7 test".getBytes());
        ComplianceDocumentDto dto = service.uploadByTenant(docId, pdf, "Uploaded NIB 2026");

        assertThat(dto.status()).isEqualTo("PENDING_REVIEW");
        assertThat(dto.currentVersion()).isEqualTo(1);
        assertThat(dto.sha256Checksum()).isEqualTo("abcdef0123456789");
        assertThat(org.getKycStatus()).isEqualTo("PENDING_REVIEW");
        verify(versionRepository).save(any(TenantComplianceDocumentVersion.class));
    }

    @Test
    void verifyAndRequestRevision_enforceRulesAndRecalculateKycStatus() {
        UUID docId = UUID.randomUUID();
        TenantComplianceDocument slot = TenantComplianceDocument.builder()
                .id(docId)
                .organization(org)
                .docCode("NIB_NPWP")
                .title("NIB & NPWP")
                .category("COMPLIANCE")
                .isMandatory(true)
                .sourceParty("TENANT")
                .status("PENDING_REVIEW")
                .currentVersion(1)
                .objectKey("tenants/isp-bandung/documents/compliance/123_nib.pdf")
                .build();

        when(organizationRepository.findBySlug("isp-bandung")).thenReturn(Optional.of(org));
        when(documentRepository.findByIdAndOrganizationIdAndDeletedAtIsNull(docId, orgId))
                .thenReturn(Optional.of(slot));
        when(documentRepository.saveAndFlush(any())).thenAnswer(inv -> inv.getArgument(0));
        when(documentRepository.findByOrganizationIdAndDeletedAtIsNullOrderByIsMandatoryDescCreatedAtAscDocCodeAsc(orgId))
                .thenReturn(List.of(slot));
        when(versionRepository.findByDocumentIdAndVersionNumber(docId, 1)).thenReturn(Optional.empty());
        when(versionRepository.findByDocumentIdOrderByVersionNumberDesc(docId)).thenReturn(List.of());

        // 1. Request revision requires non-blank reason
        assertThatThrownBy(() -> service.requestRevision("isp-bandung", docId, new RequestRevisionPayload("   ", null)))
                .isInstanceOf(ResponseStatusException.class)
                .satisfies(e -> assertThat(((ResponseStatusException) e).getStatusCode()).isEqualTo(HttpStatus.BAD_REQUEST));

        ComplianceDocumentDto rev = service.requestRevision("isp-bandung", docId, new RequestRevisionPayload("NPWP buram", LocalDate.now().plusDays(7)));
        assertThat(rev.status()).isEqualTo("REVISION_REQUIRED");
        assertThat(org.getKycStatus()).isEqualTo("ACTION_REQUIRED");

        // 2. Verify transitions to VERIFIED and marks org KYC_VERIFIED
        ComplianceDocumentDto verified = service.verifyDocument("isp-bandung", docId, new VerifyDocumentPayload(LocalDate.now().plusYears(1), "Sah"));
        assertThat(verified.status()).isEqualTo("VERIFIED");
        assertThat(org.getKycStatus()).isEqualTo("KYC_VERIFIED");
        assertThat(org.getKycVerifiedAt()).isNotNull();
    }

    @Test
    void computeKycStatus_handlesAllAggregationCasesAccurately() {
        TenantComplianceDocument req = TenantComplianceDocument.builder().isMandatory(true).status("REQUIRED").build();
        TenantComplianceDocument pend = TenantComplianceDocument.builder().isMandatory(true).status("PENDING_REVIEW").build();
        TenantComplianceDocument ver = TenantComplianceDocument.builder().isMandatory(true).status("VERIFIED").build();
        TenantComplianceDocument rev = TenantComplianceDocument.builder().isMandatory(true).status("REVISION_REQUIRED").build();

        assertThat(TenantComplianceDocumentService.computeKycStatus(List.of(req))).isEqualTo("UNVERIFIED");
        assertThat(TenantComplianceDocumentService.computeKycStatus(List.of(pend))).isEqualTo("PENDING_REVIEW");
        assertThat(TenantComplianceDocumentService.computeKycStatus(List.of(pend, req))).isEqualTo("PENDING_REVIEW");
        assertThat(TenantComplianceDocumentService.computeKycStatus(List.of(ver, req))).isEqualTo("UNVERIFIED");
        assertThat(TenantComplianceDocumentService.computeKycStatus(List.of(ver, rev))).isEqualTo("ACTION_REQUIRED");
        assertThat(TenantComplianceDocumentService.computeKycStatus(List.of(ver))).isEqualTo("KYC_VERIFIED");
    }
}
