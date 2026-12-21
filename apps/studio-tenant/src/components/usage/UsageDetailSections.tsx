import * as React from "react";
import { Link } from "@tanstack/react-router";
import { ArrowUpRight, CheckCircle2, Lock } from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  Badge,
  Button,
  Card,
  DataTable,
  DataTableColumnHeader,
  type ColumnDef,
} from "@k2net/ui";
import { useTranslation, type TranslationKey } from "@k2net/i18n";
import { formatBytes, getCategoryLabelKey } from "../storage/file-manager-types";
import {
  formatShortAxisDay,
  getFeatureMetaKeys,
  type ProjectUsageRow,
  type StorageFolderItem,
  type TenantUsageTelemetryResponse,
} from "./usage-telemetry-types";

function KeyValueRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center justify-between py-1.5 border-b border-border/40 text-xs">
      <span className="text-muted-foreground">{label}</span>
      <span className="font-mono font-medium text-foreground">{value}</span>
    </div>
  );
}

function StorageDetailSection({ telemetry }: { telemetry: TenantUsageTelemetryResponse }) {
  const { t, formatNumber } = useTranslation();
  const folderColumns = React.useMemo<ColumnDef<StorageFolderItem>[]>(
    () => [
      {
        accessorKey: "folder",
        header: ({ column }) => (
          <DataTableColumnHeader column={column} title={t("billing.usage_col_folder")} />
        ),
        cell: ({ row }) => (
          <div className="space-y-0.5">
            <div className="text-xs font-medium text-foreground">
              {t(getCategoryLabelKey(row.original.category) as TranslationKey)}
            </div>
            <div className="text-[10px] font-mono text-muted-foreground">{row.original.folder}</div>
          </div>
        ),
      },
      {
        accessorKey: "fileCount",
        header: ({ column }) => (
          <DataTableColumnHeader column={column} title={t("billing.usage_col_files")} />
        ),
        cell: ({ row }) => <span className="font-mono text-xs">{formatNumber(row.original.fileCount)}</span>,
      },
      {
        accessorKey: "totalBytes",
        header: ({ column }) => (
          <DataTableColumnHeader column={column} title={t("billing.usage_col_size")} />
        ),
        cell: ({ row }) => <span className="font-mono text-xs">{formatBytes(row.original.totalBytes)}</span>,
      },
    ],
    [formatNumber, t]
  );

  return (
    <section id="section-storage" className="scroll-mt-16 grid grid-cols-1 lg:grid-cols-12 gap-8 py-8 border-t border-border/60">
      <div className="lg:col-span-4 space-y-4">
        <div className="space-y-1.5">
          <h3 className="text-sm font-semibold text-foreground">{t("billing.usage_sec_storage_title")}</h3>
          <p className="text-xs text-muted-foreground leading-relaxed">{t("billing.usage_sec_storage_desc")}</p>
        </div>
        <div className="space-y-1.5">
          <div className="text-[10px] font-mono uppercase tracking-wider text-muted-foreground">
            {t("billing.usage_more_info")}
          </div>
          <Link to="/files" className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground">
            {t("billing.usage_link_file_manager")}
            <ArrowUpRight className="size-3" />
          </Link>
        </div>
      </div>

      <div className="lg:col-span-8 space-y-5">
        <div className="space-y-0.5">
          <KeyValueRow
            label={t("billing.usage_row_included", { plan: telemetry.planName })}
            value={`${formatNumber(telemetry.effectiveMaxStorageGb)} GB`}
          />
          <KeyValueRow
            label={t("billing.usage_row_used")}
            value={`${formatBytes(telemetry.totalStorageBytes)} (${formatNumber(telemetry.totalVaultFiles)} files)`}
          />
          <KeyValueRow
            label={t("billing.usage_row_booster")}
            value={`+${formatNumber(telemetry.boosterStorageGb)} GB`}
          />
          <KeyValueRow
            label={t("billing.usage_row_orphans")}
            value={`${formatNumber(telemetry.orphanVaultFiles)} (${formatBytes(telemetry.orphanVaultBytes)})`}
          />
        </div>

        <div className="space-y-2">
          <div className="text-xs font-medium text-foreground">{t("billing.usage_sec_storage_breakdown")}</div>
          <div className="rounded-md border border-border/60 bg-card overflow-hidden">
            <DataTable
              columns={folderColumns}
              data={telemetry.storageFolders}
              density="compact"
              emptyState={{
                title: t("billing.usage_sec_storage_empty"),
              }}
              containerClassName="border-0 rounded-none shadow-none bg-transparent"
            />
          </div>
        </div>
      </div>
    </section>
  );
}

