package com.company.ftthgis.domain.warehouse.repository;

import com.company.ftthgis.domain.warehouse.entity.CpeStockMovement;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.stereotype.Repository;

import java.util.UUID;

@Repository
public interface CpeStockMovementRepository extends JpaRepository<CpeStockMovement, UUID> {

    @Query("SELECT m FROM CpeStockMovement m WHERE m.organization.id = :orgId " +
            "AND (:movementType IS NULL OR UPPER(m.movementType) = UPPER(:movementType)) " +
            "ORDER BY m.createdAt DESC")
    Page<CpeStockMovement> findFiltered(
            @Param("orgId") UUID orgId,
            @Param("movementType") String movementType,
            Pageable pageable);
}
