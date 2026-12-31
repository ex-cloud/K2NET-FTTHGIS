package com.company.ftthgis.domain.field.repository;

import com.company.ftthgis.domain.field.entity.FieldDeviceToken;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.stereotype.Repository;

import java.util.Collection;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

@Repository
public interface FieldDeviceTokenRepository extends JpaRepository<FieldDeviceToken, UUID> {

    Optional<FieldDeviceToken> findByIdAndOrganizationId(UUID id, UUID organizationId);

    Optional<FieldDeviceToken> findByOrganizationIdAndUserIdAndDeviceFingerprint(
            UUID organizationId, UUID userId, String deviceFingerprint);

    Optional<FieldDeviceToken> findByOrganizationIdAndPushTokenAndRevokedAtIsNull(
            UUID organizationId, String pushToken);

    List<FieldDeviceToken> findByOrganizationIdOrderByLastSeenAtDesc(UUID organizationId);

    List<FieldDeviceToken> findByOrganizationIdAndUserIdAndRevokedAtIsNullOrderByLastSeenAtDesc(
            UUID organizationId, UUID userId);

    List<FieldDeviceToken> findByOrganizationIdAndUserIdInAndRevokedAtIsNullAndPushTokenIsNotNull(
            UUID organizationId, Collection<UUID> userIds);

    List<FieldDeviceToken> findByOrganizationIdAndRevokedAtIsNullAndPushTokenIsNotNull(UUID organizationId);
}
