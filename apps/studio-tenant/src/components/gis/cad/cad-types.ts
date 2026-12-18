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
export type CadShapeTool = "polygon" | "rectangle" | "circle";
export type CadZoneType = "CLUSTER_BOUNDARY" | "FDH_AREA" | "FAT_AREA" | "RESTRICTED_ROW" | "SURVEY_AREA";
export type CadAnnotationCategory = "SURVEY_NOTE" | "OBSTACLE" | "PERMIT" | "PHOTO_PIN";
export type CadTool =
  | "select"
  | "box_select"
  | "pan"
  | "measure"
  | "measure_area"
  | "annotation"
  | "redline"
  | "split"
  | CadShapeTool
  | CadCableTier
  | CadNodeKind;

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
  address?: string;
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
  /** Present when this draft cable is checked out from a live PostGIS FiberCable for geometry UPDATE on commit. */
  liveAssetId?: string;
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

export interface CadDraftZone {
  id: string;
  kind: "zone";
  code: string;
  name: string;
  zoneType: CadZoneType;
  fillColor: string;
  areaSqm: number;
  perimeterM: number;
  /** Exterior polygon ring vertices (open or closed). */
  coordinates: [number, number][];
  notes?: string;
  /** Present when this draft zone is checked out from a live PostGIS CadZone for geometry UPDATE on commit. */
  liveAssetId?: string;
}

export interface CadDraftAnnotation {
  id: string;
  kind: "annotation";
  code: string;
  title: string;
  body?: string;
  category: CadAnnotationCategory;
  photoObjectKey?: string;
  coordinates: [number, number];
}

export type CadDraftItem = CadDraftNode | CadDraftCable | CadDraftMove | CadDraftSplit | CadDraftZone | CadDraftAnnotation;

export function isCadDraftNode(item: CadDraftItem): item is CadDraftNode {
  return item.kind !== "cable" && item.kind !== "move" && item.kind !== "split" && item.kind !== "zone" && item.kind !== "annotation";
}

/**
 * Expected FTTH logical parent asset type for a drafted node.
 * Separates visual coordinate snapping (e.g. mounting an ODP on a Pole)
 * from optical/database FK parenting (e.g. ODP -> ODC).
 */
export function expectedParentAssetType(kind: CadNodeKind): string | null {
  switch (kind) {
    case "closure":
      return "POLE";
    case "odc":
      return "OLT";
    case "odp":
      return "ODC";
    case "homepass":
      return "ODP";
    default:
      return null;
  }
}

export function isValidLogicalParent(childKind: CadNodeKind, parentType?: string | null): boolean {
  const expected = expectedParentAssetType(childKind);
  if (!expected || !parentType) return false;
  return parentType.trim().toUpperCase() === expected;
}

export interface CadValidationIssue {
  severity: "ERROR" | "WARNING";
  category: string;
  clientTempId?: string | null;
  kind?: string | null;
  code?: string | null;
  message: string;
}

export interface CadValidationResult {
  valid: boolean;
  errorCount: number;
  warningCount: number;
  issues: CadValidationIssue[];
}

export interface ScreenSelectionBox {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

export interface SnapTarget {
  coordinates: [number, number];
  id?: string;
  code: string;
  assetType: string;
  source: "mvt" | "draft";
}

export interface LiveAssetSelection {
  assetId: string;
  assetType: string;
  code: string;
  coordinates?: [number, number];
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
