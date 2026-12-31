package com.company.ftthgis.domain.field.repository;

import com.company.ftthgis.domain.field.entity.FieldWorkOrderMaterial;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.stereotype.Repository;

import java.util.List;
import java.util.UUID;

@Repository
public interface FieldWorkOrderMaterialRepository extends JpaRepository<FieldWorkOrderMaterial, UUID> {

    List<FieldWorkOrderMaterial> findByOrganizationIdAndTaskIdOrderByRecordedAtDesc(UUID organizationId, UUID taskId);

    List<FieldWorkOrderMaterial> findByOrganizationIdAndProjectIdOrderByRecordedAtDesc(UUID organizationId, UUID projectId);
}
