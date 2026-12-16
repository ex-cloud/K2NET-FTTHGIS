package com.company.ftthgis.domain.acs.service;

import com.company.ftthgis.config.logging.AuditRequired;
import com.company.ftthgis.config.tenant.OrganizationContext;
import com.company.ftthgis.domain.acs.dto.CpeAcsCommandLogDto;
import com.company.ftthgis.domain.acs.dto.TenantAcsConfigDto;
import com.company.ftthgis.domain.acs.entity.CpeAcsCommandLog;
import com.company.ftthgis.domain.acs.entity.TenantAcsConfig;
import com.company.ftthgis.domain.acs.repository.CpeAcsCommandLogRepository;
import com.company.ftthgis.domain.acs.repository.TenantAcsConfigRepository;
import com.company.ftthgis.domain.tenant.entity.Organization;
import com.company.ftthgis.domain.tenant.repository.OrganizationRepository;
import com.company.ftthgis.service.TenantPackageSubscriptionService;
import com.company.ftthgis.util.SecretEncryptionUtil;
import jakarta.persistence.EntityNotFoundException;
import jakarta.persistence.criteria.Predicate;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Pageable;
import org.springframework.data.domain.Sort;
import org.springframework.data.jpa.domain.Specification;
import org.springframework.http.*;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.util.StringUtils;
import org.springframework.web.client.RestTemplate;
import org.springframework.web.server.ResponseStatusException;

import java.net.InetAddress;
import java.net.URI;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.time.LocalDateTime;
import java.util.*;

@Service
@Transactional
@Slf4j
public class Tr069AcsService {

    public static final String TR069_FEATURE_KEY = "feature.cpe.tr069_acs";
    private static final Set<String> VALID_PROVIDERS = Set.of("GENIEACS", "GENERIC_CWMP");
    private static final Set<String> VALID_COMMANDS = Set.of("DIAGNOSTIC_REFRESH", "REBOOT_ONT", "SET_WIFI", "FIRMWARE_UPGRADE", "FACTORY_RESET");

    private final TenantAcsConfigRepository configRepository;
    private final CpeAcsCommandLogRepository commandLogRepository;
    private final OrganizationRepository organizationRepository;
    private final SecretEncryptionUtil secretEncryptionUtil;
    private final TenantPackageSubscriptionService packageSubscriptionService;
    private final RestTemplate restTemplate;

    public Tr069AcsService(
            TenantAcsConfigRepository configRepository,
            CpeAcsCommandLogRepository commandLogRepository,
            OrganizationRepository organizationRepository,
            SecretEncryptionUtil secretEncryptionUtil,
            TenantPackageSubscriptionService packageSubscriptionService,
            @Qualifier("networkGatewayRestTemplate") RestTemplate restTemplate) {
        this.configRepository = configRepository;
        this.commandLogRepository = commandLogRepository;
        this.organizationRepository = organizationRepository;
        this.secretEncryptionUtil = secretEncryptionUtil;
        this.packageSubscriptionService = packageSubscriptionService;
        this.restTemplate = restTemplate;
    }

    @Transactional(readOnly = true)
    public TenantAcsConfigDto getConfig() {
        UUID orgId = requireOrgId();
        boolean unlocked = hasTr069Entitlement(orgId);
        return configRepository.findByOrganizationId(orgId)
                .map(c -> toConfigDto(c, unlocked))
                .orElseGet(() -> TenantAcsConfigDto.builder()
                        .hasTr069Entitlement(unlocked)
                        .acsProvider("GENIEACS")
                        .enabled(false)
                        .hasApiKey(false)
                        .hasConnReqPassword(false)
                        .build());
    }

