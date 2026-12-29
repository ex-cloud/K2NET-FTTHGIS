package com.company.ftthgis.domain.warehouse.repository;

import com.company.ftthgis.domain.warehouse.entity.CpeOntAsset;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.JpaSpecificationExecutor;
import org.springframework.stereotype.Repository;

import java.util.List;
import java.util.Optional;
import java.util.UUID;

@Repository
public interface CpeOntAssetRepository extends JpaRepository<CpeOntAsset, UUID>, JpaSpecificationExecutor<CpeOntAsset> {

    Optional<CpeOntAsset> findByIdAndOrganizationId(UUID id, UUID organizationId);

    Optional<CpeOntAsset> findByOrganizationIdAndSerialNumberIgnoreCase(UUID organizationId, String serialNumber);

    boolean existsByOrganizationIdAndSerialNumberIgnoreCase(UUID organizationId, String serialNumber);

    boolean existsByOrganizationIdAndSerialNumberIgnoreCaseAndIdNot(UUID organizationId, String serialNumber, UUID id);

    List<CpeOntAsset> findByOrganizationIdOrderByCreatedAtDesc(UUID organizationId);

    long countByOrganizationIdAndItemId(UUID organizationId, UUID itemId);
}
