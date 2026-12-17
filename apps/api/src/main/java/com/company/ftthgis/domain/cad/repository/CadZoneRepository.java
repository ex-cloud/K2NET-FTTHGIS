package com.company.ftthgis.domain.cad.repository;

import com.company.ftthgis.domain.cad.entity.CadZone;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;
import java.util.Optional;
import java.util.UUID;

public interface CadZoneRepository extends JpaRepository<CadZone, UUID> {
    List<CadZone> findByOrganizationIdAndProjectIdOrderByCreatedAtDesc(UUID organizationId, UUID projectId);
    Optional<CadZone> findByIdAndOrganizationId(UUID id, UUID organizationId);
    boolean existsByOrganizationIdAndProjectIdAndCodeIgnoreCase(UUID organizationId, UUID projectId, String code);
}