    @AuditRequired(action = "TR069_ACS_CONFIG_SAVED", resourceType = "TENANT_ACS_CONFIG", logGroup = "NETWORK", scope = "ORGANIZATION", category = "SECURITY")
    public TenantAcsConfigDto saveConfig(TenantAcsConfigDto dto) {
        UUID orgId = requireOrgId();
        assertTr069Entitlement(orgId);
        if (dto == null) throw new IllegalArgumentException("ACS configuration payload is required.");

        if (StringUtils.hasText(dto.getNbiBaseUrl())) {
            validateSafeNbiUrl(dto.getNbiBaseUrl().trim());
        }
        Organization org = organizationRepository.findById(orgId)
                .orElseThrow(() -> new EntityNotFoundException("Organization not found."));

        TenantAcsConfig cfg = configRepository.findByOrganizationId(orgId)
                .orElseGet(() -> TenantAcsConfig.builder().organization(org).build());

        String provider = StringUtils.hasText(dto.getAcsProvider()) ? dto.getAcsProvider().trim().toUpperCase(Locale.ROOT) : "GENIEACS";
        cfg.setAcsProvider(VALID_PROVIDERS.contains(provider) ? provider : "GENIEACS");
        cfg.setNbiBaseUrl(StringUtils.hasText(dto.getNbiBaseUrl()) ? dto.getNbiBaseUrl().trim().replaceAll("/+$", "") : null);
        cfg.setCwmpAcsUrl(StringUtils.hasText(dto.getCwmpAcsUrl()) ? dto.getCwmpAcsUrl().trim() : null);
        cfg.setConnReqUsername(StringUtils.hasText(dto.getConnReqUsername()) ? dto.getConnReqUsername().trim() : null);
        if (StringUtils.hasText(dto.getApiKey())) {
            cfg.setApiKeyEnc(secretEncryptionUtil.encryptWithAad(dto.getApiKey().trim(), orgId.toString()));
        }
        if (StringUtils.hasText(dto.getConnReqPassword())) {
            cfg.setConnReqPasswordEnc(secretEncryptionUtil.encryptWithAad(dto.getConnReqPassword().trim(), orgId.toString()));
        }
        cfg.setEnabled(dto.getEnabled() != null ? dto.getEnabled() : Boolean.FALSE);
        return toConfigDto(configRepository.save(cfg), true);
    }

    @AuditRequired(action = "TR069_ACS_CONNECTION_TESTED", resourceType = "TENANT_ACS_CONFIG", logGroup = "NETWORK", scope = "ORGANIZATION", category = "INFRASTRUCTURE")
    public TenantAcsConfigDto testConnection() {
        UUID orgId = requireOrgId();
        assertTr069Entitlement(orgId);
        TenantAcsConfig cfg = configRepository.findByOrganizationId(orgId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.PRECONDITION_FAILED,
                        "Configure your GenieACS / CWMP NBI URL first before testing connection."));
        if (!StringUtils.hasText(cfg.getNbiBaseUrl())) {
            throw new ResponseStatusException(HttpStatus.PRECONDITION_FAILED, "GenieACS NBI Base URL is empty.");
        }
        validateSafeNbiUrl(cfg.getNbiBaseUrl());

