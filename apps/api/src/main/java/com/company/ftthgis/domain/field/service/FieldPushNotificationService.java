package com.company.ftthgis.domain.field.service;

import com.company.ftthgis.api.tenant.ProjectMemberController;
import com.company.ftthgis.domain.field.dto.FieldNativeDtos.FieldPushTestResultDto;
import com.company.ftthgis.domain.field.entity.FieldDeviceToken;
import com.company.ftthgis.domain.field.repository.FieldDeviceTokenRepository;
import com.company.ftthgis.domain.outage.entity.NetworkOutage;
import com.company.ftthgis.domain.task.entity.Task;
import com.company.ftthgis.domain.task.entity.TaskScope;
import com.company.ftthgis.domain.tenant.entity.Organization;
import com.company.ftthgis.domain.tenant.entity.Project;
import com.company.ftthgis.domain.tenant.entity.ProjectMember;
import com.company.ftthgis.domain.tenant.repository.OrganizationConfigRepository;
import com.company.ftthgis.domain.tenant.repository.OrganizationMemberRepository;
import com.company.ftthgis.domain.tenant.repository.ProjectMemberRepository;
import com.company.ftthgis.domain.tenant.repository.ProjectRepository;
import com.company.ftthgis.domain.user.entity.User;
import com.company.ftthgis.domain.user.repository.UserRepository;
import com.company.ftthgis.service.TenantPackageSubscriptionService;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.http.*;
import org.springframework.scheduling.annotation.Async;
import org.springframework.stereotype.Service;
import org.springframework.util.StringUtils;
import org.springframework.web.client.RestTemplate;

import java.time.Duration;
import java.util.*;

/**
 * Zero-PII Mobile Push Notification Orchestrator (V125 Fase 2 / ADR-0047).
 *
 * <p>Dispatches push notifications through internal Go {@code notification-gateway:5001}
 * ({@code POST /api/v1/push/send}) with:
 * <ul>
 *   <li>Strict Zero-PII payloads (only WO ref, severity/priority, project name, asset code, deep-link)</li>
 *   <li>60-second Redis anti-spam deduplication per (org, user, resource)</li>
 *   <li>Automatic stale push token cleanup when FCM/APNs reports {@code UNREGISTERED}</li>
 *   <li>Silent background remote-wipe push on Admin Device Revoke</li>
 *   <li>Strict Project Isolation (ADR-0044) when broadcasting critical outage alerts</li>
 * </ul>
 */
@Service
@RequiredArgsConstructor
@Slf4j
public class FieldPushNotificationService {

    private static final Duration DEDUP_TTL = Duration.ofSeconds(60);
    private static final Set<String> ALERTABLE_OUTAGE_SEVERITIES = Set.of("CRITICAL", "MAJOR", "HIGH");

    private final RestTemplate restTemplate;
    private final FieldDeviceTokenRepository deviceRepository;
    private final ProjectRepository projectRepository;
    private final ProjectMemberRepository projectMemberRepository;
    private final OrganizationMemberRepository organizationMemberRepository;
    private final UserRepository userRepository;
    private final TenantPackageSubscriptionService packageSubscriptionService;

    @Autowired(required = false)
    private StringRedisTemplate stringRedisTemplate;

    @Autowired(required = false)
    private OrganizationConfigRepository organizationConfigRepository;

    @Value("${app.gateway.notification-url:http://ftth-notification-gateway:5001}")
    private String notificationGatewayUrl;

    @Value("${app.gateway.token:}")
    private String gatewayToken;

    @Value("${app.mobile.deep-link-scheme:k2netfield}")
    private String deepLinkScheme;

    @Value("${app.mobile.push-enabled:true}")
    private boolean pushEnabled;

    // Immutable snapshots extracted inside caller transaction to prevent LazyInitializationException on @Async threads
    public record TaskPushSnapshot(
            UUID orgId,
            String orgSlug,
            UUID projectId,
            UUID taskId,
            String workOrderRef,
            String priority,
            String assigneeRef
    ) {}

