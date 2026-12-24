package com.company.ftthgis.domain.selfcare.repository;

import com.company.ftthgis.domain.selfcare.entity.TenantSelfCareConfig;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.stereotype.Repository;

import java.util.Optional;
import java.util.UUID;

@Repository
public interface TenantSelfCareConfigRepository extends JpaRepository<TenantSelfCareConfig, UUID> {
    Optional<TenantSelfCareConfig> findFirstByOrganizationId(UUID organizationId);
}
