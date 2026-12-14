package com.company.ftthgis.domain.network.dto;

import com.fasterxml.jackson.annotation.JsonIgnore;
import lombok.Getter;
import lombok.Setter;
import lombok.NoArgsConstructor;
import lombok.AllArgsConstructor;
import org.locationtech.jts.geom.Point;
import java.util.UUID;

@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
public class CustomerDto {
    private UUID id;
    private String nodeType;
    private String code;
    private String name;
    private String phone;
    private String address;
    
    @JsonIgnore
    private Point geom;
    
    private String status;
    private String healthStatus;

    // Parent ODP Relation
    private UUID odpId;
    private String odpCode;
    private Integer splitterPortNumber;
    private String lastNote;
    private Double lat;
    private Double lng;
    @com.fasterxml.jackson.annotation.JsonProperty("projectId")
    @com.fasterxml.jackson.annotation.JsonAlias({"project_id", "projectId"})
    private UUID projectId;
    private String projectName;

    // Commercial BSS Subscription Enrichment (Fase 3 — synced from subscriber_subscriptions)
    private UUID subscriptionId;
    private UUID activePlanId;
    private String activePlanCode;
    private String activePlanName;
    private String subscriptionStatus;
    private String pppoeUsername;
    private String ontSerialNumber;
    private java.math.BigDecimal effectiveMonthlyPrice;
}
