package com.company.ftthgis.domain.cad.repository;

import com.company.ftthgis.domain.cad.entity.AiFtthDesignRun;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.stereotype.Repository;

import java.util.List;
import java.util.Optional;
import java.util.UUID;

@Repository
public interface AiFtthDesignRunRepository extends JpaRepository<AiFtthDesignRun, UUID> {
    List<AiFtthDesignRun> findByOrganizationIdAndProjectIdOrderByCreatedAtDesc(UUID organizationId, UUID projectId);
    Optional<AiFtthDesignRun> findByIdAndOrganizationId(UUID id, UUID organizationId);
}
