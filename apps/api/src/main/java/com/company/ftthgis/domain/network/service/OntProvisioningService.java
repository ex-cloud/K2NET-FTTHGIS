package com.company.ftthgis.domain.network.service;

import com.company.ftthgis.config.logging.AuditRequired;
import com.company.ftthgis.config.security.SpatialSecurityEvaluator;
import com.company.ftthgis.config.tenant.OrganizationContext;
import com.company.ftthgis.domain.bss.entity.SubscriberSubscription;
import com.company.ftthgis.domain.bss.repository.SubscriberSubscriptionRepository;
import com.company.ftthgis.domain.network.dto.OntProvisioningJobDto;
import com.company.ftthgis.domain.network.entity.Customer;
import com.company.ftthgis.domain.network.entity.OLT;
import com.company.ftthgis.domain.network.entity.OltPonPort;
import com.company.ftthgis.domain.network.entity.OntProvisioningJob;
import com.company.ftthgis.domain.network.repository.OLTRepository;
import com.company.ftthgis.domain.network.repository.OltPonPortRepository;
import com.company.ftthgis.domain.network.repository.OntProvisioningJobRepository;
import com.company.ftthgis.util.SecretEncryptionUtil;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.persistence.EntityNotFoundException;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.http.*;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.util.StringUtils;
import org.springframework.web.client.HttpStatusCodeException;
import org.springframework.web.client.RestTemplate;
import org.springframework.web.server.ResponseStatusException;

import java.math.BigDecimal;
import java.util.*;

@Service
@Transactional
@Slf4j
public class OntProvisioningService {

    private static final ObjectMapper ERROR_JSON_MAPPER = new ObjectMapper();

    private final OntProvisioningJobRepository jobRepository;
    private final OLTRepository oltRepository;
    private final OltPonPortRepository ponPortRepository;
    private final SubscriberSubscriptionRepository subscriptionRepository;
    private final SecretEncryptionUtil secretEncryptionUtil;
    private final RestTemplate restTemplate;

    public OntProvisioningService(
            OntProvisioningJobRepository jobRepository,
            OLTRepository oltRepository,
            OltPonPortRepository ponPortRepository,
            SubscriberSubscriptionRepository subscriptionRepository,
            SecretEncryptionUtil secretEncryptionUtil,
            @Qualifier("networkGatewayRestTemplate") RestTemplate restTemplate) {
        this.jobRepository = jobRepository;
        this.oltRepository = oltRepository;
        this.ponPortRepository = ponPortRepository;
        this.subscriptionRepository = subscriptionRepository;
        this.secretEncryptionUtil = secretEncryptionUtil;
        this.restTemplate = restTemplate;
    }

    @Autowired(required = false)
    private SpatialSecurityEvaluator spatialSecurityEvaluator;

    @Value("${app.gateway.olt-url:http://ftth-olt-gateway:5008}")
    private String oltGatewayUrl;

    @Value("${app.gateway.token:}")
    private String gatewayToken;

    @Transactional(readOnly = true)
    public Page<OntProvisioningJobDto> listJobs(UUID projectId, Pageable pageable) {
        UUID orgId = requireOrgId();
        return jobRepository.findAllByOrgAndOptionalProject(orgId, projectId, pageable).map(this::toDto);
    }

