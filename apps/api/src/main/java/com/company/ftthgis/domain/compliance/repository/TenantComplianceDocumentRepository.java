package com.company.ftthgis.domain.compliance.repository;

import com.company.ftthgis.domain.compliance.entity.TenantComplianceDocument;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.stereotype.Repository;

import java.util.List;
import java.util.Optional;
import java.util.UUID;

@Repository
public interface TenantComplianceDocumentRepository extends JpaRepository<TenantComplianceDocument, UUID> {

    List<TenantComplianceDocument> findByOrganizationIdAndDeletedAtIsNullOrderByIsMandatoryDescCreatedAtAscDocCodeAsc(UUID organizationId);

    Optional<TenantComplianceDocument> findByIdAndOrganizationIdAndDeletedAtIsNull(UUID id, UUID organizationId);

    Optional<TenantComplianceDocument> findByOrganizationIdAndDocCodeAndDeletedAtIsNull(UUID organizationId, String docCode);

    @Query("""
            SELECT d FROM TenantComplianceDocument d
            JOIN FETCH d.organization o
            WHERE d.deletedAt IS NULL
              AND o.deletedAt IS NULL
              AND d.status = :status
            ORDER BY d.updatedAt DESC
            """)
    List<TenantComplianceDocument> findAllByStatusWithOrg(@Param("status") String status);
}
