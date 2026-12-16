package com.company.ftthgis.domain.upstream.service;

import com.company.ftthgis.config.logging.AuditRequired;
import com.company.ftthgis.config.tenant.OrganizationContext;
import com.company.ftthgis.domain.iot.service.IotGatewayClient;
import com.company.ftthgis.domain.network.entity.NetworkPop;
import com.company.ftthgis.domain.network.repository.NetworkPopRepository;
import com.company.ftthgis.domain.tenant.entity.Organization;
import com.company.ftthgis.domain.tenant.repository.OrganizationRepository;
import com.company.ftthgis.domain.upstream.dto.UpstreamBgpPeerDto;
import com.company.ftthgis.domain.upstream.entity.UpstreamBgpPeer;
import com.company.ftthgis.domain.upstream.repository.UpstreamBgpPeerRepository;
import com.company.ftthgis.service.TenantPackageSubscriptionService;
import com.company.ftthgis.util.SecretEncryptionUtil;
import jakarta.persistence.EntityNotFoundException;
import jakarta.persistence.criteria.Predicate;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Pageable;
import org.springframework.data.domain.Sort;
import org.springframework.data.jpa.domain.Specification;
import org.springframework.http.HttpStatus;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.util.StringUtils;
import org.springframework.web.server.ResponseStatusException;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.LocalDateTime;
import java.util.*;

@Service
@RequiredArgsConstructor
@Transactional
@Slf4j
public class UpstreamBgpService {

    public static final String BGP_FEATURE_KEY = "feature.network.bgp_sla";
    private static final Set<String> VALID_PEER_TYPES = Set.of("IP_TRANSIT", "IX_PEERING", "PNI", "CDN_CACHE");

    private final UpstreamBgpPeerRepository peerRepository;
    private final OrganizationRepository organizationRepository;
    private final NetworkPopRepository popRepository;
    private final SecretEncryptionUtil secretEncryptionUtil;
    private final IotGatewayClient iotGatewayClient;
    private final TenantPackageSubscriptionService packageSubscriptionService;

    @Transactional(readOnly = true)
    public Map<String, Object> getSummary() {
        UUID orgId = requireOrgId();
        List<UpstreamBgpPeer> peers = peerRepository.findByOrganizationIdOrderByProviderNameAsc(orgId);
        long established = peers.stream().filter(p -> "ESTABLISHED".equalsIgnoreCase(p.getBgpState())).count();
        long downOrUnreachable = peers.stream()
                .filter(p -> "DOWN".equalsIgnoreCase(p.getBgpState()) || "UNREACHABLE".equalsIgnoreCase(p.getBgpState()))
                .count();
        long totalCommittedMbps = peers.stream().mapToLong(p -> p.getCommittedCapacityMbps() != null ? p.getCommittedCapacityMbps() : 0).sum();
        BigDecimal totalMonthlyCost = peers.stream()
                .map(p -> p.getMonthlyCostIdr() != null ? p.getMonthlyCostIdr() : BigDecimal.ZERO)
                .reduce(BigDecimal.ZERO, BigDecimal::add);

        Map<String, Object> map = new LinkedHashMap<>();
        map.put("hasBgpEntitlement", hasBgpEntitlement(orgId));
        map.put("totalPeers", peers.size());
        map.put("establishedPeers", established);
        map.put("downPeers", downOrUnreachable);
        map.put("totalCommittedCapacityMbps", totalCommittedMbps);
        map.put("totalMonthlyCostIdr", totalMonthlyCost);
        return map;
    }

    @Transactional(readOnly = true)
    public Page<UpstreamBgpPeerDto> listPeers(String peerType, String search, Pageable pageable) {
        UUID orgId = requireOrgId();
        String type = StringUtils.hasText(peerType) && !"ALL".equalsIgnoreCase(peerType) ? peerType.trim().toUpperCase(Locale.ROOT) : null;
        String q = StringUtils.hasText(search) ? search.trim().toLowerCase(Locale.ROOT) : null;
        Specification<UpstreamBgpPeer> spec = (root, query, cb) -> {
            List<Predicate> p = new ArrayList<>();
            p.add(cb.equal(root.get("organization").get("id"), orgId));
            if (type != null) p.add(cb.equal(cb.upper(root.get("peerType")), type));
            if (q != null) {
                String pat = "%" + q + "%";
                p.add(cb.or(
                        cb.like(cb.lower(root.get("providerName")), pat),
                        cb.like(cb.lower(root.get("peerIp")), pat),
                        cb.like(cb.lower(cb.coalesce(root.get("routerIp"), "")), pat)
                ));
            }
            return cb.and(p.toArray(new Predicate[0]));
        };
        Pageable effective = withDefaultSort(pageable, Sort.by(Sort.Direction.ASC, "providerName"));
        return peerRepository.findAll(spec, effective).map(this::toDto);
    }