        cfg.setLastTestedAt(LocalDateTime.now());
        try {
            HttpHeaders headers = buildGenieAcsHeaders(cfg, orgId);
            String url = cfg.getNbiBaseUrl() + "/devices/?projection=_id&limit=1";
            ResponseEntity<String> resp = restTemplate.exchange(url, HttpMethod.GET, new HttpEntity<>(headers), String.class);
            if (resp.getStatusCode().is2xxSuccessful()) {
                cfg.setLastTestStatus("CONNECTED");
                cfg.setLastTestMessage("GenieACS NBI responded HTTP " + resp.getStatusCode().value());
            } else {
                cfg.setLastTestStatus("FAILED");
                cfg.setLastTestMessage("GenieACS NBI returned HTTP " + resp.getStatusCode().value());
            }
        } catch (Exception ex) {
            cfg.setLastTestStatus("UNREACHABLE");
            cfg.setLastTestMessage("Connection failed: " + ex.getMessage());
        }
        return toConfigDto(configRepository.save(cfg), true);
    }

    @AuditRequired(action = "TR069_CPE_COMMAND_EXECUTED", resourceType = "CPE_ACS_COMMAND", logGroup = "NETWORK", scope = "ORGANIZATION", category = "INFRASTRUCTURE")
    public CpeAcsCommandLogDto executeCommand(
            String ontSerialNumber,
            UUID customerId,
            UUID subscriptionId,
            String commandType,
            String wifiSsid,
            String wifiPassword) {
        UUID orgId = requireOrgId();
        assertTr069Entitlement(orgId);
        if (!StringUtils.hasText(ontSerialNumber)) {
            throw new IllegalArgumentException("ONT Serial Number is required.");
        }
        String sn = ontSerialNumber.trim().toUpperCase(Locale.ROOT);
        String cmd = StringUtils.hasText(commandType) ? commandType.trim().toUpperCase(Locale.ROOT) : "DIAGNOSTIC_REFRESH";
        if (!VALID_COMMANDS.contains(cmd)) {
            throw new IllegalArgumentException("Unsupported TR-069 command: " + commandType);
        }
        if ("SET_WIFI".equals(cmd) && (!StringUtils.hasText(wifiSsid) || !StringUtils.hasText(wifiPassword) || wifiPassword.trim().length() < 8)) {
            throw new IllegalArgumentException("Wi-Fi SSID and WPA2 password (min 8 chars) are required for SET_WIFI.");
        }

        Organization org = organizationRepository.findById(orgId)
                .orElseThrow(() -> new EntityNotFoundException("Organization not found."));
        String reqSummary = "SET_WIFI".equals(cmd)
                ? "SET_WIFI SSID=" + wifiSsid.trim() + " (password masked)"
                : cmd + " for SN=" + sn;

        Optional<TenantAcsConfig> cfgOpt = configRepository.findByOrganizationId(orgId);
        if (cfgOpt.isEmpty() || !Boolean.TRUE.equals(cfgOpt.get().getEnabled()) || !StringUtils.hasText(cfgOpt.get().getNbiBaseUrl())) {
            CpeAcsCommandLog unconf = commandLogRepository.save(CpeAcsCommandLog.builder()
                    .organization(org)
                    .ontSerialNumber(sn)
                    .customerId(customerId)
                    .subscriptionId(subscriptionId)
                    .commandType(cmd)
                    .status("UNCONFIGURED")
                    .requestSummary(reqSummary)
                    .responseSummary("BYO GenieACS / CWMP NBI is not configured or disabled for this organization.")
                    .actorName(resolveActorName())
                    .createdAt(LocalDateTime.now())
                    .build());
            return toLogDto(unconf);
        }

        TenantAcsConfig cfg = cfgOpt.get();
        validateSafeNbiUrl(cfg.getNbiBaseUrl());

        String status;
        String respSummary;
        try {
            HttpHeaders headers = buildGenieAcsHeaders(cfg, orgId);
            headers.setContentType(MediaType.APPLICATION_JSON);

            // 1. Resolve real GenieACS Device ID by Serial Number
            String queryJson = "{\"_deviceId._SerialNumber\":\"" + sn.replace("\"", "") + "\"}";
            String lookupUrl = cfg.getNbiBaseUrl() + "/devices/?query=" + URLEncoder.encode(queryJson, StandardCharsets.UTF_8) + "&projection=_id";
            ResponseEntity<List> lookupResp = restTemplate.exchange(lookupUrl, HttpMethod.GET, new HttpEntity<>(headers), List.class);
            List<?> found = lookupResp.getBody();
            if (found == null || found.isEmpty() || !(found.get(0) instanceof Map<?, ?> devMap) || devMap.get("_id") == null) {
                status = "FAILED";
                respSummary = "ONT serial '" + sn + "' was not found in tenant GenieACS inventory.";
            } else {
                String deviceId = String.valueOf(devMap.get("_id"));
                Map<String, Object> taskPayload = buildGenieAcsTaskPayload(cmd, wifiSsid, wifiPassword);
                String taskUrl = cfg.getNbiBaseUrl() + "/devices/" + URLEncoder.encode(deviceId, StandardCharsets.UTF_8) + "/tasks?connection_request";
                ResponseEntity<String> taskResp = restTemplate.exchange(taskUrl, HttpMethod.POST, new HttpEntity<>(taskPayload, headers), String.class);
                if (taskResp.getStatusCode().value() == 200) {
                    status = "SUCCESS";
                    respSummary = "GenieACS executed " + cmd + " immediately on device " + deviceId;
                } else if (taskResp.getStatusCode().value() == 202) {
                    status = "QUEUED";
                    respSummary = "GenieACS queued " + cmd + " for next CWMP inform on device " + deviceId;
                } else {
                    status = "FAILED";
                    respSummary = "GenieACS returned HTTP " + taskResp.getStatusCode().value();
                }
            }
        } catch (Exception ex) {
            status = "FAILED";
            respSummary = "GenieACS NBI error: " + ex.getMessage();
        }

        CpeAcsCommandLog saved = commandLogRepository.save(CpeAcsCommandLog.builder()
                .organization(org)
                .ontSerialNumber(sn)
                .customerId(customerId)
                .subscriptionId(subscriptionId)
                .commandType(cmd)
                .status(status)
                .requestSummary(reqSummary)
                .responseSummary(respSummary)
                .actorName(resolveActorName())
                .createdAt(LocalDateTime.now())
                .build());
        return toLogDto(saved);
    }

    @Transactional(readOnly = true)
    public Page<CpeAcsCommandLogDto> listCommandLogs(String serialNumber, String commandType, Pageable pageable) {
        UUID orgId = requireOrgId();
        String sn = StringUtils.hasText(serialNumber) ? serialNumber.trim().toLowerCase(Locale.ROOT) : null;
        String cmd = StringUtils.hasText(commandType) && !"ALL".equalsIgnoreCase(commandType) ? commandType.trim().toUpperCase(Locale.ROOT) : null;
        Specification<CpeAcsCommandLog> spec = (root, query, cb) -> {
            List<Predicate> p = new ArrayList<>();
            p.add(cb.equal(root.get("organization").get("id"), orgId));
            if (sn != null) p.add(cb.like(cb.lower(root.get("ontSerialNumber")), "%" + sn + "%"));
            if (cmd != null) p.add(cb.equal(cb.upper(root.get("commandType")), cmd));
            return cb.and(p.toArray(new Predicate[0]));
        };
        Pageable effective = pageable == null || pageable.isUnpaged()
                ? PageRequest.of(0, 50, Sort.by(Sort.Direction.DESC, "createdAt"))
                : (pageable.getSort().isUnsorted()
                        ? PageRequest.of(pageable.getPageNumber(), pageable.getPageSize(), Sort.by(Sort.Direction.DESC, "createdAt"))
                        : pageable);
        return commandLogRepository.findAll(spec, effective).map(this::toLogDto);
    }

    public static void validateSafeNbiUrl(String rawUrl) {
        try {
            URI uri = URI.create(rawUrl);
            String scheme = uri.getScheme() != null ? uri.getScheme().toLowerCase(Locale.ROOT) : "";
            if (!"http".equals(scheme) && !"https".equals(scheme)) {
                throw new IllegalArgumentException("GenieACS NBI URL must use http:// or https://");
            }
            String host = uri.getHost() != null ? uri.getHost().toLowerCase(Locale.ROOT) : "";
            if (!StringUtils.hasText(host)
                    || "localhost".equals(host)
                    || "127.0.0.1".equals(host)
                    || "::1".equals(host)
                    || "169.254.169.254".equals(host)
                    || "metadata.google.internal".equals(host)
                    || host.startsWith("ftth-")
                    || host.equals("kong")
                    || host.equals("backend")) {
                throw new IllegalArgumentException("Prohibited loopback, metadata, or internal Docker host in GenieACS NBI URL.");
            }
            if (host.matches("^[0-9.]+$")) {
                InetAddress addr = InetAddress.getByName(host);
                if (addr.isLoopbackAddress() || addr.isLinkLocalAddress() || addr.isAnyLocalAddress()) {
                    throw new IllegalArgumentException("Prohibited loopback/link-local IP address in GenieACS NBI URL.");
                }
            }
        } catch (IllegalArgumentException ex) {
            throw ex;
        } catch (Exception ex) {
            throw new IllegalArgumentException("Invalid GenieACS NBI URL: " + ex.getMessage());
        }
    }

    private Map<String, Object> buildGenieAcsTaskPayload(String cmd, String wifiSsid, String wifiPassword) {
        return switch (cmd) {
            case "REBOOT_ONT" -> Map.of("name", "reboot");
            case "FACTORY_RESET" -> Map.of("name", "factoryReset");
            case "SET_WIFI" -> Map.of(
                    "name", "setParameterValues",
                    "parameterValues", List.of(
                            List.of("InternetGatewayDevice.LANDevice.1.WLANConfiguration.1.SSID", wifiSsid.trim(), "xsd:string"),
                            List.of("InternetGatewayDevice.LANDevice.1.WLANConfiguration.1.PreSharedKey.1.PreSharedKey", wifiPassword.trim(), "xsd:string")
                    )
            );
            default -> Map.of("name", "refreshObject", "objectName", "InternetGatewayDevice.WANDevice.1");
        };
    }

    private HttpHeaders buildGenieAcsHeaders(TenantAcsConfig cfg, UUID orgId) {
        HttpHeaders headers = new HttpHeaders();
        headers.setAccept(List.of(MediaType.APPLICATION_JSON));
        if (StringUtils.hasText(cfg.getApiKeyEnc())) {
            String apiKey = secretEncryptionUtil.decryptWithAad(cfg.getApiKeyEnc(), orgId.toString());
            headers.set("Authorization", "Bearer " + apiKey);
        }
        return headers;
    }

    private boolean hasTr069Entitlement(UUID orgId) {
        return packageSubscriptionService == null || packageSubscriptionService.hasActiveFeature(orgId, TR069_FEATURE_KEY);
    }

    private void assertTr069Entitlement(UUID orgId) {
        if (!hasTr069Entitlement(orgId)) {
            throw new ResponseStatusException(HttpStatus.PAYMENT_REQUIRED,
                    "TR-069 / GenieACS Remote CPE Management requires active PKG_ACS_TR069_REMOTE package or Enterprise plan.");
        }
    }

    private TenantAcsConfigDto toConfigDto(TenantAcsConfig c, boolean unlocked) {
        return TenantAcsConfigDto.builder()
                .id(c.getId())
                .hasTr069Entitlement(unlocked)
                .acsProvider(c.getAcsProvider())
                .nbiBaseUrl(c.getNbiBaseUrl())
                .cwmpAcsUrl(c.getCwmpAcsUrl())
                .hasApiKey(StringUtils.hasText(c.getApiKeyEnc()))
                .connReqUsername(c.getConnReqUsername())
                .hasConnReqPassword(StringUtils.hasText(c.getConnReqPasswordEnc()))
                .enabled(c.getEnabled())
                .lastTestedAt(c.getLastTestedAt())
                .lastTestStatus(c.getLastTestStatus())
                .lastTestMessage(c.getLastTestMessage())
                .updatedAt(c.getUpdatedAt())
                .build();
    }

    private CpeAcsCommandLogDto toLogDto(CpeAcsCommandLog l) {
        return CpeAcsCommandLogDto.builder()
                .id(l.getId())
                .ontSerialNumber(l.getOntSerialNumber())
                .customerId(l.getCustomerId())
                .subscriptionId(l.getSubscriptionId())
                .commandType(l.getCommandType())
                .status(l.getStatus())
                .requestSummary(l.getRequestSummary())
                .responseSummary(l.getResponseSummary())
                .actorName(l.getActorName())
                .createdAt(l.getCreatedAt())
                .build();
    }

    private String resolveActorName() {
        Authentication auth = SecurityContextHolder.getContext().getAuthentication();
        if (auth == null) return "system";
        if (auth.getPrincipal() instanceof Jwt jwt) {
            String email = jwt.getClaimAsString("email");
            if (StringUtils.hasText(email)) return email.trim();
            String username = jwt.getClaimAsString("preferred_username");
            if (StringUtils.hasText(username)) return username.trim();
        }
        return StringUtils.hasText(auth.getName()) ? auth.getName() : "system";
    }

    private UUID requireOrgId() {
        UUID orgId = OrganizationContext.getOrganizationId();
        if (orgId == null) throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Organization context is required.");
        return orgId;
    }
}
