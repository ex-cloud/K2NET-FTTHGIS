package com.company.ftthgis.domain.bss.repository;

import com.company.ftthgis.domain.bss.entity.TenantPaymentConfig;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.stereotype.Repository;

import java.util.List;
import java.util.Optional;
import java.util.UUID;

@Repository
public interface TenantPaymentConfigRepository extends JpaRepository<TenantPaymentConfig, UUID> {

    Optional<TenantPaymentConfig> findFirstByOrganizationId(UUID organizationId);

    Optional<TenantPaymentConfig> findFirstByWaPhoneNumberId(String waPhoneNumberId);

    List<TenantPaymentConfig> findAllByAutoGenerateEnabledTrue();
}
