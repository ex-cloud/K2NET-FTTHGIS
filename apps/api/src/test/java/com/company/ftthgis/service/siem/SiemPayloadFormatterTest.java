package com.company.ftthgis.service.siem;

import com.company.ftthgis.domain.tenant.entity.SiemTargetFormat;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import java.util.Map;

import static org.junit.jupiter.api.Assertions.*;

class SiemPayloadFormatterTest {

    private final ObjectMapper objectMapper = new ObjectMapper();
    private final SiemPayloadFormatter formatter = new SiemPayloadFormatter(objectMapper);

    private SiemPayloadFormatter.SiemEventEnvelope sampleEnvelope() {
        return new SiemPayloadFormatter.SiemEventEnvelope(
                "evt_1234567890",
                "2026-11-26T10:00:00Z",
                1795687200L,
                "ops",
                "K2NET Operations",
                "SECURITY_SESSION_HIJACK_DETECTED",
                "SECURITY",
                "CRITICAL",
                "admin@kdua.net",
                "owner",
                "203.0.113.45",
                "USER_SESSION",
                "sess-abc",
                Map.of("reason", "country_mismatch")
        );
    }

    @Test
    @DisplayName("Formats GENERIC_JSON envelope with tenant, event, actor, and resource")
    void testGenericJson() throws Exception {
        String json = formatter.format(SiemTargetFormat.GENERIC_JSON, sampleEnvelope());
        JsonNode node = objectMapper.readTree(json);
        assertEquals("1.0", node.get("schemaVersion").asText());
        assertEquals("ops", node.get("tenant").get("slug").asText());
        assertEquals("SECURITY_SESSION_HIJACK_DETECTED", node.get("event").get("action").asText());
        assertEquals("CRITICAL", node.get("event").get("severity").asText());
        assertEquals("admin@kdua.net", node.get("actor").get("id").asText());
    }

    @Test
    @DisplayName("Formats SLACK Block Kit payload")
    void testSlackFormat() throws Exception {
        String json = formatter.format(SiemTargetFormat.SLACK, sampleEnvelope());
        JsonNode node = objectMapper.readTree(json);
        assertTrue(node.get("text").asText().contains("SECURITY_SESSION_HIJACK_DETECTED"));
        assertTrue(node.get("blocks").isArray());
        assertEquals(3, node.get("blocks").size());
    }

    @Test
    @DisplayName("Formats MS_TEAMS AdaptiveCard v1.4 payload")
    void testTeamsFormat() throws Exception {
        String json = formatter.format(SiemTargetFormat.MS_TEAMS, sampleEnvelope());
        JsonNode node = objectMapper.readTree(json);
        assertEquals("message", node.get("type").asText());
        JsonNode card = node.get("attachments").get(0).get("content");
        assertEquals("AdaptiveCard", card.get("type").asText());
        assertEquals("1.4", card.get("version").asText());
    }

    @Test
    @DisplayName("Formats WAZUH_ECS 8.11 schema with ECS severity mapping")
    void testWazuhEcsFormat() throws Exception {
        String json = formatter.format(SiemTargetFormat.WAZUH_ECS, sampleEnvelope());
        JsonNode node = objectMapper.readTree(json);
        assertEquals("8.11.0", node.get("ecs").get("version").asText());
        assertEquals(90, node.get("event").get("severity").asInt());
        assertEquals("203.0.113.45", node.get("source").get("ip").asText());
        assertEquals("ops", node.get("organization").get("id").asText());
    }

    @Test
    @DisplayName("Formats SPLUNK_HEC envelope with epoch time and embedded event")
    void testSplunkHecFormat() throws Exception {
        String json = formatter.format(SiemTargetFormat.SPLUNK_HEC, sampleEnvelope());
        JsonNode node = objectMapper.readTree(json);
        assertEquals(1795687200L, node.get("time").asLong());
        assertEquals("k2net:security-audit", node.get("source").asText());
        assertEquals("SECURITY_SESSION_HIJACK_DETECTED", node.get("event").get("event").get("action").asText());
    }