    public record OutagePushSnapshot(
            UUID orgId,
            String orgSlug,
            boolean strictProjectIsolation,
            UUID projectId,
            String projectName,
            UUID outageId,
            String severity,
            String rootAssetType,
            String rootAssetCode,
            int affectedCustomersCount
    ) {}

    // ── 1. Work Order / Task Assignment Push (Zero-PII, @Async) ─────────────

    public void triggerTaskAssigned(Task task) {
        if (!pushEnabled || task == null || task.getScope() != TaskScope.TENANT_INTERNAL) {
            return;
        }
        if (!StringUtils.hasText(task.getAssigneeId()) || task.getOrganization() == null) {
            return;
        }
        Organization org = task.getOrganization();
        String ref = StringUtils.hasText(task.getObsidianRef())
                ? task.getObsidianRef().trim()
                : "#" + task.getId().toString().substring(0, 8).toUpperCase(Locale.ROOT);
        String priority = task.getPriority() != null ? task.getPriority().name() : "NORMAL";

        dispatchTaskAssignedAsync(new TaskPushSnapshot(
                org.getId(),
                org.getSlug(),
                task.getProjectId(),
                task.getId(),
                ref,
                priority,
                task.getAssigneeId().trim()
        ));
    }

    @Async
    public void dispatchTaskAssignedAsync(TaskPushSnapshot snap) {
        try {
            if (!pushEnabled || snap == null || !hasFieldOpsEntitlement(snap.orgId())) {
                return;
            }
            UUID assigneeUserId = resolveAssigneeUuid(snap.assigneeRef());
            if (assigneeUserId == null) {
                return;
            }
            if (!acquireDedupSlot(snap.orgId(), assigneeUserId, "task:" + snap.taskId())) {
                log.debug("[FIELD-PUSH] Dedup skipped duplicate task push org={} user={} task={}",
                        snap.orgSlug(), assigneeUserId, snap.taskId());
                return;
            }

            List<FieldDeviceToken> targets = deviceRepository
                    .findByOrganizationIdAndUserIdAndRevokedAtIsNullOrderByLastSeenAtDesc(snap.orgId(), assigneeUserId)
                    .stream()
                    .filter(d -> StringUtils.hasText(d.getPushToken()) && !"WEB_PWA".equalsIgnoreCase(d.getPlatform()))
                    .toList();
            if (targets.isEmpty()) {
                return;
            }

            String projectName = resolveProjectName(snap.projectId());
            String title = "[" + snap.priority() + "] Work Order " + snap.workOrderRef();
            String body = StringUtils.hasText(projectName)
                    ? "New field assignment in " + projectName + ". Tap to open."
                    : "New field work order assigned. Tap to open.";
            String deepLink = buildDeepLink("work-orders", "taskId", snap.taskId().toString());

            Map<String, String> data = new LinkedHashMap<>();
            data.put("type", "TASK_ASSIGNED");
            data.put("taskId", snap.taskId().toString());
            if (snap.projectId() != null) {
                data.put("projectId", snap.projectId().toString());
            }
            data.put("workOrderRef", snap.workOrderRef());
            data.put("priority", snap.priority());

            boolean highPriority = "URGENT".equalsIgnoreCase(snap.priority()) || "HIGH".equalsIgnoreCase(snap.priority());
            sendBatchAndCleanup(snap.orgId(), snap.orgSlug(), title, body, false,
                    highPriority ? "HIGH" : "NORMAL",
                    highPriority ? "k2net_field_urgent" : "k2net_field_general",
                    deepLink, data, targets);
        } catch (Exception ex) {
            log.warn("Non-fatal: Failed dispatching task assignment push for task {}: {}",
                    snap != null ? snap.taskId() : null, ex.getMessage());
        }
    }

    // ── 2. Critical / Major Network Outage Push (Scoped by Project Isolation) ─

