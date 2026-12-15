package com.company.ftthgis.domain.warehouse.repository;

import com.company.ftthgis.domain.warehouse.entity.CpeOntAsset;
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
public interface CpeOntAssetRepository extends JpaRepository<CpeOntAsset, UUID> {

    Optional<CpeOntAsset> findByIdAndOrganizationId(UUID id, UUID organizationId);

    boolean existsByOrganizationIdAndSerialNumberIgnoreCase(UUID organizationId, String serialNumber);

    boolean existsByOrganizationIdAndSerialNumberIgnoreCaseAndIdNot(UUID organizationId, String serialNumber, UUID id);

    List<CpeOntAsset> findByOrganizationIdOrderByCreatedAtDesc(UUID organizationId);

    long countByOrganizationIdAndItemId(UUID organizationId, UUID itemId);

    @Query("SELECT a FROM CpeOntAsset a WHERE a.organization.id = :orgId " +
            "AND (:status IS NULL OR UPPER(a.status) = UPPER(:status)) " +
            "AND (:search IS NULL OR LOWER(a.serialNumber) LIKE LOWER(CONCAT('%', :search, '%')) " +
            "     OR LOWER(a.model) LIKE LOWER(CONCAT('%', :search, '%')) " +
            "     OR LOWER(COALESCE(a.assignedTechnician, '')) LIKE LOWER(CONCAT('%', :search, '%'))) " +
            "ORDER BY a.createdAt DESC")
    Page<CpeOntAsset> findFiltered(
            @Param("orgId") UUID orgId,
            @Param("status") String status,
            @Param("search") String search,
            Pageable pageable);
}
