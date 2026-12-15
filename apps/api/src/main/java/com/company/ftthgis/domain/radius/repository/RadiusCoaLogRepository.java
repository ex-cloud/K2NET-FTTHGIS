package com.company.ftthgis.domain.radius.repository;

import com.company.ftthgis.domain.radius.entity.RadiusCoaLog;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.stereotype.Repository;

import java.util.UUID;

@Repository
public interface RadiusCoaLogRepository extends JpaRepository<RadiusCoaLog, UUID> {

    Page<RadiusCoaLog> findByOrganizationIdOrderByCreatedAtDesc(UUID organizationId, Pageable pageable);

    Page<RadiusCoaLog> findByOrganizationIdAndProjectIdOrderByCreatedAtDesc(UUID organizationId, UUID projectId, Pageable pageable);
}
