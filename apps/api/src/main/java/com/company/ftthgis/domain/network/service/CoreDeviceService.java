package com.company.ftthgis.domain.network.service;

import com.company.ftthgis.config.security.SpatialSecurityEvaluator;
import com.company.ftthgis.config.tenant.OrganizationContext;
import com.company.ftthgis.config.tenant.TenantContext;
import com.company.ftthgis.domain.network.dto.CoreDeviceDto;
import com.company.ftthgis.domain.network.entity.Asset;
import com.company.ftthgis.domain.network.entity.AssetCategory;
import com.company.ftthgis.domain.network.repository.AssetCategoryRepository;
import com.company.ftthgis.domain.network.repository.AssetRepository;
import com.company.ftthgis.domain.tenant.entity.Organization;
import com.company.ftthgis.domain.tenant.entity.Project;
import com.company.ftthgis.domain.tenant.repository.OrganizationRepository;
import com.company.ftthgis.domain.tenant.repository.ProjectRepository;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.http.HttpStatus;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.util.StringUtils;
import org.springframework.web.server.ResponseStatusException;

import java.util.List;
import java.util.Locale;
import java.util.UUID;

@Service
@RequiredArgsConstructor
@Slf4j
public class CoreDeviceService {

    public static final String CATEGORY_ROUTER = "core-router";
    public static final String CATEGORY_SERVER = "core-server";

    private final AssetRepository assetRepository;
    private final AssetCategoryRepository assetCategoryRepository;
    private final OrganizationRepository organizationRepository;
    private final ProjectRepository projectRepository;
    private final SpatialSecurityEvaluator spatialSecurityEvaluator;

    @Transactional(readOnly = true)
    public List<CoreDeviceDto> listDevices(String categorySlug, UUID projectId, String search, String status) {
        if (projectId != null && !spatialSecurityEvaluator.hasProjectPermission(projectId, "network.view")) {
            throw new AccessDeniedException("Not authorized to view devices in target project");
        }
        UUID orgId = resolveOrganizationId(projectId);
        if (orgId == null) {
            return List.of();
        }

        List<Asset> assets = projectId != null
                ? assetRepository.findByOrganizationIdAndProjectIdAndCategorySlugOrderByCreatedAtDesc(orgId, projectId, categorySlug)
                : assetRepository.findByOrganizationIdAndCategorySlugOrderByCreatedAtDesc(orgId, categorySlug);

        String searchLower = StringUtils.hasText(search) ? search.trim().toLowerCase(Locale.ROOT) : "";
        String statusUpper = StringUtils.hasText(status) ? status.trim().toUpperCase(Locale.ROOT) : "";

        return assets.stream()
                .map(asset -> toDto(asset, categorySlug))
                .filter(dto -> {
                    if (!statusUpper.isEmpty() && !"ALL".equals(statusUpper)) {
                        String effectiveStatus = dto.getStatus() != null ? dto.getStatus().toUpperCase(Locale.ROOT) : "ACTIVE";
                        if (!effectiveStatus.equals(statusUpper)) {
                            return false;
                        }
                    }
                    if (!searchLower.isEmpty()) {
                        return containsIgnoreCase(dto.getName(), searchLower)
                                || containsIgnoreCase(dto.getCode(), searchLower)
                                || containsIgnoreCase(dto.getIp(), searchLower)
                                || containsIgnoreCase(dto.getRole(), searchLower)
                                || containsIgnoreCase(dto.getService(), searchLower);
                    }
                    return true;
                })
                .toList();
    }

