package com.company.ftthgis.domain.cad.dto;

import java.math.BigDecimal;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.Map;
import java.util.UUID;

public final class AiFtthDesignerDtos {

    private AiFtthDesignerDtos() {}

    public record ZoneOption(
            UUID id,
            String code,
            String name,
            String zoneType,
            Double areaSqm,
            int liveHomepassCount
    ) {}

    public record OdcAnchorOption(
            UUID id,
            String code,
            String name,
            double lng,
            double lat
    ) {}

    public record DesignerContextResponse(
            boolean entitled,
            String featureKey,
            String packageCode,
            int totalLiveHomepasses,
            int maxHomepassLimit,
            List<ZoneOption> zones,
            List<OdcAnchorOption> odcAnchors
    ) {}

    public record UnitCostsRequest(
            Double odcUnitIdr,
            Double odpUnitIdr,
            Double poleUnitIdr,
            Double distributionPerMeterIdr,
            Double dropPerMeterIdr
    ) {}

    public record RunAiPlanRequest(
            String name,
            UUID zoneId,
            UUID odcAnchorId,
            String inputMode, // EXISTING_HOMEPASSES | SYNTHETIC_POLYGON_GRID
            Integer syntheticHomepassCount,
            Integer splitterRatio, // 8 or 16
            Integer sparePorts,
            Double maxDropMeters,
            Double poleSpacingMeters,
            String opticalBudgetClass, // CLASS_B_PLUS | CLASS_C_PLUS
            String codePrefix,
            UnitCostsRequest unitCosts
    ) {}

    public record AiDesignRunSummary(
            UUID id,
            UUID projectId,
            UUID zoneId,
            UUID workspaceId,
            String runCode,
            String name,
            String inputMode,
            int splitterRatio,
            int sparePorts,
            double maxDropMeters,
            double poleSpacingMeters,
            String opticalBudgetClass,
            int homepassCount,
            int odcCount,
            int odpCount,
            int poleCount,
            double distributionCableMeters,
            double dropCableMeters,
            double worstAttenuationDb,
            double worstOntRxDbm,
            String linkBudgetStatus,
            BigDecimal estimatedCapexIdr,
            BigDecimal capexPerHomepassIdr,
            String recommendedRatio,
            String recommendationReason,
            String status,
            OffsetDateTime createdAt,
            String createdBy
    ) {}

    public record AiDesignRunDetail(
            AiDesignRunSummary summary,
            Map<String, Object> scenarios,
            int draftItemCount
    ) {}

    public record OpenInCadDraftRequest(
            String workspaceName,
            String workspaceCode
    ) {}

    public record OpenInCadDraftResponse(
            UUID workspaceId,
            String workspaceCode,
            String workspaceName,
            int plannedNodesCount,
            int plannedCablesCount,
            BigDecimal estimatedBoqIdr
    ) {}
}
