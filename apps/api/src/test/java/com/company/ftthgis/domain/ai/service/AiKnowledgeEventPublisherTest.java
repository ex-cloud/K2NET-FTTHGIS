package com.company.ftthgis.domain.ai.service;

import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.data.redis.core.ListOperations;
import org.springframework.data.redis.core.StringRedisTemplate;

import java.util.Map;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatCode;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.*;

class AiKnowledgeEventPublisherTest {

    @Test
    @SuppressWarnings("unchecked")
    void shouldPushDurableEventsToRedisQueue() throws Exception {
        StringRedisTemplate redisTemplate = mock(StringRedisTemplate.class);
        ListOperations<String, String> listOps = mock(ListOperations.class);
        when(redisTemplate.opsForList()).thenReturn(listOps);

        ObjectMapper mapper = new ObjectMapper();
        AiKnowledgeEventPublisher publisher = new AiKnowledgeEventPublisher(mapper, redisTemplate);

        UUID orgId = UUID.randomUUID();
        UUID projId = UUID.randomUUID();

        publisher.publishFileUpsert(orgId, "ops/documents/technical/sop.pdf", projId);
        publisher.publishFileDelete(orgId, "ops/documents/technical/sop.pdf");

        ArgumentCaptor<String> payloadCaptor = ArgumentCaptor.forClass(String.class);
        verify(listOps, times(2)).leftPush(eq(AiKnowledgeEventPublisher.INDEX_QUEUE_KEY), payloadCaptor.capture());

        Map<String, Object> upsertEvent = mapper.readValue(payloadCaptor.getAllValues().get(0), Map.class);
        assertThat(upsertEvent.get("action")).isEqualTo("UPSERT");
        assertThat(upsertEvent.get("tenant_id")).isEqualTo(orgId.toString());
        assertThat(upsertEvent.get("source_type")).isEqualTo("FILE_MANAGER");
        assertThat(upsertEvent.get("source_ref")).isEqualTo("ops/documents/technical/sop.pdf");
        assertThat(upsertEvent.get("project_id")).isEqualTo(projId.toString());

        Map<String, Object> deleteEvent = mapper.readValue(payloadCaptor.getAllValues().get(1), Map.class);
        assertThat(deleteEvent.get("action")).isEqualTo("DELETE");
        assertThat(deleteEvent.get("source_type")).isEqualTo("FILE_MANAGER");
    }

    @Test
    void shouldSafelyNoOpWhenRedisIsUnavailable() {
        AiKnowledgeEventPublisher publisher = new AiKnowledgeEventPublisher(new ObjectMapper(), null);
        assertThatCode(() -> {
            publisher.publishFileUpsert(UUID.randomUUID(), "a/b.pdf", null);
            publisher.publishIncidentResolved(UUID.randomUUID(), UUID.randomUUID(), "ticket:123");
            publisher.publishComplianceUpsert(UUID.randomUUID(), UUID.randomUUID());
        }).doesNotThrowAnyException();
    }
}
