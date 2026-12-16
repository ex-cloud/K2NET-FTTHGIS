package com.company.ftthgis.domain.iot.repository;

import com.company.ftthgis.domain.iot.entity.IotTelemetryReading;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.JpaSpecificationExecutor;
import org.springframework.stereotype.Repository;

import java.util.UUID;

@Repository
public interface IotTelemetryReadingRepository extends JpaRepository<IotTelemetryReading, UUID>, JpaSpecificationExecutor<IotTelemetryReading> {
}