    @AuditRequired(action = "ONT_PROVISION_REQUESTED", resourceType = "ONT_PROVISIONING_JOB", logGroup = "NETWORK", scope = "PROJECT", category = "INFRASTRUCTURE")
    public OntProvisioningJobDto provisionOnt(
            UUID oltId,
            UUID ponPortId,
            UUID subscriptionId,
            String ontSerial,
            String ponPortLabel,
            Integer ontIndex,
            Integer vlanId,
            String lineProfile,
            String serviceProfile,
            boolean dryRun) {
        UUID orgId = requireOrgId();
        OLT olt = resolveAndAuthorizeOlt(orgId, oltId, "olt.provision");

        if (!StringUtils.hasText(ontSerial)) {
            throw new IllegalArgumentException("ONT Serial Number (e.g. ZTEGC0001234 / HWTC11223344) is required.");
        }
        String cleanSerial = ontSerial.trim().toUpperCase(Locale.ROOT);
        if (!cleanSerial.matches("^[A-Z0-9]{8,20}$")) {
            throw new IllegalArgumentException("ONT Serial must be 8-20 alphanumeric characters.");
        }
        int effectiveVlan = vlanId != null ? vlanId : 100;
        if (effectiveVlan < 1 || effectiveVlan > 4094) {
            throw new IllegalArgumentException("VLAN ID must be between 1 and 4094.");
        }

        OltPonPort ponPort = null;
        String effectivePortLabel = StringUtils.hasText(ponPortLabel) ? ponPortLabel.trim() : "0/1/1";
        if (ponPortId != null) {
            ponPort = ponPortRepository.findByIdAndOltId(ponPortId, olt.getId()).orElse(null);
            if (ponPort != null && StringUtils.hasText(ponPort.getPortIndex())) {
                effectivePortLabel = ponPort.getPortIndex();
            }
        }

        SubscriberSubscription sub = null;
        Customer cust = null;
        String subscriberLabel = cleanSerial;
        if (subscriptionId != null) {
            sub = subscriptionRepository.findByIdAndOrganizationId(subscriptionId, orgId).orElse(null);
            if (sub != null) {
                cust = sub.getCustomer();
                subscriberLabel = cust != null && StringUtils.hasText(cust.getCode()) ? cust.getCode() : sub.getContractNumber();
                // Sync ONT SN & VLAN onto subscription record
                sub.setOntSerialNumber(cleanSerial);
                sub.setVlanId(effectiveVlan);
                subscriptionRepository.save(sub);
            }
        }

        int effectiveOntIdx = ontIndex != null && ontIndex > 0 ? ontIndex : 1;
        String effectiveLine = StringUtils.hasText(lineProfile) ? lineProfile.trim() : "LINE-DEFAULT";
        String effectiveSrv = StringUtils.hasText(serviceProfile) ? serviceProfile.trim() : effectiveLine;

        String sshPass = StringUtils.hasText(olt.getSshPasswordEnc())
                ? secretEncryptionUtil.decryptWithAad(olt.getSshPasswordEnc(), orgId.toString())
                : "";

        String vendor = StringUtils.hasText(olt.getVendor()) ? olt.getVendor().trim().toUpperCase(Locale.ROOT) : "HUAWEI";
        String fallbackCli = buildVendorCliFallback(vendor, effectivePortLabel, effectiveOntIdx, cleanSerial, effectiveLine, effectiveSrv, effectiveVlan, subscriberLabel);

        String status = dryRun ? "DRY_RUN_GENERATED" : "UNREACHABLE";
        String cliScript = fallbackCli;
        String gwResponse;

        try {
            HttpHeaders headers = buildHeaders(olt.getOrganization().getSlug());
            Map<String, Object> body = new LinkedHashMap<>();
            body.put("oltId", olt.getId().toString());
            body.put("ponPort", effectivePortLabel);
            body.put("ontIndex", String.valueOf(effectiveOntIdx));
            body.put("serial", cleanSerial);
            body.put("profile", effectiveLine);
            body.put("serviceProfile", effectiveSrv);
            body.put("vlanId", effectiveVlan);
            body.put("subscriber", subscriberLabel);
            body.put("dryRun", dryRun);
            if (StringUtils.hasText(olt.getSshUsername())) body.put("sshUsername", olt.getSshUsername());
            if (StringUtils.hasText(sshPass)) body.put("sshPassword", sshPass);

            String url = oltGatewayUrl + "/api/v1/olt/" + olt.getId() + "/provision";
            @SuppressWarnings("rawtypes")
            ResponseEntity<Map> resp = restTemplate.exchange(url, HttpMethod.POST, new HttpEntity<>(body, headers), Map.class);
            if (resp.getStatusCode().is2xxSuccessful() && resp.getBody() != null) {
                if (resp.getBody().get("cliScript") != null) {
                    cliScript = String.valueOf(resp.getBody().get("cliScript"));
                }
                status = dryRun ? "DRY_RUN_GENERATED" : "SUCCESS";
                gwResponse = String.valueOf(resp.getBody().getOrDefault("message", "Executed via gateway-olt"));
            } else {
                gwResponse = "Unexpected gateway-olt HTTP status: " + resp.getStatusCode();
            }
        } catch (HttpStatusCodeException ex) {
            status = "UNREACHABLE";
            gwResponse = extractGatewayErrorMessage(ex, "OLT provisioning failed for " + olt.getName());
        } catch (Exception ex) {
            status = dryRun ? "DRY_RUN_GENERATED" : "UNREACHABLE";
            gwResponse = dryRun
                    ? "Vendor CLI script generated locally (ready to paste or push via WireGuard SSH)."
                    : "OLT " + olt.getName() + " (" + olt.getIpAddress() + ") did not respond in time.";
        }

        OntProvisioningJob saved = jobRepository.save(OntProvisioningJob.builder()
                .organization(olt.getOrganization())
                .project(olt.getProject())
                .olt(olt)
                .ponPort(ponPort)
                .subscription(sub)
                .customer(cust)
                .ontSerial(cleanSerial)
                .ponPortLabel(effectivePortLabel)
                .ontIndex(effectiveOntIdx)
                .vlanId(effectiveVlan)
                .lineProfile(effectiveLine)
                .serviceProfile(effectiveSrv)
                .actionType("PROVISION")
                .status(status)
                .cliScript(cliScript)
                .gatewayResponse(gwResponse)
                .executedBy(resolveActorName())
                .build());
        return toDto(saved);
    }

