package com.company.ftthgis.service;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.jdbc.core.JdbcTemplate;

import java.sql.Timestamp;
import java.time.Instant;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

@ExtendWith(MockitoExtension.class)
class ApiRequestLogRetentionJobTest {

    @Mock private JdbcTemplate jdbcTemplate;

    @Test
    void stopsOnceBatchReturnsFewerThanBatchSize() {
        when(jdbcTemplate.update(anyString(), any(Timestamp.class), eq(100)))
                .thenReturn(100, 100, 42);
        ApiRequestLogRetentionJob job = new ApiRequestLogRetentionJob(jdbcTemplate);
        int deleted = job.purgeOlderThan(Timestamp.from(Instant.now()), 100, 10);
        assertThat(deleted).isEqualTo(242);
        verify(jdbcTemplate, times(3)).update(anyString(), any(Timestamp.class), eq(100));
    }

    @Test
    void stopsAtMaxBatchesCap() {
        when(jdbcTemplate.update(anyString(), any(Timestamp.class), eq(100)))
                .thenReturn(100);
        ApiRequestLogRetentionJob job = new ApiRequestLogRetentionJob(jdbcTemplate);
        int deleted = job.purgeOlderThan(Timestamp.from(Instant.now()), 100, 3);
        assertThat(deleted).isEqualTo(300);
        verify(jdbcTemplate, times(3)).update(anyString(), any(Timestamp.class), eq(100));
    }
}
