package com.company.ftthgis.domain.iot.repository;

import com.company.ftthgis.domain.iot.entity.IotTelemetryDevice;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.JpaSpecificationExecutor;
import org.springframework.stereotype.Repository;

import java.util.List;
import java.util.Optional;
import java.util.UUID;

@Repository
public interface IotTelemetryDeviceRepository extends JpaRepository<IotTelemetryDevice, UUID>, JpaSpecificationExecutor<IotTelemetryDevice> {

    Optional<IotTelemetryDevice> findByIdAndOrganizationId(UUID id, UUID organizationId);

    Optional<IotTelemetryDevice> findByIngestTokenHash(String ingestTokenHash);

    boolean existsByOrganizationIdAndDeviceCodeIgnoreCase(UUID organizationId, String deviceCode);

    boolean existsByOrganizationIdAndDeviceCodeIgnoreCaseAndIdNot(UUID organizationId, String deviceCode, UUID id);

    List<IotTelemetryDevice> findByOrganizationIdAndProjectIdOrderByDeviceCodeAsc(UUID organizationId, UUID projectId);

    List<IotTelemetryDevice> findByOrganizationId(UUID organizationId);

    long countByOrganizationIdAndStatusIgnoreCase(UUID organizationId, String status);

    long countByOrganizationIdAndProjectIdAndStatusIgnoreCase(UUID organizationId, UUID projectId, String status);
}