    @AuditRequired(action = "ONT_REBOOT_REQUESTED", resourceType = "ONT_PROVISIONING_JOB", logGroup = "NETWORK", scope = "PROJECT", category = "INFRASTRUCTURE")
    public OntProvisioningJobDto rebootOnt(UUID oltId, String ontSerial, UUID subscriptionId) {
        UUID orgId = requireOrgId();
        OLT olt = resolveAndAuthorizeOlt(orgId, oltId, "olt.reboot");
        String cleanSerial = ontSerial != null ? ontSerial.trim().toUpperCase(Locale.ROOT) : "";
        if (!StringUtils.hasText(cleanSerial)) {
            throw new IllegalArgumentException("ONT Serial Number is required.");
        }

        SubscriberSubscription sub = subscriptionId != null
                ? subscriptionRepository.findByIdAndOrganizationId(subscriptionId, orgId).orElse(null)
                : null;

        String status = "UNREACHABLE";
        String gwResponse;
        try {
            HttpHeaders headers = buildHeaders(olt.getOrganization().getSlug());
            String url = oltGatewayUrl + "/api/v1/ont/" + cleanSerial + "/reboot?oltId=" + olt.getId();
            @SuppressWarnings("rawtypes")
            ResponseEntity<Map> resp = restTemplate.exchange(url, HttpMethod.POST, new HttpEntity<>(Map.of(), headers), Map.class);
            if (resp.getStatusCode().is2xxSuccessful()) {
                status = "SUCCESS";
                gwResponse = "Reboot command executed on OLT " + olt.getName();
            } else {
                gwResponse = "OLT reboot returned HTTP " + resp.getStatusCode();
            }
        } catch (HttpStatusCodeException ex) {
            gwResponse = extractGatewayErrorMessage(ex, "OLT SSH reboot failed for " + olt.getName() + " (" + olt.getIpAddress() + ")");
        } catch (Exception ex) {
            gwResponse = "OLT SSH unreachable for reboot (" + olt.getIpAddress() + "): connection timed out.";
        }

        OntProvisioningJob saved = jobRepository.save(OntProvisioningJob.builder()
                .organization(olt.getOrganization())
                .project(olt.getProject())
                .olt(olt)
                .subscription(sub)
                .customer(sub != null ? sub.getCustomer() : null)
                .ontSerial(cleanSerial)
                .actionType("REBOOT")
                .status(status)
                .gatewayResponse(gwResponse)
                .executedBy(resolveActorName())
                .build());
        return toDto(saved);
    }

