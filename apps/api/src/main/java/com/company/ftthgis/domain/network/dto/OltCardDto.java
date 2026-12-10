package com.company.ftthgis.domain.network.dto;

import lombok.*;

import java.util.List;
import java.util.UUID;

@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class OltCardDto {
    private UUID id;
    private UUID oltId;
    private UUID projectId;
    private Integer slotNumber;
    private String cardModel;
    private String ponTechnology;
    private Integer portCount;
    private Integer defaultMaxOntPerPort;
    private String status;
    private List<OltPonPortDto> ponPorts;
}
