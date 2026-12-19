package com.company.ftthgis.domain.wholesale.dto;

import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.UUID;

public final class WholesaleLeaseDtos {

    private WholesaleLeaseDtos() {
    }

    @Data
    @Builder
    @NoArgsConstructor
    @AllArgsConstructor
    public static class WholesaleSummaryDto {
        private boolean entitled;
        private long totalLeases;
        private long activeLeases;
        private long totalLeasedCores;
        private double totalLeasedSpanKm;
        private BigDecimal totalMonthlyMrrIdr;
        private BigDecimal totalOtcIdr;
    }

    @Data
    @Builder
    @NoArgsConstructor
    @AllArgsConstructor
    public static class WholesaleCoreAllocationDto {
        private UUID id;
        private UUID leaseId;
        private UUID cableId;
        private String cableCode;
        private Double cableLengthMeters;
        private UUID fiberCoreId;
        private Integer coreNumber;
        private String tubeColor;
        private String coreColor;
        private String coreStatus;
        private OffsetDateTime allocatedAt;
        private String allocatedBy;
    }

    @Data
    @Builder
    @NoArgsConstructor
    @AllArgsConstructor
    public static class WholesaleLeaseDto {
        private UUID id;
        private UUID projectId;
        private String contractNumber;
        private String lesseeCompanyName;
        private String lesseeContactName;
        private String lesseeContactEmail;
        private String lesseeContactPhone;
        private String leaseType;
        private Double ductSpaceMeters;
        private String aEndLabel;
        private String zEndLabel;
        private BigDecimal slaAvailabilityPct;
        private BigDecimal monthlyRecurringIdr;
        private BigDecimal otcIdr;
        private LocalDate startDate;
        private LocalDate endDate;
        private String status;
        private String notes;
        private int allocatedCoreCount;
        private double leasedSpanKm;
        private List<WholesaleCoreAllocationDto> allocatedCores;
        private OffsetDateTime createdAt;
        private String createdBy;
        private OffsetDateTime updatedAt;
    }

    @Data
    @Builder
    @NoArgsConstructor
    @AllArgsConstructor
    public static class UpsertWholesaleLeaseRequest {
        private UUID projectId;
        private String contractNumber;
        private String lesseeCompanyName;
        private String lesseeContactName;
        private String lesseeContactEmail;
        private String lesseeContactPhone;
        private String leaseType;
        private Double ductSpaceMeters;
        private String aEndLabel;
        private String zEndLabel;
        private BigDecimal slaAvailabilityPct;
        private BigDecimal monthlyRecurringIdr;
        private BigDecimal otcIdr;
        private LocalDate startDate;
        private LocalDate endDate;
        private String status;
        private String notes;
        // Optional initial core lock on creation
        private UUID initialCableId;
        private List<Integer> initialCoreNumbers;
    }

    @Data
    @Builder
    @NoArgsConstructor
    @AllArgsConstructor
    public static class AllocateCoresRequest {
        private UUID cableId;
        private List<Integer> coreNumbers;
    }

    @Data
    @Builder
    @NoArgsConstructor
    @AllArgsConstructor
    public static class ReleaseCoresRequest {
        private List<UUID> allocationIds;
        private String reason;
    }

    @Data
    @Builder
    @NoArgsConstructor
    @AllArgsConstructor
    public static class WholesaleCableSummaryDto {
        private UUID id;
        private UUID projectId;
        private String code;
        private Integer fiberCount;
        private Double lengthMeters;
        private String status;
        private int totalCores;
        private int availableCores;
        private int leasedCores;
        private int usedCores;
        private int brokenCores;
        private int activeLeaseCount;
    }

    @Data
    @Builder
    @NoArgsConstructor
    @AllArgsConstructor
    public static class Tia598CoreCellDto {
        private UUID fiberCoreId;
        private Integer coreNumber;
        private Integer tubeIndex;
        private String tubeColor;
        private String coreColor;
        private String status; // AVAILABLE, LEASED, USED, RESERVED, BROKEN
        private Double attenuationDb;
        private UUID leaseId;
        private String contractNumber;
        private String lesseeCompanyName;
        private UUID allocationId;
    }

    @Data
    @Builder
    @NoArgsConstructor
    @AllArgsConstructor
    public static class AffectedLeaseItem {
        private UUID leaseId;
        private String contractNumber;
        private String lesseeCompanyName;
        private String lesseeContactEmail;
        private String lesseeContactPhone;
        private BigDecimal slaAvailabilityPct;
        private BigDecimal monthlyRecurringIdr;
        private List<Integer> affectedCoreNumbers;
    }

    @Data
    @Builder
    @NoArgsConstructor
    @AllArgsConstructor
    public static class BackboneOutageImpactDto {
        private UUID cableId;
        private String cableCode;
        private Integer fiberCount;
        private Double lengthMeters;
        private int impactedLeaseCount;
        private int impactedCoreCount;
        private BigDecimal impactedMonthlyMrrIdr;
        private List<AffectedLeaseItem> affectedLeases;
    }
}
