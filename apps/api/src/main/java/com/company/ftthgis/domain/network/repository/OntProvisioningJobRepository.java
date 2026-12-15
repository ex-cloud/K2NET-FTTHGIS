package com.company.ftthgis.domain.network.repository;

import com.company.ftthgis.domain.network.entity.OntProvisioningJob;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.stereotype.Repository;

import java.util.UUID;

@Repository
public interface OntProvisioningJobRepository extends JpaRepository<OntProvisioningJob, UUID> {

    @Query("""
            SELECT j FROM OntProvisioningJob j
            JOIN FETCH j.olt
            LEFT JOIN FETCH j.customer
            LEFT JOIN FETCH j.subscription
            WHERE j.organization.id = :orgId
              AND (:projectId IS NULL OR j.project.id = :projectId)
            ORDER BY j.createdAt DESC
            """)
    Page<OntProvisioningJob> findAllByOrgAndOptionalProject(
            @Param("orgId") UUID orgId,
            @Param("projectId") UUID projectId,
            Pageable pageable);
}
