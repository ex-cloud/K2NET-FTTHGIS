package com.company.ftthgis.domain.bss.repository;

import com.company.ftthgis.domain.bss.entity.IspServicePlan;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.JpaSpecificationExecutor;
import org.springframework.stereotype.Repository;

import java.util.List;
import java.util.Optional;
import java.util.UUID;

@Repository
public interface IspServicePlanRepository extends JpaRepository<IspServicePlan, UUID>, JpaSpecificationExecutor<IspServicePlan> {

    List<IspServicePlan> findByOrganizationIdOrderByMonthlyPriceAsc(UUID organizationId);

    Page<IspServicePlan> findByOrganizationId(UUID organizationId, Pageable pageable);

    Optional<IspServicePlan> findByIdAndOrganizationId(UUID id, UUID organizationId);

    boolean existsByOrganizationIdAndCodeIgnoreCase(UUID organizationId, String code);

    boolean existsByOrganizationIdAndCodeIgnoreCaseAndIdNot(UUID organizationId, String code, UUID id);

    long countByOrganizationId(UUID organizationId);

    long countByOrganizationIdAndIsActiveTrue(UUID organizationId);
}
