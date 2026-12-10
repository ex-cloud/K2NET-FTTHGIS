package com.company.ftthgis.domain.network.dto;

import lombok.*;

import java.util.UUID;

@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class OltPonPortDto {
    private UUID id;
    private UUID oltId;
    private String oltCode;
    private UUID cardId;
    private Integer slotNumber;
    private UUID projectId;
    private String portIndex;
    private Integer portNumber;
    private Integer maxOntCapacity;
    private Integer activeOntCount;
    private Double txPowerDbm;
    private Integer vlanTag;
    private String description;
    private String status;
    private Long linkedOdcCount;
    private java.util.List<String> linkedOdcCodes;
}
