package com.company.ftthgis.domain.network.repository;

import com.company.ftthgis.domain.network.entity.UtilityPolePermit;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.JpaSpecificationExecutor;
import org.springframework.stereotype.Repository;

import java.util.List;
import java.util.UUID;

@Repository
public interface UtilityPolePermitRepository extends JpaRepository<UtilityPolePermit, UUID>, JpaSpecificationExecutor<UtilityPolePermit> {

    boolean existsByOrganizationIdAndPermitNumber(UUID organizationId, String permitNumber);

    List<UtilityPolePermit> findByProjectIdOrderByExpiryDateAsc(UUID projectId);

    List<UtilityPolePermit> findByPoleIdOrderByExpiryDateAsc(UUID poleId);
}
