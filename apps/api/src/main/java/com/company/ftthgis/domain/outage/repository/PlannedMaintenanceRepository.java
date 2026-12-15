package com.company.ftthgis.domain.outage.repository;

import com.company.ftthgis.domain.outage.entity.PlannedMaintenance;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.stereotype.Repository;

import java.util.Optional;
import java.util.UUID;

@Repository
public interface PlannedMaintenanceRepository extends JpaRepository<PlannedMaintenance, UUID> {

    Optional<PlannedMaintenance> findByIdAndOrganizationId(UUID id, UUID organizationId);

    @Query("SELECT m FROM PlannedMaintenance m WHERE m.organization.id = :orgId " +
            "AND (:projectId IS NULL OR m.project.id = :projectId) " +
            "ORDER BY m.scheduledStart DESC")
    Page<PlannedMaintenance> findFiltered(
            @Param("orgId") UUID orgId,
            @Param("projectId") UUID projectId,
            Pageable pageable);
}
