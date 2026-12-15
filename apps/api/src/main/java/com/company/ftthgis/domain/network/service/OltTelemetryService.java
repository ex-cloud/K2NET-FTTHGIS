package com.company.ftthgis.domain.network.service;

import com.company.ftthgis.domain.network.dto.OltPonPortMetricDto;
import com.company.ftthgis.domain.network.dto.OltTelemetryStatusDto;
import com.company.ftthgis.domain.network.entity.OLT;
import com.company.ftthgis.domain.network.entity.OltPonPort;
import com.company.ftthgis.domain.network.repository.OLTRepository;
import com.company.ftthgis.domain.network.repository.OltPonPortRepository;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.persistence.EntityNotFoundException;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.data.redis.core.RedisTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Instant;
import java.util.*;

@Service
@RequiredArgsConstructor
@Slf4j
public class OltTelemetryService {

    private final OLTRepository oltRepository;
    private final RedisTemplate<String, Object> redisTemplate;
    private final ObjectMapper objectMapper;

    @org.springframework.beans.factory.annotation.Autowired(required = false)
    private com.company.ftthgis.config.security.SpatialSecurityEvaluator spatialSecurityEvaluator;

    @org.springframework.beans.factory.annotation.Autowired(required = false)
    private OltPonPortRepository oltPonPortRepository;

    private static final String REDIS_STATUS_PREFIX = "device:status:";

    @Transactional(readOnly = true)
    public OltTelemetryStatusDto getOltTelemetryStatus(String identifier) {
        OLT olt = findOltByIdentifier(identifier);
        assertCanViewOlt(olt);
        return buildTelemetryDto(olt);
    }

    @Transactional(readOnly = true)
    public Map<String, Object> getOltTelemetrySummary() {
        boolean isPlatformAdmin = spatialSecurityEvaluator != null && spatialSecurityEvaluator.isCurrentUserPlatformAdmin();
        UUID callerOrgId = com.company.ftthgis.config.tenant.OrganizationContext.getOrganizationId();
        String callerProjectId = com.company.ftthgis.config.tenant.TenantContext.getTenantId();

        if (!isPlatformAdmin && callerOrgId == null && (callerProjectId == null || callerProjectId.isBlank())) {
            throw new org.springframework.security.access.AccessDeniedException("Tenant context is required for OLT telemetry summary.");
        }

        List<OLT> allOlts = oltRepository.findAll().stream()
                .filter(olt -> {
                    if (isPlatformAdmin) return true;
                    if (callerProjectId != null && !callerProjectId.isBlank()) {
                        return olt.getProject() != null && callerProjectId.equals(olt.getProject().getId().toString());
                    }
                    UUID oltOrgId = olt.getOrganizationIdValue() != null
                            ? olt.getOrganizationIdValue()
                            : (olt.getProject() != null && olt.getProject().getOrganization() != null ? olt.getProject().getOrganization().getId() : null);
                    return callerOrgId.equals(oltOrgId);
                })
                .toList();
        int total = allOlts.size();
        int online = 0;
        int activeOnts = 0;
        double totalLatency = 0;

        for (OLT olt : allOlts) {
            OltTelemetryStatusDto status = buildTelemetryDto(olt);
            if ("ONLINE".equalsIgnoreCase(status.getStatus())) {
                online++;
                activeOnts += (status.getActiveOnts() != null ? status.getActiveOnts() : 0);
                totalLatency += (status.getResponseTimeMs() != null ? status.getResponseTimeMs() : 0);
            }
        }

        Map<String, Object> summary = new LinkedHashMap<>();
        summary.put("totalDevices", total);
        summary.put("onlineCount", online);
        summary.put("offlineCount", total - online);
        summary.put("snmpSuccessRate", total > 0 ? ((double) online / total) * 100.0 : 100.0);
        summary.put("avgLatencyMs", online > 0 ? (totalLatency / online) : 0.0);
        summary.put("totalActiveOnts", activeOnts);
        summary.put("polledAt", Instant.now().toString());

        return summary;
    }

