package com.company.ftthgis.domain.compliance.repository;

import com.company.ftthgis.domain.compliance.entity.TenantComplianceDocumentVersion;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.stereotype.Repository;

import java.util.List;
import java.util.Optional;
import java.util.UUID;

@Repository
public interface TenantComplianceDocumentVersionRepository extends JpaRepository<TenantComplianceDocumentVersion, UUID> {

    List<TenantComplianceDocumentVersion> findByDocumentIdOrderByVersionNumberDesc(UUID documentId);

    Optional<TenantComplianceDocumentVersion> findByDocumentIdAndVersionNumber(UUID documentId, Integer versionNumber);

    List<TenantComplianceDocumentVersion> findByOrganizationIdOrderByUploadedAtDesc(UUID organizationId);
}