function NetworkDetailSection({ telemetry }: { telemetry: TenantUsageTelemetryResponse }) {
  const { t, formatNumber } = useTranslation();

  const projectColumns = React.useMemo<ColumnDef<ProjectUsageRow>[]>(
    () => [
      {
        accessorKey: "projectName",
        header: ({ column }) => (
          <DataTableColumnHeader column={column} title={t("billing.usage_col_project")} />
        ),
        cell: ({ row }) => (
          <div className="flex items-center gap-2">
            <Link
              to="/project/$projectId/overview"
              params={{ projectId: row.original.projectId }}
              className="group inline-flex items-center gap-1 text-xs font-medium text-foreground hover:text-primary hover:underline transition-colors"
            >
              <span>{row.original.projectName}</span>
              <ArrowUpRight className="size-3 text-muted-foreground opacity-60 group-hover:opacity-100 group-hover:text-primary transition-opacity" />
            </Link>
            <Badge variant="outline" className="text-[10px] font-mono">{row.original.status}</Badge>
          </div>
        ),
      },
      {
        accessorKey: "olts",
        header: ({ column }) => (
          <DataTableColumnHeader column={column} title={t("billing.usage_col_pops_olts")} />
        ),
        cell: ({ row }) => (
          <span className="font-mono text-xs">
            {formatNumber(row.original.pops)} / {formatNumber(row.original.olts)}
          </span>
        ),
      },
      {
        accessorKey: "odps",
        header: ({ column }) => (
          <DataTableColumnHeader column={column} title={t("billing.usage_col_odc_odp")} />
        ),
        cell: ({ row }) => (
          <span className="font-mono text-xs">
            {formatNumber(row.original.odcs)} / {formatNumber(row.original.odps)}
          </span>
        ),
      },
      {
        accessorKey: "customers",
        header: ({ column }) => (
          <DataTableColumnHeader column={column} title={t("billing.usage_col_nas_subs")} />
        ),
        cell: ({ row }) => (
          <span className="font-mono text-xs">
            {formatNumber(row.original.radiusNas)} / {formatNumber(row.original.customers)}
          </span>
        ),
      },
      {
        accessorKey: "cableKm",
        header: ({ column }) => (
          <DataTableColumnHeader column={column} title={t("billing.usage_col_cable")} />
        ),
        cell: ({ row }) => <span className="font-mono text-xs">{row.original.cableKm.toFixed(2)} km</span>,
      },
    ],
    [formatNumber, t]
  );

  return (
    <section id="section-network" className="scroll-mt-16 grid grid-cols-1 lg:grid-cols-12 gap-8 py-8 border-t border-border/60">
      <div className="lg:col-span-4 space-y-4">
        <div className="space-y-1.5">
          <h3 className="text-sm font-semibold text-foreground">{t("billing.usage_sec_network_title")}</h3>
          <p className="text-xs text-muted-foreground leading-relaxed">{t("billing.usage_sec_network_desc")}</p>
        </div>
        <div className="space-y-1.5">
          <div className="text-[10px] font-mono uppercase tracking-wider text-muted-foreground">
            {t("billing.usage_more_info")}
          </div>
          <Link to="/projects" className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground">
            {t("nav.tenant_projects")}
            <ArrowUpRight className="size-3" />
          </Link>
        </div>
      </div>

      <div className="lg:col-span-8 space-y-5">
        <KeyValueRow label={t("billing.usage_row_cable_span")} value={`${telemetry.totalCableKm.toFixed(2)} km`} />

        <div className="space-y-2">
          <div className="text-xs font-medium text-foreground">{t("billing.usage_sec_network_per_project")}</div>
          <div className="rounded-md border border-border/60 bg-card overflow-hidden">
            <DataTable
              columns={projectColumns}
              data={telemetry.projectBreakdowns}
              density="compact"
              emptyState={{
                title: t("billing.usage_sec_network_no_projects"),
              }}
              containerClassName="border-0 rounded-none shadow-none bg-transparent"
            />
          </div>
        </div>
      </div>
    </section>
  );
}

