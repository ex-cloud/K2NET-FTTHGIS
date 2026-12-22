package com.company.ftthgis.domain.compliance.service;

import com.company.ftthgis.config.logging.AuditRequired;
import com.company.ftthgis.config.tenant.AuditContext;
import com.company.ftthgis.config.tenant.OrganizationContext;
import com.company.ftthgis.domain.compliance.dto.ComplianceDocumentDtos.*;
import com.company.ftthgis.domain.compliance.entity.TenantComplianceDocument;
import com.company.ftthgis.domain.compliance.entity.TenantComplianceDocumentVersion;
import com.company.ftthgis.domain.compliance.repository.TenantComplianceDocumentRepository;
import com.company.ftthgis.domain.compliance.repository.TenantComplianceDocumentVersionRepository;
import com.company.ftthgis.domain.storage.dto.TenantFileManagerDtos.FileBinaryPayload;
import com.company.ftthgis.domain.storage.dto.TenantFileManagerDtos.VaultFileItemResponse;
import com.company.ftthgis.domain.storage.service.TenantFileManagerService;
import com.company.ftthgis.domain.tenant.entity.Organization;
import com.company.ftthgis.domain.tenant.repository.OrganizationRepository;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.dao.OptimisticLockingFailureException;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.util.StringUtils;
import org.springframework.web.multipart.MultipartFile;
import org.springframework.web.server.ResponseStatusException;

import java.time.Instant;
import java.time.LocalDate;
import java.util.*;

@Service
@Slf4j
@RequiredArgsConstructor
@Transactional
public class TenantComplianceDocumentService {

    public static final int EXPIRING_SOON_DAYS = 30;

    private static final Set<String> VALID_CATEGORIES = Set.of("LEGAL", "TECHNICAL", "COMPLIANCE", "BILLING");
    private static final Set<String> VALID_SOURCE_PARTIES = Set.of("TENANT", "PLATFORM", "BOTH");
    private static final Set<String> STANDARD_SLOTS = Set.of(
            "NIB_NPWP", "ISP_LICENSE", "MOU_SAAS", "BAST_ONBOARDING", "SLA_COMMITMENT"
    );

    private record StandardSlotSpec(
            String docCode,
            String title,
            String category,
            boolean mandatory,
            String sourceParty,
            String instructions
    ) {
    }

    private static final List<StandardSlotSpec> STANDARD_CHECKLIST = List.of(
            new StandardSlotSpec(
                    "NIB_NPWP",
                    "NIB (OSS RBA) & NPWP Badan Usaha",
                    "COMPLIANCE",
                    true,
                    "TENANT",
                    "Unggah salinan PDF/gambar NIB OSS RBA dan NPWP badan usaha (PT/CV) yang masih berlaku."
            ),
            new StandardSlotSpec(
                    "ISP_LICENSE",
                    "Izin Penyelenggaraan ISP / JARTAP / KSO",
                    "COMPLIANCE",
                    true,
                    "TENANT",
                    "Unggah salinan SK Izin Penyelenggaraan Jaringan/Jasa Internet (KOMDIGI) atau perjanjian KSO resmi."
            ),
            new StandardSlotSpec(
                    "MOU_SAAS",
                    "Partnership Agreement (MoU / MSA SaaS K2NET)",
                    "LEGAL",
                    true,
                    "BOTH",
                    "Perjanjian kerja sama SaaS K2NET FTTH GIS yang telah ditandatangani kedua belah pihak."
            ),
            new StandardSlotSpec(
                    "BAST_ONBOARDING",
                    "Handover Certificate (BAST Onboarding NOC)",
                    "TECHNICAL",
                    true,
                    "PLATFORM",
                    "Berita Acara Serah Terima integrasi awal NOC, OLT/RADIUS, dan kesiapan operasional."
            ),
            new StandardSlotSpec(
                    "SLA_COMMITMENT",
                    "SLA & Uptime Guarantee Tier Certificate",
                    "LEGAL",
                    true,
                    "PLATFORM",
                    "Dokumen jaminan Service Level Agreement resmi sesuai paket langganan aktif."
            )
    );

    private final TenantComplianceDocumentRepository documentRepository;
    private final TenantComplianceDocumentVersionRepository versionRepository;
    private final OrganizationRepository organizationRepository;
    private final TenantFileManagerService fileManagerService;

