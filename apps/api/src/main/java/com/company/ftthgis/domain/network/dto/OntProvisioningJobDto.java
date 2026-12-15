package com.company.ftthgis.domain.network.dto;

import lombok.*;

import java.math.BigDecimal;
import java.time.LocalDateTime;
import java.util.UUID;

@Data
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class OntProvisioningJobDto {
    private UUID id;
    private UUID projectId;
    private UUID oltId;
    private String oltName;
    private String oltVendor;
    private String oltIpAddress;
    private UUID ponPortId;
    private UUID subscriptionId;
    private String contractNumber;
    private UUID customerId;
    private String customerCode;
    private String customerName;
    private String ontSerial;
    private String ponPortLabel;
    private Integer ontIndex;
    private Integer vlanId;
    private String lineProfile;
    private String serviceProfile;
    private String actionType;
    private String status;
    private BigDecimal rxPowerDbm;
    private BigDecimal txPowerDbm;
    private Integer distanceMeters;
    private String cliScript;
    private String gatewayResponse;
    private String executedBy;
    private LocalDateTime createdAt;
}