    @AuditRequired(action = "UPSTREAM_BGP_PEER_CREATED", resourceType = "UPSTREAM_BGP_PEER", logGroup = "NETWORK", scope = "ORGANIZATION", category = "INFRASTRUCTURE")
    public UpstreamBgpPeerDto createPeer(UpstreamBgpPeerDto dto) {
        UUID orgId = requireOrgId();
        assertBgpEntitlement(orgId);
        validatePeerPayload(dto);

        String peerIp = dto.getPeerIp().trim();
        if (peerRepository.existsByOrganizationIdAndPeerIpAndRemoteAsn(orgId, peerIp, dto.getRemoteAsn())) {
            throw new ResponseStatusException(HttpStatus.CONFLICT,
                    "Upstream BGP peer " + peerIp + " (AS" + dto.getRemoteAsn() + ") already exists in this organization.");
        }
        Organization org = organizationRepository.findById(orgId)
                .orElseThrow(() -> new EntityNotFoundException("Organization not found."));
        NetworkPop pop = resolveOptionalPop(orgId, dto.getPopId());

        String encCommunity = StringUtils.hasText(dto.getSnmpCommunity())
                ? secretEncryptionUtil.encryptWithAad(dto.getSnmpCommunity().trim(), orgId.toString())
                : null;

        UpstreamBgpPeer saved = peerRepository.save(UpstreamBgpPeer.builder()
                .organization(org)
                .pop(pop)
                .providerName(dto.getProviderName().trim())
                .peerType(normalizePeerType(dto.getPeerType()))
                .localAsn(dto.getLocalAsn())
                .remoteAsn(dto.getRemoteAsn())
                .peerIp(peerIp)
                .routerIp(StringUtils.hasText(dto.getRouterIp()) ? dto.getRouterIp().trim() : null)
                .snmpPort(dto.getSnmpPort() != null && dto.getSnmpPort() > 0 ? dto.getSnmpPort() : 161)
                .snmpCommunityEnc(encCommunity)
                .interfaceIndex(dto.getInterfaceIndex())
                .committedCapacityMbps(dto.getCommittedCapacityMbps() != null && dto.getCommittedCapacityMbps() > 0 ? dto.getCommittedCapacityMbps() : 1000)
                .burstCapacityMbps(dto.getBurstCapacityMbps())
                .monthlyCostIdr(dto.getMonthlyCostIdr() != null && dto.getMonthlyCostIdr().compareTo(BigDecimal.ZERO) >= 0 ? dto.getMonthlyCostIdr() : BigDecimal.ZERO)
                .slaTargetPercent(dto.getSlaTargetPercent() != null ? dto.getSlaTargetPercent() : new BigDecimal("99.90"))
                .bgpState("UNPOLLED")
                .contractEndDate(dto.getContractEndDate())
                .notes(StringUtils.hasText(dto.getNotes()) ? dto.getNotes().trim() : null)
                .build());
        return toDto(saved);
    }