    private void assertCanViewOlt(OLT olt) {
        if (spatialSecurityEvaluator != null && spatialSecurityEvaluator.isCurrentUserPlatformAdmin()) {
            return;
        }
        if (spatialSecurityEvaluator != null && olt.getId() != null && !spatialSecurityEvaluator.canAccessNode(olt.getId(), "network.view")) {
            throw new org.springframework.security.access.AccessDeniedException("You do not have access to OLT: " + olt.getCode());
        }
        UUID callerOrgId = com.company.ftthgis.config.tenant.OrganizationContext.getOrganizationId();
        UUID oltOrgId = olt.getOrganizationIdValue() != null
                ? olt.getOrganizationIdValue()
                : (olt.getProject() != null && olt.getProject().getOrganization() != null ? olt.getProject().getOrganization().getId() : null);
        if (callerOrgId != null && oltOrgId != null && !callerOrgId.equals(oltOrgId)) {
            throw new org.springframework.security.access.AccessDeniedException("Cross-tenant OLT telemetry access denied.");
        }
    }

    private OLT findOltByIdentifier(String identifier) {
        if (identifier == null || identifier.trim().isEmpty()) {
            throw new IllegalArgumentException("Identifier OLT tidak boleh kosong");
        }

        try {
            UUID id = UUID.fromString(identifier.trim());
            return oltRepository.findById(id)
                    .orElseGet(() -> oltRepository.findByCode(identifier.trim())
                            .orElseThrow(() -> new EntityNotFoundException("OLT tidak ditemukan dengan id: " + identifier)));
        } catch (IllegalArgumentException e) {
            return oltRepository.findByCode(identifier.trim())
                    .orElseThrow(() -> new EntityNotFoundException("OLT tidak ditemukan dengan kode: " + identifier));
        }
    }

    private OltTelemetryStatusDto buildTelemetryDto(OLT olt) {
        String redisKey = REDIS_STATUS_PREFIX + olt.getCode();
        Object rawCached = null;

        try {
            rawCached = redisTemplate.opsForValue().get(redisKey);
        } catch (Exception e) {
            log.warn("⚠️ Gagal membaca Redis untuk key {}: {}", redisKey, e.getMessage());
        }

        // Load REAL configured PON ports from PostgreSQL (BE-05: zero hardcoded 16 ports / 184 fake ONTs)
        List<OltPonPort> realPorts = oltPonPortRepository != null && olt.getId() != null
                ? oltPonPortRepository.findByOltIdOrderByPortIndexAsc(olt.getId())
                : Collections.emptyList();
        int totalPorts = realPorts.size();
        int activePorts = (int) realPorts.stream().filter(p -> "ACTIVE".equalsIgnoreCase(p.getStatus())).count();
        int totalOntsFromDb = realPorts.stream().mapToInt(p -> p.getActiveOntCount() != null ? p.getActiveOntCount() : 0).sum();
        List<OltPonPortMetricDto> realPortMetrics = buildRealPortMetrics(realPorts);

        if (rawCached != null) {
            try {
                JsonNode root;
                if (rawCached instanceof String) {
                    root = objectMapper.readTree((String) rawCached);
                } else {
                    root = objectMapper.valueToTree(rawCached);
                }

                String snmpStatus = root.path("status").asText("DOWN");
                boolean isUp = "UP".equalsIgnoreCase(snmpStatus) || "ACTIVE".equalsIgnoreCase(snmpStatus);

                JsonNode metricsNode = root.path("metrics");
                String sysDescr = metricsNode.path(".1.3.6.1.2.1.1.1.0").asText(null);
                long timeTicks = metricsNode.path(".1.3.6.1.2.1.1.3.0").asLong(0L);
                long uptimeSeconds = timeTicks > 0 ? timeTicks / 100 : 0L;
                double cpuVal = root.path("cpuUsagePercent").asDouble(0.0);
                double tempVal = root.path("temperatureCelsius").asDouble(0.0);
                double latencyVal = root.path("latencyMs").asDouble(0.0);

                Instant lastPolledAt = Instant.now();
                String timestampStr = root.path("timestamp").asText(null);
                if (timestampStr != null) {
                    try {
                        lastPolledAt = Instant.parse(timestampStr);
                    } catch (Exception ignored) {
                    }
                }

                return OltTelemetryStatusDto.builder()
                        .oltId(olt.getId())
                        .code(olt.getCode())
                        .name(olt.getName())
                        .ipAddress(olt.getIpAddress())
                        .status(isUp ? "ONLINE" : "OFFLINE")
                        .snmpStatus(snmpStatus)
                        .uptimeSeconds(uptimeSeconds)
                        .formattedUptime(formatUptime(uptimeSeconds))
                        .cpuUsagePercent(isUp ? cpuVal : 0.0)
                        .temperatureCelsius(isUp ? tempVal : 0.0)
                        .responseTimeMs(isUp ? latencyVal : 0.0)
                        .ponPortsTotal(totalPorts)
                        .ponPortsActive(isUp ? activePorts : 0)
                        .totalOnts(totalOntsFromDb)
                        .activeOnts(isUp ? totalOntsFromDb : 0)
                        .txOpticalPowerDbm(realPorts.stream().filter(p -> p.getTxPowerDbm() != null).mapToDouble(OltPonPort::getTxPowerDbm).average().orElse(0.0))
                        .rxOpticalPowerAvgDbm(0.0)
                        .portMetrics(realPortMetrics)
                        .lastPolledAt(lastPolledAt)
                        .isLiveFromPoller(true)
                        .sysDescr(sysDescr)
                        .build();

            } catch (Exception e) {
                log.warn("⚠️ Gagal mem-parse payload telemetri Redis untuk {}: {}", olt.getCode(), e.getMessage());
            }
        }

        // Honest fallback when poller has not sampled this OLT yet
        return OltTelemetryStatusDto.builder()
                .oltId(olt.getId())
                .code(olt.getCode())
                .name(olt.getName())
                .ipAddress(olt.getIpAddress())
                .status("OFFLINE")
                .snmpStatus("UNPOLLED")
                .uptimeSeconds(0L)
                .formattedUptime("0m")
                .cpuUsagePercent(0.0)
                .temperatureCelsius(0.0)
                .responseTimeMs(0.0)
                .ponPortsTotal(totalPorts)
                .ponPortsActive(0)
                .totalOnts(totalOntsFromDb)
                .activeOnts(0)
                .txOpticalPowerDbm(0.0)
                .rxOpticalPowerAvgDbm(0.0)
                .portMetrics(realPortMetrics)
                .lastPolledAt(Instant.now())
                .isLiveFromPoller(false)
                .sysDescr(null)
                .build();
    }

