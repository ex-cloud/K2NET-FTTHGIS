export interface StorageFolderItem {
  folder: string;
  category: string;
  fileCount: number;
  totalBytes: number;
}

export interface ProjectUsageRow {
  projectId: string;
  projectName: string;
  status: string;
  pops: number;
  olts: number;
  odcs: number;
  odps: number;
  radiusNas: number;
  customers: number;
  cableKm: number;
}

export interface DailyActivityPoint {
  date: string;
  events: number;
  activeUsers: number;
}

export interface RoleSeatSummary {
  roleName: string;
  count: number;
}

export interface ActiveBoosterItem {
  packageCode: string;
  packageName: string;
  quotaDeltaJson: string;
  expiresAt: string | null;
}

export interface GatedFeatureStatus {
  key: string;
  packageCode: string;
  requiredTier: string;
  included: boolean;
  upgradeRoute: string;
  actionRoute: string;
}

export interface UsageMetricCard {
  key: string;
  sectionId: string;
  used: number;
  limit: number;
  boosterDelta: number;
  unit: string;
  percent: number;
  status: "NORMAL" | "WARNING" | "EXCEEDED";
}

export interface TenantUsageTelemetryResponse {
  organizationSlug: string;
  planTier: string;
  planName: string;
  billingCycle: string;
  subscriptionStatus: string;
  platformRoot: boolean;
  periodKey: string;
  periodStart: string;
  periodEnd: string;
  selectedProjectId: string | null;
  selectedProjectName: string | null;
  anyQuotaExceeded: boolean;
  totalStorageBytes: number;
  effectiveMaxStorageGb: number;
  boosterStorageGb: number;
  totalVaultFiles: number;
  inUseVaultFiles: number;
  orphanVaultFiles: number;
  orphanVaultBytes: number;
  usedSubscribers: number;
  effectiveMaxSubscribers: number;
  boosterSubscribers: number;
  usedMembers: number;
  effectiveMaxMembers: number;
  totalEventsInPeriod: number;
  uniqueActorsInPeriod: number;
  apiRateLimitRpm: number;
  totalCableKm: number;
  metrics: UsageMetricCard[];
  storageFolders: StorageFolderItem[];
  projectBreakdowns: ProjectUsageRow[];
  dailyActivity: DailyActivityPoint[];
  teamRoleBreakdown: RoleSeatSummary[];
  activeBoosters: ActiveBoosterItem[];
  gatedFeatures: GatedFeatureStatus[];
}

export const USAGE_PERIOD_OPTIONS = [
  { value: "current_cycle", labelKey: "billing.usage_period_current_cycle" },
  { value: "previous_cycle", labelKey: "billing.usage_period_previous_cycle" },
  { value: "last_7d", labelKey: "billing.usage_period_last_7d" },
  { value: "last_30d", labelKey: "billing.usage_period_last_30d" },
  { value: "this_month", labelKey: "billing.usage_period_this_month" },
] as const;

export function formatShortDate(iso: string | undefined | null): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" });
}

export function formatShortAxisDay(isoDate: string): string {
  const d = new Date(`${isoDate}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return isoDate;
  return d.toLocaleDateString("en-GB", { day: "2-digit", month: "short" });
}

export function getMetricLabelKey(key: string): string {
  const map: Record<string, string> = {
    storage: "billing.usage_metric_storage",
    projects: "billing.usage_metric_projects",
    pops: "billing.usage_metric_pops",
    olts: "billing.usage_metric_olts",
    odcs: "billing.usage_metric_odcs",
    odps: "billing.usage_metric_odps",
    radius_nas: "billing.usage_metric_radius_nas",
    customers: "billing.usage_metric_customers",
    members: "billing.usage_metric_members",
    api_events: "billing.usage_metric_api_events",
  };
  return map[key] || "billing.usage_metric_projects";
}

export function getFeatureMetaKeys(key: string): { titleKey: string; descKey: string } {
  const map: Record<string, { titleKey: string; descKey: string }> = {
    enterprise_sso: {
      titleKey: "billing.usage_feat_enterprise_sso",
      descKey: "billing.usage_feat_enterprise_sso_desc",
    },
    siem_exporter: {
      titleKey: "billing.usage_feat_siem_exporter",
      descKey: "billing.usage_feat_siem_exporter_desc",
    },
    ai_ftth_designer: {
      titleKey: "billing.usage_feat_ai_ftth_designer",
      descKey: "billing.usage_feat_ai_ftth_designer_desc",
    },
    hybrid_edge_agent: {
      titleKey: "billing.usage_feat_hybrid_edge_agent",
      descKey: "billing.usage_feat_hybrid_edge_agent_desc",
    },
    subscriber_self_care: {
      titleKey: "billing.usage_feat_subscriber_self_care",
      descKey: "billing.usage_feat_subscriber_self_care_desc",
    },
    dark_fiber_leasing: {
      titleKey: "billing.usage_feat_dark_fiber_leasing",
      descKey: "billing.usage_feat_dark_fiber_leasing_desc",
    },
    qgis_desktop_sync: {
      titleKey: "billing.usage_feat_qgis_desktop_sync",
      descKey: "billing.usage_feat_qgis_desktop_sync_desc",
    },
  };
  return map[key] || map.enterprise_sso;
}
