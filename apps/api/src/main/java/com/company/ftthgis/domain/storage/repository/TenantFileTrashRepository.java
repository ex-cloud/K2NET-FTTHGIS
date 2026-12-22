package com.company.ftthgis.domain.storage.repository;

import com.company.ftthgis.domain.storage.entity.TenantFileTrash;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.stereotype.Repository;

import java.time.Instant;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

@Repository
public interface TenantFileTrashRepository extends JpaRepository<TenantFileTrash, UUID> {

    List<TenantFileTrash> findByOrganizationIdAndStatusOrderByDeletedAtDesc(UUID organizationId, String status);

    Optional<TenantFileTrash> findByIdAndOrganizationIdAndStatus(UUID id, UUID organizationId, String status);

    List<TenantFileTrash> findByOrganizationIdAndTrashBatchIdAndStatusOrderByOriginalObjectKeyAsc(
            UUID organizationId, UUID trashBatchId, String status
    );

    @Query("""
            SELECT COALESCE(COUNT(t), 0), COALESCE(SUM(t.sizeBytes), 0)
            FROM TenantFileTrash t
            WHERE t.organization.id = :orgId AND t.status = 'IN_TRASH'
            """)
    List<Object[]> summarizeActiveTrash(@Param("orgId") UUID organizationId);

    @Query("""
            SELECT t FROM TenantFileTrash t
            JOIN FETCH t.organization o
            WHERE t.status = 'IN_TRASH'
              AND t.purgeAfterAt <= :now
              AND o.deletedAt IS NULL
            ORDER BY t.purgeAfterAt ASC
            """)
    List<TenantFileTrash> findExpiredInTrashWithOrg(@Param("now") Instant now);
}
