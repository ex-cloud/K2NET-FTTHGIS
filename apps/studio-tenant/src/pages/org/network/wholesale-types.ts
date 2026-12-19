export type WholesaleLeaseType = "DARK_FIBER" | "SUB_DUCT" | "BACKHAUL_LAMBDA";
export type WholesaleLeaseStatus = "DRAFT" | "ACTIVE" | "SUSPENDED" | "TERMINATED" | "EXPIRED";

export interface WholesaleSummary {
  entitled: boolean;
  totalLeases: number;
  activeLeases: number;
  totalLeasedCores: number;
  totalLeasedSpanKm: number;
  totalMonthlyMrrIdr: number;
  totalOtcIdr: number;
}

export interface WholesaleCoreAllocation {
  id: string;
  leaseId: string;
  cableId: string;
  cableCode: string;
  cableLengthMeters: number;
  fiberCoreId: string;
  coreNumber: number;
  tubeColor: string;
  coreColor: string;
  coreStatus: string;
  allocatedAt?: string;
  allocatedBy?: string;
}

export interface WholesaleLease {
  id: string;
  projectId?: string | null;
  contractNumber: string;
  lesseeCompanyName: string;
  lesseeContactName?: string | null;
  lesseeContactEmail?: string | null;
  lesseeContactPhone?: string | null;
  leaseType: WholesaleLeaseType;
  ductSpaceMeters?: number | null;
  aEndLabel?: string | null;
  zEndLabel?: string | null;
  slaAvailabilityPct: number;
  monthlyRecurringIdr: number;
  otcIdr: number;
  startDate: string;
  endDate?: string | null;
  status: WholesaleLeaseStatus;
  notes?: string | null;
  allocatedCoreCount: number;
  leasedSpanKm: number;
  allocatedCores: WholesaleCoreAllocation[];
  createdAt?: string;
  createdBy?: string;
  updatedAt?: string;
}

export interface UpsertWholesaleLeaseInput {
  projectId?: string | null;
  contractNumber: string;
  lesseeCompanyName: string;
  lesseeContactName?: string;
  lesseeContactEmail?: string;
  lesseeContactPhone?: string;
  leaseType: WholesaleLeaseType;
  ductSpaceMeters?: number | null;
  aEndLabel?: string;
  zEndLabel?: string;
  slaAvailabilityPct?: number;
  monthlyRecurringIdr?: number;
  otcIdr?: number;
  startDate: string;
  endDate?: string | null;
  status: WholesaleLeaseStatus;
  notes?: string;
}

export interface WholesaleCableSummary {
  id: string;
  projectId?: string | null;
  code: string;
  fiberCount: number;
  lengthMeters: number;
  status: string;
  totalCores: number;
  availableCores: number;
  leasedCores: number;
  usedCores: number;
  brokenCores: number;
  activeLeaseCount: number;
}

export interface Tia598CoreCell {
  fiberCoreId: string;
  coreNumber: number;
  tubeIndex: number;
  tubeColor: string;
  coreColor: string;
  status: "AVAILABLE" | "LEASED" | "USED" | "RESERVED" | "BROKEN" | string;
  attenuationDb?: number | null;
  leaseId?: string | null;
  contractNumber?: string | null;
  lesseeCompanyName?: string | null;
  allocationId?: string | null;
}

export interface AffectedLeaseItem {
  leaseId: string;
  contractNumber: string;
  lesseeCompanyName: string;
  lesseeContactEmail?: string | null;
  lesseeContactPhone?: string | null;
  slaAvailabilityPct: number;
  monthlyRecurringIdr: number;
  affectedCoreNumbers: number[];
}

export interface BackboneOutageImpact {
  cableId: string;
  cableCode: string;
  fiberCount: number;
  lengthMeters: number;
  impactedLeaseCount: number;
  impactedCoreCount: number;
  impactedMonthlyMrrIdr: number;
  affectedLeases: AffectedLeaseItem[];
}

export interface WholesaleRouteGeoJson {
  type: "FeatureCollection";
  contractNumber?: string;
  lesseeCompanyName?: string;
  aEndLabel?: string | null;
  zEndLabel?: string | null;
  features: Array<{
    type: "Feature";
    geometry: {
      type: string;
      coordinates: number[][] | number[][][];
    };
    properties: {
      cableId: string;
      code: string;
      fiberCount: number;
      lengthMeters: number;
      status: string;
      leasedCores: number[];
      contractNumber: string;
      lesseeCompanyName: string;
    };
  }>;
}

export function formatWholesaleIdr(value: number | null | undefined): string {
  return `IDR ${Math.round(Number(value) || 0).toLocaleString("en-US")}`;
}

export function getWholesaleStatusBadgeClass(status: string): string {
  switch ((status || "").toUpperCase()) {
    case "ACTIVE":
      return "border-primary/40 text-primary bg-primary/10";
    case "SUSPENDED":
      return "border-foreground/30 text-foreground bg-muted";
    case "TERMINATED":
    case "EXPIRED":
      return "border-destructive/40 text-destructive bg-destructive/10";
    default:
      return "border-border text-muted-foreground bg-muted/40";
  }
}
