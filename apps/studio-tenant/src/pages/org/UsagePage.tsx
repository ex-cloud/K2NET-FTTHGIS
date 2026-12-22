import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import { Calendar, Download, RefreshCw } from "lucide-react";
import {
  Button,
  PageLayout,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Skeleton,
} from "@k2net/ui";
import { useTranslation } from "@k2net/i18n";
import { toast } from "sonner";
import { apiClient } from "../../lib/api-client";
import { extractTenantSlug } from "../../lib/keycloak-config";
import { UsageSummarySection } from "../../components/usage/UsageSummarySection";
import { UsageDetailSections } from "../../components/usage/UsageDetailSections";
import {
  formatShortDate,
  USAGE_PERIOD_OPTIONS,
  type TenantUsageTelemetryResponse,
} from "../../components/usage/usage-telemetry-types";

export function UsagePage() {
  const { t } = useTranslation();
  const orgSlug = typeof window !== "undefined" ? extractTenantSlug() : "";
  const [period, setPeriod] = React.useState<string>("current_cycle");
  const [projectId, setProjectId] = React.useState<string>("all");

  const { data: telemetry, isLoading, isFetching, refetch } = useQuery({
    queryKey: ["tenant-usage-telemetry", orgSlug, period, projectId],
    enabled: Boolean(orgSlug),
    queryFn: () => {
      const params: Record<string, string> = { period };
      if (projectId !== "all") params.projectId = projectId;
      return apiClient<TenantUsageTelemetryResponse>(
        `/api/v1/organizations/${encodeURIComponent(orgSlug)}/usage/telemetry`,
        { params }
      );
    },
    staleTime: 20_000,
    placeholderData: (previousData) => previousData,
  });

  const projectsQuery = useQuery({
    queryKey: ["tenant-usage-projects-filter", orgSlug],
    enabled: Boolean(orgSlug),
    queryFn: async () => {
      const raw = await apiClient<Array<{ id: string; name: string }> | { content?: Array<{ id: string; name: string }> }>(
        `/api/v1/organizations/${encodeURIComponent(orgSlug)}/projects`
      );
      if (Array.isArray(raw)) return raw;
      return Array.isArray(raw?.content) ? raw.content : [];
    },
    staleTime: 60_000,
  });

  const handleJumpToSection = React.useCallback((sectionId: string) => {
    const el = document.getElementById(sectionId);
    if (el) el.scrollIntoView({ behavior: "smooth", block: "start" });
  }, []);

  const handleExportCsv = () => {
    if (!telemetry) return;
    const headers = ["Metric", "Used", "Limit", "Booster", "Unit", "Utilization (%)", "Status"];
    const rows = telemetry.metrics.map((m) => [
      `"${m.key}"`,
      m.used,
      m.limit,
      m.boosterDelta,
      `"${m.unit}"`,
      m.percent,
      m.status,
    ]);
    const csv = [headers.join(","), ...rows.map((r) => r.join(","))].join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `k2net-usage-${telemetry.organizationSlug}-${telemetry.periodKey}.csv`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
    toast.success(t("billing.usage_export_success"));
  };

  return (
    <PageLayout variant="dashboard" spaceY="space-y-0">
      <div className="max-w-6xl mx-auto w-full">
        {/* Top Heading */}
        <div className="pb-4">
          <h1 className="text-xl font-semibold tracking-tight text-foreground">
            {t("billing.usage_page_title")}
          </h1>
        </div>

        {/* Sticky Filter & Billing Cycle Bar (Supabase Pattern — flush 0px top edge) */}
        <div className="sticky -top-8 z-20 -mx-6 md:-mx-12 xl:-mx-16 px-6 md:px-12 xl:px-16 pt-3 pb-2.5 bg-background border-y border-border/60 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <Select value={period} onValueChange={setPeriod}>
              <SelectTrigger className="h-7 w-44 text-xs">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {USAGE_PERIOD_OPTIONS.map((opt) => (
                  <SelectItem key={opt.value} value={opt.value} className="text-xs">
                    {t(opt.labelKey)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>

            <Select value={projectId} onValueChange={setProjectId}>
              <SelectTrigger className="h-7 w-44 text-xs">
                <SelectValue placeholder={t("billing.usage_filter_all_projects")} />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all" className="text-xs">
                  {t("billing.usage_filter_all_projects")}
                </SelectItem>
                {(projectsQuery.data ?? []).map((p) => (
                  <SelectItem key={p.id} value={p.id} className="text-xs">
                    {p.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="flex flex-wrap items-center gap-3 text-xs">
            {telemetry && (
              <div className="flex items-center gap-2 text-muted-foreground">
                <span>
                  {t("billing.usage_org_plan_prefix")}{" "}
                  <span className="font-medium text-primary">
                    {telemetry.planName} {t("billing.usage_plan_suffix")}
                  </span>
                </span>
                <span className="text-border">|</span>
                <span className="inline-flex items-center gap-1 font-mono text-[11px]">
                  <Calendar className="size-3" />
                  {formatShortDate(telemetry.periodStart)} – {formatShortDate(telemetry.periodEnd)}
                </span>
              </div>
            )}

            <div className="flex items-center gap-1.5">
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => void refetch()}
                disabled={isFetching}
                className="h-7 px-2 text-xs font-medium"
                aria-label={t("common.refresh")}
              >
                <RefreshCw className={`size-3.5 ${isFetching ? "animate-spin" : ""}`} />
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={handleExportCsv}
                disabled={!telemetry}
                className="h-7 px-2.5 text-xs font-medium gap-1.5"
              >
                <Download className="size-3.5" />
                {t("common.export")}
              </Button>
            </div>
          </div>
        </div>

        {/* Body */}
        {isLoading || !telemetry ? (
          <div className="py-8 space-y-6">
            <Skeleton className="h-56 w-full rounded-md" />
            <Skeleton className="h-64 w-full rounded-md" />
          </div>
        ) : (
          <>
            <UsageSummarySection telemetry={telemetry} onJumpToSection={handleJumpToSection} />
            <UsageDetailSections telemetry={telemetry} />
          </>
        )}
      </div>
    </PageLayout>
  );
}
