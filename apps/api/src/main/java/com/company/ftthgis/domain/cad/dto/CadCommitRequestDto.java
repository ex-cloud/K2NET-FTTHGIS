package com.company.ftthgis.domain.cad.dto;

import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.math.BigDecimal;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class CadCommitRequestDto {

    @Builder.Default
    private List<CadDraftNodePayload> nodes = new ArrayList<>();

    @Builder.Default
    private List<CadDraftCablePayload> cables = new ArrayList<>();

    @Builder.Default
    private List<CadDraftMovePayload> moves = new ArrayList<>();

    @Builder.Default
    private List<CadDraftSplitPayload> splits = new ArrayList<>();

    @Builder.Default
    private List<CadDraftZonePayload> zones = new ArrayList<>();

    @Builder.Default
    private List<CadDraftAnnotationPayload> annotations = new ArrayList<>();

    @Data
    @Builder
    @NoArgsConstructor
    @AllArgsConstructor
    public static class CadDraftNodePayload {
        private String clientTempId;
        /** POP | POLE | CLOSURE | ODC | ODP | HOMEPASS */
        private String kind;
        private String code;
        private String name;
        private Double lng;
        private Double lat;
        private String status;
        private String address;
        private String notes;
        /** Parent reference — can be a real UUID string OR another item's clientTempId in the same batch. */
        private String parentRefId;
        private String parentRefCode;
        // ODC / ODP / Pole / Closure / Homepass / POP specific optional attributes
        private Integer capacity;
        private Integer totalPort;
        private String ownershipType;
        private String structureType;
        private Double heightMeters;
        private String closureType;
        private Integer coreCapacity;
        private String buildingType;
        private String siteType;
        private Integer rackCount;
        private Integer odfPortCapacity;
    }

    @Data
    @Builder
    @NoArgsConstructor
    @AllArgsConstructor
    public static class CadDraftCablePayload {
        private String clientTempId;
        private String code;
        /** FEEDER | DISTRIBUTION | DROP */
        private String cableType;
        private Integer fiberCount;
        private Double lengthMeters;
        private String status;
        private String fromRefCode;
        private String toRefCode;
        private String notes;
        private List<double[]> coordinates;
    }

    @Data
    @Builder
    @NoArgsConstructor
    @AllArgsConstructor
    public static class CadDraftMovePayload {
        private String clientTempId;
        private UUID assetId;
        /** POP | POLE | CLOSURE | HOMEPASS | ODC | ODP | OLT | CUSTOMER | ANNOTATION | CABLE | ZONE */
        private String assetType;
        private String code;
        private Double lng;
        private Double lat;
        /** Optional full polyline/polygon coordinates for CABLE or ZONE geometry updates. */
        private List<double[]> coordinates;
    }

    @Data
    @Builder
    @NoArgsConstructor
    @AllArgsConstructor
    public static class CadDraftSplitPayload {
        private String clientTempId;
        private UUID cableId;
        private Double splitLng;
        private Double splitLat;
        private String closureCode;
        private String closureType;
    }

    @Data
    @Builder
    @NoArgsConstructor
    @AllArgsConstructor
    public static class CadDraftZonePayload {
        private String clientTempId;
        private String code;
        private String name;
        private String zoneType;
        private String fillColor;
        private Double areaSqm;
        private Double perimeterM;
        private List<double[]> coordinates;
        private String notes;
    }

    @Data
    @Builder
    @NoArgsConstructor
    @AllArgsConstructor
    public static class CadDraftAnnotationPayload {
        private String clientTempId;
        private String code;
        private String title;
        private String body;
        private String category;
        private String photoObjectKey;
        private Double lng;
        private Double lat;
    }

    @Data
    @Builder
    @NoArgsConstructor
    @AllArgsConstructor
    public static class CadDraftSaveRequest {
        private String draftJson;
        private Integer plannedNodesCount;
        private Integer plannedCablesCount;
        private BigDecimal plannedLengthMeters;
        private BigDecimal estimatedBoqIdr;
        /** Optional optimistic lock timestamp (from last pull/fetch); returns 409 if server draft is newer. */
        private LocalDateTime expectedUpdatedAt;
    }

    @Data
    @Builder
    @NoArgsConstructor
    @AllArgsConstructor
    public static class CadCommitResultDto {
        private int committedCount;
        @Builder.Default
        private Map<String, UUID> idMap = new LinkedHashMap<>();
        @Builder.Default
        private Map<String, Integer> createdByType = new LinkedHashMap<>();
        private CadDesignWorkspaceDto workspace;
    }
}
