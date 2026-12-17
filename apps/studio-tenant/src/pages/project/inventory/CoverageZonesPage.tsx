import * as React from "react";
import { useNavigate, useParams } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  EnterpriseCommandCenterShell,
  EnterpriseKpiGrid,
  RichKpiCard,
  EnterpriseToolbar,
  DataTable,
  DataTableColumnHeader,
  Badge,
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Input,
  Label,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Textarea,
  type ColumnDef,
} from "@k2net/ui";
import {
  AlertTriangle,
  Compass,
  Home,
  Layers,
  Loader2,
  MapPin,
  Maximize2,
  Pencil,
  Pentagon,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";
import { useTranslation } from "@k2net/i18n";
import { apiClient } from "../../../lib/api-client";
import { usePermissions } from "../../../hooks/use-permissions";
import { formatAreaLabel } from "../../../components/gis/cad/cad-geometry";
import type { CadZoneType } from "../../../components/gis/cad/cad-types";

interface CadZoneRecord {
  id: string;
  projectId: string;
  code: string;
  name: string;
  zoneType: CadZoneType;
  fillColor: string;
  areaSqm: number;
  perimeterM: number;
  coordinates?: number[][];
  notes?: string | null;
  homepassCount?: number;
  createdAt?: string | null;
}

const ZONE_TYPES: CadZoneType[] = [
  "CLUSTER_BOUNDARY",
  "FDH_AREA",
  "FAT_AREA",
  "RESTRICTED_ROW",
  "SURVEY_AREA",
];
const ZONE_COLORS = ["#38bdf8", "#10b981", "#f59e0b", "#a855f7", "#ef4444"] as const;

function EditZoneDialog({
  zone,
  onClose,
  isSaving,
  onSave,
}: {
  zone: CadZoneRecord | null;
  onClose: () => void;
  isSaving: boolean;
  onSave: (id: string, payload: Partial<CadZoneRecord>) => void;
}) {
  const { t } = useTranslation();
  const [name, setName] = React.useState("");
  const [zoneType, setZoneType] = React.useState<CadZoneType>("CLUSTER_BOUNDARY");
  const [fillColor, setFillColor] = React.useState("#38bdf8");
  const [notes, setNotes] = React.useState("");

  React.useEffect(() => {
    if (zone) {
      setName(zone.name);
      setZoneType(zone.zoneType);
      setFillColor(zone.fillColor || "#38bdf8");
      setNotes(zone.notes || "");
    }
  }, [zone]);

  return (
    <Dialog open={Boolean(zone)} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-md border-border bg-card">
        <DialogHeader>
          <DialogTitle className="text-sm font-semibold">{t("gis.zones_edit_title")}</DialogTitle>
          <DialogDescription className="text-xs font-mono">{zone?.code}</DialogDescription>
        </DialogHeader>
        <div className="space-y-3 py-1">
          <div className="space-y-1">
            <Label className="text-xs">{t("gis.cad_zone_name")}</Label>
            <Input value={name} onChange={(e) => setName(e.target.value)} className="h-8 text-xs" />
          </div>
          <div className="space-y-1">
            <Label className="text-xs">{t("gis.cad_zone_type")}</Label>
            <Select value={zoneType} onValueChange={(v) => setZoneType(v as CadZoneType)}>
              <SelectTrigger className="h-8 text-xs font-mono"><SelectValue /></SelectTrigger>
              <SelectContent>
                {ZONE_TYPES.map((zt) => <SelectItem key={zt} value={zt} className="text-xs font-mono">{zt}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1">
            <Label className="text-xs">{t("gis.cad_zone_color")}</Label>
            <div className="flex items-center gap-2">
              {ZONE_COLORS.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => setFillColor(preset)}
                  aria-label={preset}
                  className={`h-6 w-6 rounded-full border-2 ${fillColor === preset ? "border-foreground scale-110" : "border-border"}`}
                  style={{ backgroundColor: preset }}
                />
              ))}
            </div>
          </div>
          <div className="space-y-1">
            <Label className="text-xs">{t("gis.zones_edit_notes")}</Label>
            <Textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={2} className="text-xs" />
          </div>
        </div>
        <DialogFooter className="gap-2 pt-2">
          <Button type="button" size="sm" variant="outline" onClick={onClose} className="h-7 px-2.5 text-xs font-medium">{t("common.cancel")}</Button>
          <Button
            type="button"
            size="sm"
            disabled={isSaving || !name.trim()}
            onClick={() => zone && onSave(zone.id, { name: name.trim(), zoneType, fillColor, notes })}
            className="h-7 px-2.5 text-xs font-medium gap-1.5"
          >
            {isSaving && <Loader2 className="size-3.5 animate-spin" />}
            {t("common.save")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function CoverageZonesPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { projectId } = useParams({ strict: false }) as { projectId: string };
  const { canAccess } = usePermissions();
  const canManage = canAccess("network.manage");

  const [search, setSearch] = React.useState("");
  const [typeFilter, setTypeFilter] = React.useState("ALL");
  const [compactView, setCompactView] = React.useState(false);
  const [editing, setEditing] = React.useState<CadZoneRecord | null>(null);
  const [applyTarget, setApplyTarget] = React.useState<CadZoneRecord | null>(null);
  const [deleteTarget, setDeleteTarget] = React.useState<CadZoneRecord | null>(null);

  const { data: zones = [], isLoading, isFetching, refetch } = useQuery<CadZoneRecord[]>({
    queryKey: ["cad-zones", projectId],
    queryFn: () => apiClient<CadZoneRecord[]>(`/api/v1/network/cad/zones?projectId=${encodeURIComponent(projectId)}`),
    enabled: Boolean(projectId),
  });

  const invalidate = () => void queryClient.invalidateQueries({ queryKey: ["cad-zones", projectId] });

  const updateMutation = useMutation({
    mutationFn: ({ id, payload }: { id: string; payload: Partial<CadZoneRecord> }) =>
      apiClient<CadZoneRecord>(`/api/v1/network/cad/zones/${id}`, { method: "PUT", body: JSON.stringify(payload) }),
    onSuccess: () => {
      toast.success(t("gis.zones_toast_updated"));
      setEditing(null);
      invalidate();
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const applyBoundaryMutation = useMutation({
    mutationFn: (id: string) => apiClient<CadZoneRecord>(`/api/v1/network/cad/zones/${id}/apply-boundary`, { method: "POST" }),
    onSuccess: () => {
      toast.success(t("gis.zones_toast_boundary_applied"));
      setApplyTarget(null);
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => apiClient<void>(`/api/v1/network/cad/zones/${id}`, { method: "DELETE" }),
    onSuccess: () => {
      toast.success(t("gis.zones_toast_deleted"));
      setDeleteTarget(null);
      invalidate();
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const filtered = React.useMemo(() => {
    const q = search.trim().toLowerCase();
    return zones.filter((z) => {
      if (typeFilter !== "ALL" && z.zoneType !== typeFilter) return false;
      if (!q) return true;
      return z.code.toLowerCase().includes(q) || z.name.toLowerCase().includes(q) || (z.notes || "").toLowerCase().includes(q);
    });
  }, [zones, search, typeFilter]);

  const totalAreaSqm = React.useMemo(() => zones.reduce((acc, z) => acc + (z.areaSqm || 0), 0), [zones]);
  const totalHomepasses = React.useMemo(() => zones.reduce((acc, z) => acc + (z.homepassCount || 0), 0), [zones]);
  const distinctTypes = React.useMemo(() => new Set(zones.map((z) => z.zoneType)).size, [zones]);

  const columns = React.useMemo<ColumnDef<CadZoneRecord>[]>(
    () => [
      {
        accessorKey: "code",
        header: ({ column }) => <DataTableColumnHeader column={column} title={t("gis.zones_col_zone")} />,
        cell: ({ row }) => {
          const z = row.original;
          const swatchColor = z.fillColor || "#38bdf8";
          return (
            <div className="flex items-center gap-2">
              <span className="h-3 w-3 rounded-xs border border-border shrink-0" style={{ backgroundColor: swatchColor }} />
              <div>
                <div className="text-xs font-medium text-foreground">{z.name}</div>
                <div className="text-[11px] font-mono text-muted-foreground">{z.code}</div>
              </div>
            </div>
          );
        },
      },
      {
        accessorKey: "zoneType",
        header: t("gis.zones_col_type"),
        cell: ({ row }) => <Badge variant="outline" className="text-[10px] font-medium font-mono">{row.original.zoneType}</Badge>,
      },
      {
        accessorKey: "areaSqm",
        header: t("gis.zones_col_area"),
        cell: ({ row }) => (
          <div className="text-[11px] font-mono">
            <div className="text-foreground">{formatAreaLabel(row.original.areaSqm || 0)}</div>
            <div className="text-muted-foreground">{(row.original.perimeterM || 0).toFixed(1)} m</div>
          </div>
        ),
      },
      {
        accessorKey: "homepassCount",
        header: t("gis.zones_col_homepasses"),
        cell: ({ row }) => <span className="text-xs font-mono font-medium text-foreground">{row.original.homepassCount ?? 0}</span>,
      },
      {
        id: "actions",
        header: () => <div className="text-right">{t("common.actions")}</div>,
        cell: ({ row }) => {
          const z = row.original;
          return (
            <div className="flex items-center justify-end gap-1">
              <Button
                size="xs"
                variant="outline"
                onClick={() => void navigate({ to: "/project/$projectId/infrastructure/topology", params: { projectId } })}
                className="h-6 px-2 text-[11px] font-medium gap-1"
              >
                <MapPin className="size-3" />
                {t("gis.zones_btn_view_map")}
              </Button>
              {canManage && (
                <>
                  <Button size="xs" variant="ghost" onClick={() => setApplyTarget(z)} title={t("gis.zones_btn_apply_boundary")} className="h-6 px-1.5">
                    <Compass className="size-3" />
                  </Button>
                  <Button size="xs" variant="ghost" onClick={() => setEditing(z)} title={t("common.edit")} className="h-6 px-1.5">
                    <Pencil className="size-3" />
                  </Button>
                  <Button size="xs" variant="ghost" onClick={() => setDeleteTarget(z)} title={t("common.delete")} className="h-6 px-1.5 text-destructive hover:text-destructive">
                    <Trash2 className="size-3" />
                  </Button>
                </>
              )}
            </div>
          );
        },
      },
    ],
    [t, canManage, navigate, projectId]
  );

  return (
    <>
      <EnterpriseCommandCenterShell
        icon={<Pentagon className="size-5" />}
        title={t("gis.zones_page_title")}
        description={t("gis.zones_page_subtitle")}
        compactView={compactView}
        kpiGrid={
          <EnterpriseKpiGrid columns={4}>
            <RichKpiCard title={t("gis.zones_kpi_total")} value={String(zones.length)} description={t("gis.zones_kpi_total_sub")} icon={<Pentagon className="size-4" />} />
            <RichKpiCard title={t("gis.zones_kpi_area")} value={formatAreaLabel(totalAreaSqm)} description={t("gis.zones_kpi_area_sub")} icon={<Maximize2 className="size-4" />} />
            <RichKpiCard title={t("gis.zones_kpi_homepasses")} value={String(totalHomepasses)} description={t("gis.zones_kpi_homepasses_sub")} icon={<Home className="size-4" />} />
            <RichKpiCard title={t("gis.zones_kpi_types")} value={String(distinctTypes)} description={t("gis.zones_kpi_types_sub")} icon={<Layers className="size-4" />} />
          </EnterpriseKpiGrid>
        }
        toolbar={
          <EnterpriseToolbar
            searchValue={search}
            onSearchChange={setSearch}
            searchPlaceholder={t("common.search")}
            compactView={compactView}
            onToggleCompactView={() => setCompactView((v) => !v)}
            onRefresh={() => void refetch()}
            isRefreshing={isFetching}
            filters={
              <Select value={typeFilter} onValueChange={setTypeFilter}>
                <SelectTrigger className="h-7 w-40 text-xs font-mono"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="ALL" className="text-xs font-mono">ALL</SelectItem>
                  {ZONE_TYPES.map((zt) => <SelectItem key={zt} value={zt} className="text-xs font-mono">{zt}</SelectItem>)}
                </SelectContent>
              </Select>
            }
          />
        }
      >
        <DataTable columns={columns} data={filtered} isLoading={isLoading} density="compact" containerClassName="border-0 rounded-none shadow-none bg-transparent" />
      </EnterpriseCommandCenterShell>

      <EditZoneDialog
        zone={editing}
        onClose={() => setEditing(null)}
        isSaving={updateMutation.isPending}
        onSave={(id, payload) => updateMutation.mutate({ id, payload })}
      />

      <Dialog open={Boolean(applyTarget)} onOpenChange={(o) => !o && setApplyTarget(null)}>
        <DialogContent className="sm:max-w-md border-border bg-card">
          <DialogHeader>
            <DialogTitle className="text-sm font-semibold">{t("gis.zones_apply_title")}</DialogTitle>
            <DialogDescription className="text-xs">
              {t("gis.zones_apply_desc", { code: applyTarget?.code || "", name: applyTarget?.name || "" })}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2 pt-2">
            <Button type="button" size="sm" variant="outline" onClick={() => setApplyTarget(null)} className="h-7 px-2.5 text-xs font-medium">{t("common.cancel")}</Button>
            <Button type="button" size="sm" disabled={applyBoundaryMutation.isPending} onClick={() => applyTarget && applyBoundaryMutation.mutate(applyTarget.id)} className="h-7 px-2.5 text-xs font-medium gap-1.5">
              {applyBoundaryMutation.isPending && <Loader2 className="size-3.5 animate-spin" />}
              {t("common.confirm")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={Boolean(deleteTarget)} onOpenChange={(o) => !o && setDeleteTarget(null)}>
        <DialogContent className="sm:max-w-md border-border bg-card">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-sm font-semibold">
              <AlertTriangle className="size-4 text-destructive" />
              {t("gis.zones_delete_title")}
            </DialogTitle>
            <DialogDescription className="text-xs">
              {t("gis.zones_delete_desc", { code: deleteTarget?.code || "", name: deleteTarget?.name || "" })}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2 pt-2">
            <Button type="button" size="sm" variant="outline" onClick={() => setDeleteTarget(null)} className="h-7 px-2.5 text-xs font-medium">{t("common.cancel")}</Button>
            <Button type="button" size="sm" variant="destructive" disabled={deleteMutation.isPending} onClick={() => deleteTarget && deleteMutation.mutate(deleteTarget.id)} className="h-7 px-2.5 text-xs font-medium gap-1.5">
              {deleteMutation.isPending && <Loader2 className="size-3.5 animate-spin" />}
              {t("common.delete")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
