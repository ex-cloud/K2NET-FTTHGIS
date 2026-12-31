package com.company.ftthgis.domain.bss.repository;

import com.company.ftthgis.domain.bss.entity.SubscriberSubscription;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.JpaSpecificationExecutor;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.stereotype.Repository;

import java.util.Collection;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

@Repository
public interface SubscriberSubscriptionRepository
        extends JpaRepository<SubscriberSubscription, UUID>, JpaSpecificationExecutor<SubscriberSubscription> {

    Optional<SubscriberSubscription> findByIdAndOrganizationId(UUID id, UUID organizationId);

    List<SubscriberSubscription> findByOrganizationIdAndCustomerIdOrderByCreatedAtDesc(UUID organizationId, UUID customerId);

    @Query("SELECT s FROM SubscriberSubscription s JOIN FETCH s.plan JOIN FETCH s.customer c LEFT JOIN FETCH c.odp LEFT JOIN FETCH s.project WHERE s.organization.id = :orgId AND s.customer.id IN :customerIds AND s.status <> 'TERMINATED'")
    List<SubscriberSubscription> findActiveOrPendingByOrgAndCustomerIds(
            @Param("orgId") UUID orgId,
            @Param("customerIds") Collection<UUID> customerIds);

    @Query("SELECT s FROM SubscriberSubscription s WHERE s.organization.id = :orgId AND s.customer.id = :customerId AND s.status <> 'TERMINATED'")
    Optional<SubscriberSubscription> findNonTerminatedByOrgAndCustomerId(
            @Param("orgId") UUID orgId,
            @Param("customerId") UUID customerId);

    boolean existsByOrganizationIdAndPppoeUsernameIgnoreCaseAndStatusNot(UUID organizationId, String pppoeUsername, String excludedStatus);

    boolean existsByOrganizationIdAndPppoeUsernameIgnoreCaseAndIdNotAndStatusNot(UUID organizationId, String pppoeUsername, UUID id, String excludedStatus);

    boolean existsByOrganizationIdAndContractNumberIgnoreCase(UUID organizationId, String contractNumber);

    long countByOrganizationIdAndPlanIdAndStatusNot(UUID organizationId, UUID planId, String excludedStatus);

    long countByOrganizationIdAndStatus(UUID organizationId, String status);

    long countByOrganizationIdAndProjectIdAndStatus(UUID organizationId, UUID projectId, String status);

    @Query("SELECT s FROM SubscriberSubscription s JOIN FETCH s.plan WHERE s.organization.id = :orgId AND (:projectId IS NULL OR s.project.id = :projectId)")
    List<SubscriberSubscription> findAllWithPlanByScope(
            @Param("orgId") UUID orgId,
            @Param("projectId") UUID projectId);

    @Query("SELECT s FROM SubscriberSubscription s JOIN FETCH s.customer JOIN FETCH s.plan LEFT JOIN FETCH s.project WHERE s.organization.id = :orgId AND s.status <> 'TERMINATED' AND (:projectId IS NULL OR s.project.id = :projectId) ORDER BY s.createdAt DESC")
    List<SubscriberSubscription> findNonTerminatedForFieldPack(
            @Param("orgId") UUID orgId,
            @Param("projectId") UUID projectId,
            Pageable pageable);
}
