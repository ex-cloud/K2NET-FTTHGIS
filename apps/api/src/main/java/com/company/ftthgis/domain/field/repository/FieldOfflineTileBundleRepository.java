package com.company.ftthgis.domain.field.repository;

import com.company.ftthgis.domain.field.entity.FieldOfflineTileBundle;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.stereotype.Repository;

import java.util.List;
import java.util.Optional;
import java.util.UUID;

@Repository
public interface FieldOfflineTileBundleRepository extends JpaRepository<FieldOfflineTileBundle, UUID> {

    Optional<FieldOfflineTileBundle> findByIdAndOrganizationId(UUID id, UUID organizationId);

    List<FieldOfflineTileBundle> findByOrganizationIdAndProjectIdOrderByCreatedAtDesc(
            UUID organizationId, UUID projectId);

    List<FieldOfflineTileBundle> findByOrganizationIdOrderByCreatedAtDesc(UUID organizationId);
}
