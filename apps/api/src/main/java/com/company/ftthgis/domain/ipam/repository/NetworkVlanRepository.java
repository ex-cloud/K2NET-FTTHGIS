package com.company.ftthgis.domain.ipam.repository;

import com.company.ftthgis.domain.ipam.entity.NetworkVlan;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.stereotype.Repository;

import java.util.List;
import java.util.Optional;
import java.util.UUID;

@Repository
public interface NetworkVlanRepository extends JpaRepository<NetworkVlan, UUID> {

    @Query("""
            SELECT v FROM NetworkVlan v
            LEFT JOIN FETCH v.project
            LEFT JOIN FETCH v.pop
            WHERE v.organization.id = :orgId
              AND (:projectId IS NULL OR v.project.id = :projectId)
            ORDER BY v.vlanId ASC
            """)
    List<NetworkVlan> findAllByOrgAndOptionalProject(@Param("orgId") UUID orgId, @Param("projectId") UUID projectId);

    Optional<NetworkVlan> findByIdAndOrganizationId(UUID id, UUID organizationId);

    boolean existsByOrganizationIdAndProjectIdAndVlanId(UUID organizationId, UUID projectId, Integer vlanId);
}
