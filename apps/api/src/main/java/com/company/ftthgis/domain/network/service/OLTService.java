package com.company.ftthgis.domain.network.service;

import com.company.ftthgis.config.logging.AuditRequired;
import org.locationtech.jts.geom.Coordinate;
import org.locationtech.jts.geom.GeometryFactory;
import org.locationtech.jts.geom.Point;
import java.util.HashMap;
import java.util.Map;
import java.util.UUID;

import com.company.ftthgis.config.tenant.TenantContext;
import com.company.ftthgis.domain.network.dto.OLTDto;
import com.company.ftthgis.domain.network.entity.OLT;
import com.company.ftthgis.domain.network.mapper.NetworkMapper;
import com.company.ftthgis.domain.network.repository.OLTRepository;
import com.company.ftthgis.domain.tenant.repository.ProjectRepository;
import jakarta.persistence.EntityNotFoundException;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import com.company.ftthgis.config.tenant.OrganizationContext;
import com.company.ftthgis.config.tenant.AuditContext;
import com.company.ftthgis.domain.tenant.repository.OrganizationRepository;
import com.company.ftthgis.service.ProjectQuotaService;

@Service
@RequiredArgsConstructor
@Slf4j
public class OLTService {

    private final OLTRepository oltRepository;
    private final NetworkMapper networkMapper;
    private final StatusPropagationService statusPropagationService;
    private final ProjectRepository projectRepository;
    private final ProjectQuotaService projectQuotaService;
    private final OrganizationRepository organizationRepository;

    @org.springframework.beans.factory.annotation.Autowired(required = false)
    private com.company.ftthgis.domain.network.repository.NetworkPopRepository networkPopRepository;

    @org.springframework.beans.factory.annotation.Autowired(required = false)
    private com.company.ftthgis.domain.network.repository.OltCardRepository oltCardRepository;

    @org.springframework.beans.factory.annotation.Autowired(required = false)
    private com.company.ftthgis.domain.network.repository.OltPonPortRepository oltPonPortRepository;

    @org.springframework.beans.factory.annotation.Autowired(required = false)
    private com.company.ftthgis.domain.network.repository.ODCRepository odcRepository;

    @org.springframework.beans.factory.annotation.Autowired(required = false)
    private com.company.ftthgis.domain.network.repository.CustomerRepository customerRepository;

    @Transactional(readOnly = true)
    public Page<OLTDto> getOlts(String search, String status, String name, String code, Pageable pageable) {
        return getOlts(search, status, name, code, null, pageable);
    }

    @Transactional(readOnly = true)
    public Page<OLTDto> getOlts(String search, String status, String name, String code, UUID projectId, Pageable pageable) {
        log.info("Fetching OLT list with search: {}, status: {}, name: {}, code: {}, projectId: {}", search, status, name, code, projectId);
        
        org.springframework.data.jpa.domain.Specification<OLT> spec = (root, query, cb) -> {
            var predicates = cb.conjunction();

            if (projectId != null) {
                predicates = cb.and(predicates, cb.equal(root.get("project").get("id"), projectId));
            }
            
            if (org.springframework.util.StringUtils.hasText(search)) {
                String likePattern = "%" + search.toLowerCase() + "%";
                predicates = cb.and(predicates, cb.or(
                        cb.like(cb.lower(root.get("code")), likePattern),
                        cb.like(cb.lower(root.get("name")), likePattern),
                        cb.like(cb.lower(root.get("ipAddress")), likePattern)
                ));
            }
            
            if (org.springframework.util.StringUtils.hasText(status)) {
                String likePattern = "%" + status.toUpperCase() + "%";
                predicates = cb.and(predicates, cb.like(cb.upper(root.get("status")), likePattern));
            }
            
            if (org.springframework.util.StringUtils.hasText(code)) {
                String likePattern = "%" + code.toLowerCase() + "%";
                predicates = cb.and(predicates, cb.like(cb.lower(root.get("code")), likePattern));
            }

            if (org.springframework.util.StringUtils.hasText(name)) {
                String likePattern = "%" + name.toLowerCase() + "%";
                predicates = cb.and(predicates, cb.like(cb.lower(root.get("name")), likePattern));
            }
            
            return predicates;
        };

        return oltRepository.findAll(spec, pageable)
                .map(this::toEnrichedDto);
    }

