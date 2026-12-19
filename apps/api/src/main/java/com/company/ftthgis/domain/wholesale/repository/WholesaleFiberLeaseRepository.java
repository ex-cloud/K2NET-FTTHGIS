package com.company.ftthgis.domain.wholesale.repository;

import com.company.ftthgis.domain.wholesale.entity.WholesaleFiberLease;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.stereotype.Repository;

import java.util.List;
import java.util.Optional;
import java.util.UUID;

@Repository
public interface WholesaleFiberLeaseRepository extends JpaRepository<WholesaleFiberLease, UUID> {

    List<WholesaleFiberLease> findByOrganizationIdOrderByCreatedAtDesc(UUID organizationId);

    Optional<WholesaleFiberLease> findByIdAndOrganizationId(UUID id, UUID organizationId);

    boolean existsByOrganizationIdAndContractNumberIgnoreCase(UUID organizationId, String contractNumber);

    boolean existsByOrganizationIdAndContractNumberIgnoreCaseAndIdNot(UUID organizationId, String contractNumber, UUID id);
}
