package com.company.ftthgis.domain.field.repository;

import com.company.ftthgis.domain.field.entity.FieldLiveLocation;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.stereotype.Repository;

import java.time.OffsetDateTime;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

@Repository
public interface FieldLiveLocationRepository extends JpaRepository<FieldLiveLocation, UUID> {

    Optional<FieldLiveLocation> findFirstByOrganizationIdAndTechnicianUserIdOrderByRecordedAtDesc(
            UUID organizationId, UUID technicianUserId);

    @Query("""
            SELECT l FROM FieldLiveLocation l
            WHERE l.organization.id = :orgId
              AND l.expiresAt > :now
              AND (:projectId IS NULL OR l.projectId = :projectId)
            ORDER BY l.recordedAt DESC
            """)
    List<FieldLiveLocation> findActiveRecentLocations(
            @Param("orgId") UUID orgId,
            @Param("projectId") UUID projectId,
            @Param("now") OffsetDateTime now,
            Pageable pageable);

    @Modifying
    @Query("DELETE FROM FieldLiveLocation l WHERE l.expiresAt <= :cutoff")
    int deleteExpiredBefore(@Param("cutoff") OffsetDateTime cutoff);
}
