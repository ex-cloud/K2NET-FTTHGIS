package com.company.ftthgis.domain.network.repository;

import com.company.ftthgis.domain.network.entity.NetworkPop;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.JpaSpecificationExecutor;
import org.springframework.stereotype.Repository;

import java.util.List;
import java.util.Optional;
import java.util.UUID;

@Repository
public interface NetworkPopRepository extends JpaRepository<NetworkPop, UUID>, JpaSpecificationExecutor<NetworkPop> {

    boolean existsByOrganizationIdAndProjectIdAndCode(UUID organizationId, UUID projectId, String code);

    Optional<NetworkPop> findFirstByOrganizationIdAndProjectIdAndCode(UUID organizationId, UUID projectId, String code);

    List<NetworkPop> findByOrganizationIdAndProjectIdOrderByCodeAsc(UUID organizationId, UUID projectId);

    long countByOrganizationId(UUID organizationId);
}
