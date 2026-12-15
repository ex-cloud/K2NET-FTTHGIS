package com.company.ftthgis.domain.outage.dto;

import lombok.*;

import java.util.List;
import java.util.UUID;

@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class OutageImpactSimulationDto {
    private UUID projectId;
    private String rootAssetType;
    private UUID rootAssetId;
    private String rootAssetCode;
    private String rootAssetName;
    private int impactedOltCount;
    private int impactedOdcCount;
    private int impactedOdpCount;
    private int affectedCustomersCount;
    private int affectedCorporateCount;
    private int recipientsWithPhoneCount;
    private List<ImpactedSubscriberRow> affectedSubscribers;

    @Getter
    @Setter
    @NoArgsConstructor
    @AllArgsConstructor
    @Builder
    public static class ImpactedSubscriberRow {
        private UUID customerId;
        private String customerCode;
        private String customerName;
        private String phone;
        private String odpCode;
        private String contractNumber;
        private String planName;
        private String planType;
        private boolean corporate;
        private String subscriptionStatus;
    }
}