    // -------------------------------------------------------------------------
    // Read & Checklist Seeding (Tenant Plane + Control Plane)
    // -------------------------------------------------------------------------

    public OrganizationComplianceSummaryDto getSummaryForCurrentTenant() {
        Organization org = requireCurrentTenantOrg();
        return loadAndComputeSummary(org);
    }

    public OrganizationComplianceSummaryDto getSummaryForSystemBySlug(String slug) {
        Organization org = requireOrgBySlug(slug);
        return loadAndComputeSummary(org);
    }

    @Transactional(readOnly = true)
    public List<PendingKycReviewItemDto> listAllPendingReviews() {
        return documentRepository.findAllByStatusWithOrg("PENDING_REVIEW").stream()
                .map(d -> new PendingKycReviewItemDto(
                        d.getId(),
                        d.getOrganization().getId(),
                        d.getOrganization().getSlug(),
                        d.getOrganization().getName(),
                        d.getDocCode(),
                        d.getTitle(),
                        d.getCategory(),
                        d.getCurrentVersion() != null ? d.getCurrentVersion() : 0,
                        d.getFileName(),
                        d.getUploadedBy(),
                        d.getUploadedAt()
                ))
                .toList();
    }

    public void ensureStandardChecklistSeeded(Organization org) {
        List<TenantComplianceDocument> existing =
                documentRepository.findByOrganizationIdAndDeletedAtIsNullOrderByIsMandatoryDescCreatedAtAsc(org.getId());
        if (!existing.isEmpty()) {
            return;
        }
        String actor = resolveCurrentActor();
        for (StandardSlotSpec spec : STANDARD_CHECKLIST) {
            TenantComplianceDocument slot = TenantComplianceDocument.builder()
                    .organization(org)
                    .docCode(spec.docCode())
                    .title(spec.title())
                    .category(spec.category())
                    .isMandatory(spec.mandatory())
                    .sourceParty(spec.sourceParty())
                    .status("REQUIRED")
                    .requestInstructions(spec.instructions())
                    .createdBy(actor)
                    .updatedBy(actor)
                    .build();
            documentRepository.save(slot);
        }
    }

    // -------------------------------------------------------------------------
    // Tenant Plane Actions (Strict Anti-Self-Verify & Anti-IDOR)
    // -------------------------------------------------------------------------

    @AuditRequired(
            action = "COMPLIANCE_DOC_UPLOADED",
            resourceType = "COMPLIANCE_DOCUMENT",
            scope = "ORGANIZATION",
            category = "COMPLIANCE_KYC"
    )
    public ComplianceDocumentDto uploadByTenant(UUID documentId, MultipartFile file, String notes) {
        Organization org = requireCurrentTenantOrg();
        TenantComplianceDocument doc = documentRepository.findByIdAndOrganizationIdAndDeletedAtIsNull(documentId, org.getId())
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Compliance document slot not found."));

        if ("PLATFORM".equalsIgnoreCase(doc.getSourceParty())) {
            throw new ResponseStatusException(
                    HttpStatus.FORBIDDEN,
                    "This document slot is issued exclusively by K2NET Platform."
            );
        }
        if ("VERIFIED".equalsIgnoreCase(doc.getStatus()) && !isExpiredOrExpiringSoon(doc)) {
            throw new ResponseStatusException(
                    HttpStatus.CONFLICT,
                    "Document is already verified. Wait for a revision request or renewal window before replacing."
            );
        }

        String actor = resolveCurrentActor();
        String targetFolder = resolveFolderForCategory(doc.getCategory());
        List<String> tags = List.of("b2b-kyc", doc.getDocCode().toLowerCase(Locale.ROOT));

        VaultFileItemResponse uploaded = fileManagerService.uploadObjectForOrganization(
                org,
                file,
                targetFolder,
                doc.getTitle(),
                StringUtils.hasText(notes) ? notes.trim() : doc.getRequestInstructions(),
                tags,
                true
        );

        try {
            int nextVersion = (doc.getCurrentVersion() != null ? doc.getCurrentVersion() : 0) + 1;
            Instant now = Instant.now();

            doc.setCurrentVersion(nextVersion);
            doc.setObjectKey(uploaded.key());
            doc.setFileName(uploaded.fileName());
            doc.setContentType(uploaded.contentType());
            doc.setSizeBytes(uploaded.sizeBytes());
            doc.setSha256Checksum(uploaded.sha256Checksum());
            doc.setUploadedBy(actor);
            doc.setUploadedAt(now);
            doc.setUpdatedBy(actor);
            doc.setStatus("PENDING_REVIEW");
            doc.setReviewerNotes(null);

            TenantComplianceDocument saved = documentRepository.saveAndFlush(doc);

            TenantComplianceDocumentVersion ver = TenantComplianceDocumentVersion.builder()
                    .document(saved)
                    .organization(org)
                    .versionNumber(nextVersion)
                    .objectKey(uploaded.key())
                    .fileName(uploaded.fileName())
                    .contentType(uploaded.contentType())
                    .sizeBytes(uploaded.sizeBytes())
                    .sha256Checksum(uploaded.sha256Checksum() != null ? uploaded.sha256Checksum() : "")
                    .uploadedBy(actor)
                    .uploadedByParty("TENANT")
                    .uploadedAt(now)
                    .decision("PENDING_REVIEW")
                    .decisionNotes(StringUtils.hasText(notes) ? notes.trim() : null)
                    .build();
            versionRepository.save(ver);

            recalculateAndPersistOrgKycStatus(org);
            AuditContext.setResource(saved.getDocCode() + " v" + nextVersion, saved.getId().toString());
            return toDto(saved, versionRepository.findByDocumentIdOrderByVersionNumberDesc(saved.getId()));
        } catch (OptimisticLockingFailureException e) {
            fileManagerService.deleteObjectQuietlyForOrganization(org, uploaded.key());
            throw new ResponseStatusException(
                    HttpStatus.CONFLICT,
                    "Document was updated concurrently by another operator. Please refresh and try again."
            );
        } catch (RuntimeException e) {
            fileManagerService.deleteObjectQuietlyForOrganization(org, uploaded.key());
            throw e;
        }
    }

