package com.company.ftthgis.domain.outage.repository;

import com.company.ftthgis.domain.outage.entity.PlannedMaintenance;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.JpaSpecificationExecutor;
import org.springframework.stereotype.Repository;

import java.util.Optional;
import java.util.UUID;

@Repository
public interface PlannedMaintenanceRepository extends JpaRepository<PlannedMaintenance, UUID>, JpaSpecificationExecutor<PlannedMaintenance> {

    Optional<PlannedMaintenance> findByIdAndOrganizationId(UUID id, UUID organizationId);
}
