package com.company.ftthgis.domain.selfcare.repository;

import com.company.ftthgis.domain.selfcare.entity.SubscriberPortalSession;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.stereotype.Repository;

import java.time.LocalDateTime;
import java.util.Optional;
import java.util.UUID;

@Repository
public interface SubscriberPortalSessionRepository extends JpaRepository<SubscriberPortalSession, UUID> {

    @Query("SELECT s FROM SubscriberPortalSession s JOIN FETCH s.organization JOIN FETCH s.customer c LEFT JOIN FETCH c.odp o LEFT JOIN FETCH o.odc odc LEFT JOIN FETCH odc.olt WHERE s.tokenHash = :tokenHash")
    Optional<SubscriberPortalSession> findByTokenHashWithRelations(@Param("tokenHash") String tokenHash);

    Optional<SubscriberPortalSession> findByIdAndOrganizationId(UUID id, UUID organizationId);

    @Query(
            value = "SELECT s FROM SubscriberPortalSession s JOIN FETCH s.customer WHERE s.organization.id = :orgId ORDER BY s.createdAt DESC",
            countQuery = "SELECT COUNT(s) FROM SubscriberPortalSession s WHERE s.organization.id = :orgId"
    )
    Page<SubscriberPortalSession> findByOrganizationIdOrderByCreatedAtDesc(@Param("orgId") UUID orgId, Pageable pageable);

    @Query("SELECT COUNT(s) FROM SubscriberPortalSession s WHERE s.organization.id = :orgId AND s.revokedAt IS NULL AND s.expiresAt > :now")
    long countActiveByOrganizationId(@Param("orgId") UUID orgId, @Param("now") LocalDateTime now);
}
