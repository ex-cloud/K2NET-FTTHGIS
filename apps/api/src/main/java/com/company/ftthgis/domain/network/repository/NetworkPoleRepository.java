package com.company.ftthgis.domain.network.repository;

import com.company.ftthgis.domain.network.entity.NetworkPole;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.JpaSpecificationExecutor;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.stereotype.Repository;

import java.math.BigDecimal;
import java.util.UUID;

@Repository
public interface NetworkPoleRepository extends JpaRepository<NetworkPole, UUID>, JpaSpecificationExecutor<NetworkPole> {

    boolean existsByOrganizationIdAndProjectIdAndCode(UUID organizationId, UUID projectId, String code);

    long countByProjectId(UUID projectId);

    long countByProjectIdAndOwnershipType(UUID projectId, String ownershipType);

    @Query("SELECT COALESCE(SUM(p.monthlyRowFee), 0) FROM NetworkPole p WHERE p.project.id = :projectId")
    BigDecimal sumMonthlyRowFeeByProjectId(@Param("projectId") UUID projectId);

    @Query(value = "SELECT p.code FROM network_poles p WHERE p.project_id = :projectId AND p.deleted_at IS NULL " +
            "ORDER BY ST_Distance(p.geom::geography, ST_SetSRID(ST_MakePoint(:lng, :lat), 4326)::geography) ASC LIMIT 1",
            nativeQuery = true)
    String findNearestPoleCode(@Param("projectId") UUID projectId, @Param("lat") double lat, @Param("lng") double lng);
}
