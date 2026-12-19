export interface ZoneOption {
  id: string;
  code: string;
  name: string;
  zoneType: string;
  areaSqm: number;
  liveHomepassCount: number;
}

export interface OdcAnchorOption {
  id: string;
  code: string;
  name: string;
  lng: number;
  lat: number;
}

export interface DesignerContextResponse {
  entitled: boolean;
  featureKey: string;
  packageCode: string;
  totalLiveHomepasses: number;
  maxHomepassLimit: number;
  zones: ZoneOption[];
  odcAnchors: OdcAnchorOption[];
}

export interface RunAiPlanRequest {
  name?: string;
  zoneId?: string | null;
  odcAnchorId?: string | null;
  inputMode: "EXISTING_HOMEPASSES" | "SYNTHETIC_POLYGON_GRID";
  syntheticHomepassCount?: number;
  splitterRatio: 8 | 16;
  sparePorts: number;
  maxDropMeters: number;
  poleSpacingMeters: number;
  opticalBudgetClass: "CLASS_B_PLUS" | "CLASS_C_PLUS";
  codePrefix?: string;
}

export interface AiScenarioSummary {
  splitterRatio: string;
  splitterPorts: number;
  effectiveCapacityPerOdp: number;
  homepassCount: number;
  odcCount: number;
  odpCount: number;
  poleCount: number;
  distributionCableMeters: number;
  dropCableMeters: number;
  totalCableMeters: number;
  maxDropMeters: number;
  avgHomepassPerOdp: number;
  worstAttenuationDb: number;
  worstOntRxDbm: number;
  linkBudgetStatus: "PASS" | "WARNING" | "FAIL" | string;
  estimatedCapexIdr: number;
  capexPerHomepassIdr: number;
}

export interface AiDesignRunSummary {
  id: string;
  projectId: string;
  zoneId?: string | null;
  workspaceId?: string | null;
  runCode: string;
  name: string;
  inputMode: string;
  splitterRatio: number;
  sparePorts: number;
  maxDropMeters: number;
  poleSpacingMeters: number;
  opticalBudgetClass: string;
  homepassCount: number;
  odcCount: number;
  odpCount: number;
  poleCount: number;
  distributionCableMeters: number;
  dropCableMeters: number;
  worstAttenuationDb: number;
  worstOntRxDbm: number;
  linkBudgetStatus: string;
  estimatedCapexIdr: number;
  capexPerHomepassIdr: number;
  recommendedRatio: string;
  recommendationReason?: string | null;
  status: string;
  createdAt?: string | null;
  createdBy?: string | null;
}

export interface AiDesignRunDetail {
  summary: AiDesignRunSummary;
  scenarios: {
    ratio_1_8?: AiScenarioSummary;
    ratio_1_16?: AiScenarioSummary;
  };
  draftItemCount: number;
}

export interface OpenInCadDraftResponse {
  workspaceId: string;
  workspaceCode: string;
  workspaceName: string;
  plannedNodesCount: number;
  plannedCablesCount: number;
  estimatedBoqIdr: number;
}

export function formatPlannerIdr(value: number | null | undefined): string {
  return `IDR ${Math.round(Number(value) || 0).toLocaleString("en-US")}`;
}

export function getOpticalStatusTone(status: string): string {
  switch ((status || "").toUpperCase()) {
    case "PASS":
      return "border-primary/40 bg-primary/10 text-primary";
    case "WARNING":
      return "border-border bg-muted text-foreground";
    default:
      return "border-destructive/40 bg-destructive/10 text-destructive";
  }
}
