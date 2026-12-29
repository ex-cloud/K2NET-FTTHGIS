package com.company.ftthgis.domain.field.repository;

import com.company.ftthgis.domain.field.entity.FieldSyncReceipt;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.stereotype.Repository;

import java.util.Optional;
import java.util.UUID;

@Repository
public interface FieldSyncReceiptRepository extends JpaRepository<FieldSyncReceipt, UUID> {

    Optional<FieldSyncReceipt> findByOrganizationIdAndClientMutationId(UUID organizationId, UUID clientMutationId);
}
