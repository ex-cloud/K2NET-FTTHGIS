import type { BasemapMode } from "@k2net/map";

export type CadDesignStage = "HLD" | "LLD" | "AS_BUILT" | "EXPANSION";
export type CadWorkspaceStatus = "DRAFT" | "IN_REVIEW" | "APPROVED" | "COMMITTED" | "AS_BUILT" | "ARCHIVED";
export type CadBasemapEnum = "SATELLITE_HYBRID" | "SATELLITE" | "DARK" | "LIGHT";
export type CadOpticalBudgetClass = "CLASS_B_PLUS" | "CLASS_C_PLUS";

export interface CadWorkspaceRecord {
  id: string;
  projectId: string;
  code: string;
  name: string;
  designStage: CadDesignStage;
  status: CadWorkspaceStatus;
  surveyorName?: string | null;
  surveyDate?: string | null;
  surveyNotes?: string | null;
  targetPopId?: string | null;
  targetPopCode?: string | null;
  targetOltId?: string | null;
  targetOltCode?: string | null;
  defaultBasemap: CadBasemapEnum;
  odpCoverageRadiusM: number;
  opticalBudgetClass: CadOpticalBudgetClass;
  defaultPoleSpacingM: number;
  draftJson?: string | null;
  plannedNodesCount: number;
  plannedCablesCount: number;
  plannedLengthMeters: number;
  estimatedBoqIdr: number;
  committedAssetsCount: number;
  committedAt?: string | null;
  committedBy?: string | null;
  createdAt?: string | null;
  updatedAt?: string | null;
  createdBy?: string | null;
}

export type CadNodeKind = "pop" | "pole" | "closure" | "odc" | "odp" | "homepass";
export type CadCableTier = "feeder" | "distribution" | "drop";
export type CadTool = "select" | "pan" | "measure" | "redline" | "split" | CadCableTier | CadNodeKind;

export interface RedlinePickTarget {
  assetId: string;
  assetType: string;
  code: string;
  oldCoords: [number, number];
}

export interface PendingRedlineMove {
  target: RedlinePickTarget;
  newCoords: [number, number];
}

export interface PendingSplitCable {
  cableId: string;
  cableCode: string;
  splitCoords: [number, number];
}

export interface CadDraftNode {
  id: string;
  kind: CadNodeKind;
  code: string;
  name: string;
  coordinates: [number, number];
  parentRefId?: string;
  parentRefCode?: string;
  capacity?: number;
  totalPort?: number;
  ownershipType?: "OWN" | "PLN_RENT" | "TELKOM_RENT" | "JOINT_POLE";
  heightMeters?: number;
  closureType?: "DOME" | "INLINE";
  coreCapacity?: number;
  buildingType?: "RESIDENTIAL" | "COMMERCIAL" | "RUKO" | "APARTMENT";
  notes?: string;
}

export interface CadDraftCable {
  id: string;
  kind: "cable";
  code: string;
  cableTier: CadCableTier;
  fiberCount: number;
  coordinates: [number, number][];
  lengthMeters: number;
  fromRefId?: string;
  fromRefCode?: string;
  toRefId?: string;
  toRefCode?: string;
  notes?: string;
}

export interface CadDraftMove {
  id: string;
  kind: "move";
  code: string;
  assetId: string;
  assetType: string;
  fromCoords: [number, number];
  coordinates: [number, number];
}

export interface CadDraftSplit {
  id: string;
  kind: "split";
  code: string;
  cableId: string;
  cableCode: string;
  closureType: "DOME" | "INLINE";
  coordinates: [number, number];
}

export type CadDraftItem = CadDraftNode | CadDraftCable | CadDraftMove | CadDraftSplit;

export function isCadDraftNode(item: CadDraftItem): item is CadDraftNode {
  return item.kind !== "cable" && item.kind !== "move" && item.kind !== "split";
}

export interface SnapTarget {
  coordinates: [number, number];
  id?: string;
  code: string;
  assetType: string;
  source: "mvt" | "draft";
}

export interface MaterialPriceUnitRates {
  feeder: number;
  distribution: number;
  drop: number;
  odc: number;
  odp: number;
  pole: number;
  closure: number;
  pop: number;
}

export interface OpticalBudgetSummary {
  totalCableKm: number;
  fiberLossDb: number;
  splitterLossDb: number;
  spliceConnectorLossDb: number;
  totalLossDb: number;
  maxAllowedLossDb: number;
  estimatedOntRxDbm: number;
  verdict: "PASS" | "MARGINAL" | "OVER_BUDGET";
}

export function enumToBasemapMode(val?: string | null): BasemapMode {
  switch (val) {
    case "SATELLITE":
      return "satellite";
    case "DARK":
      return "dark";
    case "LIGHT":
      return "light";
    default:
      return "satellite-hybrid";
  }
}

export function basemapModeToEnum(mode: BasemapMode): CadBasemapEnum {
  switch (mode) {
    case "satellite":
      return "SATELLITE";
    case "dark":
      return "DARK";
    case "light":
      return "LIGHT";
    default:
      return "SATELLITE_HYBRID";
  }
}
