package com.company.ftthgis.domain.selfcare.repository;

import com.company.ftthgis.domain.selfcare.entity.SubscriberPortalSession;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.JpaSpecificationExecutor;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.stereotype.Repository;

import java.time.LocalDateTime;
import java.util.Optional;
import java.util.UUID;

@Repository
public interface SubscriberPortalSessionRepository extends JpaRepository<SubscriberPortalSession, UUID>, JpaSpecificationExecutor<SubscriberPortalSession> {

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

    /**
     * Lock-free, throttled last_seen_at update that never increments JPA @Version,
     * preventing OptimisticLockingFailureException when the public portal fetches
     * overview, invoices, and tickets concurrently via Promise.all.
     */
    @Modifying(clearAutomatically = false, flushAutomatically = false)
    @Query("UPDATE SubscriberPortalSession s SET s.lastSeenAt = :now, s.clientIp = COALESCE(s.clientIp, :clientIp) WHERE s.id = :id AND (s.lastSeenAt IS NULL OR s.lastSeenAt < :staleBefore)")
    int touchLastSeenIfStale(
            @Param("id") UUID id,
            @Param("now") LocalDateTime now,
            @Param("staleBefore") LocalDateTime staleBefore,
            @Param("clientIp") String clientIp);

    /** Purge ONLY revoked or expired sessions older than cutoff (ACTIVE sessions are NEVER touched, V121). */
    @Modifying
    @Query("DELETE FROM SubscriberPortalSession s WHERE s.organization.id = :orgId " +
           "AND (s.revokedAt IS NOT NULL OR s.expiresAt < :now) " +
           "AND s.createdAt < :cutoff")
    int purgeInactiveSessionsBefore(
            @Param("orgId") UUID orgId,
            @Param("now") LocalDateTime now,
            @Param("cutoff") LocalDateTime cutoff);

    /** Manual cleanup of ALL revoked or expired sessions for an org (ACTIVE sessions preserved, V121). */
    @Modifying
    @Query("DELETE FROM SubscriberPortalSession s WHERE s.organization.id = :orgId " +
           "AND (s.revokedAt IS NOT NULL OR s.expiresAt < :now)")
    int purgeAllInactiveSessions(
            @Param("orgId") UUID orgId,
            @Param("now") LocalDateTime now);
}
