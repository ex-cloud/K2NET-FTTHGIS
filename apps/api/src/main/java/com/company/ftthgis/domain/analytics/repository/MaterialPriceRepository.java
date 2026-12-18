package com.company.ftthgis.domain.analytics.repository;

import com.company.ftthgis.domain.analytics.entity.MaterialPrice;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.stereotype.Repository;

import java.util.List;
import java.util.Optional;
import java.util.UUID;

@Repository
public interface MaterialPriceRepository extends JpaRepository<MaterialPrice, UUID> {
    Optional<MaterialPrice> findByMaterialName(String materialName);

    Optional<MaterialPrice> findByOrganizationIdAndMaterialName(UUID organizationId, String materialName);

    Optional<MaterialPrice> findByOrganizationIdIsNullAndMaterialName(String materialName);

    List<MaterialPrice> findByOrganizationIdIsNull();

    List<MaterialPrice> findByOrganizationIdOrOrganizationIdIsNull(UUID organizationId);
}
