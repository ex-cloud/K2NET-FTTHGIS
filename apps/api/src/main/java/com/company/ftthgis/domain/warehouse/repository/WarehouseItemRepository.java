package com.company.ftthgis.domain.warehouse.repository;

import com.company.ftthgis.domain.warehouse.entity.WarehouseItem;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.stereotype.Repository;

import java.util.List;
import java.util.Optional;
import java.util.UUID;

@Repository
public interface WarehouseItemRepository extends JpaRepository<WarehouseItem, UUID> {

    Optional<WarehouseItem> findByIdAndOrganizationId(UUID id, UUID organizationId);

    boolean existsByOrganizationIdAndSkuIgnoreCase(UUID organizationId, String sku);

    boolean existsByOrganizationIdAndSkuIgnoreCaseAndIdNot(UUID organizationId, String sku, UUID id);

    List<WarehouseItem> findByOrganizationIdOrderByNameAsc(UUID organizationId);

    @Query("SELECT i FROM WarehouseItem i WHERE i.organization.id = :orgId " +
            "AND (:category IS NULL OR UPPER(i.category) = UPPER(:category)) " +
            "AND (:search IS NULL OR LOWER(i.sku) LIKE LOWER(CONCAT('%', :search, '%')) OR LOWER(i.name) LIKE LOWER(CONCAT('%', :search, '%'))) " +
            "ORDER BY i.name ASC")
    Page<WarehouseItem> findFiltered(
            @Param("orgId") UUID orgId,
            @Param("category") String category,
            @Param("search") String search,
            Pageable pageable);
}