    @Transactional(readOnly = true)
    public FileBinaryPayload fetchBinaryForTenant(UUID documentId, Integer versionNumber) {
        Organization org = requireCurrentTenantOrg();
        return fetchBinaryInternal(org, documentId, versionNumber);
    }

    // -------------------------------------------------------------------------
    // Control Plane Actions (SYSTEM Scope — Request / Official Upload / Verify / Revision)
    // -------------------------------------------------------------------------

    @AuditRequired(
            action = "COMPLIANCE_DOC_REQUESTED",
            resourceType = "COMPLIANCE_DOCUMENT",
            scope = "PLATFORM",
            category = "COMPLIANCE_KYC"
    )
    public ComplianceDocumentDto requestDocument(String slug, RequestDocumentPayload req) {
        Organization org = requireOrgBySlug(slug);
        ensureStandardChecklistSeeded(org);

        String normalizedCode = normalizeDocCode(req.docCode());
        if (documentRepository.findByOrganizationIdAndDocCodeAndDeletedAtIsNull(org.getId(), normalizedCode).isPresent()) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "Document code '" + normalizedCode + "' already exists for this organization.");
        }

        String category = normalizeCategory(req.category());
        String sourceParty = normalizeSourceParty(req.sourceParty());
        String actor = resolveCurrentActor();

        TenantComplianceDocument doc = TenantComplianceDocument.builder()
                .organization(org)
                .docCode(normalizedCode)
                .title(req.title().trim())
                .category(category)
                .isMandatory(req.mandatory())
                .sourceParty(sourceParty)
                .status("REQUIRED")
                .requestInstructions(StringUtils.hasText(req.requestInstructions()) ? req.requestInstructions().trim() : null)
                .dueDate(req.dueDate())
                .expiryDate(req.expiryDate())
                .createdBy(actor)
                .updatedBy(actor)
                .build();

        TenantComplianceDocument saved = documentRepository.saveAndFlush(doc);
        recalculateAndPersistOrgKycStatus(org);
        AuditContext.setResource(org.getSlug() + ":" + saved.getDocCode(), saved.getId().toString());
        return toDto(saved, List.of());
    }

    @AuditRequired(
            action = "COMPLIANCE_OFFICIAL_DOC_PUBLISHED",
            resourceType = "COMPLIANCE_DOCUMENT",
            scope = "PLATFORM",
            category = "COMPLIANCE_KYC"
    )
    public ComplianceDocumentDto uploadOfficialByPlatform(
            String slug,
            UUID existingDocumentId,
            String docCode,
            String title,
            String category,
            Boolean mandatory,
            LocalDate expiryDate,
            String notes,
            MultipartFile file
    ) {
        Organization org = requireOrgBySlug(slug);
        ensureStandardChecklistSeeded(org);
        String actor = resolveCurrentActor();

        TenantComplianceDocument doc;
        if (existingDocumentId != null) {
            doc = documentRepository.findByIdAndOrganizationIdAndDeletedAtIsNull(existingDocumentId, org.getId())
                    .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Compliance document slot not found."));
        } else {
            String normalizedCode = normalizeDocCode(docCode);
            doc = documentRepository.findByOrganizationIdAndDocCodeAndDeletedAtIsNull(org.getId(), normalizedCode)
                    .orElseGet(() -> TenantComplianceDocument.builder()
                            .organization(org)
                            .docCode(normalizedCode)
                            .title(StringUtils.hasText(title) ? title.trim() : normalizedCode)
                            .category(normalizeCategory(category))
                            .isMandatory(mandatory != null ? mandatory : Boolean.TRUE)
                            .sourceParty("PLATFORM")
                            .status("REQUIRED")
                            .createdBy(actor)
                            .build());
        }

        if (StringUtils.hasText(title)) {
            doc.setTitle(title.trim());
        }
        if (StringUtils.hasText(category)) {
            doc.setCategory(normalizeCategory(category));
        }

        String targetFolder = resolveFolderForCategory(doc.getCategory());
        List<String> tags = List.of("b2b-kyc", "official-k2net", doc.getDocCode().toLowerCase(Locale.ROOT));

        VaultFileItemResponse uploaded = fileManagerService.uploadObjectForOrganization(
                org,
                file,
                targetFolder,
                doc.getTitle(),
                StringUtils.hasText(notes) ? notes.trim() : "Official document issued by K2NET Platform",
                tags,
                false
        );

        try {
            int nextVersion = (doc.getCurrentVersion() != null ? doc.getCurrentVersion() : 0) + 1;
            Instant now = Instant.now();

            doc.setCurrentVersion(nextVersion);
            doc.setObjectKey(uploaded.key());
            doc.setFileName(uploaded.fileName());
            doc.setContentType(uploaded.contentType());
            doc.setSizeBytes(uploaded.sizeBytes());
            doc.setSha256Checksum(uploaded.sha256Checksum());
            doc.setUploadedBy(actor);
            doc.setUploadedAt(now);
            doc.setVerifiedBy(actor);
            doc.setVerifiedAt(now);
            doc.setUpdatedBy(actor);
            doc.setStatus("VERIFIED");
            if (expiryDate != null) {
                doc.setExpiryDate(expiryDate);
            }
            if (StringUtils.hasText(notes)) {
                doc.setReviewerNotes(notes.trim());
            }

            TenantComplianceDocument saved = documentRepository.saveAndFlush(doc);

            TenantComplianceDocumentVersion ver = TenantComplianceDocumentVersion.builder()
                    .document(saved)
                    .organization(org)
                    .versionNumber(nextVersion)
                    .objectKey(uploaded.key())
                    .fileName(uploaded.fileName())
                    .contentType(uploaded.contentType())
                    .sizeBytes(uploaded.sizeBytes())
                    .sha256Checksum(uploaded.sha256Checksum() != null ? uploaded.sha256Checksum() : "")
                    .uploadedBy(actor)
                    .uploadedByParty("PLATFORM")
                    .uploadedAt(now)
                    .decision("VERIFIED")
                    .decisionNotes(StringUtils.hasText(notes) ? notes.trim() : "Issued & verified by K2NET Platform")
                    .decidedBy(actor)
                    .decidedAt(now)
                    .build();
            versionRepository.save(ver);

            recalculateAndPersistOrgKycStatus(org);
            AuditContext.setResource(org.getSlug() + ":" + saved.getDocCode() + " v" + nextVersion, saved.getId().toString());
            return toDto(saved, versionRepository.findByDocumentIdOrderByVersionNumberDesc(saved.getId()));
        } catch (OptimisticLockingFailureException e) {
            fileManagerService.deleteObjectQuietlyForOrganization(org, uploaded.key());
            throw new ResponseStatusException(HttpStatus.CONFLICT, "Concurrent modification detected. Please retry.");
        } catch (RuntimeException e) {
            fileManagerService.deleteObjectQuietlyForOrganization(org, uploaded.key());
            throw e;
        }
    }

    @AuditRequired(
            action = "COMPLIANCE_DOC_VERIFIED",
            resourceType = "COMPLIANCE_DOCUMENT",
            scope = "PLATFORM",
            category = "COMPLIANCE_KYC"
    )
    public ComplianceDocumentDto verifyDocument(String slug, UUID documentId, VerifyDocumentPayload payload) {
        Organization org = requireOrgBySlug(slug);
        TenantComplianceDocument doc = documentRepository.findByIdAndOrganizationIdAndDeletedAtIsNull(documentId, org.getId())
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Compliance document slot not found."));

        if (!StringUtils.hasText(doc.getObjectKey())) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Cannot verify a document slot that has no uploaded file.");
        }

        String actor = resolveCurrentActor();
        Instant now = Instant.now();

        doc.setStatus("VERIFIED");
        doc.setVerifiedBy(actor);
        doc.setVerifiedAt(now);
        doc.setUpdatedBy(actor);
        if (payload != null && payload.expiryDate() != null) {
            doc.setExpiryDate(payload.expiryDate());
        }
        doc.setReviewerNotes(payload != null && StringUtils.hasText(payload.notes()) ? payload.notes().trim() : null);

        TenantComplianceDocument saved = saveWithOptimisticGuard(doc);
        updateLatestVersionDecision(saved, "VERIFIED", doc.getReviewerNotes(), actor, now);
        recalculateAndPersistOrgKycStatus(org);

        AuditContext.setResource(org.getSlug() + ":" + saved.getDocCode(), saved.getId().toString());
        return toDto(saved, versionRepository.findByDocumentIdOrderByVersionNumberDesc(saved.getId()));
    }

    @AuditRequired(
            action = "COMPLIANCE_DOC_REVISION_REQUESTED",
            resourceType = "COMPLIANCE_DOCUMENT",
            scope = "PLATFORM",
            category = "COMPLIANCE_KYC"
    )
    public ComplianceDocumentDto requestRevision(String slug, UUID documentId, RequestRevisionPayload payload) {
        if (payload == null || !StringUtils.hasText(payload.reason())) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Revision reason is mandatory.");
        }
        Organization org = requireOrgBySlug(slug);
        TenantComplianceDocument doc = documentRepository.findByIdAndOrganizationIdAndDeletedAtIsNull(documentId, org.getId())
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Compliance document slot not found."));

        String actor = resolveCurrentActor();
        Instant now = Instant.now();

        doc.setStatus("REVISION_REQUIRED");
        doc.setReviewerNotes(payload.reason().trim());
        doc.setUpdatedBy(actor);
        if (payload.dueDate() != null) {
            doc.setDueDate(payload.dueDate());
        }

        TenantComplianceDocument saved = saveWithOptimisticGuard(doc);
        updateLatestVersionDecision(saved, "REVISION_REQUIRED", payload.reason().trim(), actor, now);
        recalculateAndPersistOrgKycStatus(org);

        AuditContext.setResource(org.getSlug() + ":" + saved.getDocCode(), saved.getId().toString());
        return toDto(saved, versionRepository.findByDocumentIdOrderByVersionNumberDesc(saved.getId()));
    }

    @AuditRequired(
            action = "COMPLIANCE_DOC_SLOT_DELETED",
            resourceType = "COMPLIANCE_DOCUMENT",
            scope = "PLATFORM",
            category = "COMPLIANCE_KYC"
    )
    public void deleteSlot(String slug, UUID documentId) {
        Organization org = requireOrgBySlug(slug);
        TenantComplianceDocument doc = documentRepository.findByIdAndOrganizationIdAndDeletedAtIsNull(documentId, org.getId())
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Compliance document slot not found."));

        if (STANDARD_SLOTS.contains(doc.getDocCode()) && Boolean.TRUE.equals(doc.getIsMandatory())) {
            throw new ResponseStatusException(
                    HttpStatus.CONFLICT,
                    "Standard mandatory KYC checklist slots cannot be deleted."
            );
        }

        doc.setDeletedAt(Instant.now());
        doc.setUpdatedBy(resolveCurrentActor());
        saveWithOptimisticGuard(doc);
        recalculateAndPersistOrgKycStatus(org);

        AuditContext.setResource(org.getSlug() + ":" + doc.getDocCode(), doc.getId().toString());
    }

    @Transactional(readOnly = true)
    public FileBinaryPayload fetchBinaryForSystem(String slug, UUID documentId, Integer versionNumber) {
        Organization org = requireOrgBySlug(slug);
        return fetchBinaryInternal(org, documentId, versionNumber);
    }

    // -------------------------------------------------------------------------
    // Internal Aggregation, State Machine & Helpers
    // -------------------------------------------------------------------------

    private OrganizationComplianceSummaryDto loadAndComputeSummary(Organization org) {
        ensureStandardChecklistSeeded(org);
        List<TenantComplianceDocument> docs =
                documentRepository.findByOrganizationIdAndDeletedAtIsNullOrderByIsMandatoryDescCreatedAtAsc(org.getId());

        // Auto-transition expired verified documents cleanly
        LocalDate today = LocalDate.now();
        boolean anyExpiredChanged = false;
        for (TenantComplianceDocument doc : docs) {
            if ("VERIFIED".equalsIgnoreCase(doc.getStatus())
                    && doc.getExpiryDate() != null
                    && doc.getExpiryDate().isBefore(today)) {
                doc.setStatus("EXPIRED");
                documentRepository.save(doc);
                anyExpiredChanged = true;
            }
        }
        if (anyExpiredChanged) {
            recalculateAndPersistOrgKycStatus(org);
        }

        Map<UUID, List<TenantComplianceDocumentVersion>> versionsByDoc = new HashMap<>();
        for (TenantComplianceDocumentVersion v : versionRepository.findByOrganizationIdOrderByUploadedAtDesc(org.getId())) {
            versionsByDoc.computeIfAbsent(v.getDocument().getId(), k -> new ArrayList<>()).add(v);
        }

        int totalMandatory = 0;
        int verifiedMandatory = 0;
        int pendingReview = 0;
        int revisionRequired = 0;
        int expired = 0;
        int expiringSoon = 0;

        List<ComplianceDocumentDto> dtoList = new ArrayList<>(docs.size());
        for (TenantComplianceDocument doc : docs) {
            boolean expSoon = isExpiringSoonOnly(doc, today);
            if (Boolean.TRUE.equals(doc.getIsMandatory())) {
                totalMandatory++;
                if ("VERIFIED".equalsIgnoreCase(doc.getStatus())) {
                    verifiedMandatory++;
                }
            }
            if ("PENDING_REVIEW".equalsIgnoreCase(doc.getStatus())) pendingReview++;
            if ("REVISION_REQUIRED".equalsIgnoreCase(doc.getStatus())) revisionRequired++;
            if ("EXPIRED".equalsIgnoreCase(doc.getStatus())) expired++;
            if (expSoon) expiringSoon++;

            List<TenantComplianceDocumentVersion> versions = versionsByDoc.getOrDefault(doc.getId(), List.of());
            dtoList.add(toDto(doc, versions));
        }

        int pct = totalMandatory > 0 ? Math.round((verifiedMandatory * 100f) / totalMandatory) : 100;
        String kycStatus = computeKycStatus(docs);
        if (!Objects.equals(org.getKycStatus(), kycStatus)) {
            org.setKycStatus(kycStatus);
            if ("KYC_VERIFIED".equals(kycStatus) && org.getKycVerifiedAt() == null) {
                org.setKycVerifiedAt(Instant.now());
            } else if (!"KYC_VERIFIED".equals(kycStatus)) {
                org.setKycVerifiedAt(null);
            }
            organizationRepository.save(org);
        }

        return new OrganizationComplianceSummaryDto(
                org.getId(),
                org.getSlug(),
                org.getName(),
                org.getKycStatus(),
                org.getKycVerifiedAt(),
                totalMandatory,
                verifiedMandatory,
                pendingReview,
                revisionRequired,
                expired,
                expiringSoon,
                pct,
                dtoList
        );
    }

    void recalculateAndPersistOrgKycStatus(Organization org) {
        List<TenantComplianceDocument> docs =
                documentRepository.findByOrganizationIdAndDeletedAtIsNullOrderByIsMandatoryDescCreatedAtAsc(org.getId());
        String nextStatus = computeKycStatus(docs);
        org.setKycStatus(nextStatus);
        if ("KYC_VERIFIED".equals(nextStatus)) {
            if (org.getKycVerifiedAt() == null) {
                org.setKycVerifiedAt(Instant.now());
            }
        } else {
            org.setKycVerifiedAt(null);
        }
        organizationRepository.save(org);
    }

    static String computeKycStatus(List<TenantComplianceDocument> docs) {
        List<TenantComplianceDocument> mandatory = docs.stream()
                .filter(d -> Boolean.TRUE.equals(d.getIsMandatory()))
                .toList();
        if (mandatory.isEmpty()) {
            return "KYC_VERIFIED";
        }
        boolean allVerified = mandatory.stream().allMatch(d -> "VERIFIED".equalsIgnoreCase(d.getStatus()));
        if (allVerified) {
            return "KYC_VERIFIED";
        }
        boolean anyRevisionOrExpired = mandatory.stream()
                .anyMatch(d -> "REVISION_REQUIRED".equalsIgnoreCase(d.getStatus()) || "EXPIRED".equalsIgnoreCase(d.getStatus()));
        if (anyRevisionOrExpired) {
            return "ACTION_REQUIRED";
        }
        boolean anyPending = mandatory.stream().anyMatch(d -> "PENDING_REVIEW".equalsIgnoreCase(d.getStatus()));
        boolean anyRequired = mandatory.stream().anyMatch(d -> "REQUIRED".equalsIgnoreCase(d.getStatus()));
        if (anyPending && !anyRequired) {
            return "PENDING_REVIEW";
        }
        if (anyPending || mandatory.stream().anyMatch(d -> "VERIFIED".equalsIgnoreCase(d.getStatus()))) {
            return "ACTION_REQUIRED";
        }
        return "UNVERIFIED";
    }

    private FileBinaryPayload fetchBinaryInternal(Organization org, UUID documentId, Integer versionNumber) {
        TenantComplianceDocument doc = documentRepository.findByIdAndOrganizationIdAndDeletedAtIsNull(documentId, org.getId())
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Compliance document not found."));

        String targetKey;
        if (versionNumber != null && versionNumber > 0) {
            TenantComplianceDocumentVersion ver = versionRepository.findByDocumentIdAndVersionNumber(doc.getId(), versionNumber)
                    .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Requested document version not found."));
            targetKey = ver.getObjectKey();
        } else {
            targetKey = doc.getObjectKey();
        }

        if (!StringUtils.hasText(targetKey)) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "No file uploaded for this compliance slot yet.");
        }
        return fileManagerService.fetchObjectBinaryForOrganization(org, targetKey);
    }

    private TenantComplianceDocument saveWithOptimisticGuard(TenantComplianceDocument doc) {
        try {
            return documentRepository.saveAndFlush(doc);
        } catch (OptimisticLockingFailureException e) {
            throw new ResponseStatusException(
                    HttpStatus.CONFLICT,
                    "Document was modified concurrently by another user. Please refresh and try again."
            );
        }
    }

    private void updateLatestVersionDecision(
            TenantComplianceDocument doc,
            String decision,
            String notes,
            String actor,
            Instant now
    ) {
        if (doc.getCurrentVersion() == null || doc.getCurrentVersion() <= 0) {
            return;
        }
        versionRepository.findByDocumentIdAndVersionNumber(doc.getId(), doc.getCurrentVersion())
                .ifPresent(v -> {
                    v.setDecision(decision);
                    v.setDecisionNotes(notes);
                    v.setDecidedBy(actor);
                    v.setDecidedAt(now);
                    versionRepository.save(v);
                });
    }

    private Organization requireCurrentTenantOrg() {
        UUID orgId = OrganizationContext.getOrganizationId();
        if (orgId == null) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Active tenant organization context is required.");
        }
        return organizationRepository.findById(orgId)
                .filter(o -> o.getDeletedAt() == null)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.FORBIDDEN, "Organization not found."));
    }

    private Organization requireOrgBySlug(String slug) {
        if (!StringUtils.hasText(slug)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Organization slug is required.");
        }
        return organizationRepository.findBySlug(slug.trim())
                .filter(o -> o.getDeletedAt() == null)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Organization not found: " + slug));
    }

    static String resolveFolderForCategory(String category) {
        if (category == null) return "documents/compliance";
        return switch (category.toUpperCase(Locale.ROOT)) {
            case "LEGAL" -> "documents/legal";
            case "TECHNICAL" -> "documents/technical";
            case "BILLING" -> "documents/billing";
            default -> "documents/compliance";
        };
    }

    private static String normalizeCategory(String raw) {
        String c = raw == null ? "COMPLIANCE" : raw.trim().toUpperCase(Locale.ROOT);
        if (!VALID_CATEGORIES.contains(c)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Invalid compliance document category: " + raw);
        }
        return c;
    }

    private static String normalizeSourceParty(String raw) {
        if (!StringUtils.hasText(raw)) return "TENANT";
        String p = raw.trim().toUpperCase(Locale.ROOT);
        if (!VALID_SOURCE_PARTIES.contains(p)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Invalid source party: " + raw);
        }
        return p;
    }

    private static String normalizeDocCode(String raw) {
        if (!StringUtils.hasText(raw)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Document code is required.");
        }
        String code = raw.trim().toUpperCase(Locale.ROOT).replaceAll("[^A-Z0-9_-]", "_");
        if (code.length() < 2 || code.length() > 64) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Document code must be 2..64 alphanumeric characters.");
        }
        return code;
    }

    private static boolean isExpiredOrExpiringSoon(TenantComplianceDocument doc) {
        if (doc.getExpiryDate() == null) return false;
        return !doc.getExpiryDate().isAfter(LocalDate.now().plusDays(EXPIRING_SOON_DAYS));
    }

    private static boolean isExpiringSoonOnly(TenantComplianceDocument doc, LocalDate today) {
        if (!"VERIFIED".equalsIgnoreCase(doc.getStatus()) || doc.getExpiryDate() == null) return false;
        return !doc.getExpiryDate().isBefore(today) && !doc.getExpiryDate().isAfter(today.plusDays(EXPIRING_SOON_DAYS));
    }

    private static boolean isPreviewable(String contentType, String fileName) {
        String ct = contentType == null ? "" : contentType.toLowerCase(Locale.ROOT);
        String fn = fileName == null ? "" : fileName.toLowerCase(Locale.ROOT);
        return ct.startsWith("image/") || ct.contains("pdf") || fn.endsWith(".pdf") || fn.endsWith(".png") || fn.endsWith(".jpg") || fn.endsWith(".jpeg") || fn.endsWith(".webp");
    }

    private static ComplianceDocumentDto toDto(
            TenantComplianceDocument doc,
            List<TenantComplianceDocumentVersion> versions
    ) {
        List<ComplianceDocumentVersionDto> verDtos = versions.stream()
                .map(v -> new ComplianceDocumentVersionDto(
                        v.getId(),
                        v.getVersionNumber(),
                        v.getObjectKey(),
                        v.getFileName(),
                        v.getContentType(),
                        v.getSizeBytes() != null ? v.getSizeBytes() : 0L,
                        v.getSha256Checksum(),
                        v.getUploadedBy(),
                        v.getUploadedByParty(),
                        v.getUploadedAt(),
                        v.getDecision(),
                        v.getDecisionNotes(),
                        v.getDecidedBy(),
                        v.getDecidedAt()
                ))
                .toList();

        return new ComplianceDocumentDto(
                doc.getId(),
                doc.getVersion() != null ? doc.getVersion() : 0L,
                doc.getDocCode(),
                doc.getTitle(),
                doc.getCategory(),
                Boolean.TRUE.equals(doc.getIsMandatory()),
                doc.getSourceParty(),
                doc.getStatus(),
                isExpiringSoonOnly(doc, LocalDate.now()),
                doc.getCurrentVersion() != null ? doc.getCurrentVersion() : 0,
                doc.getObjectKey(),
                doc.getFileName(),
                doc.getContentType(),
                doc.getSizeBytes() != null ? doc.getSizeBytes() : 0L,
                doc.getSha256Checksum(),
                doc.getRequestInstructions(),
                doc.getReviewerNotes(),
                doc.getDueDate(),
                doc.getExpiryDate(),
                doc.getUploadedBy(),
                doc.getUploadedAt(),
                doc.getVerifiedBy(),
                doc.getVerifiedAt(),
                StringUtils.hasText(doc.getObjectKey()) && isPreviewable(doc.getContentType(), doc.getFileName()),
                resolveFolderForCategory(doc.getCategory()),
                verDtos
        );
    }

    private static String resolveCurrentActor() {
        Authentication auth = SecurityContextHolder.getContext().getAuthentication();
        if (auth != null && auth.getPrincipal() instanceof Jwt jwt) {
            String email = jwt.getClaimAsString("email");
            if (StringUtils.hasText(email)) return email;
            String preferred = jwt.getClaimAsString("preferred_username");
            if (StringUtils.hasText(preferred)) return preferred;
        }
        return auth != null && StringUtils.hasText(auth.getName()) ? auth.getName() : "system";
    }
}