    public void triggerCriticalOutage(NetworkOutage outage) {
        if (!pushEnabled || outage == null || outage.getOrganization() == null) {
            return;
        }
        String sev = outage.getSeverity() != null ? outage.getSeverity().trim().toUpperCase(Locale.ROOT) : "";
        if (!ALERTABLE_OUTAGE_SEVERITIES.contains(sev)) {
            return;
        }
        Organization org = outage.getOrganization();
        Project proj = outage.getProject();
        boolean strictIsolation = isStrictProjectIsolationEnabled(org.getId());
        dispatchCriticalOutageAsync(new OutagePushSnapshot(
                org.getId(),
                org.getSlug(),
                strictIsolation,
                proj != null ? proj.getId() : null,
                proj != null ? proj.getName() : null,
                outage.getId(),
                sev,
                outage.getRootAssetType(),
                outage.getRootAssetCode(),
                outage.getAffectedCustomersCount() != null ? outage.getAffectedCustomersCount() : 0
        ));
    }

    @Async
    public void dispatchCriticalOutageAsync(OutagePushSnapshot snap) {
        try {
            if (!pushEnabled || snap == null || !hasFieldOpsEntitlement(snap.orgId())) {
                return;
            }
            List<FieldDeviceToken> candidates = resolveAuthorizedOutageDevices(snap);
            if (candidates.isEmpty()) {
                return;
            }

            List<FieldDeviceToken> dedupedTargets = new ArrayList<>();
            Set<UUID> approvedUsers = new HashSet<>();
            for (FieldDeviceToken d : candidates) {
                if (!StringUtils.hasText(d.getPushToken()) || "WEB_PWA".equalsIgnoreCase(d.getPlatform())) {
                    continue;
                }
                if (approvedUsers.contains(d.getUserId())
                        || acquireDedupSlot(snap.orgId(), d.getUserId(), "outage:" + snap.outageId())) {
                    approvedUsers.add(d.getUserId());
                    dedupedTargets.add(d);
                }
            }
            if (dedupedTargets.isEmpty()) {
                return;
            }

            String assetLabel = (StringUtils.hasText(snap.rootAssetType()) ? snap.rootAssetType() + " " : "")
                    + (StringUtils.hasText(snap.rootAssetCode()) ? snap.rootAssetCode() : "NETWORK");
            String title = "[" + snap.severity() + " OUTAGE] " + assetLabel.trim();
            String body = (StringUtils.hasText(snap.projectName()) ? snap.projectName() + ": " : "")
                    + "Service disruption detected (" + snap.affectedCustomersCount() + " impacted). Tap to inspect.";
            String deepLink = buildDeepLink("map", "outageId", snap.outageId().toString());

            Map<String, String> data = new LinkedHashMap<>();
            data.put("type", "OUTAGE_ALERT");
            data.put("outageId", snap.outageId().toString());
            if (snap.projectId() != null) {
                data.put("projectId", snap.projectId().toString());
            }
            data.put("severity", snap.severity());
            if (StringUtils.hasText(snap.rootAssetCode())) {
                data.put("assetCode", snap.rootAssetCode());
            }

            sendBatchAndCleanup(snap.orgId(), snap.orgSlug(), title, body, false,
                    "HIGH", "k2net_field_outage", deepLink, data, dedupedTargets);
        } catch (Exception ex) {
            log.warn("Non-fatal: Failed dispatching critical outage push for outage {}: {}",
                    snap != null ? snap.outageId() : null, ex.getMessage());
        }
    }

    // ── 3. Silent Remote-Wipe Push (Security Revoke — Bypasses Dedup) ────────

