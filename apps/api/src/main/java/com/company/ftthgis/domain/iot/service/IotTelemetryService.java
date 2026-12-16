package com.company.ftthgis.domain.iot.service;

import com.company.ftthgis.config.logging.AuditRequired;
import com.company.ftthgis.config.security.SpatialSecurityEvaluator;
import com.company.ftthgis.config.tenant.OrganizationContext;
import com.company.ftthgis.domain.iot.dto.IotTelemetryDeviceDto;
import com.company.ftthgis.domain.iot.dto.IotTelemetryReadingDto;
import com.company.ftthgis.domain.iot.entity.IotTelemetryDevice;
import com.company.ftthgis.domain.iot.entity.IotTelemetryReading;
import com.company.ftthgis.domain.iot.repository.IotTelemetryDeviceRepository;
import com.company.ftthgis.domain.iot.repository.IotTelemetryReadingRepository;
import com.company.ftthgis.domain.network.entity.NetworkPop;
import com.company.ftthgis.domain.network.entity.ODC;
import com.company.ftthgis.domain.network.repository.NetworkPopRepository;
import com.company.ftthgis.domain.network.repository.ODCRepository;
import com.company.ftthgis.domain.tenant.entity.Project;
import com.company.ftthgis.domain.tenant.repository.ProjectRepository;
import com.company.ftthgis.service.TenantPackageSubscriptionService;
import com.company.ftthgis.util.SecretEncryptionUtil;
import jakarta.persistence.EntityNotFoundException;
import jakarta.persistence.criteria.Predicate;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Autowired;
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
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.time.LocalDateTime;
import java.util.*;

@Service
@RequiredArgsConstructor
@Transactional
@Slf4j
public class IotTelemetryService {

    public static final String IOT_FEATURE_KEY = "feature.iot.odc_guard";

    private static final Set<String> VALID_ASSET_TYPES = Set.of("POP", "ODC");
    private static final Set<String> VALID_SENSOR_KINDS = Set.of("POP_POWER_RECTIFIER", "ODC_DOOR_FLOOD", "RACK_ENVIRONMENT");
    private static final SecureRandom SECURE_RANDOM = new SecureRandom();

    private final IotTelemetryDeviceRepository deviceRepository;
    private final IotTelemetryReadingRepository readingRepository;
    private final ProjectRepository projectRepository;
    private final NetworkPopRepository popRepository;
    private final ODCRepository odcRepository;
    private final SecretEncryptionUtil secretEncryptionUtil;
    private final IotGatewayClient iotGatewayClient;
    private final TenantPackageSubscriptionService packageSubscriptionService;

    @Autowired(required = false)
    private SpatialSecurityEvaluator spatialSecurityEvaluator;

    @Transactional(readOnly = true)
    public Map<String, Object> getProjectSummary(UUID projectId) {
        UUID orgId = requireOrgId();
        Project project = resolveAndAuthorizeProject(orgId, projectId, "iot.view");
        List<IotTelemetryDevice> devices = deviceRepository.findByOrganizationIdAndProjectIdOrderByDeviceCodeAsc(orgId, project.getId());

        long online = devices.stream().filter(d -> "ONLINE".equalsIgnoreCase(d.getStatus())).count();
        long alarm = devices.stream().filter(d -> "ALARM".equalsIgnoreCase(d.getStatus())).count();
        long offline = devices.stream().filter(d -> "OFFLINE".equalsIgnoreCase(d.getStatus()) || "UNPOLLED".equalsIgnoreCase(d.getStatus())).count();
        long popSensors = devices.stream().filter(d -> "POP".equalsIgnoreCase(d.getAssetType())).count();
        long odcSensors = devices.stream().filter(d -> "ODC".equalsIgnoreCase(d.getAssetType())).count();

        // POP power health map keyed by POP assetId for PopListPage live badges
        Map<String, Map<String, Object>> popHealth = new LinkedHashMap<>();
        for (IotTelemetryDevice d : devices) {
            if ("POP".equalsIgnoreCase(d.getAssetType())) {
                String key = d.getAssetId().toString();
                Map<String, Object> existing = popHealth.get(key);
                boolean isAlarm = "ALARM".equalsIgnoreCase(d.getStatus());
                if (existing == null || isAlarm) {
                    Map<String, Object> h = new LinkedHashMap<>();
                    h.put("status", d.getStatus());
                    h.put("acPowerPresent", d.getAcPowerPresent());
                    h.put("dcVoltageV", d.getDcVoltageV());
                    h.put("batterySocPct", d.getBatterySocPct());
                    h.put("temperatureC", d.getTemperatureC());
                    h.put("lastAlarmMessage", d.getLastAlarmMessage());
                    h.put("lastSeenAt", d.getLastSeenAt());
                    popHealth.put(key, h);
                }
            }
        }

        Map<String, Object> map = new LinkedHashMap<>();
        map.put("hasIotEntitlement", hasIotEntitlement(orgId));
        map.put("totalDevices", devices.size());
        map.put("onlineDevices", online);
        map.put("alarmDevices", alarm);
        map.put("offlineDevices", offline);
        map.put("popSensors", popSensors);
        map.put("odcSensors", odcSensors);
        map.put("popHealthByAssetId", popHealth);
        return map;
    }

