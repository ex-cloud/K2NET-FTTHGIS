package com.company.ftthgis.domain.network.repository;

import com.company.ftthgis.domain.network.entity.ODC;
import com.company.ftthgis.domain.network.entity.OLT;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.JpaSpecificationExecutor;
import org.springframework.stereotype.Repository;

import java.util.List;
import java.util.Optional;
import java.util.UUID;

@Repository
public interface ODCRepository extends JpaRepository<ODC, UUID>, JpaSpecificationExecutor<ODC> {
    boolean existsByCode(String code);
    boolean existsByOrganizationIdAndProjectIdAndCode(UUID organizationId, UUID projectId, String code);

    Optional<ODC> findByCode(String code);
    Optional<ODC> findFirstByOrganizationIdAndCode(UUID organizationId, String code);
    List<ODC> findByOrganizationIdAndProjectId(UUID organizationId, UUID projectId);

    List<ODC> findByOlt(OLT olt);

    long countByPonPortId(UUID ponPortId);

    List<ODC> findByPonPortId(UUID ponPortId);

    @org.springframework.data.jpa.repository.Query("SELECT COUNT(DISTINCT o.ponPort.id) FROM ODC o WHERE o.ponPort.olt.id = :oltId AND o.deletedAt IS NULL")
    long countDistinctUsedPonPortsByOltId(@org.springframework.data.repository.query.Param("oltId") UUID oltId);

    List<ODC> findTop5ByCodeContainingIgnoreCaseOrNameContainingIgnoreCase(String code, String name);
}