    @Test
    @DisplayName("Formats CEF (Common Event Format) line with vendor, product, severity 9, and escaped extensions")
    void testCefFormat() {
        String line = formatter.format(SiemTargetFormat.CEF, sampleEnvelope());
        assertTrue(line.startsWith("CEF:0|K2NET|FTTH-GIS|1.0|SECURITY_SESSION_HIJACK_DETECTED|SECURITY_SESSION_HIJACK_DETECTED|9|"));
        assertTrue(line.contains("src=203.0.113.45"));
        assertTrue(line.contains("suser=admin@kdua.net"));
        assertTrue(line.contains("cs1=ops"));
        assertTrue(line.contains("externalId=evt_1234567890"));
        assertFalse(line.contains("\n"));
    }

    @Test
    @DisplayName("Formats SYSLOG_RFC5424 line with PRI <82>, timestamp, structured data [k2net@55555 ...], and message")
    void testSyslogRfc5424Format() {
        String line = formatter.format(SiemTargetFormat.SYSLOG_RFC5424, sampleEnvelope());
        // Facility 10 (authpriv) * 8 + Severity 2 (critical) = 82
        assertTrue(line.startsWith("<82>1 2026-11-26T10:00:00Z k2net-ftth-gis ops - evt_1234567890 "));
        assertTrue(line.contains("[k2net@55555 action=\"SECURITY_SESSION_HIJACK_DETECTED\" category=\"SECURITY\" severity=\"CRITICAL\" actor=\"admin@kdua.net\" role=\"owner\" ip=\"203.0.113.45\" resource=\"USER_SESSION:sess-abc\"]"));
        assertTrue(line.contains("SECURITY_SESSION_HIJACK_DETECTED by admin@kdua.net on USER_SESSION:sess-abc"));
        assertFalse(line.contains("\n"));
    }

    @Test
    @DisplayName("Formats forensic batch exports (JSONL, CEF, SYSLOG_RFC5424, CSV with formula-injection neutralization) and SHA-256 digest")
    void testForensicBatchAndSha256() {
        SiemPayloadFormatter.SiemEventEnvelope formulaEvent = new SiemPayloadFormatter.SiemEventEnvelope(
                "evt_csv_1",
                "2026-12-19T06:00:00Z",
                1797660000L,
                "ops",
                "K2NET Operations",
                "=CMD|' /C calc'!A0",
                "SECURITY",
                "WARNING",
                "+admin@kdua.net",
                "owner",
                "198.51.100.10",
                "PROJECT",
                "@proj-1",
                Map.of()
        );

        String csv = formatter.formatForensicBatch("CSV", java.util.List.of(formulaEvent));
        assertTrue(csv.startsWith("event_id,occurred_at,tenant_slug,category,severity,action,actor_id,actor_role,actor_ip,resource_type,resource_id\n"));
        // Leading =, +, @ must be neutralized with leading single quote
        assertTrue(csv.contains("\"'=CMD|' /C calc'!A0\"") || csv.contains("'=CMD|' /C calc'!A0"));
        assertTrue(csv.contains("'+admin@kdua.net"));
        assertTrue(csv.contains("'@proj-1"));

        String cefBatch = formatter.formatForensicBatch("CEF", java.util.List.of(sampleEnvelope()));
        assertTrue(cefBatch.startsWith("CEF:0|K2NET|FTTH-GIS|1.0|"));

        String jsonlBatch = formatter.formatForensicBatch("JSONL", java.util.List.of(sampleEnvelope()));
        assertTrue(jsonlBatch.contains("\"schemaVersion\":\"1.0\""));

        String sha = formatter.sha256Hex(jsonlBatch);
        assertEquals(64, sha.length());
        assertEquals(sha, formatter.sha256Hex(jsonlBatch));
    }
}
