package com.company.ftthgis.domain.acs.repository;

import com.company.ftthgis.domain.acs.entity.TenantAcsConfig;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.stereotype.Repository;

import java.util.Optional;
import java.util.UUID;

@Repository
public interface TenantAcsConfigRepository extends JpaRepository<TenantAcsConfig, UUID> {
    Optional<TenantAcsConfig> findByOrganizationId(UUID organizationId);
}
