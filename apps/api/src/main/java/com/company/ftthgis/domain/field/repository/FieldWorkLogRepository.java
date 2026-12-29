package com.company.ftthgis.domain.field.repository;

import com.company.ftthgis.domain.field.entity.FieldWorkLog;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.stereotype.Repository;

import java.util.List;
import java.util.Optional;
import java.util.UUID;

@Repository
public interface FieldWorkLogRepository extends JpaRepository<FieldWorkLog, UUID> {

    Optional<FieldWorkLog> findByOrganizationIdAndClientMutationId(UUID organizationId, UUID clientMutationId);

    List<FieldWorkLog> findByOrganizationIdAndProjectIdOrderByDeviceRecordedAtDesc(UUID organizationId, UUID projectId, Pageable pageable);

    List<FieldWorkLog> findByOrganizationIdAndTaskIdOrderByDeviceRecordedAtDesc(UUID organizationId, UUID taskId, Pageable pageable);

    List<FieldWorkLog> findByOrganizationIdOrderByDeviceRecordedAtDesc(UUID organizationId, Pageable pageable);
}