    private List<OltPonPortMetricDto> buildRealPortMetrics(List<OltPonPort> ports) {
        if (ports == null || ports.isEmpty()) {
            return Collections.emptyList();
        }
        List<OltPonPortMetricDto> list = new ArrayList<>(ports.size());
        int idx = 1;
        for (OltPonPort p : ports) {
            boolean active = "ACTIVE".equalsIgnoreCase(p.getStatus());
            int used = p.getActiveOntCount() != null ? p.getActiveOntCount() : 0;
            int max = p.getMaxOntCapacity() != null ? p.getMaxOntCapacity() : 64;
            double txDbm = p.getTxPowerDbm() != null ? p.getTxPowerDbm() : 0.0;
            list.add(OltPonPortMetricDto.builder()
                    .portNumber(p.getPortNumber() != null ? p.getPortNumber() : idx)
                    .portName("PON " + (p.getPortIndex() != null ? p.getPortIndex() : idx))
                    .adminStatus(active ? "UP" : "DOWN")
                    .operStatus(active ? "UP" : "DOWN")
                    .activeOnts(used)
                    .maxOnts(max)
                    .txPowerDbm(txDbm)
                    .rxAvgPowerDbm(0.0)
                    .signalQuality(active ? "CONFIGURED" : "STANDBY")
                    .build());
            idx++;
        }
        return list;
    }

    private String formatUptime(long seconds) {
        if (seconds <= 0) return "0m";
        long days = seconds / 86400;
        long hours = (seconds % 86400) / 3600;
        long minutes = (seconds % 3600) / 60;

        StringBuilder sb = new StringBuilder();
        if (days > 0) sb.append(days).append("d ");
        if (hours > 0 || days > 0) sb.append(hours).append("h ");
        sb.append(minutes).append("m");
        return sb.toString().trim();
    }
}