function ActivityDetailSection({ telemetry }: { telemetry: TenantUsageTelemetryResponse }) {
  const { t, formatNumber } = useTranslation();
  const chartData = React.useMemo(
    () =>
      telemetry.dailyActivity.map((pt) => ({
        ...pt,
        label: formatShortAxisDay(pt.date),
      })),
    [telemetry.dailyActivity]
  );
  const hasAnyEvents = telemetry.totalEventsInPeriod > 0;

  return (
    <section id="section-activity" className="scroll-mt-16 grid grid-cols-1 lg:grid-cols-12 gap-8 py-8 border-t border-border/60">
      <div className="lg:col-span-4 space-y-4">
        <div className="space-y-1.5">
          <h3 className="text-sm font-semibold text-foreground">{t("billing.usage_sec_activity_title")}</h3>
          <p className="text-xs text-muted-foreground leading-relaxed">{t("billing.usage_sec_activity_desc")}</p>
        </div>
        <div className="space-y-1.5">
          <div className="text-[10px] font-mono uppercase tracking-wider text-muted-foreground">
            {t("billing.usage_more_info")}
          </div>
          <Link to="/audit-logs" className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground">
            {t("nav.tenant_audit_logs")}
            <ArrowUpRight className="size-3" />
          </Link>
        </div>
      </div>

      <div className="lg:col-span-8 space-y-5">
        <div id="section-subscribers" className="space-y-0.5">
          <KeyValueRow label={t("billing.usage_row_used")} value={formatNumber(telemetry.totalEventsInPeriod)} />
          <KeyValueRow label={t("billing.usage_row_unique_actors")} value={formatNumber(telemetry.uniqueActorsInPeriod)} />
          <KeyValueRow
            label={t("billing.usage_row_rate_limit")}
            value={`${formatNumber(telemetry.apiRateLimitRpm)} RPM`}
          />
        </div>

        <div className="space-y-2">
          <div className="text-xs font-medium text-foreground">{t("billing.usage_sec_activity_daily_chart")}</div>
          {hasAnyEvents ? (
            <div className="h-52 w-full rounded-md border border-border/60 bg-card p-3">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={chartData} margin={{ top: 8, right: 8, left: -16, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" vertical={false} />
                  <XAxis
                    dataKey="label"
                    tick={{ fontSize: 10, fill: "var(--muted-foreground)" }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <YAxis
                    allowDecimals={false}
                    tick={{ fontSize: 10, fill: "var(--muted-foreground)" }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <Tooltip
                    cursor={{ fill: "var(--accent)", fillOpacity: 0.45 }}
                    contentStyle={{
                      backgroundColor: "var(--card)",
                      borderColor: "var(--border)",
                      borderRadius: "6px",
                      fontSize: "11px",
                      color: "var(--foreground)",
                    }}
                    labelStyle={{ color: "var(--foreground)", fontWeight: 600 }}
                    itemStyle={{ color: "var(--primary)" }}
                  />
                  <Bar dataKey="events" fill="var(--primary)" radius={[3, 3, 0, 0]} maxBarSize={28} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <Card className="p-8 border-border/60 bg-card text-center">
              <p className="text-xs text-muted-foreground">{t("billing.usage_sec_activity_no_data")}</p>
            </Card>
          )}
        </div>
      </div>
    </section>
  );
}

function FeaturesDetailSection({ telemetry }: { telemetry: TenantUsageTelemetryResponse }) {
  const { t } = useTranslation();

  return (
    <section id="section-features" className="scroll-mt-16 grid grid-cols-1 lg:grid-cols-12 gap-8 py-8 border-t border-border/60">
      <div className="lg:col-span-4 space-y-1.5">
        <h3 className="text-sm font-semibold text-foreground">{t("billing.usage_sec_features_title")}</h3>
        <p className="text-xs text-muted-foreground leading-relaxed">{t("billing.usage_sec_features_desc")}</p>
      </div>

      <div className="lg:col-span-8 space-y-3">
        {telemetry.gatedFeatures.map((feat) => {
          const meta = getFeatureMetaKeys(feat.key);
          return (
            <Card
              key={feat.key}
              className="p-4 border-border/60 bg-card flex flex-col sm:flex-row sm:items-center justify-between gap-3"
            >
              <div className="space-y-1 min-w-0">
                <div className="flex items-center gap-2">
                  {feat.included ? (
                    <CheckCircle2 className="size-3.5 text-primary shrink-0" />
                  ) : (
                    <Lock className="size-3.5 text-muted-foreground shrink-0" />
                  )}
                  <span className="text-xs font-medium text-foreground truncate">
                    {t(meta.titleKey as TranslationKey)}
                  </span>
                  <Badge variant="outline" className="text-[10px] font-mono shrink-0">
                    {feat.packageCode}
                  </Badge>
                </div>
                <p className="text-[11px] text-muted-foreground">
                  {feat.included ? t(meta.descKey as TranslationKey) : t("billing.usage_not_included_desc")}
                </p>
              </div>

              {feat.included ? (
                <Badge variant="secondary" className="text-[10px] font-medium shrink-0">
                  {t("billing.usage_feat_active_badge")}
                </Badge>
              ) : (
                <Button asChild size="sm" variant="default" className="h-7 px-2.5 text-xs font-medium shrink-0">
                  <Link to={feat.upgradeRoute as "/billing/plans" | "/billing/marketplace"}>
                    {t("billing.usage_upgrade_plan_btn")}
                  </Link>
                </Button>
              )}
            </Card>
          );
        })}
      </div>
    </section>
  );
}

export function UsageDetailSections({ telemetry }: { telemetry: TenantUsageTelemetryResponse }) {
  return (
    <div>
      <StorageDetailSection telemetry={telemetry} />
      <NetworkDetailSection telemetry={telemetry} />
      <ActivityDetailSection telemetry={telemetry} />
      <FeaturesDetailSection telemetry={telemetry} />
    </div>
  );
}
