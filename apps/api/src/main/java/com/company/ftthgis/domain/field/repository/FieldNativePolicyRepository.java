package com.company.ftthgis.domain.field.repository;

import com.company.ftthgis.domain.field.entity.FieldNativePolicy;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.stereotype.Repository;

import java.util.Optional;
import java.util.UUID;

@Repository
public interface FieldNativePolicyRepository extends JpaRepository<FieldNativePolicy, UUID> {
    Optional<FieldNativePolicy> findByOrganizationId(UUID organizationId);
}
