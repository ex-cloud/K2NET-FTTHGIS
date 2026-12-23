package com.company.ftthgis.domain.edge.repository;

import com.company.ftthgis.domain.edge.entity.EdgeAgentJob;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.stereotype.Repository;

import java.time.LocalDateTime;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

@Repository
public interface EdgeAgentJobRepository extends JpaRepository<EdgeAgentJob, UUID> {

    List<EdgeAgentJob> findTop50ByAgentIdAndOrganizationIdOrderByCreatedAtDesc(UUID agentId, UUID organizationId);

    Optional<EdgeAgentJob> findByIdAndAgentIdAndOrganizationId(UUID id, UUID agentId, UUID organizationId);

    @Query(value = """
            SELECT * FROM edge_agent_jobs
            WHERE agent_id = :agentId
              AND status = 'QUEUED'
              AND expires_at > NOW()
            ORDER BY created_at ASC
            FOR UPDATE SKIP LOCKED
            LIMIT 1
            """, nativeQuery = true)
    Optional<EdgeAgentJob> lockNextQueuedJobForAgent(@Param("agentId") UUID agentId);

    @Modifying
    @Query("""
            UPDATE EdgeAgentJob j
            SET j.status = 'EXPIRED', j.updatedAt = :now
            WHERE j.agent.id = :agentId
              AND j.status IN ('QUEUED', 'CLAIMED')
              AND j.expiresAt < :now
            """)
    int expireStaleJobs(@Param("agentId") UUID agentId, @Param("now") LocalDateTime now);

    long countByOrganizationIdAndStatusAndCreatedAtAfter(UUID organizationId, String status, LocalDateTime after);
}
