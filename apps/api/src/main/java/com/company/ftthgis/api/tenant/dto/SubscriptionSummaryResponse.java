package com.company.ftthgis.api.tenant.dto;

import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.math.BigDecimal;
import java.time.LocalDateTime;

@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class SubscriptionSummaryResponse {
    private String orgId;
    private String orgName;
    private String orgSlug;
    private String status;
    private String planTier;
    private String planName;
    private BigDecimal planPrice;
    private String planCycle;

    // Hardware Quotas & Live Usage
    private int maxProjects;
    private int usedProjects;
    private int effectiveMaxProjects;
    private int archivedProjects;
    private int maxArchivedProjects;
    private int maxMembers;
    private int usedMembers;
    private int effectiveMaxMembers;

    // Deprecated fields kept for backward compatibility with studio-admin
    private int maxOlts;
    private int usedOlts;
    private int maxOdps;
    private int usedOdps;
    private int maxStorageGb;
    private double usedStorageGb;
    private double usedCableKm;
    private int apiRateLimitMax;
    private int apiRateLimitUsed;
    private long apiRequests24h;

    // Emergency Quota Booster
    private boolean isBoosterActive;
    private int boosterOlts;
    private int boosterOdps;
    private LocalDateTime boosterExpiresAt;
    private long boosterDaysRemaining;
    private int effectiveMaxOlts;
    private int effectiveMaxOdps;
    private int maxOdcs;
    private int usedOdcs;
    private int effectiveMaxOdcs;
    private int maxCustomers;
    private int usedCustomers;
    private int effectiveMaxCustomers;
    private int maxPops;
    private int usedPops;
    private int effectiveMaxPops;
    private int packageBoosterPops;
    private int maxRadiusNas;
    private int usedRadiusNas;
    private int effectiveMaxRadiusNas;
    private int packageBoosterRadiusNas;

    // Lifecycle & Dunning
    private LocalDateTime trialExpiresAt;
    private boolean isTrialExpired;
    private long trialDaysRemaining;
    private LocalDateTime gracePeriodUntil;
    private int dunningLevel;
    private boolean isOverQuota;
    private boolean isSoftLocked;

    // Feature Entitlements
    private boolean hasApiAccess;
    private boolean hasSso;
}
