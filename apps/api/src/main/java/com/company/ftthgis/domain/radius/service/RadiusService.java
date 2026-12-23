package com.company.ftthgis.domain.radius.service;

import com.company.ftthgis.config.logging.AuditRequired;
import com.company.ftthgis.config.security.SpatialSecurityEvaluator;
import com.company.ftthgis.config.tenant.OrganizationContext;
import com.company.ftthgis.domain.bss.entity.IspServicePlan;
import com.company.ftthgis.domain.bss.entity.SubscriberSubscription;
import com.company.ftthgis.domain.bss.event.InvoiceOverdueIsolateEvent;
import com.company.ftthgis.domain.bss.event.InvoicePaidEvent;
import com.company.ftthgis.domain.bss.repository.SubscriberSubscriptionRepository;
import com.company.ftthgis.domain.network.entity.NetworkPop;
import com.company.ftthgis.domain.network.repository.NetworkPopRepository;
import com.company.ftthgis.domain.radius.dto.RadiusCoaLogDto;
import com.company.ftthgis.domain.radius.dto.RadiusNasDeviceDto;
import com.company.ftthgis.domain.radius.dto.RadiusSessionDto;
import com.company.ftthgis.domain.radius.entity.RadiusCoaLog;
import com.company.ftthgis.domain.radius.entity.RadiusNasDevice;
import com.company.ftthgis.domain.radius.repository.RadiusCoaLogRepository;
import com.company.ftthgis.domain.radius.repository.RadiusNasDeviceRepository;
import com.company.ftthgis.domain.tenant.entity.Organization;
import com.company.ftthgis.domain.tenant.entity.Project;
import com.company.ftthgis.domain.tenant.repository.OrganizationRepository;
import com.company.ftthgis.domain.tenant.repository.ProjectRepository;
import com.company.ftthgis.service.TenantPackageSubscriptionService;
import com.company.ftthgis.util.SecretEncryptionUtil;
import jakarta.persistence.EntityNotFoundException;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.event.EventListener;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.util.StringUtils;
import org.springframework.web.server.ResponseStatusException;

import java.security.SecureRandom;
import java.sql.Timestamp;
import java.time.LocalDateTime;
import java.util.*;

@Service
@RequiredArgsConstructor
@Transactional
@Slf4j
public class RadiusService {

    public static final String RADIUS_FEATURE_KEY = "feature.network.radius_aaa";
    private static final Set<String> ALLOWED_VENDORS = Set.of("MIKROTIK", "HUAWEI", "CISCO", "JUNIPER", "OTHER");
    private static final SecureRandom SECURE_RANDOM = new SecureRandom();

    private final RadiusNasDeviceRepository nasRepository;
    private final RadiusCoaLogRepository coaLogRepository;
    private final SubscriberSubscriptionRepository subscriptionRepository;
    private final OrganizationRepository organizationRepository;
    private final ProjectRepository projectRepository;
    private final NetworkPopRepository popRepository;
    private final SecretEncryptionUtil secretEncryptionUtil;
    private final TenantPackageSubscriptionService packageSubscriptionService;
    private final RadiusGatewayClient radiusGatewayClient;
    private final JdbcTemplate jdbcTemplate;

    @Autowired(required = false)
    private SpatialSecurityEvaluator spatialSecurityEvaluator;

    @Autowired(required = false)
    private com.company.ftthgis.service.ProjectQuotaService projectQuotaService;

    @Value("${app.radius.wireguard-server-endpoint:radius.kdua.net:51820}")
    private String defaultWireguardEndpoint;

    @Value("${app.radius.wireguard-server-ip:10.200.0.1}")
    private String radiusWireguardServerIp;

    @Value("${app.radius.wireguard-server-pubkey:K2NET_SERVER_WG_PUBLIC_KEY_CONFIGURE_IN_ENV}")
    private String defaultWireguardServerPubkey;

    // =========================================================================
    // 1. NAS / BNG DEVICE REGISTRY & 1-CLICK MIKROTIK WIREGUARD SCRIPT
    // =========================================================================

    @Transactional(readOnly = true)
    public List<RadiusNasDeviceDto> listNasDevices(UUID projectId) {
        UUID orgId = requireOrgId();
        return nasRepository.findAllByOrgAndOptionalProject(orgId, projectId)
                .stream().map(this::toNasDto).toList();
    }

