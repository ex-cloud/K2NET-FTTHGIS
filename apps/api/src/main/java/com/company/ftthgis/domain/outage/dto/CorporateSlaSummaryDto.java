package com.company.ftthgis.domain.outage.dto;

import lombok.*;

import java.math.BigDecimal;
import java.util.List;
import java.util.UUID;

@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class CorporateSlaSummaryDto {
    private UUID projectId;
    private String billingPeriod; // YYYY-MM
    private long totalMinutesInPeriod;
    private int totalMonitoredSubscribers;
    private int corporateSubscribersCount;
    private int meetingSlaCount;
    private int breachedSlaCount;
    private BigDecimal averageUptimePercent;
    private int totalOutageIncidentsInPeriod;
    private List<SubscriberSlaItem> items;

    @Getter
    @Setter
    @NoArgsConstructor
    @AllArgsConstructor
    @Builder
    public static class SubscriberSlaItem {
        private UUID subscriptionId;
        private UUID customerId;
        private String customerCode;
        private String customerName;
        private String contractNumber;
        private String planName;
        private String planType;
        private boolean corporate;
        private BigDecimal slaTargetPercent;
        private long downtimeMinutes;
        private int outageCount;
        private BigDecimal achievedUptimePercent;
        private String complianceStatus; // MEETING_SLA | BREACHED
    }
}
