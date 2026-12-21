import * as React from "react";
import { Link } from "@tanstack/react-router";
import { AlertTriangle, ExternalLink, Eye, Loader2, Lock, Plus, Sparkles, Trash2 } from "lucide-react";
import {
  ActionTooltip,
  Badge,
  Button,
  Card,
  DataTable,
  DataTableColumnHeader,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  type ColumnDef,
} from "@k2net/ui";
import { useTranslation } from "@k2net/i18n";
import {
  formatPlannerIdr,
  getOpticalStatusTone,
  type AiDesignRunSummary,
  type DesignerContextResponse,
} from "./ai-planner-types";

export function CadWorkspacesPrimaryActions({
  activeTab,
  onLaunchAiPlanner,
  onNewWorkspace,
}: {
  activeTab: "workspaces" | "ai_planner";
  onLaunchAiPlanner: () => void;
  onNewWorkspace: () => void;
}) {
  const { t } = useTranslation();
  const isAi = activeTab === "ai_planner";
  return (
    <div className="flex items-center gap-2">
      <Button
        size="sm"
        variant={isAi ? "default" : "outline"}
        onClick={onLaunchAiPlanner}
        className="h-7 px-2.5 text-xs font-medium gap-1.5"
      >
        <Sparkles className="size-3.5" />
        {t("gis.ai_planner_btn_launch")}
      </Button>
      <Button
        size="sm"
        variant={isAi ? "outline" : "default"}
        onClick={onNewWorkspace}
        className="h-7 px-2.5 text-xs font-medium gap-1.5"
      >
        <Plus className="size-3.5" />
        {t("gis.cad_ws_btn_new")}
      </Button>
    </div>
  );
}