    public OntProvisioningJobDto checkOntOpticalSignal(UUID oltId, String ontSerial, UUID subscriptionId) {
        UUID orgId = requireOrgId();
        OLT olt = resolveAndAuthorizeOlt(orgId, oltId, "network.view");
        String cleanSerial = ontSerial != null ? ontSerial.trim().toUpperCase(Locale.ROOT) : "";
        if (!StringUtils.hasText(cleanSerial)) {
            throw new IllegalArgumentException("ONT Serial Number is required.");
        }
        SubscriberSubscription sub = subscriptionId != null
                ? subscriptionRepository.findByIdAndOrganizationId(subscriptionId, orgId).orElse(null)
                : null;

        String status = "UNREACHABLE";
        BigDecimal rx = null;
        BigDecimal tx = null;
        Integer dist = null;
        String gwResponse;

        try {
            HttpHeaders headers = buildHeaders(olt.getOrganization().getSlug());
            String url = oltGatewayUrl + "/api/v1/ont/" + cleanSerial + "/signal?oltId=" + olt.getId();
            @SuppressWarnings("rawtypes")
            ResponseEntity<Map> resp = restTemplate.exchange(url, HttpMethod.GET, new HttpEntity<>(headers), Map.class);
            if (resp.getStatusCode().is2xxSuccessful() && resp.getBody() != null && resp.getBody().get("data") instanceof Map<?, ?> data) {
                status = "SUCCESS";
                if (data.get("signalRx") instanceof Number n) rx = BigDecimal.valueOf(n.doubleValue());
                if (data.get("signalTx") instanceof Number n) tx = BigDecimal.valueOf(n.doubleValue());
                if (data.get("distanceMeter") instanceof Number n) dist = n.intValue();
                gwResponse = "Live SNMP optical telemetry sampled from " + olt.getIpAddress();
            } else {
                gwResponse = "Unexpected SNMP signal response from gateway-olt";
            }
        } catch (HttpStatusCodeException ex) {
            gwResponse = extractGatewayErrorMessage(ex, "OLT SNMP optical telemetry failed for " + olt.getName() + " (" + olt.getIpAddress() + ")");
        } catch (Exception ex) {
            gwResponse = "OLT SNMP unreachable (" + olt.getIpAddress() + "): no response within timeout.";
        }

        OntProvisioningJob saved = jobRepository.save(OntProvisioningJob.builder()
                .organization(olt.getOrganization())
                .project(olt.getProject())
                .olt(olt)
                .subscription(sub)
                .customer(sub != null ? sub.getCustomer() : null)
                .ontSerial(cleanSerial)
                .actionType("SIGNAL_CHECK")
                .status(status)
                .rxPowerDbm(rx)
                .txPowerDbm(tx)
                .distanceMeters(dist)
                .gatewayResponse(gwResponse)
                .executedBy(resolveActorName())
                .build());
        return toDto(saved);
    }

    private OLT resolveAndAuthorizeOlt(UUID orgId, UUID oltId, String permission) {
        if (oltId == null) throw new IllegalArgumentException("OLT ID is required.");
        OLT olt = oltRepository.findById(oltId)
                .orElseThrow(() -> new EntityNotFoundException("OLT not found: " + oltId));
        UUID oltOrgId = olt.getOrganization() != null ? olt.getOrganization().getId()
                : (olt.getProject() != null && olt.getProject().getOrganization() != null ? olt.getProject().getOrganization().getId() : null);
        if (!orgId.equals(oltOrgId)) {
            throw new AccessDeniedException("Cross-tenant OLT access denied.");
        }
        if (spatialSecurityEvaluator != null && olt.getProject() != null
                && !spatialSecurityEvaluator.hasProjectPermission(olt.getProject().getId(), permission)) {
            throw new AccessDeniedException("Missing project permission '" + permission + "' on OLT project.");
        }
        return olt;
    }

    private String buildVendorCliFallback(
            String vendor, String ponPort, int ontIdx, String serial,
            String lineProf, String srvProf, int vlan, String subscriber) {
        if ("ZTE".equalsIgnoreCase(vendor)) {
            return String.format("""
                    configure terminal
                    interface gpon-olt_%s
                      onu %d type ALL sn %s
                    exit
                    interface gpon-onu_%s:%d
                      name %s
                      tcont 1 name TCONT1 profile %s
                      gemport 1 name GEM1 tcont 1
                      service-port 1 vport 1 user-vlan %d vlan %d
                    exit
                    write""", ponPort, ontIdx, serial, ponPort, ontIdx, subscriber, lineProf, vlan, vlan);
        }
        if ("FIBERHOME".equalsIgnoreCase(vendor)) {
            return String.format("""
                    enable
                    cd gpononu
                    set whitelist phy_addr address %s password null action add slot %s pon %s onu %d type AN5506-02
                    cd lan
                    set epon_onu_vlan slot %s pon %s onu %d port 1 mode tag vlan %d
                    save""", serial, ponPort, ponPort, ontIdx, ponPort, ponPort, ontIdx, vlan);
        }
        String[] parts = ponPort.split("/");
        String frameSlot = parts.length == 3 ? parts[0] + "/" + parts[1] : "0/1";
        String portNum = parts.length == 3 ? parts[2] : "0";
        return String.format("""
                enable
                config
                interface gpon %s
                  ont add %s %d sn-auth %s omci ont-lineprofile-name %s ont-srvprofile-name %s desc "%s"
                  ont port native-vlan %s %d eth 1 vlan %d priority 0
                quit
                service-port vlan %d gpon %s/%s ont %d gemport 1 multi-service user-vlan %d tag-transform translate
                save""", frameSlot, portNum, ontIdx, serial, lineProf, srvProf, subscriber, portNum, ontIdx, vlan, vlan, frameSlot, portNum, ontIdx, vlan);
    }

