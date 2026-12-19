package com.company.ftthgis.domain.network.repository;

import com.company.ftthgis.domain.network.entity.FiberCore;
import jakarta.persistence.LockModeType;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.stereotype.Repository;

import java.util.Collection;
import java.util.List;
import java.util.UUID;

@Repository
public interface FiberCoreRepository extends JpaRepository<FiberCore, UUID> {

    List<FiberCore> findByCableIdOrderByCoreNumberAsc(UUID cableId);
    List<FiberCore> findByCableIdAndStatus(UUID cableId, String status);
    int countByCableId(UUID cableId);
    int countByCableIdAndStatus(UUID cableId, String status);
    boolean existsByCableIdAndCoreNumber(UUID cableId, Integer coreNumber);

    /**
     * Acquires PostgreSQL row-level exclusive locks (SELECT ... FOR UPDATE) on target fiber cores
     * ordered by ID to prevent deadlocks during concurrent B2B dark fiber lease allocations.
     */
    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("SELECT fc FROM FiberCore fc JOIN FETCH fc.cable c WHERE fc.id IN :ids AND c.organization.id = :orgId AND c.deletedAt IS NULL ORDER BY fc.id ASC")
    List<FiberCore> findAllByIdInAndOrgIdForUpdate(@Param("ids") Collection<UUID> ids, @Param("orgId") UUID orgId);

    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("SELECT fc FROM FiberCore fc JOIN FETCH fc.cable c WHERE c.id = :cableId AND fc.coreNumber IN :coreNumbers AND c.organization.id = :orgId AND c.deletedAt IS NULL ORDER BY fc.coreNumber ASC")
    List<FiberCore> findByCableIdAndCoreNumbersForUpdate(
            @Param("cableId") UUID cableId,
            @Param("coreNumbers") Collection<Integer> coreNumbers,
            @Param("orgId") UUID orgId);
}
