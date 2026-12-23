package com.company.ftthgis.domain.edge.repository;

import com.company.ftthgis.domain.edge.entity.HybridEdgeAgent;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.stereotype.Repository;

import java.util.List;
import java.util.Optional;
import java.util.UUID;

@Repository
public interface HybridEdgeAgentRepository extends JpaRepository<HybridEdgeAgent, UUID> {

    @Query("""
            SELECT a FROM HybridEdgeAgent a
            LEFT JOIN FETCH a.project
            LEFT JOIN FETCH a.pop
            WHERE a.organization.id = :orgId
              AND (:projectId IS NULL OR a.project.id = :projectId)
            ORDER BY a.createdAt DESC
            """)
    List<HybridEdgeAgent> findAllByOrgAndOptionalProject(
            @Param("orgId") UUID orgId,
            @Param("projectId") UUID projectId);

    Optional<HybridEdgeAgent> findByIdAndOrganizationId(UUID id, UUID organizationId);

    @Query("""
            SELECT a FROM HybridEdgeAgent a
            JOIN FETCH a.organization
            LEFT JOIN FETCH a.project
            LEFT JOIN FETCH a.pop
            WHERE a.tokenHash = :tokenHash
            """)
    Optional<HybridEdgeAgent> findByTokenHashWithOrg(@Param("tokenHash") String tokenHash);

    boolean existsByOrganizationIdAndAgentCodeIgnoreCase(UUID organizationId, String agentCode);

    boolean existsByWireguardIpIgnoreCase(String wireguardIp);

    long countByOrganizationId(UUID organizationId);
}
