package com.company.ftthgis.domain.warehouse.repository;

import com.company.ftthgis.domain.warehouse.entity.CpeStockMovement;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.JpaSpecificationExecutor;
import org.springframework.stereotype.Repository;

import java.util.UUID;

@Repository
public interface CpeStockMovementRepository extends JpaRepository<CpeStockMovement, UUID>, JpaSpecificationExecutor<CpeStockMovement> {
}