    private HttpHeaders buildHeaders(String tenantSlug) {
        HttpHeaders headers = new HttpHeaders();
        headers.setContentType(MediaType.APPLICATION_JSON);
        if (StringUtils.hasText(gatewayToken)) headers.set("X-Gateway-Token", gatewayToken);
        if (StringUtils.hasText(tenantSlug)) headers.set("X-Tenant-ID", tenantSlug);
        headers.set("X-Actor-ID", resolveActorName());
        return headers;
    }

    private OntProvisioningJobDto toDto(OntProvisioningJob j) {
        String oltName = com.company.ftthgis.domain.common.JpaProxyUtils.safeGet(
                () -> j.getOlt() != null ? j.getOlt().getName() : null);
        String oltVendor = oltName != null
                ? com.company.ftthgis.domain.common.JpaProxyUtils.safeGet(() -> j.getOlt().getVendor()) : null;
        String oltIp = oltName != null
                ? com.company.ftthgis.domain.common.JpaProxyUtils.safeGet(() -> j.getOlt().getIpAddress()) : null;
        String contractNumber = com.company.ftthgis.domain.common.JpaProxyUtils.safeGet(
                () -> j.getSubscription() != null ? j.getSubscription().getContractNumber() : null);
        String customerCode = com.company.ftthgis.domain.common.JpaProxyUtils.safeGet(
                () -> j.getCustomer() != null ? j.getCustomer().getCode() : null);
        String customerName = customerCode != null
                ? com.company.ftthgis.domain.common.JpaProxyUtils.safeGet(() -> j.getCustomer().getName()) : null;

        return OntProvisioningJobDto.builder()
                .id(j.getId())
                .projectId(j.getProject() != null ? j.getProject().getId() : null)
                .oltId(oltName != null ? j.getOlt().getId() : null)
                .oltName(oltName)
                .oltVendor(oltVendor)
                .oltIpAddress(oltIp)
                .ponPortId(j.getPonPort() != null ? j.getPonPort().getId() : null)
                .subscriptionId(contractNumber != null ? j.getSubscription().getId() : null)
                .contractNumber(contractNumber)
                .customerId(customerCode != null ? j.getCustomer().getId() : null)
                .customerCode(customerCode)
                .customerName(customerName)
                .ontSerial(j.getOntSerial())
                .ponPortLabel(j.getPonPortLabel())
                .ontIndex(j.getOntIndex())
                .vlanId(j.getVlanId())
                .lineProfile(j.getLineProfile())
                .serviceProfile(j.getServiceProfile())
                .actionType(j.getActionType())
                .status(j.getStatus())
                .rxPowerDbm(j.getRxPowerDbm())
                .txPowerDbm(j.getTxPowerDbm())
                .distanceMeters(j.getDistanceMeters())
                .cliScript(j.getCliScript())
                .gatewayResponse(j.getGatewayResponse())
                .executedBy(j.getExecutedBy())
                .createdAt(j.getCreatedAt())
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

    private String extractGatewayErrorMessage(HttpStatusCodeException ex, String fallback) {
        String body = ex.getResponseBodyAsString();
        if (StringUtils.hasText(body)) {
            try {
                JsonNode root = ERROR_JSON_MAPPER.readTree(body);
                String nested = root.path("error").path("message").asText("");
                if (StringUtils.hasText(nested)) return nested;
                String top = root.path("message").asText("");
                if (StringUtils.hasText(top)) return top;
            } catch (Exception ignored) {
                // fallback below
            }
        }
        return fallback + " (HTTP " + ex.getStatusCode().value() + ")";
    }

    private UUID requireOrgId() {
        UUID orgId = OrganizationContext.getOrganizationId();
        if (orgId == null) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Organization context is required.");
        }
        return orgId;
    }
}