    @AuditRequired(action = "UPSTREAM_BGP_PEER_UPDATED", resourceType = "UPSTREAM_BGP_PEER", logGroup = "NETWORK", scope = "ORGANIZATION", category = "INFRASTRUCTURE")
    public UpstreamBgpPeerDto updatePeer(UUID id, UpstreamBgpPeerDto dto) {
        UUID orgId = requireOrgId();
        assertBgpEntitlement(orgId);
        UpstreamBgpPeer peer = peerRepository.findByIdAndOrganizationId(id, orgId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Upstream BGP peer not found."));
        validatePeerPayload(dto);

        String peerIp = dto.getPeerIp().trim();
        if (peerRepository.existsByOrganizationIdAndPeerIpAndRemoteAsnAndIdNot(orgId, peerIp, dto.getRemoteAsn(), id)) {
            throw new ResponseStatusException(HttpStatus.CONFLICT,
                    "Upstream BGP peer " + peerIp + " (AS" + dto.getRemoteAsn() + ") already exists.");
        }
        peer.setPop(resolveOptionalPop(orgId, dto.getPopId()));
        peer.setProviderName(dto.getProviderName().trim());
        peer.setPeerType(normalizePeerType(dto.getPeerType()));
        peer.setLocalAsn(dto.getLocalAsn());
        peer.setRemoteAsn(dto.getRemoteAsn());
        peer.setPeerIp(peerIp);
        peer.setRouterIp(StringUtils.hasText(dto.getRouterIp()) ? dto.getRouterIp().trim() : null);
        if (dto.getSnmpPort() != null && dto.getSnmpPort() > 0) peer.setSnmpPort(dto.getSnmpPort());
        if (StringUtils.hasText(dto.getSnmpCommunity())) {
            peer.setSnmpCommunityEnc(secretEncryptionUtil.encryptWithAad(dto.getSnmpCommunity().trim(), orgId.toString()));
        }
        peer.setInterfaceIndex(dto.getInterfaceIndex());
        peer.setCommittedCapacityMbps(dto.getCommittedCapacityMbps());
        peer.setBurstCapacityMbps(dto.getBurstCapacityMbps());
        peer.setMonthlyCostIdr(dto.getMonthlyCostIdr() != null ? dto.getMonthlyCostIdr() : BigDecimal.ZERO);
        if (dto.getSlaTargetPercent() != null) peer.setSlaTargetPercent(dto.getSlaTargetPercent());
        peer.setContractEndDate(dto.getContractEndDate());
        peer.setNotes(StringUtils.hasText(dto.getNotes()) ? dto.getNotes().trim() : null);
        return toDto(peerRepository.save(peer));
    }

    @AuditRequired(action = "UPSTREAM_BGP_PEER_PROBED", resourceType = "UPSTREAM_BGP_PEER", logGroup = "NETWORK", scope = "ORGANIZATION", category = "INFRASTRUCTURE")
    public UpstreamBgpPeerDto probePeerNow(UUID id) {
        UUID orgId = requireOrgId();
        assertBgpEntitlement(orgId);
        UpstreamBgpPeer peer = peerRepository.findByIdAndOrganizationId(id, orgId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Upstream BGP peer not found."));

        if (!StringUtils.hasText(peer.getRouterIp()) || !StringUtils.hasText(peer.getSnmpCommunityEnc())) {
            throw new ResponseStatusException(HttpStatus.PRECONDITION_FAILED,
                    "Router IP and SNMP community must be configured on peer '" + peer.getProviderName() + "' before probing.");
        }
        String community = secretEncryptionUtil.decryptWithAad(peer.getSnmpCommunityEnc(), orgId.toString());
        Map<String, Object> resp = iotGatewayClient.probeBgpPeer(
                orgId, peer.getRouterIp(), peer.getSnmpPort(), community, peer.getPeerIp(), peer.getInterfaceIndex());

        boolean reachable = Boolean.TRUE.equals(resp.get("reachable"));
        peer.setLastPolledAt(LocalDateTime.now());
        if (resp.get("latencyMs") instanceof Number n) {
            peer.setLatencyMs(BigDecimal.valueOf(n.doubleValue()).setScale(2, RoundingMode.HALF_UP));
        }
        if (!reachable) {
            peer.setBgpState("UNREACHABLE");
            peer.setLastErrorMessage(String.valueOf(resp.getOrDefault("error", "BGP router unreachable via SNMP")));
        } else {
            peer.setBgpState(String.valueOf(resp.getOrDefault("bgpState", "DOWN")));
            peer.setLastErrorMessage(null);
            if (resp.get("prefixesOrUpdates") instanceof Number n) {
                peer.setPrefixesReceived(n.intValue());
            }
        }
        return toDto(peerRepository.save(peer));
    }

    @AuditRequired(action = "UPSTREAM_BGP_PEER_DELETED", resourceType = "UPSTREAM_BGP_PEER", logGroup = "NETWORK", scope = "ORGANIZATION", category = "INFRASTRUCTURE")
    public void deletePeer(UUID id) {
        UUID orgId = requireOrgId();
        assertBgpEntitlement(orgId);
        UpstreamBgpPeer peer = peerRepository.findByIdAndOrganizationId(id, orgId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Upstream BGP peer not found."));
        peerRepository.delete(peer);
    }

    private void validatePeerPayload(UpstreamBgpPeerDto dto) {
        if (dto == null || !StringUtils.hasText(dto.getProviderName()) || !StringUtils.hasText(dto.getPeerIp())) {
            throw new IllegalArgumentException("Provider name and BGP peer IP are required.");
        }
        if (dto.getLocalAsn() == null || dto.getLocalAsn() <= 0 || dto.getRemoteAsn() == null || dto.getRemoteAsn() <= 0) {
            throw new IllegalArgumentException("Valid positive Local ASN and Remote ASN are required.");
        }
        if (dto.getCommittedCapacityMbps() == null || dto.getCommittedCapacityMbps() <= 0) {
            throw new IllegalArgumentException("Committed capacity (Mbps) must be positive.");
        }
    }

    private NetworkPop resolveOptionalPop(UUID orgId, UUID popId) {
        if (popId == null) return null;
        NetworkPop pop = popRepository.findById(popId)
                .orElseThrow(() -> new EntityNotFoundException("POP not found: " + popId));
        if (!orgId.equals(pop.getOrganizationIdValue())) {
            throw new AccessDeniedException("Cross-tenant POP reference denied.");
        }
        return pop;
    }

    private String normalizePeerType(String raw) {
        String val = StringUtils.hasText(raw) ? raw.trim().toUpperCase(Locale.ROOT) : "IP_TRANSIT";
        return VALID_PEER_TYPES.contains(val) ? val : "IP_TRANSIT";
    }

    private boolean hasBgpEntitlement(UUID orgId) {
        return packageSubscriptionService == null || packageSubscriptionService.hasActiveFeature(orgId, BGP_FEATURE_KEY);
    }

    private void assertBgpEntitlement(UUID orgId) {
        if (!hasBgpEntitlement(orgId)) {
            throw new ResponseStatusException(HttpStatus.PAYMENT_REQUIRED,
                    "Upstream Transit / BGP Peering Monitor requires active PKG_BGP_UPSTREAM_SLA package or Enterprise plan.");
        }
    }

    private UpstreamBgpPeerDto toDto(UpstreamBgpPeer p) {
        BigDecimal maxTraffic = (p.getRxMbps() != null ? p.getRxMbps() : BigDecimal.ZERO)
                .max(p.getTxMbps() != null ? p.getTxMbps() : BigDecimal.ZERO);
        BigDecimal util = p.getCommittedCapacityMbps() != null && p.getCommittedCapacityMbps() > 0
                ? maxTraffic.multiply(BigDecimal.valueOf(100))
                        .divide(BigDecimal.valueOf(p.getCommittedCapacityMbps()), 2, RoundingMode.HALF_UP)
                : BigDecimal.ZERO;

        return UpstreamBgpPeerDto.builder()
                .id(p.getId())
                .popId(p.getPop() != null ? p.getPop().getId() : null)
                .popCode(p.getPop() != null ? p.getPop().getCode() : null)
                .providerName(p.getProviderName())
                .peerType(p.getPeerType())
                .localAsn(p.getLocalAsn())
                .remoteAsn(p.getRemoteAsn())
                .peerIp(p.getPeerIp())
                .routerIp(p.getRouterIp())
                .snmpPort(p.getSnmpPort())
                .hasSnmpCommunity(StringUtils.hasText(p.getSnmpCommunityEnc()))
                .interfaceIndex(p.getInterfaceIndex())
                .committedCapacityMbps(p.getCommittedCapacityMbps())
                .burstCapacityMbps(p.getBurstCapacityMbps())
                .monthlyCostIdr(p.getMonthlyCostIdr())
                .slaTargetPercent(p.getSlaTargetPercent())
                .bgpState(p.getBgpState())
                .rxMbps(p.getRxMbps())
                .txMbps(p.getTxMbps())
                .utilizationPercent(util)
                .latencyMs(p.getLatencyMs())
                .packetLossPct(p.getPacketLossPct())
                .prefixesReceived(p.getPrefixesReceived())
                .lastErrorMessage(p.getLastErrorMessage())
                .lastPolledAt(p.getLastPolledAt())
                .contractEndDate(p.getContractEndDate())
                .notes(p.getNotes())
                .updatedAt(p.getUpdatedAt())
                .build();
    }

    private Pageable withDefaultSort(Pageable pageable, Sort defaultSort) {
        if (pageable == null || pageable.isUnpaged()) return PageRequest.of(0, 50, defaultSort);
        if (pageable.getSort().isUnsorted()) return PageRequest.of(pageable.getPageNumber(), pageable.getPageSize(), defaultSort);
        return pageable;
    }

    private UUID requireOrgId() {
        UUID orgId = OrganizationContext.getOrganizationId();
        if (orgId == null) throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Organization context is required.");
        return orgId;
    }
}
