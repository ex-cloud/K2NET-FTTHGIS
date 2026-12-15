package com.company.ftthgis.domain.radius.repository;

import com.company.ftthgis.domain.radius.entity.RadiusNasDevice;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.stereotype.Repository;

import java.util.List;
import java.util.Optional;
import java.util.UUID;

@Repository
public interface RadiusNasDeviceRepository extends JpaRepository<RadiusNasDevice, UUID> {

    @Query("""
            SELECT n FROM RadiusNasDevice n
            LEFT JOIN FETCH n.project
            LEFT JOIN FETCH n.pop
            WHERE n.organization.id = :orgId
              AND (:projectId IS NULL OR n.project.id = :projectId)
            ORDER BY n.createdAt DESC
            """)
    List<RadiusNasDevice> findAllByOrgAndOptionalProject(
            @Param("orgId") UUID orgId,
            @Param("projectId") UUID projectId);

    Optional<RadiusNasDevice> findByIdAndOrganizationId(UUID id, UUID organizationId);

    long countByOrganizationId(UUID organizationId);

    boolean existsByWireguardIpIgnoreCase(String wireguardIp);

    boolean existsByOrganizationIdAndNameIgnoreCase(UUID organizationId, String name);

    @Query("""
            SELECT n FROM RadiusNasDevice n
            WHERE n.organization.id = :orgId
              AND n.project.id = :projectId
              AND n.isActive = TRUE
            ORDER BY n.lastSeenAt DESC NULLS LAST, n.createdAt ASC
            """)
    List<RadiusNasDevice> findActiveByOrgAndProject(
            @Param("orgId") UUID orgId,
            @Param("projectId") UUID projectId);
}
