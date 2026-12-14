package com.company.ftthgis.domain.network.dto;

import lombok.*;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.UUID;

@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class UtilityPolePermitDto {
    private UUID id;
    private UUID organizationId;
    private UUID projectId;
    private UUID poleId;
    private String poleCode;
    private String permitNumber;
    private String utilityProvider;
    private Integer poleCount;
    private BigDecimal monthlyFee;
    private LocalDate issuedDate;
    private LocalDate expiryDate;
    private String status;
    private Long daysUntilExpiry;
    private String documentUrl;
    private String notes;
}