    public void sendSilentRemoteWipePush(Organization org, FieldDeviceToken device, String reason) {
        if (org == null || device == null || !StringUtils.hasText(device.getPushToken())) {
            return;
        }
        if ("WEB_PWA".equalsIgnoreCase(device.getPlatform())) {
            return;
        }
        try {
            Map<String, String> data = new LinkedHashMap<>();
            data.put("type", "DEVICE_REVOKED_WIPE");
            data.put("deviceId", device.getId().toString());
            data.put("reason", StringUtils.hasText(reason) ? reason.trim() : "REVOKED_BY_ADMIN");

            // Silent push does not clean token because caller immediately clears pushToken on revoke
            invokeNotificationGateway(
                    org.getSlug(),
                    "",
                    "",
                    true,
                    "HIGH",
                    "k2net_field_security",
                    "",
                    data,
                    List.of(device)
            );
        } catch (Exception ex) {
            log.warn("Non-fatal: Silent remote-wipe push failed for device {} in tenant '{}': {}",
                    device.getId(), org.getSlug(), ex.getMessage());
        }
    }

    // ── 4. Tenant Admin Diagnostic Test Push (Synchronous) ──────────────────

    public FieldPushTestResultDto sendTestPushToDevice(Organization org, FieldDeviceToken device) {
        if (device.getRevokedAt() != null) {
            return new FieldPushTestResultDto(
                    device.getId(), device.getPlatform(), "skipped", "BLOCKED", "POLICY",
                    0, 1, 0, "Device has been revoked."
            );
        }
        if (!StringUtils.hasText(device.getPushToken())) {
            return new FieldPushTestResultDto(
                    device.getId(), device.getPlatform(), "skipped", "NO_TOKEN", "VALIDATION",
                    0, 1, 0, "Device has no registered FCM/APNs push token yet."
            );
        }
        if ("WEB_PWA".equalsIgnoreCase(device.getPlatform())) {
            return new FieldPushTestResultDto(
                    device.getId(), device.getPlatform(), "skipped", "UNSUPPORTED_PLATFORM", "VALIDATION",
                    0, 1, 0, "Native FCM/APNs test push applies only to Android/iOS native devices."
            );
        }

        String title = "[TEST] " + org.getName() + " Field Push";
        String body = "Push notification channel verified for " + device.getDeviceName() + ".";
        String deepLink = buildDeepLink("work-orders", "testDeviceId", device.getId().toString());
        Map<String, String> data = new LinkedHashMap<>();
        data.put("type", "TEST_PUSH");
        data.put("deviceId", device.getId().toString());

        GatewayPushResponse gwResp = invokeNotificationGateway(
                org.getSlug(), title, body, false, "HIGH", "k2net_field_general",
                deepLink, data, List.of(device)
        );
        if (gwResp == null) {
            return new FieldPushTestResultDto(
                    device.getId(), device.getPlatform(), "error", "FAILED", "GATEWAY_UNREACHABLE",
                    0, 1, 0, "Failed to reach notification-gateway push endpoint."
            );
        }

        int cleaned = cleanupInvalidTokens(org.getId(), gwResp.invalidTokens());
        String firstStatus = gwResp.results() != null && !gwResp.results().isEmpty()
                ? gwResp.results().get(0).status() : (gwResp.deliveredCount() > 0 ? "DELIVERED" : "FAILED");
        String firstProvider = gwResp.results() != null && !gwResp.results().isEmpty()
                ? gwResp.results().get(0).provider() : "NOTIFICATION_GATEWAY";
        String msg = "DRY_RUN".equalsIgnoreCase(firstStatus)
                ? "Push accepted in dry-run mode (configure FCM/APNs credentials to deliver live)."
                : (gwResp.deliveredCount() > 0
                    ? "Test push dispatched successfully."
                    : "Push delivery failed" + (cleaned > 0 ? " and unregistered token was cleaned." : "."));

        return new FieldPushTestResultDto(
                device.getId(),
                device.getPlatform(),
                gwResp.mode(),
                firstStatus,
                firstProvider,
                gwResp.deliveredCount(),
                gwResp.failedCount(),
                cleaned,
                msg
        );
    }

    // ── Internal Gateway Client, Stale Token Cleanup & Scoping Helpers ──────

