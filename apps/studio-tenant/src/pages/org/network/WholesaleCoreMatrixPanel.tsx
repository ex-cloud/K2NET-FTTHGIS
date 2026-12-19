import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import { AlertTriangle, Cable, Loader2, ShieldAlert } from "lucide-react";
import {
  Badge,
  Button,
  Card,
  DataTable,
  DataTableColumnHeader,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  type ColumnDef,
} from "@k2net/ui";
import { useTranslation } from "@k2net/i18n";
import { apiClient } from "../../../lib/api-client";
import {
  formatWholesaleIdr,
  getTia598ColorHex,
  type AffectedLeaseItem,
  type BackboneOutageImpact,
  type Tia598CoreCell,
  type WholesaleCableSummary,
} from "./wholesale-types";

function getCoreCellTone(status: string): string {
  switch ((status || "").toUpperCase()) {
    case "LEASED":
      return "border-primary/50 bg-primary/10 text-foreground";
    case "BROKEN":
      return "border-destructive/50 bg-destructive/10 text-destructive";
    case "USED":
    case "RESERVED":
      return "border-border bg-muted/60 text-muted-foreground";
    default:
      return "border-border/60 bg-background text-foreground";
  }
}

export function WholesaleCoreMatrixPanel({
  cables,
}: {
  cables: WholesaleCableSummary[];
}) {
  const { t } = useTranslation();
  const [selectedCableId, setSelectedCableId] = React.useState("");
  const [simulateOutage, setSimulateOutage] = React.useState(false);

  React.useEffect(() => {
    if (!selectedCableId && cables.length > 0) {
      setSelectedCableId(cables[0].id);
    }
  }, [cables, selectedCableId]);

  const { data: coreCells = [], isLoading: loadingCores } = useQuery<Tia598CoreCell[]>({
    queryKey: ["wholesale-cable-cores", selectedCableId],
    queryFn: () =>
      apiClient<Tia598CoreCell[]>(
        `/api/v1/commercial/wholesale-leases/cables/${encodeURIComponent(selectedCableId)}/cores`
      ),
    enabled: Boolean(selectedCableId),
  });

  const { data: impact, isFetching: loadingImpact } = useQuery<BackboneOutageImpact>({
    queryKey: ["wholesale-outage-impact", selectedCableId],
    queryFn: () =>
      apiClient<BackboneOutageImpact>(
        `/api/v1/commercial/wholesale-leases/outage-impact/${encodeURIComponent(selectedCableId)}`
      ),
    enabled: Boolean(selectedCableId && simulateOutage),
  });

  const tubes = React.useMemo(() => {
    const grouped = new Map<number, { tubeColor: string; cores: Tia598CoreCell[] }>();
    for (const cell of coreCells) {
      const entry = grouped.get(cell.tubeIndex) || { tubeColor: cell.tubeColor, cores: [] };
      entry.cores.push(cell);
      grouped.set(cell.tubeIndex, entry);
    }
    return Array.from(grouped.entries()).sort((a, b) => a[0] - b[0]);
  }, [coreCells]);

  const impactColumns = React.useMemo<ColumnDef<AffectedLeaseItem>[]>(
    () => [
      {
        accessorKey: "lesseeCompanyName",
        header: ({ column }) => (
          <DataTableColumnHeader column={column} title={t("gis.wholesale_impact_col_partner")} />
        ),
        cell: ({ row }) => (
          <div className="space-y-0.5">
            <div className="text-xs font-medium text-foreground">{row.original.lesseeCompanyName}</div>
            <div className="text-[11px] font-mono text-muted-foreground">{row.original.contractNumber}</div>
          </div>
        ),
      },
      {
        accessorKey: "affectedCoreNumbers",
        header: ({ column }) => (
          <DataTableColumnHeader column={column} title={t("gis.wholesale_impact_col_cores")} />
        ),
        cell: ({ row }) => (
          <div className="flex flex-wrap gap-1">
            {row.original.affectedCoreNumbers.map((num) => (
              <Badge key={num} variant="outline" className="text-[10px] font-mono">
                #{num}
              </Badge>
            ))}
          </div>
        ),
      },
      {
        accessorKey: "lesseeContactEmail",
        header: ({ column }) => (
          <DataTableColumnHeader column={column} title={t("gis.wholesale_impact_col_contact")} />
        ),
        cell: ({ row }) => (
          <div className="text-[11px] font-mono text-muted-foreground">
            <div>{row.original.lesseeContactEmail || "-"}</div>
            <div>{row.original.lesseeContactPhone || ""}</div>
          </div>
        ),
      },
      {
        accessorKey: "monthlyRecurringIdr",
        header: ({ column }) => (
          <DataTableColumnHeader column={column} title={t("gis.wholesale_impact_col_risk")} />
        ),
        cell: ({ row }) => (
          <div className="space-y-0.5 text-right font-mono">
            <div className="text-xs font-medium text-destructive">
              {formatWholesaleIdr(row.original.monthlyRecurringIdr)}
            </div>
            <div className="text-[10px] text-muted-foreground">SLA {row.original.slaAvailabilityPct}%</div>
          </div>
        ),
      },
    ],
    [t]
  );

  return (
    <div className="space-y-4">
      <Card className="p-4 border-border/60 bg-card space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2 flex-1 max-w-md">
            <Cable className="size-4 text-primary shrink-0" />
            <Select
              value={selectedCableId}
              onValueChange={(val) => {
                setSelectedCableId(val);
                setSimulateOutage(false);
              }}
            >
              <SelectTrigger aria-label={t("gis.wholesale_matrix_select_cable")} className="h-8 text-xs font-mono">
                <SelectValue placeholder={t("gis.wholesale_matrix_select_cable")} />
              </SelectTrigger>
              <SelectContent>
                {cables.map((c) => (
                  <SelectItem key={c.id} value={c.id} className="text-xs font-mono">
                    {c.code} · {c.fiberCount}c · {c.leasedCores} leased / {c.availableCores} avail ({Math.round(c.lengthMeters)}m)
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
              <Badge variant="outline" className="text-[10px]">{t("gis.wholesale_matrix_legend_avail")}</Badge>
              <Badge variant="outline" className="text-[10px] border-primary/50 bg-primary/10 text-primary">
                {t("gis.wholesale_matrix_legend_leased")}
              </Badge>
              <Badge variant="outline" className="text-[10px] bg-muted/60">{t("gis.wholesale_matrix_legend_used")}</Badge>
              <Badge variant="outline" className="text-[10px] border-destructive/50 text-destructive">
                {t("gis.wholesale_matrix_legend_broken")}
              </Badge>
            </div>
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={!selectedCableId || loadingImpact}
              onClick={() => setSimulateOutage(true)}
              className="gap-1.5 border-destructive/40 text-destructive hover:text-destructive"
            >
              {loadingImpact ? (
                <Loader2 className="size-3.5 animate-spin" />
              ) : (
                <AlertTriangle className="size-3.5" />
              )}
              {t("gis.wholesale_matrix_btn_simulate")}
            </Button>
          </div>
        </div>

        {loadingCores ? (
          <div className="py-10 flex items-center justify-center">
            <Loader2 className="size-5 animate-spin text-muted-foreground" />
          </div>
        ) : (
          <div className="space-y-3">
            {tubes.map(([tubeIdx, group]) => (
              <div key={tubeIdx} className="space-y-1.5">
                <div className="text-[11px] font-mono font-medium text-muted-foreground">
                  {t("gis.wholesale_matrix_tube_label", { index: tubeIdx, color: group.tubeColor })}
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-2">
                  {group.cores.map((cell) => (
                    <div
                      key={cell.fiberCoreId}
                      className={`rounded-md border px-2.5 py-2 text-xs font-mono ${getCoreCellTone(cell.status)}`}
                    >
                      <div className="flex items-center justify-between gap-1">
                        <span className="inline-flex items-center gap-1.5 font-medium">
                          <span
                            className="size-2 rounded-full border border-border/70 shrink-0"
                            style={{ backgroundColor: getTia598ColorHex(cell.coreColor) }}
                            aria-hidden="true"
                          />
                          #{cell.coreNumber}
                        </span>
                        <span className="text-[10px] opacity-80">{cell.coreColor}</span>
                      </div>
                      <div className="mt-1 text-[10px] truncate">
                        {cell.lesseeCompanyName
                          ? `${cell.contractNumber} · ${cell.lesseeCompanyName}`
                          : cell.status}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        )}
      </Card>

      {simulateOutage && impact && (
        <Card className="p-4 border-destructive/40 bg-card space-y-3">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-start gap-2.5">
              <ShieldAlert className="size-4 text-destructive shrink-0 mt-0.5" />
              <div className="space-y-0.5">
                <div className="text-xs font-semibold text-foreground">
                  {t("gis.wholesale_impact_title", { cable: impact.cableCode })}
                </div>
                <div className="text-xs text-muted-foreground">
                  {impact.impactedLeaseCount > 0
                    ? t("gis.wholesale_impact_summary", {
                        leases: impact.impactedLeaseCount,
                        cores: impact.impactedCoreCount,
                        mrr: formatWholesaleIdr(impact.impactedMonthlyMrrIdr),
                      })
                    : t("gis.wholesale_impact_safe")}
                </div>
              </div>
            </div>
          </div>

          {impact.affectedLeases.length > 0 && (
            <DataTable
              columns={impactColumns}
              data={impact.affectedLeases}
              density="compact"
            />
          )}
        </Card>
      )}
    </div>
  );
}
