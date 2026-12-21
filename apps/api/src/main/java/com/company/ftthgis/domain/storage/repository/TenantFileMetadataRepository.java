package com.company.ftthgis.domain.storage.repository;

import com.company.ftthgis.domain.storage.entity.TenantFileMetadata;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.Collection;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

public interface TenantFileMetadataRepository extends JpaRepository<TenantFileMetadata, UUID> {

    List<TenantFileMetadata> findByOrganizationIdOrderByCreatedAtDesc(UUID organizationId);

    Optional<TenantFileMetadata> findByOrganizationIdAndObjectKey(UUID organizationId, String objectKey);

    List<TenantFileMetadata> findByOrganizationIdAndObjectKeyIn(UUID organizationId, Collection<String> objectKeys);
}
