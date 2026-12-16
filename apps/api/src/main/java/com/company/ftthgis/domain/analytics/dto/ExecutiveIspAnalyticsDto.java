package com.company.ftthgis.domain.analytics.dto;

import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.math.BigDecimal;
import java.util.List;
import java.util.UUID;

@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class ExecutiveIspAnalyticsDto {
    private String billingPeriod;

    // Commercial & Financial KPIs
    private int activeSubscribers;
    private int isolatedSubscribers;
    private int terminatedSubscribers;
    private int totalSubscriptions;
    private BigDecimal mrrIdr;
    private BigDecimal arpuIdr;
    private BigDecimal churnRatePercent;

    // Billing & Collection KPIs for selected billingPeriod
    private int periodInvoiceCount;
    private BigDecimal periodInvoicedIdr;
    private BigDecimal periodCollectedIdr;
    private BigDecimal overdueExposureIdr;
    private BigDecimal collectionRatioPercent;

    // OSP Expansion & Take-Up Rate
    private long totalHomepasses;
    private int totalOdpUsedPorts;
    private int totalOdpTotalPorts;
    private BigDecimal takeUpRatePercent;
    private BigDecimal odpUtilizationPercent;

    // Reliability, Upstream Backbone & Warehouse Assets
    private int activeOutages;
    private int activeIotAlarms;
    private long totalUpstreamCapacityMbps;
    private int establishedUpstreamPeers;
    private int totalUpstreamPeers;
    private BigDecimal monthlyUpstreamCostIdr;
    private BigDecimal estimatedGrossMarginIdr;
    private BigDecimal warehouseValuationIdr;
    private int installedOntCount;

    // Trend (last 6 months invoiced vs collected)
    private List<MonthlyRevenuePoint> revenueTrend;

    // Per-POP / Project Breakdown
    private List<ProjectBreakdownRow> projectBreakdown;

    @Data
    @Builder
    @NoArgsConstructor
    @AllArgsConstructor
    public static class MonthlyRevenuePoint {
        private String period;
        private BigDecimal invoicedIdr;
        private BigDecimal collectedIdr;
        private BigDecimal collectionRatioPercent;
    }

    @Data
    @Builder
    @NoArgsConstructor
    @AllArgsConstructor
    public static class ProjectBreakdownRow {
        private UUID projectId;
        private String projectName;
        private int popCount;
        private long homepassCount;
        private int activeSubscribers;
        private BigDecimal takeUpRatePercent;
        private int odpUsedPorts;
        private int odpTotalPorts;
        private BigDecimal odpUtilizationPercent;
        private BigDecimal mrrIdr;
        private int activeOutages;
        private int activeIotAlarms;
    }
}