    @Transactional(readOnly = true)
    public Page<IotTelemetryDeviceDto> listDevices(UUID projectId, String assetType, String status, Pageable pageable) {
        UUID orgId = requireOrgId();
        Project project = resolveAndAuthorizeProject(orgId, projectId, "iot.view");
        String type = StringUtils.hasText(assetType) && !"ALL".equalsIgnoreCase(assetType) ? assetType.trim().toUpperCase(Locale.ROOT) : null;
        String st = StringUtils.hasText(status) && !"ALL".equalsIgnoreCase(status) ? status.trim().toUpperCase(Locale.ROOT) : null;

        Specification<IotTelemetryDevice> spec = (root, query, cb) -> {
            List<Predicate> p = new ArrayList<>();
            p.add(cb.equal(root.get("organization").get("id"), orgId));
            p.add(cb.equal(root.get("project").get("id"), project.getId()));
            if (type != null) p.add(cb.equal(cb.upper(root.get("assetType")), type));
            if (st != null) p.add(cb.equal(cb.upper(root.get("status")), st));
            return cb.and(p.toArray(new Predicate[0]));
        };
        Pageable effective = withDefaultSort(pageable, Sort.by(Sort.Direction.ASC, "deviceCode"));
        return deviceRepository.findAll(spec, effective).map(d -> toDeviceDto(d, null));
    }

    @Transactional(readOnly = true)
    public Page<IotTelemetryReadingDto> listReadings(UUID projectId, UUID deviceId, Pageable pageable) {
        UUID orgId = requireOrgId();
        Project project = resolveAndAuthorizeProject(orgId, projectId, "iot.view");
        Specification<IotTelemetryReading> spec = (root, query, cb) -> {
            List<Predicate> p = new ArrayList<>();
            p.add(cb.equal(root.get("organization").get("id"), orgId));
            p.add(cb.equal(root.get("project").get("id"), project.getId()));
            if (deviceId != null) p.add(cb.equal(root.get("device").get("id"), deviceId));
            return cb.and(p.toArray(new Predicate[0]));
        };
        Pageable effective = withDefaultSort(pageable, Sort.by(Sort.Direction.DESC, "recordedAt"));
        return readingRepository.findAll(spec, effective).map(this::toReadingDto);
    }

