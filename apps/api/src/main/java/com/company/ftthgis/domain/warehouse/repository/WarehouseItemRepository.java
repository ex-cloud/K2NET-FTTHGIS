package com.company.ftthgis.domain.warehouse.repository;

import com.company.ftthgis.domain.warehouse.entity.WarehouseItem;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.JpaSpecificationExecutor;
import org.springframework.stereotype.Repository;

import java.util.List;
import java.util.Optional;
import java.util.UUID;

@Repository
public interface WarehouseItemRepository extends JpaRepository<WarehouseItem, UUID>, JpaSpecificationExecutor<WarehouseItem> {

    Optional<WarehouseItem> findByIdAndOrganizationId(UUID id, UUID organizationId);

    boolean existsByOrganizationIdAndSkuIgnoreCase(UUID organizationId, String sku);

    boolean existsByOrganizationIdAndSkuIgnoreCaseAndIdNot(UUID organizationId, String sku, UUID id);

    List<WarehouseItem> findByOrganizationIdOrderByNameAsc(UUID organizationId);
}
