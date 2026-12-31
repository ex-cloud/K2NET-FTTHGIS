package com.company.ftthgis.domain.field.repository;

import com.company.ftthgis.domain.field.entity.FieldCustomerSignoff;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.stereotype.Repository;

import java.util.Collection;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

@Repository
public interface FieldCustomerSignoffRepository extends JpaRepository<FieldCustomerSignoff, UUID> {

    Optional<FieldCustomerSignoff> findByIdAndOrganizationId(UUID id, UUID organizationId);

    Optional<FieldCustomerSignoff> findByOrganizationIdAndClientMutationId(UUID organizationId, UUID clientMutationId);

    List<FieldCustomerSignoff> findByOrganizationIdAndTaskIdOrderBySignedAtDesc(UUID organizationId, UUID taskId);

    List<FieldCustomerSignoff> findByOrganizationIdAndSubscriptionIdInOrderBySignedAtDesc(
            UUID organizationId,
            Collection<UUID> subscriptionIds
    );
}
