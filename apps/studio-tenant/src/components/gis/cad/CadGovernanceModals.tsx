import * as React from "react";
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Input,
  Label,
  Textarea,
} from "@k2net/ui";
import { AlertTriangle, Archive, Info, Loader2, Lock, ShieldCheck, Unlock } from "lucide-react";
import { fetchSudoStatus } from "@k2net/auth/client";
import { useTranslation } from "@k2net/i18n";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { apiClient, getApiAuthToken } from "../../../lib/api-client";
import {
  ensureSudoElevation,
  fetchCadSudoPolicy,
  resolveEffectiveSudoState,
  type EffectiveSudoState,
} from "../../../lib/sudo-guard";
import type { CadWorkspaceRecord } from "./cad-types";

export function isWorkspaceLocked(status?: string | null): boolean {
  return status === "COMMITTED" || status === "AS_BUILT";
}

function SudoStatusHintBanner({ active }: { active: boolean }) {
  const { t } = useTranslation();
  const [state, setState] = React.useState<EffectiveSudoState | null>(null);

  React.useEffect(() => {
    if (!active) { setState(null); return; }
    let mounted = true;
    const token = getApiAuthToken();
    if (!token) return;
    void Promise.all([fetchSudoStatus(token), fetchCadSudoPolicy()])
      .then(([st, policy]) => {
        if (mounted) setState(resolveEffectiveSudoState(st, policy));
      })
      .catch(() => {});
    return () => { mounted = false; };
  }, [active]);

  if (!active || state === null) return null;
  const icon = state === "active"
    ? <ShieldCheck className="size-3.5 text-primary shrink-0 mt-0.5" />
    : state === "optional"
      ? <Info className="size-3.5 text-muted-foreground shrink-0 mt-0.5" />
      : <Lock className="size-3.5 text-foreground shrink-0 mt-0.5" />;
  const label = state === "active"
    ? t("gis.cad_ws_sudo_active_hint")
    : state === "optional"
      ? t("gis.cad_ws_sudo_optional_hint")
      : t("gis.cad_ws_sudo_prompt_hint");
  return (
    <div className="flex items-start gap-2 rounded-md border border-border bg-muted/30 px-2.5 py-1.5 text-[11px] text-muted-foreground">
      {icon}
      <span>{label}</span>
    </div>
  );
}

