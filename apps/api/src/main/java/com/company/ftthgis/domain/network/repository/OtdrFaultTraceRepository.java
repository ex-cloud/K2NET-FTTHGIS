package com.company.ftthgis.domain.network.repository;

import com.company.ftthgis.domain.network.entity.OtdrFaultTrace;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.stereotype.Repository;

import java.util.UUID;

@Repository
public interface OtdrFaultTraceRepository extends JpaRepository<OtdrFaultTrace, UUID> {

    Page<OtdrFaultTrace> findByOrganizationIdAndProjectIdOrderByCreatedAtDesc(
            UUID organizationId, UUID projectId, Pageable pageable);

    Page<OtdrFaultTrace> findByProjectIdOrderByCreatedAtDesc(UUID projectId, Pageable pageable);
}
