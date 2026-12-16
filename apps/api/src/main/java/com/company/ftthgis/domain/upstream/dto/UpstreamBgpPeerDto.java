package com.company.ftthgis.domain.upstream.dto;

import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.UUID;

@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class UpstreamBgpPeerDto {
    private UUID id;
    private UUID popId;
    private String popCode;
    private String providerName;
    private String peerType;
    private Integer localAsn;
    private Integer remoteAsn;
    private String peerIp;
    private String routerIp;
    private Integer snmpPort;
    /** Write-only on create/update; never returned in responses. */
    private String snmpCommunity;
    private boolean hasSnmpCommunity;
    private Integer interfaceIndex;
    private Integer committedCapacityMbps;
    private Integer burstCapacityMbps;
    private BigDecimal monthlyCostIdr;
    private BigDecimal slaTargetPercent;
    private String bgpState;
    private BigDecimal rxMbps;
    private BigDecimal txMbps;
    private BigDecimal utilizationPercent;
    private BigDecimal latencyMs;
    private BigDecimal packetLossPct;
    private Integer prefixesReceived;
    private String lastErrorMessage;
    private LocalDateTime lastPolledAt;
    private LocalDate contractEndDate;
    private String notes;
    private LocalDateTime updatedAt;
}
