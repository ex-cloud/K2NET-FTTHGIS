package com.company.ftthgis.domain.wholesale.repository;

import com.company.ftthgis.domain.wholesale.entity.WholesaleFiberLeaseCore;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.stereotype.Repository;

import java.util.Collection;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

@Repository
public interface WholesaleFiberLeaseCoreRepository extends JpaRepository<WholesaleFiberLeaseCore, UUID> {

    List<WholesaleFiberLeaseCore> findByOrganizationIdAndReleasedAtIsNull(UUID organizationId);

    List<WholesaleFiberLeaseCore> findByOrganizationIdAndLeaseIdAndReleasedAtIsNullOrderByCoreNumberAsc(
            UUID organizationId, UUID leaseId);

    List<WholesaleFiberLeaseCore> findByOrganizationIdAndCableIdAndReleasedAtIsNullOrderByCoreNumberAsc(
            UUID organizationId, UUID cableId);

    List<WholesaleFiberLeaseCore> findByOrganizationIdAndFiberCoreIdInAndReleasedAtIsNull(
            UUID organizationId, Collection<UUID> fiberCoreIds);

    Optional<WholesaleFiberLeaseCore> findByFiberCoreIdAndReleasedAtIsNull(UUID fiberCoreId);
}
