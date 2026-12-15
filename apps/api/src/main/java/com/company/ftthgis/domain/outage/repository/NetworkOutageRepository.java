package com.company.ftthgis.domain.outage.repository;

import com.company.ftthgis.domain.outage.entity.NetworkOutage;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.stereotype.Repository;

import java.time.LocalDateTime;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

@Repository
public interface NetworkOutageRepository extends JpaRepository<NetworkOutage, UUID> {

    Optional<NetworkOutage> findByIdAndOrganizationId(UUID id, UUID organizationId);

    @Query("SELECT o FROM NetworkOutage o WHERE o.organization.id = :orgId " +
            "AND (:projectId IS NULL OR o.project.id = :projectId) " +
            "AND (:status IS NULL OR UPPER(o.status) = UPPER(:status)) " +
            "ORDER BY o.startedAt DESC")
    Page<NetworkOutage> findFiltered(
            @Param("orgId") UUID orgId,
            @Param("projectId") UUID projectId,
            @Param("status") String status,
            Pageable pageable);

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
}
