package com.company.ftthgis.domain.ipam.service;

import com.company.ftthgis.config.logging.AuditRequired;
import com.company.ftthgis.config.tenant.OrganizationContext;
import com.company.ftthgis.domain.ipam.dto.IpamAllocationDto;
import com.company.ftthgis.domain.ipam.dto.IpamPoolDto;
import com.company.ftthgis.domain.ipam.dto.NetworkVlanDto;
import com.company.ftthgis.domain.ipam.entity.IpamIpAllocation;
import com.company.ftthgis.domain.ipam.entity.IpamIpPool;
import com.company.ftthgis.domain.ipam.entity.NetworkVlan;
import com.company.ftthgis.domain.ipam.repository.IpamIpAllocationRepository;
import com.company.ftthgis.domain.ipam.repository.IpamIpPoolRepository;
import com.company.ftthgis.domain.ipam.repository.NetworkVlanRepository;
import com.company.ftthgis.domain.network.entity.NetworkPop;
import com.company.ftthgis.domain.network.repository.NetworkPopRepository;
import com.company.ftthgis.domain.tenant.entity.Organization;
import com.company.ftthgis.domain.tenant.entity.Project;
import com.company.ftthgis.domain.tenant.repository.OrganizationRepository;
import com.company.ftthgis.domain.tenant.repository.ProjectRepository;
import jakarta.persistence.EntityNotFoundException;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.util.StringUtils;
import org.springframework.web.server.ResponseStatusException;

import java.net.Inet4Address;
import java.net.InetAddress;
import java.time.LocalDateTime;
import java.util.*;

@Service
@RequiredArgsConstructor
@Transactional
public class IpamVlanService {

    private static final Set<String> ALLOWED_POOL_TYPES = Set.of("PPPOE_DYNAMIC", "STATIC_DEDICATED", "MANAGEMENT", "INFRA_LOOPBACK", "CGNAT");
    private static final Set<String> ALLOWED_ALLOC_TARGETS = Set.of("SUBSCRIBER", "OLT", "ROUTER", "NAS", "SERVER", "OTHER");
    private static final Set<String> ALLOWED_VLAN_PURPOSES = Set.of("PPPOE", "MGMT_OLT", "CORPORATE", "VOIP", "IPTV", "ISOLIR", "TRANSIT");

    private final IpamIpPoolRepository poolRepository;
    private final IpamIpAllocationRepository allocationRepository;
    private final NetworkVlanRepository vlanRepository;
    private final OrganizationRepository organizationRepository;
    private final ProjectRepository projectRepository;
    private final NetworkPopRepository popRepository;

    // =========================================================================
    // 1. IPAM POOLS (WITH RFC 4632 ANTI-OVERLAP VALIDATION)
    // =========================================================================

    @Transactional(readOnly = true)
    public List<IpamPoolDto> listPools(UUID projectId) {
        UUID orgId = requireOrgId();
        return poolRepository.findAllByOrgAndOptionalProject(orgId, projectId).stream()
                .map(p -> toPoolDto(p, allocationRepository.countActiveByPool(orgId, p.getId())))
                .toList();
    }

