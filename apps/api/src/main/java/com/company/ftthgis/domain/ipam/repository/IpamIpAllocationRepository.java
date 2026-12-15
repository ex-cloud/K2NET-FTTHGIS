package com.company.ftthgis.domain.ipam.repository;

import com.company.ftthgis.domain.ipam.entity.IpamIpAllocation;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.stereotype.Repository;

import java.util.List;
import java.util.Optional;
import java.util.UUID;

@Repository
public interface IpamIpAllocationRepository extends JpaRepository<IpamIpAllocation, UUID> {

    @Query("""
            SELECT a FROM IpamIpAllocation a
            JOIN FETCH a.pool
            WHERE a.organization.id = :orgId
              AND (:poolId IS NULL OR a.pool.id = :poolId)
            ORDER BY a.createdAt DESC
            """)
    List<IpamIpAllocation> findAllByOrgAndOptionalPool(@Param("orgId") UUID orgId, @Param("poolId") UUID poolId);

    Optional<IpamIpAllocation> findByIdAndOrganizationId(UUID id, UUID organizationId);

    @Query("""
            SELECT COUNT(a) FROM IpamIpAllocation a
            WHERE a.organization.id = :orgId AND a.pool.id = :poolId AND a.status <> 'RELEASED'
            """)
    long countActiveByPool(@Param("orgId") UUID orgId, @Param("poolId") UUID poolId);

    @Query("""
            SELECT COUNT(a) > 0 FROM IpamIpAllocation a
            WHERE a.organization.id = :orgId AND a.pool.id = :poolId
              AND a.ipAddress = :ipAddress AND a.status <> 'RELEASED'
            """)
    boolean existsActiveIpInPool(@Param("orgId") UUID orgId, @Param("poolId") UUID poolId, @Param("ipAddress") String ipAddress);
}
