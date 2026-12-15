package com.company.ftthgis.domain.bss.repository;

import com.company.ftthgis.domain.bss.entity.SubscriberPayment;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.JpaSpecificationExecutor;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.stereotype.Repository;

import java.util.List;
import java.util.UUID;

@Repository
public interface SubscriberPaymentRepository
        extends JpaRepository<SubscriberPayment, UUID>, JpaSpecificationExecutor<SubscriberPayment> {

    boolean existsByOrganizationIdAndExternalTxId(UUID organizationId, String externalTxId);

    List<SubscriberPayment> findByOrganizationIdAndInvoiceIdOrderByPaidAtDesc(UUID organizationId, UUID invoiceId);

    @Query("SELECT p FROM SubscriberPayment p WHERE p.organization.id = :orgId AND (:projectId IS NULL OR p.project.id = :projectId)")
    List<SubscriberPayment> findAllByOrgAndOptionalProject(
            @Param("orgId") UUID orgId,
            @Param("projectId") UUID projectId);
}