    private void sendBatchAndCleanup(
            UUID orgId,
            String orgSlug,
            String title,
            String body,
            boolean silent,
            String priority,
            String channelId,
            String deepLink,
            Map<String, String> data,
            List<FieldDeviceToken> targets
    ) {
        GatewayPushResponse resp = invokeNotificationGateway(
                orgSlug, title, body, silent, priority, channelId, deepLink, data, targets
        );
        if (resp != null && resp.invalidTokens() != null && !resp.invalidTokens().isEmpty()) {
            cleanupInvalidTokens(orgId, resp.invalidTokens());
        }
    }

    private GatewayPushResponse invokeNotificationGateway(
            String tenantSlug,
            String title,
            String body,
            boolean silent,
            String priority,
            String channelId,
            String deepLink,
            Map<String, String> data,
            List<FieldDeviceToken> targets
    ) {
        if (targets == null || targets.isEmpty()) {
            return null;
        }
        try {
            String baseUrl = StringUtils.hasText(notificationGatewayUrl)
                    ? notificationGatewayUrl.replaceAll("/+$", "")
                    : "http://ftth-notification-gateway:5001";
            String url = baseUrl + "/api/v1/push/send";

            List<Map<String, String>> wireTargets = targets.stream()
                    .filter(d -> StringUtils.hasText(d.getPushToken()))
                    .limit(100)
                    .map(d -> Map.of(
                            "platform", d.getPlatform().toUpperCase(Locale.ROOT),
                            "token", d.getPushToken().trim()
                    ))
                    .toList();
            if (wireTargets.isEmpty()) {
                return null;
            }

            Map<String, Object> payload = new LinkedHashMap<>();
            payload.put("tenantSlug", tenantSlug);
            payload.put("title", title);
            payload.put("body", body);
            payload.put("silent", silent);
            payload.put("priority", priority);
            payload.put("channelId", channelId);
            payload.put("deepLink", deepLink);
            payload.put("data", data != null ? data : Map.of());
            payload.put("targets", wireTargets);

            HttpHeaders headers = new HttpHeaders();
            headers.setContentType(MediaType.APPLICATION_JSON);
            if (StringUtils.hasText(gatewayToken)) {
                headers.set("X-Gateway-Token", gatewayToken.trim());
            }
            headers.set("X-Tenant-ID", tenantSlug);

            ResponseEntity<GatewayPushResponse> response = restTemplate.exchange(
                    url, HttpMethod.POST, new HttpEntity<>(payload, headers), GatewayPushResponse.class
            );
            return response.getBody();
        } catch (Exception ex) {
            log.warn("Non-fatal: notification-gateway /api/v1/push/send call failed for tenant '{}': {}",
                    tenantSlug, ex.getMessage());
            return null;
        }
    }

    private int cleanupInvalidTokens(UUID orgId, List<String> invalidTokens) {
        if (invalidTokens == null || invalidTokens.isEmpty()) {
            return 0;
        }
        int cleaned = 0;
        for (String tok : invalidTokens) {
            if (!StringUtils.hasText(tok)) continue;
            Optional<FieldDeviceToken> opt = deviceRepository
                    .findByOrganizationIdAndPushTokenAndRevokedAtIsNull(orgId, tok.trim());
            if (opt.isPresent()) {
                FieldDeviceToken stale = opt.get();
                stale.setPushToken(null);
                deviceRepository.save(stale);
                cleaned++;
                log.info("🧹 [FIELD-PUSH] Cleared unregistered push token for device {} in org {}", stale.getId(), orgId);
            }
        }
        return cleaned;
    }