    @Transactional(readOnly = true)
    public OLTDto getOltByCode(String code) {
        return oltRepository.findByCode(code)
                .map(this::toEnrichedDto)
                .orElseThrow(() -> new RuntimeException("OLT not found with code: " + code));
    }

    private OLTDto toEnrichedDto(OLT olt) {
        OLTDto dto = networkMapper.toOLTDto(olt);
        if (olt != null && olt.getId() != null) {
            UUID oltId = olt.getId();
            dto.setCardCount(oltCardRepository != null ? oltCardRepository.countByOltId(oltId) : 0L);
            dto.setPonPortsTotal(oltPonPortRepository != null ? oltPonPortRepository.countByOltId(oltId) : 0L);
            dto.setPonPortsUsed(odcRepository != null ? odcRepository.countDistinctUsedPonPortsByOltId(oltId) : 0L);
            dto.setActiveOntTotal(customerRepository != null ? customerRepository.countByOltId(oltId) : 0L);
        }
        return dto;
    }

    @Transactional
    @AuditRequired(
        action = "OLT_CREATED",
        resourceType = "OLT",
        logGroup = "NETWORK",
        scope = "PROJECT",
        category = "NETWORK_ASSET",
        resourceIdExpression = "#dto.code",
        projectIdExpression = "#dto.projectId != null ? #dto.projectId.toString() : ''"
    )
    public OLTDto createOlt(OLTDto dto) {
        UUID orgId = OrganizationContext.getOrganizationId();
        UUID scopedProjectId = dto.getProjectId();
        if (scopedProjectId == null && TenantContext.getTenantId() != null) {
            try {
                scopedProjectId = UUID.fromString(TenantContext.getTenantId());
            } catch (IllegalArgumentException ignored) {}
        }
        boolean codeExists = (orgId != null && scopedProjectId != null)
                ? oltRepository.existsByOrganizationIdAndProjectIdAndCode(orgId, scopedProjectId, dto.getCode())
                : oltRepository.existsByCode(dto.getCode());
        if (codeExists) {
            throw new IllegalArgumentException("OLT with code " + dto.getCode() + " already exists in this project");
        }

        // --- Hardware OLT Capacity Enforcement (Pessimistic Lock Anti-TOCTOU — BUG-SEC-F6-08) ---
        if (orgId != null && projectQuotaService != null && organizationRepository != null) {
            organizationRepository.findByIdForUpdate(orgId)
                    .or(() -> organizationRepository.findById(orgId))
                    .ifPresent(projectQuotaService::assertCanCreateOlt);
        }

        // --- ABAC: Geofencing Check ---
        String projectIdStr = TenantContext.getTenantId();
        if (projectIdStr != null && dto.getLng() != null && dto.getLat() != null) {
            UUID projectId = UUID.fromString(projectIdStr);
            projectRepository.findById(projectId).ifPresent(project -> {
                if (project.getBoundaryGeom() != null) {
                    GeometryFactory gf = new GeometryFactory();
                    Point point = gf.createPoint(new Coordinate(dto.getLng(), dto.getLat()));
                    point.setSRID(4326);
                    if (!project.getBoundaryGeom().contains(point)) {
                        throw new RuntimeException(
                                "Geofencing violation: OLT coordinates are outside the project's boundary area.");
                    }
                    log.debug("✅ OLT geofencing OK for project: {}", projectId);
                }
            });
        }

        OLT olt = new OLT();
        updateEntityFromDto(olt, dto);
        OLT saved = oltRepository.save(olt);
        if (saved.getProject() != null) {
            AuditContext.setProject(saved.getProject().getName(), saved.getProject().getId());
        }
        return toEnrichedDto(saved);
    }

