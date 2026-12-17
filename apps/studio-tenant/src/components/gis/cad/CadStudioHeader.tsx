import { ArrowLeft, CheckCircle2, CloudUpload, Copy, Loader2, Lock, PanelRightClose, PanelRightOpen, RotateCcw, Save, Send, Unlock } from "lucide-react";
import { Badge, Button, PageHeader } from "@k2net/ui";
import { useTranslation } from "@k2net/i18n";
import type { CadWorkspaceRecord } from "./cad-types";

export function CadStudioHeader({
  projectId,
  workspace,
  canAccessCadBuilder,
  isLocked,
  isSaving,
  isCommitting,
  isTransitioning,
  isCloning,
  hasDrafts,
  inspectorOpen,
  onBack,
  onSaveDraft,
  onTransitionStatus,
  onCloneRevision,
  onOpenUnlock,
  onOpenCommit,
  onToggleInspector,
}: {
  projectId: string;
  workspace?: CadWorkspaceRecord;
  canAccessCadBuilder: boolean;
  isLocked: boolean;
  isSaving: boolean;
  isCommitting: boolean;
  isTransitioning: boolean;
  isCloning: boolean;
  hasDrafts: boolean;
  inspectorOpen: boolean;
  onBack: () => void;
  onSaveDraft: () => void;
  onTransitionStatus: (status: string) => void;
  onCloneRevision: () => void;
  onOpenUnlock: () => void;
  onOpenCommit: () => void;
  onToggleInspector: () => void;
}) {
  const { t } = useTranslation();
  const st = workspace?.status;
  return (
    <PageHeader
      breadcrumbs={[
        { label: t("nav.projects"), href: "/projects" },
        { label: t("gis.cad_ws_title"), href: `/project/${projectId}/infrastructure/canvas` },
        { label: workspace?.code || t("gis.canvas_builder_title") },
      ]}
      title={workspace ? `${workspace.code} — ${workspace.name}` : t("gis.canvas_builder_title")}
      badge={workspace && (
        <div className="flex items-center gap-1.5">
          <Badge variant="outline" className="font-mono text-[10px] font-medium">{workspace.designStage}</Badge>
          <Badge variant="secondary" className="font-mono text-[10px] font-medium inline-flex items-center gap-1">
            {isLocked && <Lock className="size-2.5" />}
            {workspace.status}
          </Badge>
        </div>
      )}
      actions={canAccessCadBuilder ? (
        <div className="flex items-center gap-1.5">
          <Button size="sm" variant="outline" onClick={onBack} className="h-7 px-2.5 text-xs font-medium gap-1">
            <ArrowLeft className="size-3.5" />
            {t("gis.cad_ws_btn_back")}
          </Button>
          {isLocked ? (
            <>
              <Button size="sm" variant="outline" disabled={isCloning || !workspace} onClick={onCloneRevision} className="h-7 px-2.5 text-xs font-medium gap-1.5">
                {isCloning ? <Loader2 className="size-3.5 animate-spin" /> : <Copy className="size-3.5" />}
                {t("gis.cad_ws_btn_clone_revision")}
              </Button>
              <Button size="sm" disabled={!workspace} onClick={onOpenUnlock} className="h-7 px-2.5 text-xs font-medium gap-1.5">
                <Unlock className="size-3.5" />
                {t("gis.cad_ws_btn_unlock")}
              </Button>
            </>
          ) : (
            <>
              {st === "DRAFT" && (
                <Button size="sm" variant="outline" disabled={isTransitioning || !hasDrafts} onClick={() => onTransitionStatus("IN_REVIEW")} className="h-7 px-2.5 text-xs font-medium gap-1">
                  <Send className="size-3.5" />
                  {t("gis.cad_ws_status_submit")}
                </Button>
              )}
              {(st === "IN_REVIEW" || st === "APPROVED") && (
                <Button size="sm" variant="ghost" disabled={isTransitioning} onClick={() => onTransitionStatus("DRAFT")} className="h-7 px-2 text-xs font-medium gap-1">
                  <RotateCcw className="size-3.5" />
                  {t("gis.cad_ws_btn_return_draft")}
                </Button>
              )}
              {st === "IN_REVIEW" && (
                <Button size="sm" variant="secondary" disabled={isTransitioning} onClick={() => onTransitionStatus("APPROVED")} className="h-7 px-2.5 text-xs font-medium gap-1">
                  <CheckCircle2 className="size-3.5" />
                  {t("gis.cad_ws_status_approve")}
                </Button>
              )}
              <Button size="sm" variant="outline" disabled={isSaving || !workspace} onClick={onSaveDraft} className="h-7 px-2.5 text-xs font-medium gap-1.5">
                {isSaving ? <Loader2 className="size-3.5 animate-spin" /> : <CloudUpload className="size-3.5" />}
                {isSaving ? t("gis.cad_saving") : t("gis.cad_save_draft")}
              </Button>
              <Button size="sm" disabled={isCommitting || !hasDrafts} onClick={onOpenCommit} className="h-7 px-2.5 text-xs font-medium gap-1.5">
                <Save className="size-3.5" />
                {t("gis.cad_commit_postgis")}
              </Button>
            </>
          )}
          <Button size="sm" variant="ghost" onClick={onToggleInspector} className="h-7 w-7 p-0">
            {inspectorOpen ? <PanelRightClose className="size-4" /> : <PanelRightOpen className="size-4" />}
          </Button>
        </div>
      ) : undefined}
    />
  );
}
