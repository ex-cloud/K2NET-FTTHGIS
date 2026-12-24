package com.company.ftthgis.domain.network.repository;

import com.company.ftthgis.domain.network.entity.Customer;
import com.company.ftthgis.domain.network.entity.ODP;
import jakarta.persistence.LockModeType;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.stereotype.Repository;

import java.util.List;
import java.util.Optional;
import java.util.UUID;

import org.springframework.data.jpa.repository.JpaSpecificationExecutor;

@Repository
public interface CustomerRepository extends JpaRepository<Customer, UUID>, JpaSpecificationExecutor<Customer> {
    Optional<Customer> findByCode(String code);
    Optional<Customer> findFirstByOrganizationIdAndCode(UUID organizationId, String code);
    Optional<Customer> findByIdAndOrganizationId(UUID id, UUID organizationId);

    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @org.springframework.data.jpa.repository.Query("SELECT c FROM Customer c WHERE c.id = :id AND c.organization.id = :orgId")
    Optional<Customer> findByIdAndOrganizationIdForUpdate(
            @org.springframework.data.repository.query.Param("id") UUID id,
            @org.springframework.data.repository.query.Param("orgId") UUID orgId);

    List<Customer> findByOrganizationIdOrderByNameAsc(UUID organizationId);

    boolean existsByCode(String code);
    boolean existsByOrganizationIdAndProjectIdAndCode(UUID organizationId, UUID projectId, String code);

    List<Customer> findByOdp(ODP odp);

    boolean existsByOdpIdAndSplitterPortNumber(UUID odpId, Integer splitterPortNumber);

    boolean existsByOdpIdAndSplitterPortNumberAndIdNot(UUID odpId, Integer splitterPortNumber, UUID id);

    List<Customer> findTop5ByCodeContainingIgnoreCaseOrNameContainingIgnoreCase(String code, String name);

    long countByProjectId(UUID projectId);
    
    @org.springframework.data.jpa.repository.Query("SELECT COUNT(c) FROM Customer c WHERE (c.zone.id = :zoneId OR c.odp.zone.id = :zoneId) AND c.deletedAt IS NULL")
    long countByZoneId(@org.springframework.data.repository.query.Param("zoneId") UUID zoneId);

    @org.springframework.data.jpa.repository.Query("SELECT COUNT(c) FROM Customer c WHERE c.odp.odc.ponPort.id = :ponPortId AND c.deletedAt IS NULL")
    long countByPonPortId(@org.springframework.data.repository.query.Param("ponPortId") UUID ponPortId);

    @org.springframework.data.jpa.repository.Query("SELECT COUNT(c) FROM Customer c WHERE (c.odp.odc.olt.id = :oltId OR c.odp.odc.ponPort.olt.id = :oltId) AND c.deletedAt IS NULL")
    long countByOltId(@org.springframework.data.repository.query.Param("oltId") UUID oltId);

    void deleteByOrganizationId(UUID organizationId);
}