    @Transactional(readOnly = true)
    public Map<String, Object> getRadiusSummary(UUID projectId) {
        UUID orgId = requireOrgId();
        Organization org = organizationRepository.findById(orgId).orElse(null);
        List<RadiusNasDevice> nasList = nasRepository.findAllByOrgAndOptionalProject(orgId, projectId);
        long activeNas = nasList.stream().filter(n -> Boolean.TRUE.equals(n.getIsActive())).count();
        int maxNas = (projectQuotaService != null && org != null)
                ? projectQuotaService.getEffectiveMaxRadiusNas(org)
                : ((org != null && org.getSubscriptionPlan() != null && org.getSubscriptionPlan().getMaxRadiusNas() != null)
                        ? org.getSubscriptionPlan().getMaxRadiusNas()
                        : 3);

        long activeSessions = countRadacctSessions(orgId, projectId, true);
        long syncedAccounts = countRadcheckUsers(orgId, projectId);
        boolean featureUnlocked = packageSubscriptionService == null
                || packageSubscriptionService.hasActiveFeature(orgId, RADIUS_FEATURE_KEY);

        Map<String, Object> out = new LinkedHashMap<>();
        out.put("totalNas", nasList.size());
        out.put("activeNas", activeNas);
        out.put("maxNasQuota", maxNas);
        out.put("activeSessions", activeSessions);
        out.put("syncedPppoeAccounts", syncedAccounts);
        out.put("hasRadiusFeature", featureUnlocked);
        out.put("radiusServerIp", radiusWireguardServerIp);
        return out;
    }