    @AuditRequired(action = "IPAM_POOL_CREATED", resourceType = "IPAM_IP_POOL", logGroup = "NETWORK", scope = "ORGANIZATION", category = "INFRASTRUCTURE")
    public IpamPoolDto createPool(IpamPoolDto req) {
        UUID orgId = requireOrgId();
        Organization org = organizationRepository.findById(orgId)
                .orElseThrow(() -> new EntityNotFoundException("Organization not found."));

        String name = req.getName() != null ? req.getName().trim() : "";
        String cidr = req.getCidr() != null ? req.getCidr().trim() : "";
        if (!StringUtils.hasText(name) || !StringUtils.hasText(cidr)) {
            throw new IllegalArgumentException("Pool name and CIDR (e.g. 10.50.0.0/22) are required.");
        }
        if (poolRepository.existsByOrganizationIdAndNameIgnoreCase(orgId, name)) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "IP pool '" + name + "' already exists.");
        }

        CidrRange candidate = parseIpv4Cidr(cidr);
        String poolType = StringUtils.hasText(req.getPoolType()) ? req.getPoolType().trim().toUpperCase(Locale.ROOT) : "PPPOE_DYNAMIC";
        if (!ALLOWED_POOL_TYPES.contains(poolType)) {
            throw new IllegalArgumentException("Invalid IP pool type: " + poolType);
        }
        if (req.getVlanId() != null && (req.getVlanId() < 1 || req.getVlanId() > 4094)) {
            throw new IllegalArgumentException("VLAN ID must be between 1 and 4094.");
        }

        Project project = resolveOptionalProject(orgId, req.getProjectId());
        NetworkPop pop = resolveOptionalPop(orgId, req.getPopId());

        // Anti-overlap check against existing pools in the same org & POP/project scope
        List<IpamIpPool> existingPools = poolRepository.findAllByOrgAndOptionalProject(orgId, req.getProjectId());
        for (IpamIpPool existing : existingPools) {
            if (Boolean.FALSE.equals(existing.getIsActive())) continue;
            try {
                CidrRange other = parseIpv4Cidr(existing.getCidr());
                if (candidate.overlaps(other)) {
                    throw new ResponseStatusException(
                            HttpStatus.CONFLICT,
                            "CIDR " + cidr + " overlaps with existing IP pool '" + existing.getName() + "' (" + existing.getCidr() + ")."
                    );
                }
            } catch (IllegalArgumentException ignored) {
                // Skip non-IPv4 legacy entries
            }
        }

        IpamIpPool saved = poolRepository.save(IpamIpPool.builder()
                .organization(org)
                .project(project)
                .pop(pop)
                .name(name)
                .cidr(candidate.canonicalCidr())
                .gatewayIp(StringUtils.hasText(req.getGatewayIp()) ? req.getGatewayIp().trim() : null)
                .poolType(poolType)
                .vlanId(req.getVlanId())
                .dnsPrimary(StringUtils.hasText(req.getDnsPrimary()) ? req.getDnsPrimary().trim() : null)
                .dnsSecondary(StringUtils.hasText(req.getDnsSecondary()) ? req.getDnsSecondary().trim() : null)
                .totalUsableIps(candidate.usableHosts())
                .isActive(req.getIsActive() != null ? req.getIsActive() : true)
                .notes(req.getNotes())
                .build());
        return toPoolDto(saved, 0L);
    }

    @AuditRequired(action = "IPAM_POOL_DELETED", resourceType = "IPAM_IP_POOL", logGroup = "NETWORK", scope = "ORGANIZATION", category = "INFRASTRUCTURE", severity = "WARN", resourceIdExpression = "#poolId")
    public void deletePool(UUID poolId) {
        UUID orgId = requireOrgId();
        IpamIpPool pool = poolRepository.findByIdAndOrganizationId(poolId, orgId)
                .orElseThrow(() -> new EntityNotFoundException("IP pool not found: " + poolId));
        long activeCount = allocationRepository.countActiveByPool(orgId, poolId);
        if (activeCount > 0) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "Cannot delete IP pool with " + activeCount + " active IP allocation(s). Release them first.");
        }
        pool.setDeletedAt(LocalDateTime.now());
        poolRepository.save(pool);
    }

    // =========================================================================
    // 2. STATIC IP ALLOCATIONS (STRICT CIDR MEMBERSHIP & ANTI-CONFLICT)
    // =========================================================================

    @Transactional(readOnly = true)
    public List<IpamAllocationDto> listAllocations(UUID poolId) {
        UUID orgId = requireOrgId();
        return allocationRepository.findAllByOrgAndOptionalPool(orgId, poolId)
                .stream().map(this::toAllocDto).toList();
    }

    @AuditRequired(action = "IPAM_IP_ALLOCATED", resourceType = "IPAM_IP_ALLOCATION", logGroup = "NETWORK", scope = "ORGANIZATION", category = "INFRASTRUCTURE")
    public IpamAllocationDto allocateIp(IpamAllocationDto req) {
        UUID orgId = requireOrgId();
        if (req.getPoolId() == null || !StringUtils.hasText(req.getIpAddress())) {
            throw new IllegalArgumentException("Pool ID and IP address are required.");
        }
        IpamIpPool pool = poolRepository.findByIdAndOrganizationId(req.getPoolId(), orgId)
                .orElseThrow(() -> new EntityNotFoundException("IP pool not found: " + req.getPoolId()));

        String ip = req.getIpAddress().trim();
        CidrRange range = parseIpv4Cidr(pool.getCidr());
        long ipVal = parseIpv4ToLong(ip);
        if (!range.contains(ipVal)) {
            throw new IllegalArgumentException("IP address " + ip + " is outside pool CIDR " + pool.getCidr() + ".");
        }
        if (allocationRepository.existsActiveIpInPool(orgId, pool.getId(), ip)) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "IP address " + ip + " is already allocated in pool '" + pool.getName() + "'.");
        }

        String targetType = StringUtils.hasText(req.getAssignedToType()) ? req.getAssignedToType().trim().toUpperCase(Locale.ROOT) : "SUBSCRIBER";
        if (!ALLOWED_ALLOC_TARGETS.contains(targetType)) {
            throw new IllegalArgumentException("Invalid allocation target type: " + targetType);
        }

        IpamIpAllocation saved = allocationRepository.save(IpamIpAllocation.builder()
                .organization(pool.getOrganization())
                .project(pool.getProject())
                .pool(pool)
                .ipAddress(ip)
                .status("ASSIGNED")
                .assignedToType(targetType)
                .assignedToId(req.getAssignedToId())
                .assignedLabel(StringUtils.hasText(req.getAssignedLabel()) ? req.getAssignedLabel().trim() : null)
                .notes(req.getNotes())
                .build());
        return toAllocDto(saved);
    }

    @AuditRequired(action = "IPAM_IP_RELEASED", resourceType = "IPAM_IP_ALLOCATION", logGroup = "NETWORK", scope = "ORGANIZATION", category = "INFRASTRUCTURE", resourceIdExpression = "#allocationId")
    public void releaseIp(UUID allocationId) {
        UUID orgId = requireOrgId();
        IpamIpAllocation alloc = allocationRepository.findByIdAndOrganizationId(allocationId, orgId)
                .orElseThrow(() -> new EntityNotFoundException("IP allocation not found: " + allocationId));
        alloc.setStatus("RELEASED");
        alloc.setDeletedAt(LocalDateTime.now());
        allocationRepository.save(alloc);
    }

    // =========================================================================
    // 3. VLAN REGISTRY (1..4094 STRICT ANTI-CONFLICT PER POP/PROJECT)
    // =========================================================================

    @Transactional(readOnly = true)
    public List<NetworkVlanDto> listVlans(UUID projectId) {
        UUID orgId = requireOrgId();
        return vlanRepository.findAllByOrgAndOptionalProject(orgId, projectId)
                .stream().map(this::toVlanDto).toList();
    }

    @AuditRequired(action = "NETWORK_VLAN_CREATED", resourceType = "NETWORK_VLAN", logGroup = "NETWORK", scope = "PROJECT", category = "INFRASTRUCTURE")
    public NetworkVlanDto createVlan(NetworkVlanDto req) {
        UUID orgId = requireOrgId();
        if (req.getProjectId() == null) {
            throw new IllegalArgumentException("Project / POP ID is required for VLAN registration.");
        }
        if (req.getVlanId() == null || req.getVlanId() < 1 || req.getVlanId() > 4094) {
            throw new IllegalArgumentException("VLAN ID must be between 1 and 4094.");
        }
        if (!StringUtils.hasText(req.getName())) {
            throw new IllegalArgumentException("VLAN name is required.");
        }
        String purpose = StringUtils.hasText(req.getPurpose()) ? req.getPurpose().trim().toUpperCase(Locale.ROOT) : "PPPOE";
        if (!ALLOWED_VLAN_PURPOSES.contains(purpose)) {
            throw new IllegalArgumentException("Invalid VLAN purpose: " + purpose);
        }

        Organization org = organizationRepository.findById(orgId)
                .orElseThrow(() -> new EntityNotFoundException("Organization not found."));
        Project project = resolveOptionalProject(orgId, req.getProjectId());
        if (project == null) {
            throw new EntityNotFoundException("Project not found: " + req.getProjectId());
        }

        if (vlanRepository.existsByOrganizationIdAndProjectIdAndVlanId(orgId, project.getId(), req.getVlanId())) {
            throw new ResponseStatusException(
                    HttpStatus.CONFLICT,
                    "VLAN ID " + req.getVlanId() + " is already registered in project '" + project.getName() + "'."
            );
        }

        if (StringUtils.hasText(req.getSubnetCidr())) {
            parseIpv4Cidr(req.getSubnetCidr().trim());
        }

        NetworkVlan saved = vlanRepository.save(NetworkVlan.builder()
                .organization(org)
                .project(project)
                .pop(resolveOptionalPop(orgId, req.getPopId()))
                .vlanId(req.getVlanId())
                .name(req.getName().trim())
                .purpose(purpose)
                .subnetCidr(StringUtils.hasText(req.getSubnetCidr()) ? req.getSubnetCidr().trim() : null)
                .isActive(req.getIsActive() != null ? req.getIsActive() : true)
                .description(req.getDescription())
                .build());
        return toVlanDto(saved);
    }

    @AuditRequired(action = "NETWORK_VLAN_DELETED", resourceType = "NETWORK_VLAN", logGroup = "NETWORK", scope = "PROJECT", category = "INFRASTRUCTURE", severity = "WARN", resourceIdExpression = "#id")
    public void deleteVlan(UUID id) {
        UUID orgId = requireOrgId();
        NetworkVlan vlan = vlanRepository.findByIdAndOrganizationId(id, orgId)
                .orElseThrow(() -> new EntityNotFoundException("VLAN not found: " + id));
        vlan.setDeletedAt(LocalDateTime.now());
        vlanRepository.save(vlan);
    }

    // =========================================================================
    // RFC 4632 IPv4 CIDR MATH HELPERS
    // =========================================================================

    public record CidrRange(long start, long end, int prefix) {
        public boolean overlaps(CidrRange other) {
            return this.start <= other.end && other.start <= this.end;
        }

        public boolean contains(long ip) {
            return ip >= this.start && ip <= this.end;
        }

        public long usableHosts() {
            if (prefix == 32) return 1L;
            if (prefix == 31) return 2L;
            return Math.max(0L, (1L << (32 - prefix)) - 2L);
        }

        public String canonicalCidr() {
            return longToIpv4(start) + "/" + prefix;
        }
    }

    public static CidrRange parseIpv4Cidr(String cidr) {
        if (!StringUtils.hasText(cidr) || !cidr.contains("/")) {
            throw new IllegalArgumentException("Invalid IPv4 CIDR format (expected x.x.x.x/prefix): " + cidr);
        }
        String[] parts = cidr.trim().split("/");
        if (parts.length != 2) {
            throw new IllegalArgumentException("Invalid IPv4 CIDR format: " + cidr);
        }
        int prefix;
        try {
            prefix = Integer.parseInt(parts[1]);
        } catch (NumberFormatException ex) {
            throw new IllegalArgumentException("Invalid CIDR prefix length: " + cidr);
        }
        if (prefix < 8 || prefix > 32) {
            throw new IllegalArgumentException("CIDR prefix must be between /8 and /32.");
        }
        long ip = parseIpv4ToLong(parts[0]);
        long mask = prefix == 0 ? 0L : (0xFFFFFFFFL << (32 - prefix)) & 0xFFFFFFFFL;
        long start = ip & mask;
        long end = start | (~mask & 0xFFFFFFFFL);
        return new CidrRange(start, end, prefix);
    }

    public static long parseIpv4ToLong(String ipStr) {
        try {
            String clean = ipStr.trim();
            if (!clean.matches("^\\d{1,3}(\\.\\d{1,3}){3}$")) {
                throw new IllegalArgumentException("Invalid IPv4 address: " + ipStr);
            }
            InetAddress addr = InetAddress.getByName(clean);
            if (!(addr instanceof Inet4Address)) {
                throw new IllegalArgumentException("Only IPv4 addresses are supported here: " + ipStr);
            }
            byte[] octets = addr.getAddress();
            return ((octets[0] & 0xFFL) << 24)
                    | ((octets[1] & 0xFFL) << 16)
                    | ((octets[2] & 0xFFL) << 8)
                    | (octets[3] & 0xFFL);
        } catch (IllegalArgumentException ex) {
            throw ex;
        } catch (Exception ex) {
            throw new IllegalArgumentException("Invalid IPv4 address: " + ipStr);
        }
    }

    private static String longToIpv4(long ip) {
        return ((ip >> 24) & 0xFF) + "." + ((ip >> 16) & 0xFF) + "." + ((ip >> 8) & 0xFF) + "." + (ip & 0xFF);
    }

    private Project resolveOptionalProject(UUID orgId, UUID projectId) {
        if (projectId == null) return null;
        Project p = projectRepository.findById(projectId)
                .orElseThrow(() -> new EntityNotFoundException("Project not found: " + projectId));
        if (!orgId.equals(p.getOrganization().getId())) {
            throw new AccessDeniedException("Cross-tenant project access denied.");
        }
        return p;
    }

    private NetworkPop resolveOptionalPop(UUID orgId, UUID popId) {
        if (popId == null) return null;
        return popRepository.findById(popId)
                .filter(p -> p.getOrganization() != null && orgId.equals(p.getOrganization().getId()))
                .orElse(null);
    }

    private IpamPoolDto toPoolDto(IpamIpPool p, long allocated) {
        long total = p.getTotalUsableIps() != null ? p.getTotalUsableIps() : 0L;
        double util = total > 0 ? Math.min(100.0, Math.round((allocated * 1000.0) / total) / 10.0) : 0.0;
        return IpamPoolDto.builder()
                .id(p.getId())
                .projectId(p.getProject() != null ? p.getProject().getId() : null)
                .projectName(p.getProject() != null ? p.getProject().getName() : null)
                .popId(p.getPop() != null ? p.getPop().getId() : null)
                .popName(p.getPop() != null ? p.getPop().getName() : null)
                .name(p.getName())
                .cidr(p.getCidr())
                .gatewayIp(p.getGatewayIp())
                .poolType(p.getPoolType())
                .vlanId(p.getVlanId())
                .dnsPrimary(p.getDnsPrimary())
                .dnsSecondary(p.getDnsSecondary())
                .totalUsableIps(total)
                .allocatedCount(allocated)
                .utilizationPercent(util)
                .isActive(p.getIsActive())
                .notes(p.getNotes())
                .createdAt(p.getCreatedAt())
                .build();
    }

    private IpamAllocationDto toAllocDto(IpamIpAllocation a) {
        return IpamAllocationDto.builder()
                .id(a.getId())
                .projectId(a.getProject() != null ? a.getProject().getId() : null)
                .poolId(a.getPool().getId())
                .poolName(a.getPool().getName())
                .poolCidr(a.getPool().getCidr())
                .ipAddress(a.getIpAddress())
                .status(a.getStatus())
                .assignedToType(a.getAssignedToType())
                .assignedToId(a.getAssignedToId())
                .assignedLabel(a.getAssignedLabel())
                .notes(a.getNotes())
                .createdAt(a.getCreatedAt())
                .build();
    }

    private NetworkVlanDto toVlanDto(NetworkVlan v) {
        return NetworkVlanDto.builder()
                .id(v.getId())
                .projectId(v.getProject() != null ? v.getProject().getId() : null)
                .projectName(v.getProject() != null ? v.getProject().getName() : null)
                .popId(v.getPop() != null ? v.getPop().getId() : null)
                .popName(v.getPop() != null ? v.getPop().getName() : null)
                .vlanId(v.getVlanId())
                .name(v.getName())
                .purpose(v.getPurpose())
                .subnetCidr(v.getSubnetCidr())
                .isActive(v.getIsActive())
                .description(v.getDescription())
                .createdAt(v.getCreatedAt())
                .build();
    }

    private UUID requireOrgId() {
        UUID orgId = OrganizationContext.getOrganizationId();
        if (orgId == null) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Organization context is required.");
        }
        return orgId;
    }
}