    @Transactional
    @AuditRequired(
        action = "OLT_UPDATED",
        resourceType = "OLT",
        logGroup = "NETWORK",
        scope = "PROJECT",
        category = "NETWORK_ASSET",
        resourceIdExpression = "#id.toString()",
        projectIdExpression = "#dto.projectId != null ? #dto.projectId.toString() : ''"
    )
    public OLTDto updateOlt(UUID id, OLTDto dto) {
        OLT olt = oltRepository.findById(id)
                .orElseThrow(() -> new RuntimeException("OLT not found with id: " + id));

        if (olt.getProject() != null) {
            AuditContext.setProject(olt.getProject().getName(), olt.getProject().getId());
        }

        String oldStatus = olt.getStatus();
        String newStatus = dto.getStatus();
        String oldHealth = olt.getHealthStatus();
        String newHealth = dto.getHealthStatus();

        Map<String, Object> oldVal = new HashMap<>();
        oldVal.put("status", oldStatus);
        oldVal.put("healthStatus", oldHealth);
        oldVal.put("ipAddress", olt.getIpAddress());
        oldVal.put("name", olt.getName());
        AuditContext.setOldValue(oldVal);

        updateEntityFromDto(olt, dto);
        olt = oltRepository.save(olt);

        if (newStatus != null && !newStatus.equals(oldStatus)) {
            statusPropagationService.handleOltStatusChange(olt.getCode(), newStatus, dto.getLastNote());
        }

        if (newHealth != null && !newHealth.equals(oldHealth)) {
            statusPropagationService.handleOltHealthStatusChange(olt.getCode(), newHealth, dto.getLastNote());
        }

        return toEnrichedDto(olt);
    }

    @Transactional
    @AuditRequired(
        action = "OLT_DELETED",
        resourceType = "OLT",
        logGroup = "NETWORK",
        scope = "PROJECT",
        category = "NETWORK_ASSET",
        severity = "WARN",
        resourceIdExpression = "#id.toString()"
    )
    public String deleteOlt(UUID id) {
        OLT olt = oltRepository.findById(id)
                .orElseThrow(() -> new EntityNotFoundException("OLT not found with ID: " + id));
        String code = olt.getCode();
        oltRepository.delete(olt);
        return code;
    }

    private static final java.util.Set<String> BLOCKED_OLT_MESH_HOSTS = java.util.Set.of(
            "localhost", "host.docker.internal", "backend", "ftth-backend",
            "postgres", "ftth-postgres", "keycloak", "ftth-keycloak",
            "redis", "ftth-redis", "kong", "traefik", "prometheus", "ftth-prometheus",
            "grafana", "ftth-grafana", "poller", "ftth-poller", "minio", "ftth-minio", "martin"
    );

    /**
     * Validates OLT management IP/hostname against internal Docker mesh SSRF (BUG-SEC-F5-07):
     * Blocks loopback (127.0.0.0/8, ::1), cloud metadata (169.254.0.0/16), Docker bridge (172.16.0.0/12),
     * and internal Docker mesh hostnames, while permitting real ISP OLT management IPs (10.x, 192.168.x, 100.64.x, public).
     */
    public static void validateOltTargetHost(String ipAddress) {
        if (ipAddress == null || ipAddress.isBlank()) {
            return;
        }
        String trimmed = ipAddress.trim();
        String lower = trimmed.toLowerCase(java.util.Locale.ROOT);
        if (BLOCKED_OLT_MESH_HOSTS.contains(lower)
                || lower.endsWith(".local")
                || lower.endsWith(".internal")
                || lower.contains("ftth-")
                || lower.contains("-gateway")
                || lower.contains("gateway-")) {
            throw new IllegalArgumentException("Alamat IP/hostname OLT '" + trimmed + "' diblokir oleh kebijakan anti-SSRF mesh internal.");
        }
        try {
            java.net.InetAddress addr = com.company.ftthgis.config.security.ClientIpResolver.parseLiteralInetAddress(trimmed);
            if (addr != null) {
                if (addr.isLoopbackAddress() || addr.isAnyLocalAddress() || addr.isLinkLocalAddress() || addr.isMulticastAddress()) {
                    throw new IllegalArgumentException("Alamat IP OLT '" + trimmed + "' (loopback/link-local/metadata) tidak diizinkan.");
                }
                byte[] raw = addr.getAddress();
                if (raw.length == 4) {
                    int b0 = raw[0] & 0xFF;
                    int b1 = raw[1] & 0xFF;
                    if (b0 == 0 || b0 == 127 || (b0 == 169 && b1 == 254)) {
                        throw new IllegalArgumentException("Alamat IP OLT '" + trimmed + "' diblokir oleh kebijakan anti-SSRF.");
                    }
                    if (b0 == 172 && b1 >= 16 && b1 <= 31) {
                        throw new IllegalArgumentException("Alamat IP OLT '" + trimmed + "' berada pada rentang bridge Docker internal (172.16.0.0/12) yang diblokir.");
                    }
                } else if (raw.length == 16 && (raw[0] & 0xFE) == 0xFC) {
                    throw new IllegalArgumentException("Alamat IPv6 ULA '" + trimmed + "' tidak diizinkan.");
                }
            }
        } catch (IllegalArgumentException iae) {
            throw iae;
        }
    }

