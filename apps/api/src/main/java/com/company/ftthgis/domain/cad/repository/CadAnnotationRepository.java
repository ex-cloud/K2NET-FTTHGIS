package com.company.ftthgis.domain.cad.repository;

import com.company.ftthgis.domain.cad.entity.CadAnnotation;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;
import java.util.Optional;
import java.util.UUID;

public interface CadAnnotationRepository extends JpaRepository<CadAnnotation, UUID> {
    List<CadAnnotation> findByOrganizationIdAndProjectIdOrderByCreatedAtDesc(UUID organizationId, UUID projectId);
    Optional<CadAnnotation> findByIdAndOrganizationId(UUID id, UUID organizationId);
}