export function AiFtthPlannerHistoryPanel({
  context,
  runs,
  isLoading,
  canManage,
  onInspectRun,
  onOpenCadDraft,
  onOpenLinkedWorkspace,
  onDeleteRun,
  isDeletingRun = false,
  onLaunchWizard,
}: {
  context?: DesignerContextResponse;
  runs: AiDesignRunSummary[];
  isLoading: boolean;
  canManage: boolean;
  onInspectRun: (runId: string) => void;
  onOpenCadDraft: (runId: string) => void;
  onOpenLinkedWorkspace: (workspaceId: string) => void;
  onDeleteRun: (runId: string, onSuccess?: () => void) => void;
  isDeletingRun?: boolean;
  onLaunchWizard: () => void;
}) {
  const { t } = useTranslation();
  const [deleteTarget, setDeleteTarget] = React.useState<AiDesignRunSummary | null>(null);

  const columns = React.useMemo<ColumnDef<AiDesignRunSummary>[]>(
    () => [
      {
        accessorKey: "runCode",
        header: ({ column }) => (
          <DataTableColumnHeader column={column} title={t("gis.ai_planner_col_run")} />
        ),
        cell: ({ row }) => (
          <div className="space-y-0.5 max-w-[230px]">
            <div className="text-xs font-medium text-foreground truncate">{row.original.name}</div>
            <div className="text-[11px] font-mono text-muted-foreground">{row.original.runCode}</div>
          </div>
        ),
      },
      {
        accessorKey: "splitterRatio",
        header: ({ column }) => (
          <DataTableColumnHeader column={column} title={t("gis.ai_planner_col_config")} />
        ),
        cell: ({ row }) => (
          <div className="space-y-0.5 font-mono text-xs">
            <div>
              1:{row.original.splitterRatio} · Rec {row.original.recommendedRatio}
            </div>
            <div className="text-[10px] text-muted-foreground">{row.original.inputMode}</div>
          </div>
        ),
      },
      {
        accessorKey: "homepassCount",
        header: ({ column }) => (
          <DataTableColumnHeader column={column} title={t("gis.ai_planner_col_topology")} />
        ),
        cell: ({ row }) => (
          <div className="space-y-0.5 font-mono text-xs">
            <div>
              {row.original.homepassCount} HP · {row.original.odpCount} ODP · {row.original.poleCount} poles
            </div>
            <div className="text-[10px] text-muted-foreground">
              Dist {Math.round(row.original.distributionCableMeters)}m · Drop{" "}
              {Math.round(row.original.dropCableMeters)}m
            </div>
          </div>
        ),
      },
      {
        accessorKey: "worstOntRxDbm",
        header: ({ column }) => (
          <DataTableColumnHeader column={column} title={t("gis.ai_planner_col_optical")} />
        ),
        cell: ({ row }) => (
          <div className="flex items-center gap-1.5 font-mono text-xs">
            <span>{row.original.worstOntRxDbm} dBm</span>
            <Badge
              variant="outline"
              className={`text-[10px] ${getOpticalStatusTone(row.original.linkBudgetStatus)}`}
            >
              {row.original.linkBudgetStatus}
            </Badge>
          </div>
        ),
      },
      {
        accessorKey: "estimatedCapexIdr",
        header: ({ column }) => (
          <DataTableColumnHeader column={column} title={t("gis.ai_planner_col_capex")} />
        ),
        cell: ({ row }) => (
          <div className="space-y-0.5 font-mono text-xs">
            <div>{formatPlannerIdr(row.original.estimatedCapexIdr)}</div>
            <div className="text-[10px] text-muted-foreground">
              {formatPlannerIdr(row.original.capexPerHomepassIdr)}/HP
            </div>
          </div>
        ),
      },
      {
        accessorKey: "status",
        header: ({ column }) => (
          <DataTableColumnHeader column={column} title={t("gis.ai_planner_col_status")} />
        ),
        cell: ({ row }) => (
          <Badge variant="outline" className="text-[10px] font-mono">
            {row.original.status}
          </Badge>
        ),
      },
      {
        id: "actions",
        header: () => <div className="text-right text-xs">{t("gis.ai_planner_col_actions")}</div>,
        cell: ({ row }) => (
          <div className="flex items-center justify-end gap-1">
            <ActionTooltip label={t("gis.ai_planner_btn_inspect")} enableGlobalShortcut={false}>
              <Button
                type="button"
                size="xs"
                variant="outline"
                onClick={() => onInspectRun(row.original.id)}
                className="gap-1"
              >
                <Eye className="size-3" />
                1:8 vs 1:16
              </Button>
            </ActionTooltip>
            {row.original.workspaceId ? (
              <ActionTooltip label={t("gis.ai_planner_btn_open_linked")} enableGlobalShortcut={false}>
                <Button
                  type="button"
                  size="xs"
                  variant="default"
                  onClick={() => onOpenLinkedWorkspace(row.original.workspaceId!)}
                  className="gap-1"
                >
                  <ExternalLink className="size-3" />
                  {t("gis.ai_planner_btn_open_linked")}
                </Button>
              </ActionTooltip>
            ) : (
              canManage && (
                <ActionTooltip label={t("gis.ai_planner_btn_open_cad")} enableGlobalShortcut={false}>
                  <Button
                    type="button"
                    size="xs"
                    variant="default"
                    onClick={() => onOpenCadDraft(row.original.id)}
                    className="gap-1"
                  >
                    <ExternalLink className="size-3" />
                    {t("gis.ai_planner_btn_open_linked")}
                  </Button>
                </ActionTooltip>
              )
            )}
            {canManage && (
              <ActionTooltip label={t("gis.ai_planner_btn_delete")} enableGlobalShortcut={false}>
                <Button
                  type="button"
                  size="xs"
                  variant="ghost"
                  onClick={() => setDeleteTarget(row.original)}
                  aria-label={t("gis.ai_planner_btn_delete")}
                  className="text-destructive hover:text-destructive"
                >
                  <Trash2 className="size-3" />
                </Button>
              </ActionTooltip>
            )}
          </div>
        ),
      },
    ],
    [canManage, onInspectRun, onOpenCadDraft, onOpenLinkedWorkspace, t]
  );

  if (context && !context.entitled) {
    return (
      <div className="p-6 max-w-3xl">
        <Card className="p-6 border-border/60 bg-card flex items-start gap-3">
          <div className="p-2 rounded-lg bg-muted border border-border/60 shrink-0">
            <Lock className="size-4 text-muted-foreground" />
          </div>
          <div className="space-y-1.5">
            <div className="flex items-center gap-2">
              <h3 className="text-sm font-semibold text-foreground">{t("gis.ai_planner_locked_title")}</h3>
              <Badge variant="outline" className="text-[10px] font-mono">PKG_AI_FTTH_DESIGNER</Badge>
            </div>
            <p className="text-xs text-muted-foreground leading-relaxed">{t("gis.ai_planner_locked_desc")}</p>
            <div className="pt-1">
              <Button asChild size="sm" variant="outline">
                <Link to="/billing/marketplace">{t("gis.ai_planner_open_marketplace")}</Link>
              </Button>
            </div>
          </div>
        </Card>
      </div>
    );
  }

  return (
    <>
      <DataTable
        columns={columns}
        data={runs}
        isLoading={isLoading}
        density="compact"
        emptyState={{
          icon: <Sparkles className="size-5 text-muted-foreground/60" />,
          title: t("gis.ai_planner_tab_runs"),
          description: t("gis.ai_planner_empty_runs"),
          action: canManage ? (
            <Button type="button" size="sm" onClick={onLaunchWizard} className="gap-1.5">
              <Sparkles className="size-3.5" />
              {t("gis.ai_planner_btn_launch")}
            </Button>
          ) : undefined,
        }}
        containerClassName="border-0 rounded-none shadow-none bg-transparent"
      />
      <Dialog open={Boolean(deleteTarget)} onOpenChange={(o) => !o && !isDeletingRun && setDeleteTarget(null)}>
        <DialogContent className="sm:max-w-md border-border bg-card">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-sm font-semibold">
              <AlertTriangle className="size-4 text-destructive" />
              {t("gis.ai_planner_delete_title")}
            </DialogTitle>
            <DialogDescription className="text-xs">
              {t("gis.ai_planner_delete_desc", {
                code: deleteTarget?.runCode || "",
                name: deleteTarget?.name || "",
              })}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2 pt-2">
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={isDeletingRun}
              onClick={() => setDeleteTarget(null)}
              className="h-7 px-2.5 text-xs font-medium"
            >
              {t("common.cancel")}
            </Button>
            <Button
              type="button"
              size="sm"
              variant="destructive"
              disabled={!deleteTarget || isDeletingRun}
              onClick={() =>
                deleteTarget &&
                onDeleteRun(deleteTarget.id, () => setDeleteTarget(null))
              }
              className="h-7 px-2.5 text-xs font-medium gap-1.5"
            >
              {isDeletingRun && <Loader2 className="size-3.5 animate-spin" />}
              {t("common.delete")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
