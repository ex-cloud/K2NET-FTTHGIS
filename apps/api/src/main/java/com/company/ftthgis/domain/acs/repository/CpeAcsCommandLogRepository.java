package com.company.ftthgis.domain.acs.repository;

import com.company.ftthgis.domain.acs.entity.CpeAcsCommandLog;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.JpaSpecificationExecutor;
import org.springframework.stereotype.Repository;

import java.util.UUID;

@Repository
public interface CpeAcsCommandLogRepository extends JpaRepository<CpeAcsCommandLog, UUID>, JpaSpecificationExecutor<CpeAcsCommandLog> {
}
