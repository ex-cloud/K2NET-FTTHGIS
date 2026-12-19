"""
K2NET FTTH AI Gateway — Automated Fiber Route & Splitter Auto-Planner Endpoint
POST /api/v1/ai/ftth-designer/plan (internal mesh, X-Gateway-Token + X-Tenant-ID)
"""
from __future__ import annotations

import logging
from typing import Any, Dict, List, Literal, Optional
from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, Field

from app.api.dependencies import TenantContext, verify_gateway_and_tenant
from app.services.ftth_auto_planner import (
    GeoPoint,
    MAX_HOMEPASS_LIMIT,
    PlannerConfig,
    UnitCostsIdr,
    run_ftth_auto_planner,
)

router = APIRouter(prefix="/api/v1/ai/ftth-designer", tags=["AI FTTH Designer"])
logger = logging.getLogger(__name__)


class HomepassInput(BaseModel):
    lng: float = Field(..., ge=-180.0, le=180.0)
    lat: float = Field(..., ge=-90.0, le=90.0)
    code: Optional[str] = Field(default=None, max_length=64)
    existingId: Optional[str] = Field(default=None, max_length=64)
    address: Optional[str] = Field(default=None, max_length=240)


class AnchorInput(BaseModel):
    lng: float = Field(..., ge=-180.0, le=180.0)
    lat: float = Field(..., ge=-90.0, le=90.0)
    id: Optional[str] = Field(default=None, max_length=64)
    code: Optional[str] = Field(default=None, max_length=80)


class UnitCostsInput(BaseModel):
    odcUnitIdr: float = Field(default=8_500_000.0, ge=0.0)
    odpUnitIdr: float = Field(default=950_000.0, ge=0.0)
    poleUnitIdr: float = Field(default=1_450_000.0, ge=0.0)
    distributionPerMeterIdr: float = Field(default=12_500.0, ge=0.0)
    dropPerMeterIdr: float = Field(default=3_500.0, ge=0.0)


class FtthAutoPlanRequest(BaseModel):
    homepasses: List[HomepassInput] = Field(default_factory=list, max_length=MAX_HOMEPASS_LIMIT)
    polygonRing: Optional[List[List[float]]] = Field(default=None, max_length=500)
    syntheticHomepassCount: int = Field(default=0, ge=0, le=MAX_HOMEPASS_LIMIT)
    odcAnchor: Optional[AnchorInput] = None
    splitterRatio: Literal[8, 16] = 8
    sparePorts: int = Field(default=2, ge=0, le=8)
    maxDropMeters: float = Field(default=150.0, ge=30.0, le=300.0)
    poleSpacingMeters: float = Field(default=45.0, ge=25.0, le=80.0)
    opticalBudgetClass: Literal["CLASS_B_PLUS", "CLASS_C_PLUS"] = "CLASS_B_PLUS"
    codePrefix: str = Field(default="AI", min_length=1, max_length=16)
    includeExistingHomepassesAsDraft: bool = False
    unitCosts: Optional[UnitCostsInput] = None


@router.post("/plan")
async def plan_ftth_route(
    payload: FtthAutoPlanRequest,
    ctx: TenantContext = Depends(verify_gateway_and_tenant),
) -> Dict[str, Any]:
    """
    Compute balanced capacitated FTTH clustering (1:8 vs 1:16), MST distribution
    cables, auto-poles, ITU-T G.984 link budget, Capex BOQ, and CAD draft items.
    """
    ring = None
    if payload.polygonRing:
        ring = []
        for coord in payload.polygonRing:
            if len(coord) < 2:
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail="Each polygonRing coordinate must be [lng, lat].",
                )
            ring.append((float(coord[0]), float(coord[1])))

    hp_points = [
        GeoPoint(
            lng=hp.lng,
            lat=hp.lat,
            code=hp.code,
            existing_id=hp.existingId,
            address=hp.address,
        )
        for hp in payload.homepasses
    ]

    sanitized_prefix = "".join(ch for ch in payload.codePrefix.upper() if ch.isalnum() or ch == "-")[:12] or "AI"
    costs = (
        UnitCostsIdr(
            odc_unit=payload.unitCosts.odcUnitIdr,
            odp_unit=payload.unitCosts.odpUnitIdr,
            pole_unit=payload.unitCosts.poleUnitIdr,
            distribution_per_m=payload.unitCosts.distributionPerMeterIdr,
            drop_per_m=payload.unitCosts.dropPerMeterIdr,
        )
        if payload.unitCosts
        else UnitCostsIdr()
    )

    config = PlannerConfig(
        splitter_ratio=payload.splitterRatio,
        spare_ports=payload.sparePorts,
        max_drop_meters=payload.maxDropMeters,
        pole_spacing_m=payload.poleSpacingMeters,
        optical_budget_class=payload.opticalBudgetClass,
        code_prefix=sanitized_prefix,
        include_existing_homepasses_as_draft=payload.includeExistingHomepassesAsDraft,
        unit_costs=costs,
    )

    try:
        result = run_ftth_auto_planner(
            homepasses=hp_points,
            polygon_ring=ring,
            synthetic_homepass_count=payload.syntheticHomepassCount,
            odc_anchor=(payload.odcAnchor.lng, payload.odcAnchor.lat) if payload.odcAnchor else None,
            odc_anchor_id=payload.odcAnchor.id if payload.odcAnchor else None,
            odc_anchor_code=payload.odcAnchor.code if payload.odcAnchor else None,
            config=config,
        )
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc

    logger.info(
        "AI FTTH Auto-Planner completed tenant=%s mode=%s hp=%s ratio=%s odps=%s capex=%s",
        ctx.tenant_id,
        result["inputMode"],
        result["primary"]["homepassCount"],
        result["selectedRatio"],
        result["primary"]["odpCount"],
        result["primary"]["estimatedCapexIdr"],
    )
    return result
