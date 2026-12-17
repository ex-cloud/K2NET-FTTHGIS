import {
  Badge,
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@k2net/ui";
import { AlertTriangle, CheckCircle2, Loader2, Save, Wand2 } from "lucide-react";
import { useTranslation } from "@k2net/i18n";
import type { CadValidationResult } from "./cad-types";

export function CadPreCommitModal({
  open,
  onOpenChange,
  workspaceCode,
  byKind,
  totalMeters,
  totalCost,
  validation,
  isValidating,
  onAutoDeduplicate,
  isCommitting,
  onConfirm,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  workspaceCode: string;
  byKind: Record<string, number>;
  totalMeters: number;
  totalCost: number;
  validation?: CadValidationResult;
  isValidating?: boolean;
  onAutoDeduplicate: () => void;
  isCommitting: boolean;
  onConfirm: () => void;
}) {
  const { t, formatCurrency } = useTranslation();
  const entries = Object.entries(byKind).filter(([, count]) => count > 0);
  const hasDuplicates = Boolean(
    validation?.issues.some(
      (i) =>
        i.category === "DUPLICATE_IN_BATCH" ||
        i.category === "EXISTS_IN_DB" ||
        i.category === "CONFLICT_OTHER_WORKSPACE"
    )
  );
  const isBlocked = isCommitting || Boolean(isValidating) || Boolean(validation && !validation.valid);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg border-border bg-card">
        <DialogHeader>
          <DialogTitle className="text-sm font-semibold">{t("gis.cad_commit_modal_title")}</DialogTitle>
          <DialogDescription className="text-xs">{t("gis.cad_commit_modal_desc")}</DialogDescription>
        </DialogHeader>

        <div className="rounded-lg border border-border bg-muted/20 p-3 space-y-2 text-xs font-mono">
          <div className="text-muted-foreground">Workspace: <strong className="text-foreground">{workspaceCode}</strong></div>
          <div className="grid grid-cols-2 gap-1.5 pt-1 border-t border-border/60">
            {entries.map(([kind, count]) => (
              <div key={kind} className="flex items-center justify-between rounded bg-background/60 px-2 py-1 border border-border/60">
                <span className="uppercase text-muted-foreground">{kind}</span>
                <strong className="text-foreground">+{count}</strong>
              </div>
            ))}
          </div>
          <div className="pt-2 border-t border-border/60 flex items-center justify-between">
            <span className="text-muted-foreground">Total Span: {(totalMeters / 1000).toFixed(2)} km</span>
            <strong className="text-foreground">{formatCurrency(totalCost)}</strong>
          </div>
        </div>

        {/* Pre-Commit Duplicate & Topology Validator */}
        <div className="rounded-lg border border-border bg-background/60 p-3 space-y-2 text-xs">
          {isValidating ? (
            <div className="flex items-center gap-2 text-muted-foreground">
              <Loader2 className="size-3.5 animate-spin" />
              <span>{t("gis.cad_validate_checking")}</span>
            </div>
          ) : validation && validation.valid && validation.warningCount === 0 ? (
            <div className="flex items-center gap-2 text-foreground">
              <CheckCircle2 className="size-4 text-primary shrink-0" />
              <span className="font-medium">{t("gis.cad_validate_ok")}</span>
            </div>
          ) : validation ? (
            <>
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 font-medium text-foreground">
                  <AlertTriangle className={`size-4 shrink-0 ${validation.errorCount > 0 ? "text-destructive" : "text-muted-foreground"}`} />
                  <span>{t("gis.cad_validate_issues", { errors: validation.errorCount, warnings: validation.warningCount })}</span>
                </div>
                {hasDuplicates && (
                  <Button type="button" size="xs" variant="secondary" onClick={onAutoDeduplicate} className="h-6 px-2 text-[11px] font-medium gap-1 shrink-0">
                    <Wand2 className="size-3" />
                    {t("gis.cad_validate_auto_fix")}
                  </Button>
                )}
              </div>
              <div className="max-h-36 overflow-y-auto space-y-1 pr-1">
                {validation.issues.map((issue, idx) => (
                  <div key={`${issue.clientTempId || issue.code || idx}-${idx}`} className="flex items-start gap-1.5 rounded border border-border/70 bg-muted/20 px-2 py-1 text-[11px]">
                    <Badge variant={issue.severity === "ERROR" ? "destructive" : "secondary"} className="text-[9px] font-mono shrink-0 mt-0.5">
                      {issue.severity}
                    </Badge>
                    <div className="min-w-0">
                      {issue.code && <span className="font-mono font-semibold text-foreground mr-1">{issue.code}</span>}
                      <span className="text-muted-foreground">{issue.message}</span>
                    </div>
                  </div>
                ))}
              </div>
            </>
          ) : null}
        </div>

        <DialogFooter className="gap-2 pt-2">
          <Button type="button" size="sm" variant="outline" onClick={() => onOpenChange(false)} className="h-7 px-2.5 text-xs font-medium">{t("common.cancel")}</Button>
          <Button type="button" size="sm" disabled={isBlocked} onClick={onConfirm} className="h-7 px-2.5 text-xs font-medium gap-1.5">
            {isCommitting ? <Loader2 className="size-3.5 animate-spin" /> : <Save className="size-3.5" />}
            {t("gis.cad_commit_confirm_btn")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
