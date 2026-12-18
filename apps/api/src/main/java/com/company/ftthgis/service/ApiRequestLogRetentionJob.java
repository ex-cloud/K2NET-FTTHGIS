package com.company.ftthgis.service;

import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

import java.sql.Timestamp;
import java.time.Instant;
import java.time.temporal.ChronoUnit;

/**
 * Scheduled batched retention worker for {@code api_request_logs} (DB-GAP-06d / BUG-2026-12-05).
 * Deletes expired rows in bounded batches using {@code idx_api_request_logs_created_at} to avoid table locks.
 */
@Component
@RequiredArgsConstructor
@Slf4j
public class ApiRequestLogRetentionJob {

    static final int BATCH_SIZE = 10_000;
    static final int MAX_BATCHES_PER_RUN = 50;

    private static final String DELETE_BATCH_SQL =
            "DELETE FROM api_request_logs WHERE id IN ("
                    + "SELECT id FROM api_request_logs WHERE created_at < ? ORDER BY created_at ASC LIMIT ?"
                    + ")";

    private final JdbcTemplate jdbcTemplate;

    @Value("${app.retention.api-request-logs-days:30}")
    private int retentionDays = 30;

    @Scheduled(cron = "0 30 2 * * *", zone = "Asia/Jakarta")
    public void purgeExpiredLogs() {
        int days = Math.max(retentionDays, 7);
        Timestamp cutoff = Timestamp.from(Instant.now().minus(days, ChronoUnit.DAYS));
        int totalDeleted = purgeOlderThan(cutoff, BATCH_SIZE, MAX_BATCHES_PER_RUN);
        if (totalDeleted > 0) {
            log.info("Purged {} expired api_request_logs rows older than {} days", totalDeleted, days);
        }
    }

    int purgeOlderThan(Timestamp cutoff, int batchSize, int maxBatches) {
        int total = 0;
        for (int i = 0; i < maxBatches; i++) {
            int deleted = jdbcTemplate.update(DELETE_BATCH_SQL, cutoff, batchSize);
            total += deleted;
            if (deleted < batchSize) {
                break;
            }
        }
        return total;
    }
}
