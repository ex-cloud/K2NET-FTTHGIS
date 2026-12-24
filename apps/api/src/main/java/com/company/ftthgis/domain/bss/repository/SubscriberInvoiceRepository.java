package com.company.ftthgis.domain.bss.repository;

import com.company.ftthgis.domain.bss.entity.SubscriberInvoice;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.JpaSpecificationExecutor;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.stereotype.Repository;

import java.time.LocalDate;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

@Repository
public interface SubscriberInvoiceRepository
        extends JpaRepository<SubscriberInvoice, UUID>, JpaSpecificationExecutor<SubscriberInvoice> {

    Optional<SubscriberInvoice> findByIdAndOrganizationId(UUID id, UUID organizationId);

    Optional<SubscriberInvoice> findByOrganizationIdAndInvoiceNumberIgnoreCase(UUID organizationId, String invoiceNumber);

    Optional<SubscriberInvoice> findByOrganizationIdAndGatewayExternalId(UUID organizationId, String gatewayExternalId);

    @Query("SELECT i FROM SubscriberInvoice i JOIN FETCH i.organization JOIN FETCH i.customer LEFT JOIN FETCH i.subscription s LEFT JOIN FETCH s.plan WHERE i.publicPayToken = :token")
    Optional<SubscriberInvoice> findByPublicPayTokenWithRelations(@Param("token") String token);

    @Query("SELECT CASE WHEN COUNT(i) > 0 THEN true ELSE false END FROM SubscriberInvoice i WHERE i.organization.id = :orgId AND i.subscription.id = :subId AND i.billingPeriod = :period AND i.status <> 'VOID'")
    boolean existsNonVoidByOrgSubAndPeriod(
            @Param("orgId") UUID orgId,
            @Param("subId") UUID subId,
            @Param("period") String period);

    boolean existsByOrganizationIdAndInvoiceNumberIgnoreCase(UUID organizationId, String invoiceNumber);

    List<SubscriberInvoice> findByOrganizationId(UUID organizationId);

    @Query("SELECT i FROM SubscriberInvoice i LEFT JOIN FETCH i.subscription s LEFT JOIN FETCH s.plan WHERE i.organization.id = :orgId AND i.customer.id = :customerId ORDER BY i.issueDate DESC, i.createdAt DESC")
    List<SubscriberInvoice> findByOrganizationIdAndCustomerIdOrderByIssueDateDesc(
            @Param("orgId") UUID orgId,
            @Param("customerId") UUID customerId);

    @Query("SELECT i FROM SubscriberInvoice i WHERE i.organization.id = :orgId AND (:projectId IS NULL OR i.project.id = :projectId)")
    List<SubscriberInvoice> findAllByOrgAndOptionalProject(
            @Param("orgId") UUID orgId,
            @Param("projectId") UUID projectId);

    @Query("SELECT i FROM SubscriberInvoice i JOIN FETCH i.subscription s JOIN FETCH s.plan JOIN FETCH i.customer WHERE i.organization.id = :orgId AND i.status IN ('UNPAID', 'PARTIAL', 'OVERDUE') AND i.dueDate <= :cutoffDate")
    List<SubscriberInvoice> findOverdueCandidatesByOrg(
            @Param("orgId") UUID orgId,
            @Param("cutoffDate") LocalDate cutoffDate);

    @Query("SELECT i FROM SubscriberInvoice i JOIN FETCH i.organization JOIN FETCH i.customer WHERE i.organization.id = :orgId AND i.status IN ('UNPAID', 'PARTIAL') AND i.dueDate BETWEEN :fromDate AND :toDate")
    List<SubscriberInvoice> findUpcomingReminderCandidates(
            @Param("orgId") UUID orgId,
            @Param("fromDate") LocalDate fromDate,
            @Param("toDate") LocalDate toDate);

    long countByOrganizationIdAndBillingPeriod(UUID organizationId, String billingPeriod);
}
