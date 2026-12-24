package com.company.ftthgis.domain.outage.repository;

import com.company.ftthgis.domain.outage.entity.PlannedMaintenance;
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
public interface PlannedMaintenanceRepository extends JpaRepository<PlannedMaintenance, UUID>, JpaSpecificationExecutor<PlannedMaintenance> {

    Optional<PlannedMaintenance> findByIdAndOrganizationId(UUID id, UUID organizationId);

    @Query("SELECT m FROM PlannedMaintenance m WHERE m.organization.id = :orgId AND (:projectId IS NULL OR m.project.id = :projectId) AND m.status IN ('SCHEDULED', 'IN_PROGRESS') AND m.scheduledEnd >= :now ORDER BY m.scheduledStart ASC")
    List<PlannedMaintenance> findUpcomingByOrgAndOptionalProject(
            @Param("orgId") UUID orgId,
            @Param("projectId") UUID projectId,
            @Param("now") LocalDateTime now);
}
