package com.company.ftthgis.domain.cad.dto;

import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.util.List;
import java.util.UUID;

public final class CadSpatialAutomationDto {

    private CadSpatialAutomationDto() {}

    @Data
    @Builder
    @NoArgsConstructor
    @AllArgsConstructor
    public static class SnapRouteRequest {
        private UUID projectId;
        private List<double[]> coordinates;
        private String profile;
    }

    @Data
    @Builder
    @NoArgsConstructor
    @AllArgsConstructor
    public static class SnapRouteResponse {
        private boolean snapped;
        private String provider;
        private List<double[]> coordinates;
        private double distanceMeters;
        private String warning;
    }

    @Data
    @Builder
    @NoArgsConstructor
    @AllArgsConstructor
    public static class RedlineGeometryRequest {
        private UUID projectId;
        /** POP | POLE | CLOSURE | HOMEPASS | ODC | ODP | OLT | CUSTOMER | CABLE */
        private String assetType;
        private UUID assetId;
        private Double lng;
        private Double lat;
        private List<double[]> coordinates;
    }

    @Data
    @Builder
    @NoArgsConstructor
    @AllArgsConstructor
    public static class RedlineGeometryResponse {
        private UUID assetId;
        private String assetType;
        private String code;
        private Double lng;
        private Double lat;
        private Double lengthMeters;
    }

    @Data
    @Builder
    @NoArgsConstructor
    @AllArgsConstructor
    public static class SplitCableRequest {
        private UUID projectId;
        private UUID cableId;
        private Double splitLng;
        private Double splitLat;
        private String closureCode;
        private String closureName;
        private String closureType;
    }

    @Data
    @Builder
    @NoArgsConstructor
    @AllArgsConstructor
    public static class SplitCableResponse {
        private UUID originalCableId;
        private String originalCableCode;
        private double segmentAMeters;
        private UUID newCableId;
        private String newCableCode;
        private double segmentBMeters;
        private UUID closureId;
        private String closureCode;
    }

    @Data
    @Builder
    @NoArgsConstructor
    @AllArgsConstructor
    public static class GeocodeResponse {
        private double lat;
        private double lng;
        private String formattedAddress;
        private String provider;
    }
}
