package com.company.ftthgis.domain.tenant.repository;

import com.company.ftthgis.domain.tenant.entity.Organization;
import com.company.ftthgis.domain.tenant.entity.TenantApiKey;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.stereotype.Repository;
import org.springframework.transaction.annotation.Transactional;

import java.time.LocalDateTime;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

@Repository
public interface TenantApiKeyRepository extends JpaRepository<TenantApiKey, UUID> {

    List<TenantApiKey> findByOrganizationOrderByCreatedAtDesc(Organization organization);

    Optional<TenantApiKey> findByKeyHash(String keyHash);

    @Query("SELECT k FROM TenantApiKey k JOIN FETCH k.organization WHERE k.keyHash = :keyHash")
    Optional<TenantApiKey> findByKeyHashWithOrganization(@Param("keyHash") String keyHash);

    Optional<TenantApiKey> findByKeyHashAndIsActiveTrue(String keyHash);

    @Query(value = "SELECT * FROM tenant_api_keys WHERE organization_id = :orgId ORDER BY created_at DESC", nativeQuery = true)
    List<TenantApiKey> findByOrganizationIdNative(@Param("orgId") UUID orgId);

    @Query(value = "SELECT * FROM tenant_api_keys WHERE organization_id = :orgId AND token_type = :tokenType ORDER BY created_at DESC", nativeQuery = true)
    List<TenantApiKey> findByOrganizationIdAndTokenTypeOrderByCreatedAtDesc(@Param("orgId") UUID orgId, @Param("tokenType") String tokenType);

    @Query(value = "SELECT * FROM tenant_api_keys WHERE organization_id = :orgId AND is_active = true ORDER BY created_at DESC", nativeQuery = true)
    List<TenantApiKey> findActiveByOrganizationIdNative(@Param("orgId") UUID orgId);

    @Query(value = "SELECT * FROM tenant_api_keys WHERE id = :keyId AND organization_id = :orgId LIMIT 1", nativeQuery = true)
    Optional<TenantApiKey> findByIdAndOrganizationIdNative(@Param("orgId") UUID orgId, @Param("keyId") UUID keyId);

    List<TenantApiKey> findByOwnerUserIdOrderByCreatedAtDesc(UUID ownerUserId);

    List<TenantApiKey> findByOwnerUserIdAndOrganizationIdOrderByCreatedAtDesc(UUID ownerUserId, UUID organizationId);

    Optional<TenantApiKey> findByIdAndOwnerUserId(UUID id, UUID ownerUserId);

    @Query("SELECT k FROM TenantApiKey k WHERE k.ownerUserId = :ownerUserId AND k.organization.id = :orgId AND k.tokenType = 'PAT' AND k.isActive = true")
    List<TenantApiKey> findAllActiveByOwnerUserIdAndOrganizationId(@Param("ownerUserId") UUID ownerUserId, @Param("orgId") UUID orgId);

    @Query("SELECT k FROM TenantApiKey k WHERE k.ownerUserId = :ownerUserId AND k.tokenType = 'PAT' AND k.isActive = true")
    List<TenantApiKey> findAllActivePatsByOwnerUserId(@Param("ownerUserId") UUID ownerUserId);

    @Query("SELECT k FROM TenantApiKey k JOIN FETCH k.organization WHERE k.isActive = true AND k.expiresAt IS NOT NULL")
    List<TenantApiKey> findAllActiveWithExpiresAtNotNull();

    @Query("SELECT k FROM TenantApiKey k JOIN FETCH k.organization ORDER BY k.createdAt DESC")
    List<TenantApiKey> findAllWithOrganizationOrderByCreatedAtDesc();

    @Modifying
    @Query(value = "UPDATE tenant_api_keys SET is_active = false, updated_at = NOW() WHERE id = :keyId AND organization_id = :orgId", nativeQuery = true)
    int revokeKeyNative(@Param("orgId") UUID orgId, @Param("keyId") UUID keyId);

    @Transactional
    @Modifying
    @Query(value = "UPDATE tenant_api_keys SET last_used_at = :usedAt, last_used_ip = :usedIp WHERE id = :keyId", nativeQuery = true)
    void touchLastUsedNative(@Param("keyId") UUID keyId, @Param("usedAt") LocalDateTime usedAt, @Param("usedIp") String usedIp);

    @Query(value = "SELECT COUNT(*) FROM tenant_api_keys WHERE organization_id = :orgId AND is_active = true", nativeQuery = true)
    long countActiveByOrganizationIdNative(@Param("orgId") UUID orgId);
}
