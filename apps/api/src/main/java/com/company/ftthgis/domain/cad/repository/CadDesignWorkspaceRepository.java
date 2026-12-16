package com.company.ftthgis.domain.cad.repository;

import com.company.ftthgis.domain.cad.entity.CadDesignWorkspace;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.JpaSpecificationExecutor;
import org.springframework.stereotype.Repository;

import java.util.List;
import java.util.Optional;
import java.util.UUID;

@Repository
public interface CadDesignWorkspaceRepository
        extends JpaRepository<CadDesignWorkspace, UUID>, JpaSpecificationExecutor<CadDesignWorkspace> {

    List<CadDesignWorkspace> findByOrganizationIdAndProjectIdOrderByUpdatedAtDesc(UUID organizationId, UUID projectId);

    Optional<CadDesignWorkspace> findByIdAndOrganizationId(UUID id, UUID organizationId);

    boolean existsByOrganizationIdAndProjectIdAndCodeIgnoreCase(UUID organizationId, UUID projectId, String code);
}
