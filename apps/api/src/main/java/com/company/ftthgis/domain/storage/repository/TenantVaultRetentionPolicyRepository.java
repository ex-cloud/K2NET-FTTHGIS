package com.company.ftthgis.domain.storage.repository;

import com.company.ftthgis.domain.storage.entity.TenantVaultRetentionPolicy;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.stereotype.Repository;

import java.util.Optional;
import java.util.UUID;

@Repository
public interface TenantVaultRetentionPolicyRepository extends JpaRepository<TenantVaultRetentionPolicy, UUID> {

    Optional<TenantVaultRetentionPolicy> findByOrganizationId(UUID organizationId);
}
