package com.company.ftthgis.domain.outage.repository;

import com.company.ftthgis.domain.outage.entity.NetworkOutage;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.JpaSpecificationExecutor;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.stereotype.Repository;

import java.time.LocalDateTime;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

@Repository
public interface NetworkOutageRepository extends JpaRepository<NetworkOutage, UUID>, JpaSpecificationExecutor<NetworkOutage> {

    Optional<NetworkOutage> findByIdAndOrganizationId(UUID id, UUID organizationId);

    @Query("SELECT o FROM NetworkOutage o WHERE o.organization.id = :orgId AND o.status <> 'RESOLVED' ORDER BY o.startedAt DESC")
    List<NetworkOutage> findActiveByOrganizationId(@Param("orgId") UUID orgId);

    @Query("SELECT o FROM NetworkOutage o WHERE o.organization.id = :orgId " +
            "AND (:projectId IS NULL OR o.project.id = :projectId) " +
            "AND o.startedAt < :periodEnd " +
            "AND (o.resolvedAt IS NULL OR o.resolvedAt >= :periodStart) " +
            "ORDER BY o.startedAt DESC")
    List<NetworkOutage> findOverlappingWindow(
            @Param("orgId") UUID orgId,
            @Param("projectId") UUID projectId,
            @Param("periodStart") LocalDateTime periodStart,
            @Param("periodEnd") LocalDateTime periodEnd);

    /** Atomic Me-Too counter increment during Mass-Outage Suppression (zero race condition, V121). */
    @org.springframework.data.jpa.repository.Modifying(clearAutomatically = false, flushAutomatically = false)
    @Query("UPDATE NetworkOutage o SET o.reportedCustomerCount = COALESCE(o.reportedCustomerCount, 0) + 1 WHERE o.id = :outageId")
    int incrementReportedCustomerCount(@Param("outageId") UUID outageId);
}