    @AuditRequired(action = "IOT_SENSOR_REGISTERED", resourceType = "IOT_TELEMETRY_DEVICE", logGroup = "NETWORK", scope = "PROJECT", category = "INFRASTRUCTURE")
    public IotTelemetryDeviceDto registerDevice(IotTelemetryDeviceDto dto) {
        UUID orgId = requireOrgId();
        assertIotEntitlement(orgId);
        if (dto == null || dto.getProjectId() == null || dto.getAssetId() == null || !StringUtils.hasText(dto.getDeviceCode()) || !StringUtils.hasText(dto.getName())) {
            throw new IllegalArgumentException("Project, target POP/ODC asset, device code, and name are required.");
        }
        Project project = resolveAndAuthorizeProject(orgId, dto.getProjectId(), "iot.manage");
        String code = dto.getDeviceCode().trim().toUpperCase(Locale.ROOT);
        if (deviceRepository.existsByOrganizationIdAndDeviceCodeIgnoreCase(orgId, code)) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "IoT device code '" + code + "' already exists in this organization.");
        }
        String assetType = normalizeAssetType(dto.getAssetType());
        String assetCode = verifyAndResolveAssetCode(orgId, project.getId(), assetType, dto.getAssetId());
        String sensorKind = normalizeSensorKind(dto.getSensorKind());

        String rawToken = generateDeviceToken();
        String tokenHash = sha256Hex(rawToken);
        String tokenPrefix = rawToken.substring(0, Math.min(14, rawToken.length()));

        String encCommunity = StringUtils.hasText(dto.getSnmpCommunity())
                ? secretEncryptionUtil.encryptWithAad(dto.getSnmpCommunity().trim(), orgId.toString())
                : null;

        IotTelemetryDevice saved = deviceRepository.save(IotTelemetryDevice.builder()
                .organization(project.getOrganization())
                .project(project)
                .assetType(assetType)
                .assetId(dto.getAssetId())
                .assetCode(assetCode)
                .deviceCode(code)
                .name(dto.getName().trim())
                .sensorKind(sensorKind)
                .ingestTokenHash(tokenHash)
                .ingestTokenPrefix(tokenPrefix)
                .snmpHost(StringUtils.hasText(dto.getSnmpHost()) ? dto.getSnmpHost().trim() : null)
                .snmpPort(dto.getSnmpPort() != null && dto.getSnmpPort() > 0 ? dto.getSnmpPort() : 161)
                .snmpCommunityEnc(encCommunity)
                .status("UNPOLLED")
                .notes(StringUtils.hasText(dto.getNotes()) ? dto.getNotes().trim() : null)
                .build());
        return toDeviceDto(saved, rawToken);
    }

    @AuditRequired(action = "IOT_SENSOR_UPDATED", resourceType = "IOT_TELEMETRY_DEVICE", logGroup = "NETWORK", scope = "PROJECT", category = "INFRASTRUCTURE")
    public IotTelemetryDeviceDto updateDevice(UUID id, IotTelemetryDeviceDto dto) {
        UUID orgId = requireOrgId();
        assertIotEntitlement(orgId);
        IotTelemetryDevice dev = deviceRepository.findByIdAndOrganizationId(id, orgId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "IoT telemetry device not found."));
        resolveAndAuthorizeProject(orgId, dev.getProject().getId(), "iot.manage");

        if (StringUtils.hasText(dto.getDeviceCode())) {
            String nextCode = dto.getDeviceCode().trim().toUpperCase(Locale.ROOT);
            if (deviceRepository.existsByOrganizationIdAndDeviceCodeIgnoreCaseAndIdNot(orgId, nextCode, id)) {
                throw new ResponseStatusException(HttpStatus.CONFLICT, "IoT device code '" + nextCode + "' already exists.");
            }
            dev.setDeviceCode(nextCode);
        }
        if (StringUtils.hasText(dto.getName())) dev.setName(dto.getName().trim());
        if (StringUtils.hasText(dto.getSensorKind())) dev.setSensorKind(normalizeSensorKind(dto.getSensorKind()));
        dev.setSnmpHost(StringUtils.hasText(dto.getSnmpHost()) ? dto.getSnmpHost().trim() : null);
        if (dto.getSnmpPort() != null && dto.getSnmpPort() > 0) dev.setSnmpPort(dto.getSnmpPort());
        if (StringUtils.hasText(dto.getSnmpCommunity())) {
            dev.setSnmpCommunityEnc(secretEncryptionUtil.encryptWithAad(dto.getSnmpCommunity().trim(), orgId.toString()));
        }
        dev.setNotes(StringUtils.hasText(dto.getNotes()) ? dto.getNotes().trim() : null);
        return toDeviceDto(deviceRepository.save(dev), null);
    }

    @AuditRequired(action = "IOT_SENSOR_TOKEN_ROTATED", resourceType = "IOT_TELEMETRY_DEVICE", logGroup = "NETWORK", scope = "PROJECT", category = "SECURITY")
    public IotTelemetryDeviceDto rotateDeviceToken(UUID id) {
        UUID orgId = requireOrgId();
        assertIotEntitlement(orgId);
        IotTelemetryDevice dev = deviceRepository.findByIdAndOrganizationId(id, orgId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "IoT telemetry device not found."));
        resolveAndAuthorizeProject(orgId, dev.getProject().getId(), "iot.manage");

        String rawToken = generateDeviceToken();
        dev.setIngestTokenHash(sha256Hex(rawToken));
        dev.setIngestTokenPrefix(rawToken.substring(0, Math.min(14, rawToken.length())));
        return toDeviceDto(deviceRepository.save(dev), rawToken);
    }

    @AuditRequired(action = "IOT_SENSOR_DELETED", resourceType = "IOT_TELEMETRY_DEVICE", logGroup = "NETWORK", scope = "PROJECT", category = "INFRASTRUCTURE")
    public void deleteDevice(UUID id) {
        UUID orgId = requireOrgId();
        assertIotEntitlement(orgId);
        IotTelemetryDevice dev = deviceRepository.findByIdAndOrganizationId(id, orgId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "IoT telemetry device not found."));
        resolveAndAuthorizeProject(orgId, dev.getProject().getId(), "iot.manage");
        deviceRepository.delete(dev);
    }

    @AuditRequired(action = "IOT_SENSOR_SNMP_POLLED", resourceType = "IOT_TELEMETRY_DEVICE", logGroup = "NETWORK", scope = "PROJECT", category = "INFRASTRUCTURE")
    public IotTelemetryDeviceDto pollDeviceSnmp(UUID id) {
        UUID orgId = requireOrgId();
        assertIotEntitlement(orgId);
        IotTelemetryDevice dev = deviceRepository.findByIdAndOrganizationId(id, orgId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "IoT telemetry device not found."));
        resolveAndAuthorizeProject(orgId, dev.getProject().getId(), "iot.manage");

        if (!StringUtils.hasText(dev.getSnmpHost()) || !StringUtils.hasText(dev.getSnmpCommunityEnc())) {
            throw new ResponseStatusException(HttpStatus.PRECONDITION_FAILED,
                    "SNMP host and community must be configured on device '" + dev.getDeviceCode() + "' before polling.");
        }
        String community = secretEncryptionUtil.decryptWithAad(dev.getSnmpCommunityEnc(), orgId.toString());
        Map<String, Object> result = iotGatewayClient.pollSnmpPower(orgId, dev.getSnmpHost(), dev.getSnmpPort(), community);

        boolean reachable = Boolean.TRUE.equals(result.get("reachable"));
        LocalDateTime now = LocalDateTime.now();
        if (!reachable) {
            String err = String.valueOf(result.getOrDefault("error", "SNMP host unreachable"));
            dev.setStatus("OFFLINE");
            dev.setLastAlarmMessage(err);
            dev.setLastSeenAt(now);
            deviceRepository.save(dev);

            readingRepository.save(IotTelemetryReading.builder()
                    .organization(dev.getOrganization())
                    .project(dev.getProject())
                    .device(dev)
                    .source("SNMP_POLL")
                    .severity("CRITICAL")
                    .alertMessage(err)
                    .recordedAt(now)
                    .build());
            return toDeviceDto(dev, null);
        }

        Boolean acPower = toBoolean(result.get("acPowerPresent"));
        BigDecimal dcV = toDecimal(result.get("dcVoltageV"));
        BigDecimal soc = toDecimal(result.get("batterySocPct"));
        BigDecimal temp = toDecimal(result.get("temperatureC"));
        return applyReadingAndPersist(dev, "SNMP_POLL", acPower, dcV, soc, dev.getGensetRunning(), temp, dev.getHumidityPct(), dev.getDoorOpen(), dev.getWaterFloodDetected());
    }

    /**
     * Public hardware telemetry push authenticated strictly by unique per-device SHA-256 token.
     * Organization and Project scope are derived exclusively from the device row (zero cross-tenant spoofing).
     */
    public IotTelemetryReadingDto ingestWebhookReading(String rawDeviceToken, IotTelemetryReadingDto payload) {
        if (!StringUtils.hasText(rawDeviceToken)) {
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "X-Device-Token header is required.");
        }
        String hash = sha256Hex(rawDeviceToken.trim());
        IotTelemetryDevice dev = deviceRepository.findByIngestTokenHash(hash)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Invalid or rotated IoT device token."));

        UUID orgId = dev.getOrganization().getId();
        if (!hasIotEntitlement(orgId)) {
            throw new ResponseStatusException(HttpStatus.PAYMENT_REQUIRED, "PKG_IOT_ODC_GUARD entitlement is not active for this organization.");
        }
        IotTelemetryReadingDto p = payload != null ? payload : new IotTelemetryReadingDto();
        applyReadingAndPersist(dev, "WEBHOOK", p.getAcPowerPresent(), p.getDcVoltageV(), p.getBatterySocPct(),
                p.getGensetRunning(), p.getTemperatureC(), p.getHumidityPct(), p.getDoorOpen(), p.getWaterFloodDetected());
        return IotTelemetryReadingDto.builder()
                .deviceId(dev.getId())
                .deviceCode(dev.getDeviceCode())
                .assetType(dev.getAssetType())
                .assetCode(dev.getAssetCode())
                .source("WEBHOOK")
                .severity("ALARM".equals(dev.getStatus()) ? "CRITICAL" : "NORMAL")
                .acPowerPresent(dev.getAcPowerPresent())
                .dcVoltageV(dev.getDcVoltageV())
                .batterySocPct(dev.getBatterySocPct())
                .gensetRunning(dev.getGensetRunning())
                .temperatureC(dev.getTemperatureC())
                .humidityPct(dev.getHumidityPct())
                .doorOpen(dev.getDoorOpen())
                .waterFloodDetected(dev.getWaterFloodDetected())
                .alertMessage(dev.getLastAlarmMessage())
                .recordedAt(dev.getLastSeenAt())
                .build();
    }

    /** Authenticated operator test push for verifying live sensor alarm & history flow cleanly. */
    @AuditRequired(action = "IOT_SENSOR_READING_RECORDED", resourceType = "IOT_TELEMETRY_DEVICE", logGroup = "NETWORK", scope = "PROJECT", category = "INFRASTRUCTURE")
    public IotTelemetryDeviceDto recordManualReading(UUID deviceId, IotTelemetryReadingDto payload) {
        UUID orgId = requireOrgId();
        assertIotEntitlement(orgId);
        IotTelemetryDevice dev = deviceRepository.findByIdAndOrganizationId(deviceId, orgId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "IoT telemetry device not found."));
        resolveAndAuthorizeProject(orgId, dev.getProject().getId(), "iot.manage");
        IotTelemetryReadingDto p = payload != null ? payload : new IotTelemetryReadingDto();
        return applyReadingAndPersist(dev, "WEBHOOK", p.getAcPowerPresent(), p.getDcVoltageV(), p.getBatterySocPct(),
                p.getGensetRunning(), p.getTemperatureC(), p.getHumidityPct(), p.getDoorOpen(), p.getWaterFloodDetected());
    }

    private IotTelemetryDeviceDto applyReadingAndPersist(
            IotTelemetryDevice dev,
            String source,
            Boolean acPowerPresent,
            BigDecimal dcVoltageV,
            BigDecimal batterySocPct,
            Boolean gensetRunning,
            BigDecimal temperatureC,
            BigDecimal humidityPct,
            Boolean doorOpen,
            Boolean waterFloodDetected) {
        List<String> critical = new ArrayList<>();
        List<String> warnings = new ArrayList<>();

        if (Boolean.FALSE.equals(acPowerPresent)) critical.add("PLN AC power failure detected");
        if (Boolean.TRUE.equals(waterFloodDetected)) critical.add("Water flood sensor triggered");
        if (Boolean.TRUE.equals(doorOpen)) critical.add("Enclosure door open alarm");
        if (dcVoltageV != null) {
            if (dcVoltageV.compareTo(new BigDecimal("45.00")) < 0) {
                critical.add("DC rectifier voltage critical (" + dcVoltageV.setScale(2, RoundingMode.HALF_UP) + "V < 45.00V)");
            } else if (dcVoltageV.compareTo(new BigDecimal("48.00")) < 0) {
                warnings.add("DC rectifier voltage discharging (" + dcVoltageV.setScale(2, RoundingMode.HALF_UP) + "V)");
            }
        }
        if (batterySocPct != null) {
            if (batterySocPct.compareTo(new BigDecimal("20.00")) < 0) {
                critical.add("Battery SoC critical (" + batterySocPct + "%)");
            } else if (batterySocPct.compareTo(new BigDecimal("40.00")) < 0) {
                warnings.add("Battery SoC low (" + batterySocPct + "%)");
            }
        }
        if (temperatureC != null) {
            if (temperatureC.compareTo(new BigDecimal("45.00")) > 0) {
                critical.add("Rack temperature critical (" + temperatureC + "°C)");
            } else if (temperatureC.compareTo(new BigDecimal("38.00")) > 0) {
                warnings.add("Rack temperature elevated (" + temperatureC + "°C)");
            }
        }
        if (Boolean.TRUE.equals(gensetRunning)) warnings.add("Backup genset active");

        String severity = !critical.isEmpty() ? "CRITICAL" : (!warnings.isEmpty() ? "WARNING" : "NORMAL");
        String status = "NORMAL".equals(severity) ? "ONLINE" : "ALARM";
        List<String> allAlerts = new ArrayList<>(critical);
        allAlerts.addAll(warnings);
        String alertMsg = allAlerts.isEmpty() ? null : String.join("; ", allAlerts);
        LocalDateTime now = LocalDateTime.now();

        if (acPowerPresent != null) dev.setAcPowerPresent(acPowerPresent);
        if (dcVoltageV != null) dev.setDcVoltageV(dcVoltageV);
        if (batterySocPct != null) dev.setBatterySocPct(batterySocPct);
        if (gensetRunning != null) dev.setGensetRunning(gensetRunning);
        if (temperatureC != null) dev.setTemperatureC(temperatureC);
        if (humidityPct != null) dev.setHumidityPct(humidityPct);
        if (doorOpen != null) dev.setDoorOpen(doorOpen);
        if (waterFloodDetected != null) dev.setWaterFloodDetected(waterFloodDetected);
        dev.setStatus(status);
        dev.setLastAlarmMessage(alertMsg);
        dev.setLastSeenAt(now);
        IotTelemetryDevice saved = deviceRepository.save(dev);

        readingRepository.save(IotTelemetryReading.builder()
                .organization(dev.getOrganization())
                .project(dev.getProject())
                .device(saved)
                .source(source)
                .severity(severity)
                .acPowerPresent(acPowerPresent)
                .dcVoltageV(dcVoltageV)
                .batterySocPct(batterySocPct)
                .gensetRunning(gensetRunning)
                .temperatureC(temperatureC)
                .humidityPct(humidityPct)
                .doorOpen(doorOpen)
                .waterFloodDetected(waterFloodDetected)
                .alertMessage(alertMsg)
                .recordedAt(now)
                .build());

        return toDeviceDto(saved, null);
    }

    private String verifyAndResolveAssetCode(UUID orgId, UUID projectId, String assetType, UUID assetId) {
        if ("POP".equals(assetType)) {
            NetworkPop pop = popRepository.findById(assetId)
                    .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Target POP site not found."));
            if (!orgId.equals(pop.getOrganizationIdValue()) || pop.getProject() == null || !projectId.equals(pop.getProject().getId())) {
                throw new AccessDeniedException("Cross-tenant or cross-project POP reference denied.");
            }
            return pop.getCode();
        }
        ODC odc = odcRepository.findById(assetId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Target ODC not found."));
        UUID odcOrgId = odc.getOrganizationIdValue() != null
                ? odc.getOrganizationIdValue()
                : (odc.getProject() != null && odc.getProject().getOrganization() != null ? odc.getProject().getOrganization().getId() : null);
        if (!orgId.equals(odcOrgId) || odc.getProject() == null || !projectId.equals(odc.getProject().getId())) {
            throw new AccessDeniedException("Cross-tenant or cross-project ODC reference denied.");
        }
        return odc.getCode();
    }

    private Project resolveAndAuthorizeProject(UUID orgId, UUID projectId, String permission) {
        if (projectId == null) throw new IllegalArgumentException("Project ID is required.");
        Project project = projectRepository.findById(projectId)
                .orElseThrow(() -> new EntityNotFoundException("Project not found: " + projectId));
        UUID projOrgId = project.getOrganization() != null ? project.getOrganization().getId() : null;
        if (!orgId.equals(projOrgId)) {
            throw new AccessDeniedException("Cross-tenant project access denied.");
        }
        if (spatialSecurityEvaluator != null && !spatialSecurityEvaluator.hasProjectPermission(projectId, permission)) {
            throw new AccessDeniedException("Missing project permission '" + permission + "'.");
        }
        return project;
    }

    private boolean hasIotEntitlement(UUID orgId) {
        return packageSubscriptionService == null || packageSubscriptionService.hasActiveFeature(orgId, IOT_FEATURE_KEY);
    }

    private void assertIotEntitlement(UUID orgId) {
        if (!hasIotEntitlement(orgId)) {
            throw new ResponseStatusException(HttpStatus.PAYMENT_REQUIRED,
                    "POP Power & Smart ODC IoT Telemetry requires active PKG_IOT_ODC_GUARD package or Enterprise plan.");
        }
    }

    private String normalizeAssetType(String raw) {
        String val = StringUtils.hasText(raw) ? raw.trim().toUpperCase(Locale.ROOT) : "";
        if (!VALID_ASSET_TYPES.contains(val)) throw new IllegalArgumentException("Asset type must be POP or ODC.");
        return val;
    }

    private String normalizeSensorKind(String raw) {
        String val = StringUtils.hasText(raw) ? raw.trim().toUpperCase(Locale.ROOT) : "POP_POWER_RECTIFIER";
        return VALID_SENSOR_KINDS.contains(val) ? val : "POP_POWER_RECTIFIER";
    }

    private String generateDeviceToken() {
        byte[] bytes = new byte[24];
        SECURE_RANDOM.nextBytes(bytes);
        StringBuilder sb = new StringBuilder("k2iot_");
        for (byte b : bytes) sb.append(String.format("%02x", b));
        return sb.toString();
    }

    public static String sha256Hex(String input) {
        try {
            MessageDigest md = MessageDigest.getInstance("SHA-256");
            byte[] digest = md.digest(input.getBytes(StandardCharsets.UTF_8));
            StringBuilder sb = new StringBuilder(64);
            for (byte b : digest) sb.append(String.format("%02x", b));
            return sb.toString();
        } catch (Exception ex) {
            throw new IllegalStateException("SHA-256 unavailable", ex);
        }
    }

    private Boolean toBoolean(Object val) {
        if (val instanceof Boolean b) return b;
        return null;
    }

    private BigDecimal toDecimal(Object val) {
        if (val instanceof Number n) return BigDecimal.valueOf(n.doubleValue()).setScale(2, RoundingMode.HALF_UP);
        return null;
    }

    private IotTelemetryDeviceDto toDeviceDto(IotTelemetryDevice d, String oneTimeToken) {
        return IotTelemetryDeviceDto.builder()
                .id(d.getId())
                .projectId(d.getProject() != null ? d.getProject().getId() : null)
                .assetType(d.getAssetType())
                .assetId(d.getAssetId())
                .assetCode(d.getAssetCode())
                .deviceCode(d.getDeviceCode())
                .name(d.getName())
                .sensorKind(d.getSensorKind())
                .ingestTokenPrefix(d.getIngestTokenPrefix())
                .oneTimeIngestToken(oneTimeToken)
                .snmpHost(d.getSnmpHost())
                .snmpPort(d.getSnmpPort())
                .hasSnmpCommunity(StringUtils.hasText(d.getSnmpCommunityEnc()))
                .status(d.getStatus())
                .acPowerPresent(d.getAcPowerPresent())
                .dcVoltageV(d.getDcVoltageV())
                .batterySocPct(d.getBatterySocPct())
                .gensetRunning(d.getGensetRunning())
                .temperatureC(d.getTemperatureC())
                .humidityPct(d.getHumidityPct())
                .doorOpen(d.getDoorOpen())
                .waterFloodDetected(d.getWaterFloodDetected())
                .lastAlarmMessage(d.getLastAlarmMessage())
                .lastSeenAt(d.getLastSeenAt())
                .notes(d.getNotes())
                .updatedAt(d.getUpdatedAt())
                .build();
    }

    private IotTelemetryReadingDto toReadingDto(IotTelemetryReading r) {
        return IotTelemetryReadingDto.builder()
                .id(r.getId())
                .deviceId(r.getDevice() != null ? r.getDevice().getId() : null)
                .deviceCode(r.getDevice() != null ? r.getDevice().getDeviceCode() : null)
                .assetType(r.getDevice() != null ? r.getDevice().getAssetType() : null)
                .assetCode(r.getDevice() != null ? r.getDevice().getAssetCode() : null)
                .source(r.getSource())
                .severity(r.getSeverity())
                .acPowerPresent(r.getAcPowerPresent())
                .dcVoltageV(r.getDcVoltageV())
                .batterySocPct(r.getBatterySocPct())
                .gensetRunning(r.getGensetRunning())
                .temperatureC(r.getTemperatureC())
                .humidityPct(r.getHumidityPct())
                .doorOpen(r.getDoorOpen())
                .waterFloodDetected(r.getWaterFloodDetected())
                .alertMessage(r.getAlertMessage())
                .recordedAt(r.getRecordedAt())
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
