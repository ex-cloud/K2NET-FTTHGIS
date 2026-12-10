package com.company.ftthgis.domain.network.repository;

import com.company.ftthgis.domain.network.entity.OltPonPort;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.stereotype.Repository;

import java.util.List;
import java.util.Optional;
import java.util.UUID;

@Repository
public interface OltPonPortRepository extends JpaRepository<OltPonPort, UUID> {

    List<OltPonPort> findByOltIdOrderByPortIndexAsc(UUID oltId);

    List<OltPonPort> findByCardIdOrderByPortNumberAsc(UUID cardId);

    List<OltPonPort> findByOrganizationIdAndProjectIdOrderByPortIndexAsc(UUID organizationId, UUID projectId);

    Optional<OltPonPort> findByIdAndOltId(UUID id, UUID oltId);

    boolean existsByOltIdAndPortIndex(UUID oltId, String portIndex);

    long countByOltId(UUID oltId);
}
