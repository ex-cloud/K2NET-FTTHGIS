package com.company.ftthgis.domain.selfcare.repository;

import com.company.ftthgis.domain.selfcare.entity.WaBotInteractionLog;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.JpaSpecificationExecutor;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.stereotype.Repository;

import java.time.LocalDateTime;
import java.util.UUID;

@Repository
public interface WaBotInteractionLogRepository extends JpaRepository<WaBotInteractionLog, UUID>, JpaSpecificationExecutor<WaBotInteractionLog> {

    boolean existsByOrganizationIdAndWaMessageId(UUID organizationId, String waMessageId);

    @Query(
            value = "SELECT l FROM WaBotInteractionLog l LEFT JOIN FETCH l.customer WHERE l.organization.id = :orgId ORDER BY l.createdAt DESC",
            countQuery = "SELECT COUNT(l) FROM WaBotInteractionLog l WHERE l.organization.id = :orgId"
    )
    Page<WaBotInteractionLog> findByOrganizationIdOrderByCreatedAtDesc(@Param("orgId") UUID orgId, Pageable pageable);

    @Query("SELECT COUNT(l) FROM WaBotInteractionLog l WHERE l.organization.id = :orgId AND l.createdAt >= :since")
    long countSince(@Param("orgId") UUID orgId, @Param("since") LocalDateTime since);

    @Query("SELECT COUNT(l) FROM WaBotInteractionLog l WHERE l.organization.id = :orgId AND l.linkedTaskId IS NOT NULL")
    long countTicketsCreatedByBot(@Param("orgId") UUID orgId);

    @Modifying
    @Query("DELETE FROM WaBotInteractionLog l WHERE l.organization.id = :orgId AND l.createdAt < :cutoff")
    int purgeLogsBefore(@Param("orgId") UUID orgId, @Param("cutoff") LocalDateTime cutoff);
}
