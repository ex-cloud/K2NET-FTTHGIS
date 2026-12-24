package com.company.ftthgis.domain.ai.service;

import com.fasterxml.jackson.databind.ObjectMapper;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.stereotype.Service;

import java.util.LinkedHashMap;
import java.util.Map;
import java.util.UUID;

/**
 * Non-blocking durable event publisher for 3-Layer Tenant Auto-RAG (ADR-0045 / V122).
 * Pushes JSON jobs to Redis list {@code k2net:ai:index:queue} consumed via BRPOP by gateway-ai:5012.
 * Safe in unit tests and degraded Redis environments (never fails operational transactions).
 */
@Service
@Slf4j
public class AiKnowledgeEventPublisher {

    public static final String INDEX_QUEUE_KEY = "k2net:ai:index:queue";

    private final ObjectMapper objectMapper;
    private final StringRedisTemplate stringRedisTemplate;

    @Autowired
    public AiKnowledgeEventPublisher(
            @Autowired(required = false) ObjectMapper objectMapper,
            @Autowired(required = false) StringRedisTemplate stringRedisTemplate
    ) {
        this.objectMapper = objectMapper != null ? objectMapper : new ObjectMapper();
        this.stringRedisTemplate = stringRedisTemplate;
    }

    public void publishFileUpsert(UUID organizationId, String objectKey, UUID projectId) {
        publish("UPSERT", organizationId, "FILE_MANAGER", objectKey, projectId);
    }

    public void publishFileDelete(UUID organizationId, String objectKey) {
        publish("DELETE", organizationId, "FILE_MANAGER", objectKey, null);
    }

    public void publishComplianceUpsert(UUID organizationId, UUID complianceDocId) {
        if (complianceDocId == null) return;
        publish("UPSERT", organizationId, "COMPLIANCE_DOC", complianceDocId.toString(), null);
    }

    public void publishComplianceDelete(UUID organizationId, UUID complianceDocId) {
        if (complianceDocId == null) return;
        publish("DELETE", organizationId, "COMPLIANCE_DOC", complianceDocId.toString(), null);
    }

    public void publishIncidentResolved(UUID organizationId, UUID projectId, String sourceRef) {
        publish("UPSERT", organizationId, "INCIDENT_MEMORY", sourceRef, projectId);
    }

    public void publish(String action, UUID organizationId, String sourceType, String sourceRef, UUID projectId) {
        if (stringRedisTemplate == null || organizationId == null || sourceType == null || sourceRef == null) {
            return;
        }
        try {
            Map<String, Object> payload = new LinkedHashMap<>();
            payload.put("action", action);
            payload.put("tenant_id", organizationId.toString());
            payload.put("source_type", sourceType);
            payload.put("source_ref", sourceRef);
            if (projectId != null) {
                payload.put("project_id", projectId.toString());
            }
            String json = objectMapper.writeValueAsString(payload);
            stringRedisTemplate.opsForList().leftPush(INDEX_QUEUE_KEY, json);
        } catch (Exception ex) {
            log.debug("Non-blocking AI index event publish skipped ({} {}): {}", action, sourceType, ex.getMessage());
        }
    }
}