    @Transactional
    public CoreDeviceDto createDevice(String categorySlug, CoreDeviceDto request) {
        if (request == null || request.getProjectId() == null) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Project ID wajib diisi");
        }
        if (!StringUtils.hasText(request.getName())) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Nama perangkat wajib diisi");
        }
        if (!spatialSecurityEvaluator.hasProjectPermission(request.getProjectId(), "network.manage")) {
            throw new AccessDeniedException("Not authorized for target project");
        }

        Project project = projectRepository.findById(request.getProjectId())
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Project tidak ditemukan"));
        Organization org = project.getOrganization();
        if (org == null) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Organization pada project tidak ditemukan");
        }

        AssetCategory category = getOrCreateCategory(categorySlug, org);
        boolean isRouter = CATEGORY_ROUTER.equals(categorySlug);
        String prefix = isRouter ? "RTR" : "SRV";
        String cleanCode = StringUtils.hasText(request.getCode())
                ? request.getCode().trim().toUpperCase(Locale.ROOT)
                : prefix + "-" + UUID.randomUUID().toString().substring(0, 6).toUpperCase(Locale.ROOT);
        String cleanIp = StringUtils.hasText(request.getIp()) ? request.getIp().trim() : "";
        String cleanRoleOrSvc = isRouter
                ? (StringUtils.hasText(request.getRole()) ? request.getRole().trim() : "CORE")
                : (StringUtils.hasText(request.getService()) ? request.getService().trim() : "NMS");

        String encodedSerial = encodeMetadata(cleanCode, cleanIp, cleanRoleOrSvc);
        if (assetRepository.findBySerialNumber(encodedSerial).isPresent()) {
            encodedSerial = encodeMetadata(
                    cleanCode + "-" + UUID.randomUUID().toString().substring(0, 4).toUpperCase(Locale.ROOT),
                    cleanIp,
                    cleanRoleOrSvc
            );
        }

        String defaultStatus = isRouter ? "ACTIVE" : "RUNNING";
        String effectiveStatus = StringUtils.hasText(request.getStatus())
                ? request.getStatus().trim().toUpperCase(Locale.ROOT)
                : defaultStatus;

        Asset asset = Asset.builder()
                .name(request.getName().trim())
                .serialNumber(encodedSerial)
                .status(effectiveStatus)
                .category(category)
                .organization(org)
                .project(project)
                .build();

        Asset saved = assetRepository.save(asset);
        return toDto(saved, categorySlug);
    }

    @Transactional
    public void deleteDevice(String categorySlug, UUID id) {
        UUID orgId = resolveOrganizationId(null);
        Asset asset = orgId != null
                ? assetRepository.findByIdAndOrganizationIdAndCategorySlug(id, orgId, categorySlug)
                        .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Perangkat tidak ditemukan"))
                : assetRepository.findById(id)
                        .filter(a -> a.getCategory() != null && categorySlug.equals(a.getCategory().getSlug()))
                        .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Perangkat tidak ditemukan"));

        if (asset.getProject() != null
                && !spatialSecurityEvaluator.hasProjectPermission(asset.getProject().getId(), "network.manage")) {
            throw new AccessDeniedException("Not authorized to delete device in target project");
        }

        assetRepository.delete(asset);
    }

    private AssetCategory getOrCreateCategory(String categorySlug, Organization org) {
        return assetCategoryRepository.findBySlug(categorySlug).orElseGet(() -> {
            boolean isRouter = CATEGORY_ROUTER.equals(categorySlug);
            AssetCategory cat = AssetCategory.builder()
                    .name(isRouter ? "Core Router" : "Core Server")
                    .slug(categorySlug)
                    .icon(isRouter ? "router" : "server")
                    .description(isRouter
                            ? "Core routing devices, BGP gateways, and aggregation switches"
                            : "Radius, DNS, NMS pollers, and supporting infrastructure servers")
                    .organization(org)
                    .build();
            return assetCategoryRepository.save(cat);
        });
    }

    private UUID resolveOrganizationId(UUID projectId) {
        UUID contextOrgId = OrganizationContext.getOrganizationId();
        if (contextOrgId != null) {
            return contextOrgId;
        }
        String slug = TenantContext.getTenantId();
        if (StringUtils.hasText(slug)) {
            return organizationRepository.findBySlug(slug).map(Organization::getId).orElse(null);
        }
        if (projectId != null) {
            return projectRepository.findById(projectId)
                    .map(Project::getOrganization)
                    .map(Organization::getId)
                    .orElse(null);
        }
        return null;
    }

    static String encodeMetadata(String code, String ip, String roleOrService) {
        String safeCode = sanitizeSegment(code);
        String safeIp = sanitizeSegment(ip);
        String safeRole = sanitizeSegment(roleOrService);
        return safeCode + "::" + safeIp + "::" + safeRole;
    }

    private static String sanitizeSegment(String value) {
        if (value == null) return "";
        return value.replace("::", "-").trim();
    }

    static CoreDeviceDto toDto(Asset asset, String categorySlug) {
        boolean isRouter = CATEGORY_ROUTER.equals(categorySlug);
        String raw = asset.getSerialNumber() != null ? asset.getSerialNumber() : "";
        String[] parts = raw.split("::", -1);
        String code = parts.length > 0 && !parts[0].isEmpty() ? parts[0] : (asset.getId() != null ? asset.getId().toString().substring(0, 8).toUpperCase(Locale.ROOT) : "");
        String ip = parts.length > 1 ? parts[1] : "";
        String meta = parts.length > 2 ? parts[2] : "";
        String status = StringUtils.hasText(asset.getStatus()) ? asset.getStatus() : (isRouter ? "ACTIVE" : "RUNNING");

        return CoreDeviceDto.builder()
                .id(asset.getId())
                .deviceType(isRouter ? "ROUTER" : "SERVER")
                .code(code)
                .name(asset.getName())
                .ip(ip.isEmpty() ? null : ip)
                .role(isRouter ? (meta.isEmpty() ? "CORE" : meta) : null)
                .service(!isRouter ? (meta.isEmpty() ? "NMS" : meta) : null)
                .status(status)
                .health(!isRouter ? status : null)
                .projectId(asset.getProject() != null ? asset.getProject().getId() : null)
                .createdAt(asset.getCreatedAt())
                .build();
    }

    private static boolean containsIgnoreCase(String value, String needleLower) {
        return value != null && value.toLowerCase(Locale.ROOT).contains(needleLower);
    }
}
