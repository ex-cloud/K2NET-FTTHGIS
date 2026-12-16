package com.company.ftthgis.domain.upstream.repository;

import com.company.ftthgis.domain.upstream.entity.UpstreamBgpPeer;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.JpaSpecificationExecutor;
import org.springframework.stereotype.Repository;

import java.util.List;
import java.util.Optional;
import java.util.UUID;

@Repository
public interface UpstreamBgpPeerRepository extends JpaRepository<UpstreamBgpPeer, UUID>, JpaSpecificationExecutor<UpstreamBgpPeer> {

    Optional<UpstreamBgpPeer> findByIdAndOrganizationId(UUID id, UUID organizationId);

    List<UpstreamBgpPeer> findByOrganizationIdOrderByProviderNameAsc(UUID organizationId);

    boolean existsByOrganizationIdAndPeerIpAndRemoteAsn(UUID organizationId, String peerIp, Integer remoteAsn);

    boolean existsByOrganizationIdAndPeerIpAndRemoteAsnAndIdNot(UUID organizationId, String peerIp, Integer remoteAsn, UUID id);
}