    private List<FieldDeviceToken> resolveAuthorizedOutageDevices(OutagePushSnapshot snap) {
        if (snap.projectId() == null) {
            return deviceRepository.findByOrganizationIdAndRevokedAtIsNullAndPushTokenIsNotNull(snap.orgId());
        }

        Set<UUID> authorizedUserIds = new LinkedHashSet<>();
        List<ProjectMember> members = projectMemberRepository
                .findByOrganizationIdAndProjectId(snap.orgId(), snap.projectId());
        for (ProjectMember pm : members) {
            if (pm.getUser() != null && pm.getUser().getId() != null) {
                authorizedUserIds.add(pm.getUser().getId());
            }
        }

        // Tenant Admins / NOC Org-wide roles also receive critical outage alerts when Strict Project Isolation is OFF
        if (!snap.strictProjectIsolation()) {
            organizationMemberRepository.findByOrganizationIdAndStatus(snap.orgId(), "ACTIVE").forEach(om -> {
                if (om.getUser() != null && om.getUser().getId() != null && om.getRole() != null) {
                    String roleCode = om.getRole().getName() != null
                            ? om.getRole().getName().trim().toLowerCase(Locale.ROOT)
                            : "";
                    if (roleCode.equals("admin") || roleCode.equals("noc") || roleCode.equals("technician")) {
                        authorizedUserIds.add(om.getUser().getId());
                    }
                }
            });
        }

        if (authorizedUserIds.isEmpty()) {
            return List.of();
        }
        return deviceRepository.findByOrganizationIdAndUserIdInAndRevokedAtIsNullAndPushTokenIsNotNull(
                snap.orgId(), authorizedUserIds);
    }

    private boolean acquireDedupSlot(UUID orgId, UUID userId, String resourceKey) {
        if (stringRedisTemplate == null) {
            return true;
        }
        try {
            String key = "field:push:dedup:" + orgId + ":" + userId + ":" + resourceKey;
            Boolean acquired = stringRedisTemplate.opsForValue().setIfAbsent(key, "1", DEDUP_TTL);
            return Boolean.TRUE.equals(acquired);
        } catch (Exception ex) {
            // Fail-open on Redis blip so urgent push is still delivered
            log.debug("Redis push dedup skipped due to transient error: {}", ex.getMessage());
            return true;
        }
    }

    private UUID resolveAssigneeUuid(String assigneeRef) {
        if (!StringUtils.hasText(assigneeRef)) return null;
        String trimmed = assigneeRef.trim();
        try {
            return UUID.fromString(trimmed);
        } catch (IllegalArgumentException ignored) {
            Optional<User> byEmail = userRepository.findByEmail(trimmed);
            if (byEmail.isPresent()) return byEmail.get().getId();
            return userRepository.findByUsername(trimmed).map(User::getId).orElse(null);
        }
    }

    private String resolveProjectName(UUID projectId) {
        if (projectId == null) return null;
        return projectRepository.findById(projectId).map(Project::getName).orElse(null);
    }

    private boolean isStrictProjectIsolationEnabled(UUID orgId) {
        if (organizationConfigRepository == null || orgId == null) {
            return false;
        }
        return organizationConfigRepository
                .findByOrganizationIdAndConfigKeyIgnoreCase(orgId, ProjectMemberController.STRICT_ISOLATION_CONFIG_KEY)
                .map(cfg -> cfg.isActive() && "true".equalsIgnoreCase(cfg.getConfigValue()))
                .orElse(false);
    }

    private boolean hasFieldOpsEntitlement(UUID orgId) {
        return packageSubscriptionService == null
                || packageSubscriptionService.hasActiveFeature(orgId, FieldOpsService.FIELD_TECH_FEATURE_KEY);
    }

    private String buildDeepLink(String tab, String paramKey, String paramValue) {
        String scheme = StringUtils.hasText(deepLinkScheme) ? deepLinkScheme.trim() : "k2netfield";
        return scheme + "://field?tab=" + tab + "&" + paramKey + "=" + paramValue;
    }

    public record GatewayPushTargetResult(
            String platform,
            String tokenPreview,
            String status,
            String provider,
            String error
    ) {}

    public record GatewayPushResponse(
            String mode,
            int deliveredCount,
            int failedCount,
            List<String> invalidTokens,
            List<GatewayPushTargetResult> results
    ) {}
}
