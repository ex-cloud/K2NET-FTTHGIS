package com.company.ftthgis.domain.network.repository;

import com.company.ftthgis.domain.network.entity.JointClosure;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.JpaSpecificationExecutor;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.stereotype.Repository;

import java.util.UUID;

@Repository
public interface JointClosureRepository extends JpaRepository<JointClosure, UUID>, JpaSpecificationExecutor<JointClosure> {

    boolean existsByOrganizationIdAndProjectIdAndCode(UUID organizationId, UUID projectId, String code);

    long countByProjectId(UUID projectId);

    @Query(value = "SELECT j.code FROM joint_closures j WHERE j.project_id = :projectId AND j.deleted_at IS NULL " +
            "ORDER BY ST_Distance(j.geom::geography, ST_SetSRID(ST_MakePoint(:lng, :lat), 4326)::geography) ASC LIMIT 1",
            nativeQuery = true)
    String findNearestClosureCode(@Param("projectId") UUID projectId, @Param("lat") double lat, @Param("lng") double lng);
}
