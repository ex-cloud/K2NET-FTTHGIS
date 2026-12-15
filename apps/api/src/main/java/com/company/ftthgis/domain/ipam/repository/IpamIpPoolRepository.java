package com.company.ftthgis.domain.ipam.repository;

import com.company.ftthgis.domain.ipam.entity.IpamIpPool;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.stereotype.Repository;

import java.util.List;
import java.util.Optional;
import java.util.UUID;

@Repository
public interface IpamIpPoolRepository extends JpaRepository<IpamIpPool, UUID> {

    @Query("""
            SELECT p FROM IpamIpPool p
            LEFT JOIN FETCH p.project
            LEFT JOIN FETCH p.pop
            WHERE p.organization.id = :orgId
              AND (:projectId IS NULL OR p.project.id = :projectId)
            ORDER BY p.createdAt DESC
            """)
    List<IpamIpPool> findAllByOrgAndOptionalProject(@Param("orgId") UUID orgId, @Param("projectId") UUID projectId);

    Optional<IpamIpPool> findByIdAndOrganizationId(UUID id, UUID organizationId);

    boolean existsByOrganizationIdAndNameIgnoreCase(UUID organizationId, String name);
}
