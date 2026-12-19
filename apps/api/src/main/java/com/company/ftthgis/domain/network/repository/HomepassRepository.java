package com.company.ftthgis.domain.network.repository;

import com.company.ftthgis.domain.network.entity.Homepass;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.JpaSpecificationExecutor;
import org.springframework.stereotype.Repository;

import java.util.List;
import java.util.UUID;

@Repository
public interface HomepassRepository extends JpaRepository<Homepass, UUID>, JpaSpecificationExecutor<Homepass> {

    boolean existsByOrganizationIdAndProjectIdAndCode(UUID organizationId, UUID projectId, String code);

    List<Homepass> findByOrganizationIdAndProjectId(UUID organizationId, UUID projectId);

    long countByOrganizationId(UUID organizationId);

    long countByProjectId(UUID projectId);

    long countByProjectIdAndStatus(UUID projectId, String status);
}