    private void updateEntityFromDto(OLT olt, OLTDto dto) {
        validateOltTargetHost(dto.getIpAddress());
        olt.setCode(dto.getCode());
        olt.setName(dto.getName());
        olt.setIpAddress(dto.getIpAddress());
        olt.setSnmpCommunity(dto.getSnmpCommunity());
        if (org.springframework.util.StringUtils.hasText(dto.getVendor())) {
            olt.setVendor(dto.getVendor().trim().toUpperCase());
        }
        if (dto.getSnmpPort() != null && dto.getSnmpPort() > 0 && dto.getSnmpPort() <= 65535) {
            olt.setSnmpPort(dto.getSnmpPort());
        }
        if (dto.getProjectId() != null) {
            projectRepository.findById(dto.getProjectId()).ifPresent(olt::setProject);
        }
        if (dto.getPopId() != null && networkPopRepository != null) {
            com.company.ftthgis.domain.network.entity.NetworkPop pop = networkPopRepository.findById(dto.getPopId())
                    .orElseThrow(() -> new EntityNotFoundException("POP not found with ID: " + dto.getPopId()));
            UUID targetProjectId = olt.getProject() != null ? olt.getProject().getId() : dto.getProjectId();
            UUID targetOrgId = olt.getOrganization() != null ? olt.getOrganization().getId() : OrganizationContext.getOrganizationId();
            if (targetProjectId != null && pop.getProject() != null && !targetProjectId.equals(pop.getProject().getId())) {
                throw new IllegalArgumentException("Cross-project linking forbidden: POP belongs to a different project.");
            }
            if (targetOrgId != null && pop.getOrganization() != null && !targetOrgId.equals(pop.getOrganization().getId())) {
                throw new IllegalArgumentException("Cross-tenant linking forbidden: POP belongs to a different organization.");
            }
            olt.setPop(pop);
        } else if (dto.getPopId() == null) {
            olt.setPop(null);
        }
        if (dto.getStatus() != null) {
            olt.setStatus(dto.getStatus());
        } else if (olt.getId() == null) {
            olt.setStatus("PLANNING");
        }

        if (dto.getHealthStatus() != null) {
            olt.setHealthStatus(dto.getHealthStatus());
        } else if (olt.getId() == null) {
            olt.setHealthStatus("UP");
        }
        if (dto.getLng() != null && dto.getLat() != null) {
            GeometryFactory geometryFactory = new GeometryFactory();
            Point point = geometryFactory.createPoint(new Coordinate(dto.getLng(), dto.getLat()));
            point.setSRID(4326);
            olt.setGeom(point);
        } else if (dto.getGeom() != null) {
            olt.setGeom(dto.getGeom());
        }
        if (org.springframework.util.StringUtils.hasText(dto.getLastNote())) {
            olt.setLastNote(dto.getLastNote());
        }
        if (dto.getProjectId() != null) {
            projectRepository.findById(dto.getProjectId()).ifPresent(olt::setProject);
        }
        if (org.springframework.util.StringUtils.hasText(dto.getAddress())) {
            olt.setAddress(dto.getAddress());
        }
    }
}
