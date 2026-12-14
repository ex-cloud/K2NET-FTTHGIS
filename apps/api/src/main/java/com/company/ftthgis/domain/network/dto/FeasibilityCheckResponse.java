package com.company.ftthgis.domain.network.dto;

import lombok.*;

import java.util.List;
import java.util.UUID;

@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class FeasibilityCheckResponse {
    private String feasibilityStatus; // FEASIBLE, MARGINAL_SIGNAL, PORT_FULL, OUT_OF_COVERAGE
    private UUID nearestOdpId;
    private String nearestOdpCode;
    private String parentOdcCode;
    private Double distanceMeters;
    private Integer freePorts;
    private Integer totalPorts;
    private Double estimatedOltTxDbm;
    private Double estimatedFiberLossDb;
    private Double estimatedSplitterAndConnectorLossDb;
    private Double estimatedRxDbm;
    private Double signalThresholdDbm;
    private UUID savedHomepassId;
    private List<CandidateOdp> candidates;

    @Getter
    @Setter
    @NoArgsConstructor
    @AllArgsConstructor
    @Builder
    public static class CandidateOdp {
        private UUID odpId;
        private String odpCode;
        private Double distanceMeters;
        private Integer freePorts;
        private Integer totalPorts;
        private Double estimatedRxDbm;
        private String status;
    }
}
