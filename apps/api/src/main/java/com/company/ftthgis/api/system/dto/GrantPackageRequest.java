package com.company.ftthgis.api.system.dto;

import com.fasterxml.jackson.annotation.JsonAlias;
import jakarta.validation.constraints.Positive;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.util.UUID;

@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class GrantPackageRequest {

    /**
     * Optional organization ID when invoking POST /api/v1/system/packages/grant directly.
     */
    private UUID organizationId;

    /**
     * Package UUID (preferred) — optional if {@code packageCode} is provided.
     */
    private UUID packageId;

    /**
     * Canonical package code (e.g. PKG_BOOSTER_POP_RADIUS) — accepted as alternative to {@code packageId}.
     */
    private String packageCode;

    @Positive(message = "Durasi hari grant harus positif")
    @Builder.Default
    private int durationDays = 30; // e.g. 7, 14, 30 hari

    @JsonAlias("notes")
    private String grantNotes; // e.g. "POC Uji Coba Telemetri OLT Sales Pilot"
}