    @AuditRequired(
            action = "RADIUS_NAS_CREATED",
            resourceType = "RADIUS_NAS_DEVICE",
            logGroup = "NETWORK",
            scope = "PROJECT",
            category = "INFRASTRUCTURE"
    )
    public RadiusNasDeviceDto createNasDevice(RadiusNasDeviceDto req) {
        UUID orgId = requireOrgId();
        assertRadiusFeatureUnlocked(orgId);
        if (req.getProjectId() == null) {
            throw new IllegalArgumentException("Project / POP coverage ID is required.");
        }
        assertProjectPermission(req.getProjectId(), "radius.manage");

        Organization org = organizationRepository.findById(orgId)
                .orElseThrow(() -> new EntityNotFoundException("Organization not found."));
        Project project = projectRepository.findById(req.getProjectId())
                .orElseThrow(() -> new EntityNotFoundException("Project not found: " + req.getProjectId()));
        if (!orgId.equals(project.getOrganization().getId())) {
            throw new AccessDeniedException("Cross-tenant project access denied.");
        }

        // Enforce effective max_radius_nas quota (Plan + License/Config Override + PKG_BOOSTER_POP_RADIUS) with PESSIMISTIC_WRITE lock
        if (projectQuotaService != null) {
            projectQuotaService.assertCanCreateRadiusNas(org);
        } else {
            int maxNas = (org.getSubscriptionPlan() != null && org.getSubscriptionPlan().getMaxRadiusNas() != null)
                    ? org.getSubscriptionPlan().getMaxRadiusNas() : 3;
            long currentNasCount = nasRepository.countByOrganizationId(orgId);
            if (currentNasCount >= maxNas) {
                throw new com.company.ftthgis.api.exception.QuotaExceededException(
                        "RADIUS_NAS_QUOTA_EXCEEDED",
                        "RADIUS NAS quota exceeded (" + currentNasCount + "/" + maxNas + "). Upgrade plan or activate PKG_BOOSTER_POP_RADIUS to add more BNG/NAS routers.",
                        (int) currentNasCount,
                        maxNas
                );
            }
        }

        String name = req.getName() != null ? req.getName().trim() : "";
        if (!StringUtils.hasText(name)) {
            throw new IllegalArgumentException("NAS router name is required.");
        }
        if (nasRepository.existsByOrganizationIdAndNameIgnoreCase(orgId, name)) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "NAS device '" + name + "' already exists in this organization.");
        }

        String vendor = StringUtils.hasText(req.getVendor()) ? req.getVendor().trim().toUpperCase(Locale.ROOT) : "MIKROTIK";
        if (!ALLOWED_VENDORS.contains(vendor)) {
            throw new IllegalArgumentException("Unsupported NAS vendor: " + vendor);
        }

        String wgIp = StringUtils.hasText(req.getWireguardIp())
                ? req.getWireguardIp().trim()
                : allocateUniqueWireGuardIp();
        if (nasRepository.existsByWireguardIpIgnoreCase(wgIp)) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "WireGuard tunnel IP " + wgIp + " is already allocated.");
        }

        String rawSecret = StringUtils.hasText(req.getSharedSecret())
                ? req.getSharedSecret().trim()
                : secretEncryptionUtil.generateSecureToken(16);

        RadiusGatewayClient.WireGuardKeys wgKeys = radiusGatewayClient.generateWireGuardKeys(org.getSlug());

        NetworkPop pop = null;
        if (req.getPopId() != null) {
            pop = popRepository.findById(req.getPopId())
                    .filter(p -> p.getOrganization() != null && orgId.equals(p.getOrganization().getId()))
                    .orElse(null);
        }

        RadiusNasDevice entity = RadiusNasDevice.builder()
                .organization(org)
                .project(project)
                .pop(pop)
                .name(name)
                .nasIdentifier(StringUtils.hasText(req.getNasIdentifier())
                        ? req.getNasIdentifier().trim()
                        : org.getSlug() + "-" + name.toLowerCase(Locale.ROOT).replaceAll("[^a-z0-9]+", "-"))
                .vendor(vendor)
                .nasIp(StringUtils.hasText(req.getNasIp()) ? req.getNasIp().trim() : null)
                .wireguardIp(wgIp)
                .wireguardPublicKey(wgKeys.publicKey())
                .wireguardPrivateKeyEnc(secretEncryptionUtil.encryptWithAad(wgKeys.privateKey(), orgId.toString()))
                .wireguardServerPubkey(defaultWireguardServerPubkey)
                .wireguardEndpoint(StringUtils.hasText(req.getWireguardEndpoint()) ? req.getWireguardEndpoint().trim() : defaultWireguardEndpoint)
                .sharedSecretEnc(secretEncryptionUtil.encryptWithAad(rawSecret, orgId.toString()))
                .coaPort(req.getCoaPort() != null && req.getCoaPort() > 0 ? req.getCoaPort() : 3799)
                .authPort(req.getAuthPort() != null && req.getAuthPort() > 0 ? req.getAuthPort() : 1812)
                .acctPort(req.getAcctPort() != null && req.getAcctPort() > 0 ? req.getAcctPort() : 1813)
                .isActive(req.getIsActive() != null ? req.getIsActive() : true)
                .description(req.getDescription())
                .build();

        return toNasDto(nasRepository.save(entity));
    }

    @AuditRequired(
            action = "RADIUS_NAS_UPDATED",
            resourceType = "RADIUS_NAS_DEVICE",
            logGroup = "NETWORK",
            scope = "PROJECT",
            category = "INFRASTRUCTURE",
            resourceIdExpression = "#nasId"
    )
    public RadiusNasDeviceDto updateNasDevice(UUID nasId, RadiusNasDeviceDto req) {
        UUID orgId = requireOrgId();
        assertRadiusFeatureUnlocked(orgId);
        RadiusNasDevice nas = nasRepository.findByIdAndOrganizationId(nasId, orgId)
                .orElseThrow(() -> new EntityNotFoundException("RADIUS NAS not found: " + nasId));
        assertProjectPermission(nas.getProject().getId(), "radius.manage");

        if (StringUtils.hasText(req.getName())) nas.setName(req.getName().trim());
        if (StringUtils.hasText(req.getVendor())) {
            String v = req.getVendor().trim().toUpperCase(Locale.ROOT);
            if (!ALLOWED_VENDORS.contains(v)) throw new IllegalArgumentException("Unsupported NAS vendor: " + v);
            nas.setVendor(v);
        }
        if (req.getNasIp() != null) nas.setNasIp(req.getNasIp().trim().isEmpty() ? null : req.getNasIp().trim());
        if (req.getCoaPort() != null && req.getCoaPort() > 0) nas.setCoaPort(req.getCoaPort());
        if (req.getIsActive() != null) nas.setIsActive(req.getIsActive());
        if (req.getDescription() != null) nas.setDescription(req.getDescription());
        if (StringUtils.hasText(req.getSharedSecret())) {
            nas.setSharedSecretEnc(secretEncryptionUtil.encryptWithAad(req.getSharedSecret().trim(), orgId.toString()));
        }
        return toNasDto(nasRepository.save(nas));
    }

    @AuditRequired(
            action = "RADIUS_NAS_DELETED",
            resourceType = "RADIUS_NAS_DEVICE",
            logGroup = "NETWORK",
            scope = "PROJECT",
            category = "INFRASTRUCTURE",
            severity = "WARN",
            resourceIdExpression = "#nasId"
    )
    public void deleteNasDevice(UUID nasId) {
        UUID orgId = requireOrgId();
        assertRadiusFeatureUnlocked(orgId);
        RadiusNasDevice nas = nasRepository.findByIdAndOrganizationId(nasId, orgId)
                .orElseThrow(() -> new EntityNotFoundException("RADIUS NAS not found: " + nasId));
        assertProjectPermission(nas.getProject().getId(), "radius.manage");
        nas.setDeletedAt(LocalDateTime.now());
        nas.setDeletedBy(resolveActorName());
        nasRepository.save(nas);
    }

    @Transactional(readOnly = true)
    public Map<String, Object> buildMikrotikSetupScript(UUID nasId) {
        UUID orgId = requireOrgId();
        RadiusNasDevice nas = nasRepository.findByIdAndOrganizationId(nasId, orgId)
                .orElseThrow(() -> new EntityNotFoundException("RADIUS NAS not found: " + nasId));
        assertProjectPermission(nas.getProject().getId(), "radius.manage");

        String secret = secretEncryptionUtil.decryptWithAad(nas.getSharedSecretEnc(), orgId.toString());
        String wgPriv = StringUtils.hasText(nas.getWireguardPrivateKeyEnc())
                ? secretEncryptionUtil.decryptWithAad(nas.getWireguardPrivateKeyEnc(), orgId.toString())
                : "<GENERATE_ON_MIKROTIK>";
        String endpoint = StringUtils.hasText(nas.getWireguardEndpoint()) ? nas.getWireguardEndpoint() : defaultWireguardEndpoint;
        String[] epParts = endpoint.split(":");
        String epHost = epParts[0];
        String epPort = epParts.length > 1 ? epParts[1] : "51820";
        String slug = nas.getOrganization().getSlug();

        String routerOsScript = String.format("""
                # ======================================================================
                # K2NET FTTH GIS — Multi-Tenant RADIUS + WireGuard Setup (RouterOS v7)
                # Organization : %s | POP/Project : %s | NAS : %s
                # ======================================================================

                # 1. WireGuard Isolated Management Tunnel (Zero IP Collision Across ISPs)
                /interface/wireguard add name=wg-k2net-radius listen-port=13231 private-key="%s" comment="K2NET RADIUS AAA Tunnel"
                /ip/address add address=%s/32 network=%s interface=wg-k2net-radius comment="K2NET RADIUS Tunnel IP"
                /interface/wireguard/peers add interface=wg-k2net-radius public-key="%s" endpoint-address=%s endpoint-port=%s allowed-address=%s/32 persistent-keepalive=25s

                # 2. RADIUS Client (RFC 2865 Auth :%d + RFC 2866 Accounting :%d)
                /radius add service=ppp,hotspot address=%s secret="%s" authentication-port=%d accounting-port=%d timeout=3000ms src-address=%s comment="K2NET Multi-Tenant RADIUS (%s)"
                /radius/incoming set accept=yes port=%d

                # 3. Enable PPPoE AAA + Interim Accounting (5 min live session telemetry)
                /ppp/aaa set use-radius=yes accounting=yes interim-update=5m

                # 4. Auto-Isolir Walled Garden (Redirect ISOLIR_BILLING to Public Payment Portal)
                /ip/firewall/filter add chain=forward src-address-list=ISOLIR_BILLING protocol=udp dst-port=53 action=accept comment="Allow DNS for isolated subscribers"
                /ip/firewall/filter add chain=forward src-address-list=ISOLIR_BILLING dst-address-list=K2NET_PAY_PORTAL action=accept comment="Allow K2NET /pay portal"
                /ip/firewall/filter add chain=forward src-address-list=ISOLIR_BILLING action=drop comment="Drop internet for overdue isolated subscribers"
                """,
                slug, nas.getProject().getName(), nas.getName(),
                wgPriv, nas.getWireguardIp(), radiusWireguardServerIp,
                nas.getWireguardServerPubkey(), epHost, epPort, radiusWireguardServerIp,
                nas.getAuthPort(), nas.getAcctPort(),
                radiusWireguardServerIp, secret, nas.getAuthPort(), nas.getAcctPort(), nas.getWireguardIp(), nas.getName(),
                nas.getCoaPort()
        );

        Map<String, Object> out = new LinkedHashMap<>();
        out.put("nasId", nas.getId());
        out.put("nasName", nas.getName());
        out.put("vendor", nas.getVendor());
        out.put("wireguardIp", nas.getWireguardIp());
        out.put("wireguardPublicKey", nas.getWireguardPublicKey());
        out.put("radiusServerIp", radiusWireguardServerIp);
        out.put("coaPort", nas.getCoaPort());
        out.put("routerOsV7Script", routerOsScript);
        return out;
    }

    // =========================================================================
    // 2. FREERADIUS-COMPATIBLE AAA SYNC (SUBSCRIBER <-> radcheck/radreply)
    // =========================================================================

    public void syncSubscriptionToRadius(SubscriberSubscription sub) {
        if (sub == null || sub.getOrganization() == null || !StringUtils.hasText(sub.getPppoeUsername())) {
            return;
        }
        UUID orgId = sub.getOrganization().getId();
        UUID projectId = sub.getProject() != null ? sub.getProject().getId() : null;
        String username = sub.getPppoeUsername().trim();
        String status = sub.getStatus() != null ? sub.getStatus().toUpperCase(Locale.ROOT) : "PENDING_INSTALL";

        // Clear stale entries for this subscription cleanly inside org scope
        jdbcTemplate.update("DELETE FROM radcheck WHERE organization_id = ? AND subscription_id = ?", orgId, sub.getId());
        jdbcTemplate.update("DELETE FROM radreply WHERE organization_id = ? AND subscription_id = ?", orgId, sub.getId());
        jdbcTemplate.update("DELETE FROM radusergroup WHERE organization_id = ? AND subscription_id = ?", orgId, sub.getId());

        if ("TERMINATED".equals(status) || "SUSPENDED".equals(status)) {
            upsertRadcheck(orgId, projectId, sub.getId(), username, "Auth-Type", ":=", "Reject");
            return;
        }

        // Sync Cleartext-Password (decrypted using tenant AAD)
        String rawPass = StringUtils.hasText(sub.getPppoePasswordEnc())
                ? secretEncryptionUtil.decryptWithAad(sub.getPppoePasswordEnc(), orgId.toString())
                : "";
        if (StringUtils.hasText(rawPass)) {
            upsertRadcheck(orgId, projectId, sub.getId(), username, "Cleartext-Password", ":=", rawPass);
        }

        // Sync Static IP override if configured
        if (StringUtils.hasText(sub.getStaticIp())) {
            upsertRadreply(orgId, projectId, sub.getId(), username, "Framed-IP-Address", ":=", sub.getStaticIp().trim());
        }

        IspServicePlan plan = sub.getPlan();
        if ("ISOLATED".equals(status)) {
            String isolirGroup = (plan != null && StringUtils.hasText(plan.getIsolationProfileName()))
                    ? plan.getIsolationProfileName().trim() : "ISOLIR_DEFAULT";
            upsertRadreply(orgId, projectId, sub.getId(), username, "MikroTik-Rate-Limit", ":=", "512k/512k");
            upsertRadreply(orgId, projectId, sub.getId(), username, "MikroTik-Address-List", ":=", "ISOLIR_BILLING");
            upsertRadusergroup(orgId, sub.getId(), username, isolirGroup);
        } else {
            String rateLimit = resolveMikrotikRateLimit(plan);
            upsertRadreply(orgId, projectId, sub.getId(), username, "MikroTik-Rate-Limit", ":=", rateLimit);
            String groupName = (plan != null && StringUtils.hasText(plan.getRadiusProfileName()))
                    ? plan.getRadiusProfileName().trim()
                    : (plan != null ? plan.getCode() : "DEFAULT");
            upsertRadusergroup(orgId, sub.getId(), username, groupName);
        }
    }

    public Map<String, Object> syncAllOrgSubscriptionsToRadius() {
        UUID orgId = requireOrgId();
        assertRadiusFeatureUnlocked(orgId);
        List<SubscriberSubscription> subs = subscriptionRepository.findAllWithPlanByScope(orgId, null);
        int synced = 0;
        for (SubscriberSubscription sub : subs) {
            if (StringUtils.hasText(sub.getPppoeUsername())) {
                syncSubscriptionToRadius(sub);
                synced++;
            }
        }
        return Map.of("syncedAccounts", synced, "totalSubscriptions", subs.size());
    }

    // =========================================================================
    // 3. LIVE SESSIONS (radacct) & RFC 5176 CoA / DISCONNECT (POP-SCOPED)
    // =========================================================================

    @Transactional(readOnly = true)
    public List<RadiusSessionDto> listSessions(UUID projectId, boolean activeOnly, String search) {
        UUID orgId = requireOrgId();
        StringBuilder sql = new StringBuilder("""
                SELECT a.radacctid, a.project_id, p.name AS project_name,
                       a.nas_device_id, n.name AS nas_name,
                       a.acctsessionid, a.username, a.nasipaddress, a.framedipaddress,
                       a.callingstationid, a.calledstationid,
                       a.acctstarttime, a.acctupdatetime, a.acctstoptime,
                       a.acctsessiontime, a.acctinputoctets, a.acctoutputoctets, a.acctterminatecause
                FROM radacct a
                LEFT JOIN projects p ON p.id = a.project_id
                LEFT JOIN radius_nas_devices n ON n.id = a.nas_device_id
                WHERE a.organization_id = ?
                """);
        List<Object> params = new ArrayList<>();
        params.add(orgId);

        if (projectId != null) {
            sql.append(" AND a.project_id = ? ");
            params.add(projectId);
        }
        if (activeOnly) {
            sql.append(" AND a.acctstoptime IS NULL ");
        }
        if (StringUtils.hasText(search)) {
            sql.append(" AND (LOWER(a.username) LIKE ? OR LOWER(COALESCE(a.framedipaddress, '')) LIKE ? OR LOWER(COALESCE(a.callingstationid, '')) LIKE ?) ");
            String pat = "%" + search.trim().toLowerCase(Locale.ROOT) + "%";
            params.add(pat);
            params.add(pat);
            params.add(pat);
        }
        sql.append(" ORDER BY a.acctstarttime DESC NULLS LAST LIMIT 200 ");

        return jdbcTemplate.query(sql.toString(), (rs, rowNum) -> {
            Timestamp stopTs = rs.getTimestamp("acctstoptime");
            return RadiusSessionDto.builder()
                    .radacctId(rs.getLong("radacctid"))
                    .projectId(rs.getObject("project_id", UUID.class))
                    .projectName(rs.getString("project_name"))
                    .nasDeviceId(rs.getObject("nas_device_id", UUID.class))
                    .nasName(rs.getString("nas_name"))
                    .acctSessionId(rs.getString("acctsessionid"))
                    .username(rs.getString("username"))
                    .nasIpAddress(rs.getString("nasipaddress"))
                    .framedIpAddress(rs.getString("framedipaddress"))
                    .callingStationId(rs.getString("callingstationid"))
                    .calledStationId(rs.getString("calledstationid"))
                    .startTime(toLdt(rs.getTimestamp("acctstarttime")))
                    .updateTime(toLdt(rs.getTimestamp("acctupdatetime")))
                    .stopTime(toLdt(stopTs))
                    .sessionTimeSeconds(rs.getLong("acctsessiontime"))
                    .inputOctets(rs.getLong("acctinputoctets"))
                    .outputOctets(rs.getLong("acctoutputoctets"))
                    .terminateCause(rs.getString("acctterminatecause"))
                    .active(stopTs == null)
                    .build();
        }, params.toArray());
    }

    @Transactional(readOnly = true)
    public Page<RadiusCoaLogDto> listCoaLogs(UUID projectId, Pageable pageable) {
        UUID orgId = requireOrgId();
        Page<RadiusCoaLog> page = projectId != null
                ? coaLogRepository.findByOrganizationIdAndProjectIdOrderByCreatedAtDesc(orgId, projectId, pageable)
                : coaLogRepository.findByOrganizationIdOrderByCreatedAtDesc(orgId, pageable);
        return page.map(this::toCoaLogDto);
    }

    @AuditRequired(
            action = "RADIUS_COA_DISCONNECT_EXECUTED",
            resourceType = "RADIUS_SESSION",
            logGroup = "NETWORK",
            scope = "PROJECT",
            category = "INFRASTRUCTURE"
    )
    public RadiusCoaLogDto executeManualCoaDisconnect(
            UUID nasId,
            String username,
            String acctSessionId,
            String framedIp,
            String actionType) {
        UUID orgId = requireOrgId();
        assertRadiusFeatureUnlocked(orgId);
        if (!StringUtils.hasText(username)) {
            throw new IllegalArgumentException("PPPoE username is required for CoA Disconnect.");
        }
        RadiusNasDevice nas = nasRepository.findByIdAndOrganizationId(nasId, orgId)
                .orElseThrow(() -> new EntityNotFoundException("RADIUS NAS device not found: " + nasId));
        // Strict POP/Project ABAC: NOC POP A cannot execute CoA on NAS POP B!
        assertProjectPermission(nas.getProject().getId(), "radius.coa.execute");

        return toCoaLogDto(dispatchCoaToNas(nas, null, username.trim(), acctSessionId, framedIp,
                StringUtils.hasText(actionType) ? actionType.trim().toUpperCase(Locale.ROOT) : "DISCONNECT",
                null, null, resolveActorName()));
    }

    // =========================================================================
    // 4. EVENT-DRIVEN BILLING <-> RADIUS CoA BRIDGE (< 10s AUTO-ISOLIR / RESUME)
    // =========================================================================

    @EventListener
    public void onInvoiceOverdueIsolate(InvoiceOverdueIsolateEvent event) {
        if (event == null || event.subscriptionId() == null) return;
        try {
            subscriptionRepository.findByIdAndOrganizationId(event.subscriptionId(), event.organizationId())
                    .ifPresent(sub -> {
                        syncSubscriptionToRadius(sub);
                        triggerPopCoaForSubscription(sub, "COA_ISOLATE", "billing-auto-isolate");
                    });
        } catch (Exception ex) {
            log.warn("⚠️ Non-fatal RADIUS CoA isolate error for invoice {}: {}", event.invoiceNumber(), ex.getMessage());
        }
    }

    @EventListener
    public void onInvoicePaid(InvoicePaidEvent event) {
        if (event == null || event.subscriptionId() == null) return;
        try {
            subscriptionRepository.findByIdAndOrganizationId(event.subscriptionId(), event.organizationId())
                    .ifPresent(sub -> {
                        syncSubscriptionToRadius(sub);
                        triggerPopCoaForSubscription(sub, "COA_RESUME", "billing-auto-resume");
                    });
        } catch (Exception ex) {
            log.warn("⚠️ Non-fatal RADIUS CoA resume error for invoice {}: {}", event.invoiceNumber(), ex.getMessage());
        }
    }

    private void triggerPopCoaForSubscription(SubscriberSubscription sub, String actionType, String actor) {
        if (!StringUtils.hasText(sub.getPppoeUsername()) || sub.getProject() == null) return;
        UUID orgId = sub.getOrganization().getId();
        List<RadiusNasDevice> activeNas = nasRepository.findActiveByOrgAndProject(orgId, sub.getProject().getId());
        if (activeNas.isEmpty()) {
            coaLogRepository.save(RadiusCoaLog.builder()
                    .organization(sub.getOrganization())
                    .project(sub.getProject())
                    .subscriptionId(sub.getId())
                    .username(sub.getPppoeUsername())
                    .actionType(actionType)
                    .status("SKIPPED_NO_NAS")
                    .responseMessage("No active RADIUS NAS configured for project " + sub.getProject().getName() + "; AAA profile updated in DB.")
                    .triggeredBy(actor)
                    .build());
            return;
        }
        for (RadiusNasDevice nas : activeNas) {
            dispatchCoaToNas(nas, sub.getId(), sub.getPppoeUsername(), null, sub.getStaticIp(),
                    actionType, null, null, actor);
        }
    }

    private RadiusCoaLog dispatchCoaToNas(
            RadiusNasDevice nas,
            UUID subscriptionId,
            String username,
            String acctSessionId,
            String framedIp,
            String actionType,
            String rateLimit,
            String addressList,
            String triggeredBy) {
        UUID orgId = nas.getOrganization().getId();
        String secret = secretEncryptionUtil.decryptWithAad(nas.getSharedSecretEnc(), orgId.toString());
        String targetIp = StringUtils.hasText(nas.getNasIp()) ? nas.getNasIp() : nas.getWireguardIp();
        String gwAction = "COA_CHANGE_PLAN".equals(actionType) ? "COA" : "DISCONNECT";

        RadiusGatewayClient.CoaExecutionResult res = radiusGatewayClient.executeCoaOrDisconnect(
                nas.getOrganization().getSlug(),
                targetIp,
                nas.getCoaPort() != null ? nas.getCoaPort() : 3799,
                secret,
                gwAction,
                username,
                acctSessionId,
                framedIp,
                rateLimit,
                addressList
        );

        return coaLogRepository.save(RadiusCoaLog.builder()
                .organization(nas.getOrganization())
                .project(nas.getProject())
                .nasDeviceId(nas.getId())
                .subscriptionId(subscriptionId)
                .username(username)
                .actionType(actionType)
                .targetIp(targetIp)
                .coaPort(nas.getCoaPort())
                .status(res.status())
                .responseMessage(res.responseMessage())
                .latencyMs((int) res.latencyMs())
                .triggeredBy(triggeredBy)
                .build());
    }

    // =========================================================================
    // INTERNAL HELPERS
    // =========================================================================

    private void upsertRadcheck(UUID orgId, UUID projectId, UUID subId, String username, String attr, String op, String val) {
        jdbcTemplate.update("""
                INSERT INTO radcheck (organization_id, project_id, subscription_id, username, attribute, op, value, updated_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, NOW())
                ON CONFLICT (organization_id, LOWER(username), attribute) DO UPDATE
                SET project_id = EXCLUDED.project_id,
                    subscription_id = EXCLUDED.subscription_id,
                    op = EXCLUDED.op,
                    value = EXCLUDED.value,
                    updated_at = NOW()
                """, orgId, projectId, subId, username, attr, op, val);
    }

    private void upsertRadreply(UUID orgId, UUID projectId, UUID subId, String username, String attr, String op, String val) {
        jdbcTemplate.update("""
                INSERT INTO radreply (organization_id, project_id, subscription_id, username, attribute, op, value, updated_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, NOW())
                ON CONFLICT (organization_id, LOWER(username), attribute) DO UPDATE
                SET project_id = EXCLUDED.project_id,
                    subscription_id = EXCLUDED.subscription_id,
                    op = EXCLUDED.op,
                    value = EXCLUDED.value,
                    updated_at = NOW()
                """, orgId, projectId, subId, username, attr, op, val);
    }

    private void upsertRadusergroup(UUID orgId, UUID subId, String username, String groupname) {
        jdbcTemplate.update("""
                INSERT INTO radusergroup (organization_id, subscription_id, username, groupname, priority)
                VALUES (?, ?, ?, ?, 1)
                ON CONFLICT (organization_id, LOWER(username), groupname) DO UPDATE
                SET subscription_id = EXCLUDED.subscription_id
                """, orgId, subId, username, groupname);
    }

    private String resolveMikrotikRateLimit(IspServicePlan plan) {
        if (plan == null) return "10M/20M";
        if (StringUtils.hasText(plan.getRadiusProfileName()) && plan.getRadiusProfileName().contains("/")) {
            return plan.getRadiusProfileName().trim();
        }
        int up = plan.getUploadMbps() != null && plan.getUploadMbps() > 0 ? plan.getUploadMbps() : 10;
        int down = plan.getDownloadMbps() != null && plan.getDownloadMbps() > 0 ? plan.getDownloadMbps() : 20;
        return up + "M/" + down + "M";
    }

    private String allocateUniqueWireGuardIp() {
        for (int attempt = 0; attempt < 100; attempt++) {
            int third = 1 + SECURE_RANDOM.nextInt(250);
            int fourth = 2 + SECURE_RANDOM.nextInt(250);
            String candidate = "10.200." + third + "." + fourth;
            if (!nasRepository.existsByWireguardIpIgnoreCase(candidate)) {
                return candidate;
            }
        }
        throw new IllegalStateException("Unable to allocate unique WireGuard tunnel IP in 10.200.0.0/16.");
    }

    private long countRadacctSessions(UUID orgId, UUID projectId, boolean activeOnly) {
        try {
            String sql = "SELECT COUNT(*) FROM radacct WHERE organization_id = ?"
                    + (projectId != null ? " AND project_id = ?" : "")
                    + (activeOnly ? " AND acctstoptime IS NULL" : "");
            Long cnt = projectId != null
                    ? jdbcTemplate.queryForObject(sql, Long.class, orgId, projectId)
                    : jdbcTemplate.queryForObject(sql, Long.class, orgId);
            return cnt != null ? cnt : 0L;
        } catch (Exception ex) {
            return 0L;
        }
    }

    private long countRadcheckUsers(UUID orgId, UUID projectId) {
        try {
            String sql = "SELECT COUNT(DISTINCT LOWER(username)) FROM radcheck WHERE organization_id = ?"
                    + (projectId != null ? " AND project_id = ?" : "");
            Long cnt = projectId != null
                    ? jdbcTemplate.queryForObject(sql, Long.class, orgId, projectId)
                    : jdbcTemplate.queryForObject(sql, Long.class, orgId);
            return cnt != null ? cnt : 0L;
        } catch (Exception ex) {
            return 0L;
        }
    }

    private RadiusCoaLogDto toCoaLogDto(RadiusCoaLog l) {
        return RadiusCoaLogDto.builder()
                .id(l.getId())
                .projectId(l.getProject() != null ? l.getProject().getId() : null)
                .nasDeviceId(l.getNasDeviceId())
                .subscriptionId(l.getSubscriptionId())
                .username(l.getUsername())
                .actionType(l.getActionType())
                .targetIp(l.getTargetIp())
                .coaPort(l.getCoaPort())
                .status(l.getStatus())
                .responseMessage(l.getResponseMessage())
                .latencyMs(l.getLatencyMs())
                .triggeredBy(l.getTriggeredBy())
                .createdAt(l.getCreatedAt())
                .build();
    }

    private RadiusNasDeviceDto toNasDto(RadiusNasDevice n) {
        return RadiusNasDeviceDto.builder()
                .id(n.getId())
                .projectId(n.getProject() != null ? n.getProject().getId() : null)
                .projectName(n.getProject() != null ? n.getProject().getName() : null)
                .popId(n.getPop() != null ? n.getPop().getId() : null)
                .popName(n.getPop() != null ? n.getPop().getName() : null)
                .name(n.getName())
                .nasIdentifier(n.getNasIdentifier())
                .vendor(n.getVendor())
                .nasIp(n.getNasIp())
                .wireguardIp(n.getWireguardIp())
                .wireguardPublicKey(n.getWireguardPublicKey())
                .wireguardServerPubkey(n.getWireguardServerPubkey())
                .wireguardEndpoint(n.getWireguardEndpoint())
                .sharedSecret(null) // NEVER return plaintext secret in list/get
                .hasSharedSecret(StringUtils.hasText(n.getSharedSecretEnc()))
                .hasWireguardKey(StringUtils.hasText(n.getWireguardPrivateKeyEnc()))
                .coaPort(n.getCoaPort())
                .authPort(n.getAuthPort())
                .acctPort(n.getAcctPort())
                .isActive(n.getIsActive())
                .lastSeenAt(n.getLastSeenAt())
                .description(n.getDescription())
                .createdAt(n.getCreatedAt())
                .build();
    }

    private void assertRadiusFeatureUnlocked(UUID orgId) {
        if (packageSubscriptionService != null
                && !packageSubscriptionService.hasActiveFeature(orgId, RADIUS_FEATURE_KEY)) {
            throw new ResponseStatusException(
                    HttpStatus.FORBIDDEN,
                    "Multi-Tenant RADIUS AAA & CoA Engine (PKG_RADIUS_AAA_PRO) is required."
            );
        }
    }

    private void assertProjectPermission(UUID projectId, String permission) {
        if (spatialSecurityEvaluator != null && projectId != null
                && !spatialSecurityEvaluator.hasProjectPermission(projectId, permission)) {
            throw new AccessDeniedException("Missing project permission '" + permission + "' for project " + projectId);
        }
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
        if (orgId == null) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Organization context is required.");
        }
        return orgId;
    }

    private static LocalDateTime toLdt(Timestamp ts) {
        return ts != null ? ts.toLocalDateTime() : null;
    }
}
