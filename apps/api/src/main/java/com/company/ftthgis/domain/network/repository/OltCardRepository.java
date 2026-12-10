package com.company.ftthgis.domain.network.repository;

import com.company.ftthgis.domain.network.entity.OltCard;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.stereotype.Repository;

import java.util.List;
import java.util.Optional;
import java.util.UUID;

@Repository
public interface OltCardRepository extends JpaRepository<OltCard, UUID> {

    List<OltCard> findByOltIdOrderBySlotNumberAsc(UUID oltId);

    boolean existsByOltIdAndSlotNumber(UUID oltId, Integer slotNumber);

    Optional<OltCard> findByIdAndOltId(UUID id, UUID oltId);

    long countByOltId(UUID oltId);
}
