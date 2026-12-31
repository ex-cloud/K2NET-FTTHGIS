package com.company.ftthgis.domain.field.service;

import com.company.ftthgis.api.tenant.ProjectMemberController;
import com.company.ftthgis.domain.field.dto.FieldNativeDtos.FieldPushTestResultDto;
import com.company.ftthgis.domain.field.entity.FieldDeviceToken;
import com.company.ftthgis.domain.field.repository.FieldDeviceTokenRepository;
import com.company.ftthgis.domain.field.service.FieldPushNotificationService.GatewayPushResponse;
import com.company.ftthgis.domain.field.service.FieldPushNotificationService.GatewayPushTargetResult;
import com.company.ftthgis.domain.field.service.FieldPushNotificationService.OutagePushSnapshot;
import com.company.ftthgis.domain.field.service.FieldPushNotificationService.TaskPushSnapshot;
import com.company.ftthgis.domain.tenant.entity.Organization;
import com.company.ftthgis.domain.tenant.entity.OrganizationConfig;
import com.company.ftthgis.domain.tenant.entity.Project;
import com.company.ftthgis.domain.tenant.entity.ProjectMember;
import com.company.ftthgis.domain.tenant.repository.OrganizationConfigRepository;
import com.company.ftthgis.domain.tenant.repository.OrganizationMemberRepository;
import com.company.ftthgis.domain.tenant.repository.ProjectMemberRepository;
import com.company.ftthgis.domain.tenant.repository.ProjectRepository;
import com.company.ftthgis.domain.user.entity.User;
import com.company.ftthgis.domain.user.repository.UserRepository;
import com.company.ftthgis.service.TenantPackageSubscriptionService;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.data.redis.core.ValueOperations;
import org.springframework.http.HttpEntity;
import org.springframework.http.HttpMethod;
import org.springframework.http.ResponseEntity;
import org.springframework.test.util.ReflectionTestUtils;
import org.springframework.web.client.RestTemplate;

import java.time.Duration;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.*;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

@ExtendWith(MockitoExtension.class)
class FieldPushNotificationServiceTest {

    @Mock private RestTemplate restTemplate;
    @Mock private FieldDeviceTokenRepository deviceRepository;
    @Mock private ProjectRepository projectRepository;
    @Mock private ProjectMemberRepository projectMemberRepository;
    @Mock private OrganizationMemberRepository organizationMemberRepository;
    @Mock private UserRepository userRepository;
    @Mock private TenantPackageSubscriptionService packageSubscriptionService;
    @Mock private StringRedisTemplate stringRedisTemplate;
    @Mock private ValueOperations<String, String> valueOps;
    @Mock private OrganizationConfigRepository organizationConfigRepository;

    private FieldPushNotificationService service;
    private UUID orgId;
    private UUID userId;
    private UUID projectId;
    private Organization org;

    @BeforeEach
    void setUp() {
        service = new FieldPushNotificationService(
                restTemplate,
                deviceRepository,
                projectRepository,
                projectMemberRepository,
                organizationMemberRepository,
                userRepository,
                packageSubscriptionService
        );
        ReflectionTestUtils.setField(service, "stringRedisTemplate", stringRedisTemplate);
        ReflectionTestUtils.setField(service, "organizationConfigRepository", organizationConfigRepository);
        ReflectionTestUtils.setField(service, "notificationGatewayUrl", "http://ftth-notification-gateway:5001");
        ReflectionTestUtils.setField(service, "gatewayToken", "test-mesh-token");
        ReflectionTestUtils.setField(service, "deepLinkScheme", "k2netfield");
        ReflectionTestUtils.setField(service, "pushEnabled", true);

        orgId = UUID.randomUUID();
        userId = UUID.randomUUID();
        projectId = UUID.randomUUID();
        org = Organization.builder().id(orgId).slug("ops").name("K2NET FTTH GIS").build();
    }