export function useCadLifecycleMutations({
  projectId,
  workspaceId,
  onCloned,
  onUnlocked,
  onConflict,
  t,
}: {
  projectId: string;
  workspaceId: string;
  onCloned: (newId: string, launch: boolean) => void;
  onUnlocked: () => void;
  onConflict?: () => void;
  t: ReturnType<typeof useTranslation>["t"];
}) {
  const queryClient = useQueryClient();
  const invalidateList = () => {
    void queryClient.invalidateQueries({ queryKey: ["cad-workspaces", projectId] });
    void queryClient.invalidateQueries({ queryKey: ["cad-workspaces-summary", projectId] });
  };

  const transitionStatusMutation = useMutation({
    mutationFn: (status: string) =>
      apiClient<CadWorkspaceRecord>(`/api/v1/network/cad/workspaces/${workspaceId}/status`, {
        method: "PUT",
        body: JSON.stringify({ status }),
      }),
    onSuccess: (updated) => {
      queryClient.setQueryData(["cad-workspace-detail", workspaceId], updated);
      toast.success(t("gis.cad_ws_toast_status", { status: updated.status }));
      invalidateList();
    },
    onError: (err: Error) => {
      toast.error(err.message);
      if (onConflict && err.message.toLowerCase().includes("conflict")) onConflict();
    },
  });

  const cloneRevisionMutation = useMutation({
    mutationFn: ({ payload }: { payload: Record<string, unknown>; launch: boolean }) =>
      apiClient<CadWorkspaceRecord>(`/api/v1/network/cad/workspaces/${workspaceId}/clone`, {
        method: "POST",
        body: JSON.stringify(payload),
      }),
    onSuccess: (copy, vars) => {
      toast.success(t("gis.cad_ws_toast_cloned"));
      invalidateList();
      if (copy?.id) onCloned(copy.id, vars.launch);
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const unlockMutation = useMutation({
    mutationFn: async ({ id, reason }: { id: string; reason: string }) => {
      const policy = await fetchCadSudoPolicy();
      const ok = await ensureSudoElevation("cad.workspace.unlock", {
        strictNoGrace: policy.sudoStrictNoGrace,
        required: policy.sudoRequireCadLock,
      });
      if (!ok) return null;
      return apiClient<CadWorkspaceRecord>(`/api/v1/network/cad/workspaces/${id}/unlock`, {
        method: "POST",
        body: JSON.stringify({ reason }),
      });
    },
    onSuccess: (updated) => {
      if (!updated) return;
      queryClient.setQueryData(["cad-workspace-detail", workspaceId], updated);
      onUnlocked();
      toast.success(t("gis.cad_ws_toast_unlocked"));
      invalidateList();
    },
    onError: (err: Error) => toast.error(err.message),
  });

  return { transitionStatusMutation, cloneRevisionMutation, unlockMutation };
}

export function UnlockCadWorkspaceDialog({
  workspace,
  onClose,
  isSubmitting,
  onConfirm,
}: {
  workspace: CadWorkspaceRecord | null;
  onClose: () => void;
  isSubmitting: boolean;
  onConfirm: (id: string, reason: string) => void;
}) {
  const { t } = useTranslation();
  const [reason, setReason] = React.useState("");

  React.useEffect(() => {
    if (!workspace) setReason("");
  }, [workspace]);

  const canSubmit = reason.trim().length >= 4 && !isSubmitting;

  return (
    <Dialog open={Boolean(workspace)} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-md border-border bg-card">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-sm font-semibold">
            <Unlock className="size-4 text-primary" />
            {t("gis.cad_ws_unlock_title")}
          </DialogTitle>
          <DialogDescription className="text-xs">
            {t("gis.cad_ws_unlock_desc", { code: workspace?.code || "" })}
          </DialogDescription>
        </DialogHeader>
        <SudoStatusHintBanner active={Boolean(workspace)} />
        <div className="space-y-1.5 py-1">
          <Label className="text-xs">{t("gis.cad_ws_unlock_reason")}</Label>
          <Textarea
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder={t("gis.cad_ws_unlock_reason_placeholder")}
            rows={3}
            className="text-xs"
          />
        </div>
        <DialogFooter className="gap-2 pt-2">
          <Button type="button" size="sm" variant="outline" onClick={onClose} className="h-7 px-2.5 text-xs font-medium">
            {t("common.cancel")}
          </Button>
          <Button
            type="button"
            size="sm"
            disabled={!canSubmit}
            onClick={() => workspace && onConfirm(workspace.id, reason.trim())}
            className="h-7 px-2.5 text-xs font-medium gap-1.5"
          >
            {isSubmitting ? <Loader2 className="size-3.5 animate-spin" /> : <Unlock className="size-3.5" />}
            {t("gis.cad_ws_btn_unlock")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function ArchiveCadWorkspaceDialog({
  workspace,
  onClose,
  isSubmitting,
  onConfirm,
}: {
  workspace: CadWorkspaceRecord | null;
  onClose: () => void;
  isSubmitting: boolean;
  onConfirm: (id: string) => void;
}) {
  const { t } = useTranslation();
  return (
    <Dialog open={Boolean(workspace)} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-md border-border bg-card">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-sm font-semibold">
            <Archive className="size-4 text-muted-foreground" />
            {t("gis.cad_ws_archive_title")}
          </DialogTitle>
          <DialogDescription className="text-xs">
            {t("gis.cad_ws_archive_desc", { code: workspace?.code || "", name: workspace?.name || "" })}
          </DialogDescription>
        </DialogHeader>
        <DialogFooter className="gap-2 pt-2">
          <Button type="button" size="sm" variant="outline" onClick={onClose} className="h-7 px-2.5 text-xs font-medium">
            {t("common.cancel")}
          </Button>
          <Button
            type="button"
            size="sm"
            variant="secondary"
            disabled={isSubmitting}
            onClick={() => workspace && onConfirm(workspace.id)}
            className="h-7 px-2.5 text-xs font-medium gap-1.5"
          >
            {isSubmitting ? <Loader2 className="size-3.5 animate-spin" /> : <Archive className="size-3.5" />}
            {t("gis.cad_ws_status_archive")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function DeleteCadWorkspaceGuardDialog({
  workspace,
  onClose,
  isSubmitting,
  onConfirm,
}: {
  workspace: CadWorkspaceRecord | null;
  onClose: () => void;
  isSubmitting: boolean;
  onConfirm: (ws: CadWorkspaceRecord) => void;
}) {
  const { t } = useTranslation();
  const [typedCode, setTypedCode] = React.useState("");
  const locked = isWorkspaceLocked(workspace?.status);

  React.useEffect(() => {
    if (!workspace) setTypedCode("");
  }, [workspace]);

  const codeMatches = !locked || typedCode.trim() === (workspace?.code || "");
  const canDelete = Boolean(workspace) && codeMatches && !isSubmitting;

  return (
    <Dialog open={Boolean(workspace)} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-md border-border bg-card">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-sm font-semibold">
            {locked ? <Lock className="size-4 text-destructive" /> : <AlertTriangle className="size-4 text-destructive" />}
            {t("gis.cad_ws_delete_title")}
          </DialogTitle>
          <DialogDescription className="text-xs">
            {locked
              ? t("gis.cad_ws_delete_locked_warn", { count: workspace?.committedAssetsCount ?? 0 })
              : t("gis.cad_ws_delete_desc", { code: workspace?.code || "", name: workspace?.name || "" })}
          </DialogDescription>
        </DialogHeader>
        {locked && workspace && (
          <>
            <SudoStatusHintBanner active />
            <div className="space-y-1.5 py-1">
              <Label className="text-xs font-mono">
                {t("gis.cad_ws_delete_type_code", { code: workspace.code })}
              </Label>
              <Input
                value={typedCode}
                onChange={(e) => setTypedCode(e.target.value)}
                placeholder={workspace.code}
                className="h-8 text-xs font-mono"
              />
            </div>
          </>
        )}
        <DialogFooter className="gap-2 pt-2">
          <Button type="button" size="sm" variant="outline" onClick={onClose} className="h-7 px-2.5 text-xs font-medium">
            {t("common.cancel")}
          </Button>
          <Button
            type="button"
            size="sm"
            variant="destructive"
            disabled={!canDelete}
            onClick={() => workspace && onConfirm(workspace)}
            className="h-7 px-2.5 text-xs font-medium gap-1.5"
          >
            {isSubmitting && <Loader2 className="size-3.5 animate-spin" />}
            {t("common.delete")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