    @Test
    @SuppressWarnings("unchecked")
    void dispatchTaskAssigned_sendsZeroPiiPayloadAndCleansUnregisteredTokens() {
        UUID taskId = UUID.randomUUID();
        when(packageSubscriptionService.hasActiveFeature(orgId, FieldOpsService.FIELD_TECH_FEATURE_KEY)).thenReturn(true);
        when(stringRedisTemplate.opsForValue()).thenReturn(valueOps);
        when(valueOps.setIfAbsent(anyString(), eq("1"), any(Duration.class))).thenReturn(true);

        FieldDeviceToken androidDev = FieldDeviceToken.builder()
                .id(UUID.randomUUID())
                .organization(org)
                .userId(userId)
                .platform("ANDROID")
                .deviceName("Samsung A55")
                .pushToken("fcm-dead-token-123")
                .build();
        when(deviceRepository.findByOrganizationIdAndUserIdAndRevokedAtIsNullOrderByLastSeenAtDesc(orgId, userId))
                .thenReturn(List.of(androidDev));
        when(projectRepository.findById(projectId))
                .thenReturn(Optional.of(Project.builder().id(projectId).name("Bandung Utara").build()));
        when(deviceRepository.findByOrganizationIdAndPushTokenAndRevokedAtIsNull(orgId, "fcm-dead-token-123"))
                .thenReturn(Optional.of(androidDev));

        GatewayPushResponse gwResp = new GatewayPushResponse(
                "live", 0, 1, List.of("fcm-dead-token-123"),
                List.of(new GatewayPushTargetResult("ANDROID", "fcm-de...123", "UNREGISTERED", "FCM_V1", "unregistered"))
        );
        when(restTemplate.exchange(
                eq("http://ftth-notification-gateway:5001/api/v1/push/send"),
                eq(HttpMethod.POST),
                any(HttpEntity.class),
                eq(GatewayPushResponse.class)
        )).thenReturn(ResponseEntity.ok(gwResp));

        service.dispatchTaskAssignedAsync(new TaskPushSnapshot(
                orgId, "ops", projectId, taskId, "#WO-2026-01", "URGENT", userId.toString()
        ));

        ArgumentCaptor<HttpEntity<Map<String, Object>>> captor = ArgumentCaptor.forClass(HttpEntity.class);
        verify(restTemplate).exchange(anyString(), eq(HttpMethod.POST), captor.capture(), eq(GatewayPushResponse.class));

        HttpEntity<Map<String, Object>> sent = captor.getValue();
        assertThat(sent.getHeaders().getFirst("X-Gateway-Token")).isEqualTo("test-mesh-token");
        assertThat(sent.getHeaders().getFirst("X-Tenant-ID")).isEqualTo("ops");
        Map<String, Object> body = sent.getBody();
        assertThat(body).isNotNull();
        assertThat(body.get("title")).isEqualTo("[URGENT] Work Order #WO-2026-01");
        assertThat(body.get("body").toString()).contains("Bandung Utara");
        assertThat(body.get("silent")).isEqualTo(false);
        assertThat(body.get("deepLink")).isEqualTo("k2netfield://field?tab=work-orders&taskId=" + taskId);

        // Stale UNREGISTERED token must be cleared automatically
        assertThat(androidDev.getPushToken()).isNull();
        verify(deviceRepository).save(androidDev);
    }

    @Test
    void dispatchTaskAssigned_skipsDuplicateWithin60sRedisDedupWindow() {
        UUID taskId = UUID.randomUUID();
        when(packageSubscriptionService.hasActiveFeature(orgId, FieldOpsService.FIELD_TECH_FEATURE_KEY)).thenReturn(true);
        when(stringRedisTemplate.opsForValue()).thenReturn(valueOps);
        when(valueOps.setIfAbsent(contains("task:" + taskId), eq("1"), eq(Duration.ofSeconds(60))))
                .thenReturn(false);

        service.dispatchTaskAssignedAsync(new TaskPushSnapshot(
                orgId, "ops", projectId, taskId, "#WO-DUP", "HIGH", userId.toString()
        ));

        verifyNoInteractions(deviceRepository);
        verifyNoInteractions(restTemplate);
    }

    @Test
    @SuppressWarnings("unchecked")
    void sendSilentRemoteWipePush_sendsSilentBackgroundSecurityCommand() {
        FieldDeviceToken iosDev = FieldDeviceToken.builder()
                .id(UUID.randomUUID())
                .organization(org)
                .userId(userId)
                .platform("IOS")
                .deviceName("iPhone 15")
                .pushToken("apns-token-xyz999")
                .build();
        when(restTemplate.exchange(anyString(), eq(HttpMethod.POST), any(HttpEntity.class), eq(GatewayPushResponse.class)))
                .thenReturn(ResponseEntity.ok(new GatewayPushResponse("dry-run", 1, 0, List.of(), List.of())));

        service.sendSilentRemoteWipePush(org, iosDev, "Device reported lost");

        ArgumentCaptor<HttpEntity<Map<String, Object>>> captor = ArgumentCaptor.forClass(HttpEntity.class);
        verify(restTemplate).exchange(anyString(), eq(HttpMethod.POST), captor.capture(), eq(GatewayPushResponse.class));
        Map<String, Object> payload = captor.getValue().getBody();
        assertThat(payload).isNotNull();
        assertThat(payload.get("silent")).isEqualTo(true);
        assertThat(payload.get("title")).isEqualTo("");
        Map<String, String> data = (Map<String, String>) payload.get("data");
        assertThat(data.get("type")).isEqualTo("DEVICE_REVOKED_WIPE");
        assertThat(data.get("deviceId")).isEqualTo(iosDev.getId().toString());
    }

    @Test
    void dispatchCriticalOutage_honorsStrictProjectIsolation() {
        UUID outageId = UUID.randomUUID();
        UUID memberUserId = UUID.randomUUID();
        when(packageSubscriptionService.hasActiveFeature(orgId, FieldOpsService.FIELD_TECH_FEATURE_KEY)).thenReturn(true);
        when(stringRedisTemplate.opsForValue()).thenReturn(valueOps);
        when(valueOps.setIfAbsent(anyString(), eq("1"), any(Duration.class))).thenReturn(true);

        User memberUser = User.builder().id(memberUserId).email("tech-a@ops.id").build();
        ProjectMember pm = ProjectMember.builder().id(UUID.randomUUID()).user(memberUser).build();
        when(projectMemberRepository.findByOrganizationIdAndProjectId(orgId, projectId)).thenReturn(List.of(pm));

        FieldDeviceToken memberDevice = FieldDeviceToken.builder()
                .id(UUID.randomUUID()).organization(org).userId(memberUserId)
                .platform("ANDROID").pushToken("fcm-member-tok").build();
        when(deviceRepository.findByOrganizationIdAndUserIdInAndRevokedAtIsNullAndPushTokenIsNotNull(
                eq(orgId), argThat(set -> set.size() == 1 && set.contains(memberUserId))
        )).thenReturn(List.of(memberDevice));
        when(restTemplate.exchange(anyString(), eq(HttpMethod.POST), any(HttpEntity.class), eq(GatewayPushResponse.class)))
                .thenReturn(ResponseEntity.ok(new GatewayPushResponse("dry-run", 1, 0, List.of(), List.of())));

        service.dispatchCriticalOutageAsync(new OutagePushSnapshot(
                orgId, "ops", true, projectId, "Cluster Timur",
                outageId, "CRITICAL", "ODP", "ODP-TMR-01", 24
        ));

        // Must NEVER query org-wide members when strictProjectIsolation is true
        verifyNoInteractions(organizationMemberRepository);
        verify(restTemplate).exchange(anyString(), eq(HttpMethod.POST), any(HttpEntity.class), eq(GatewayPushResponse.class));
    }

    @Test
    void sendTestPushToDevice_returnsStructuredDryRunAndRejectsRevokedOrMissingToken() {
        FieldDeviceToken revoked = FieldDeviceToken.builder()
                .id(UUID.randomUUID()).organization(org).userId(userId)
                .platform("ANDROID").deviceName("Old Phone").pushToken("tok")
                .revokedAt(OffsetDateTime.now(ZoneOffset.UTC)).build();
        FieldPushTestResultDto revokedRes = service.sendTestPushToDevice(org, revoked);
        assertThat(revokedRes.status()).isEqualTo("BLOCKED");

        FieldDeviceToken noToken = FieldDeviceToken.builder()
                .id(UUID.randomUUID()).organization(org).userId(userId)
                .platform("ANDROID").deviceName("No Token Phone").pushToken(null).build();
        FieldPushTestResultDto noTokenRes = service.sendTestPushToDevice(org, noToken);
        assertThat(noTokenRes.status()).isEqualTo("NO_TOKEN");

        FieldDeviceToken active = FieldDeviceToken.builder()
                .id(UUID.randomUUID()).organization(org).userId(userId)
                .platform("ANDROID").deviceName("Pixel 9").pushToken("fcm-active-123456").build();
        when(restTemplate.exchange(anyString(), eq(HttpMethod.POST), any(HttpEntity.class), eq(GatewayPushResponse.class)))
                .thenReturn(ResponseEntity.ok(new GatewayPushResponse(
                        "dry-run", 1, 0, List.of(),
                        List.of(new GatewayPushTargetResult("ANDROID", "fcm-ac...3456", "DRY_RUN", "FCM_V1_DRY_RUN", null))
                )));
        FieldPushTestResultDto okRes = service.sendTestPushToDevice(org, active);
        assertThat(okRes.mode()).isEqualTo("dry-run");
        assertThat(okRes.status()).isEqualTo("DRY_RUN");
        assertThat(okRes.deliveredCount()).isEqualTo(1);
    }

    @Test
    void strictIsolationHelper_readsCanonicalOrganizationConfig() {
        OrganizationConfig cfg = OrganizationConfig.builder()
                .configKey(ProjectMemberController.STRICT_ISOLATION_CONFIG_KEY)
                .configValue("true")
                .isActive(true)
                .build();
        when(organizationConfigRepository.findByOrganizationIdAndConfigKeyIgnoreCase(
                orgId, ProjectMemberController.STRICT_ISOLATION_CONFIG_KEY
        )).thenReturn(Optional.of(cfg));

        Boolean result = ReflectionTestUtils.invokeMethod(service, "isStrictProjectIsolationEnabled", orgId);
        assertThat(result).isTrue();
    }
}
