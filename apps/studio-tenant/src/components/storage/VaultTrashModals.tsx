import * as React from "react";
import { AlertTriangle, Clock, Loader2, Trash2 } from "lucide-react";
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
} from "@k2net/ui";
import { useTranslation } from "@k2net/i18n";
import {
  formatBytes,
  type TrashItemDto,
  type UpdateVaultRetentionPolicyRequest,
  type VaultRetentionPolicyDto,
} from "./file-manager-types";

export function PurgeTrashItemConfirmDialog({
  item,
  isPurging,
  onClose,
  onConfirm,
}: {
  item: TrashItemDto | null;
  isPurging: boolean;
  onClose: () => void;
  onConfirm: (id: string) => void;
}) {
  const { t } = useTranslation();

  return (
    <Dialog open={Boolean(item)} onOpenChange={(o) => !o && !isPurging && onClose()}>
      <DialogContent className="sm:max-w-md border-border bg-card">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-sm font-semibold">
            <AlertTriangle className="size-4 text-destructive shrink-0" />
            {t("workspace.fm_trash_modal_purge_title")}
          </DialogTitle>
          <DialogDescription className="text-xs">
            {item
              ? t("workspace.fm_trash_modal_purge_desc", {
                  name: item.displayName,
                  size: formatBytes(item.sizeBytes),
                })
              : ""}
          </DialogDescription>
        </DialogHeader>

        <DialogFooter className="gap-2 pt-2">
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={isPurging}
            onClick={onClose}
            className="h-7 px-2.5 text-xs font-medium"
          >
            {t("common.cancel")}
          </Button>
          <Button
            type="button"
            size="sm"
            variant="destructive"
            disabled={!item || isPurging}
            onClick={() => item && onConfirm(item.id)}
            className="h-7 px-2.5 text-xs font-medium gap-1.5"
          >
            {isPurging ? <Loader2 className="size-3.5 animate-spin" /> : <Trash2 className="size-3.5" />}
            {t("workspace.fm_trash_btn_purge")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function EmptyTrashConfirmDialog({
  open,
  count,
  totalBytes,
  isEmptying,
  onOpenChange,
  onConfirm,
}: {
  open: boolean;
  count: number;
  totalBytes: number;
  isEmptying: boolean;
  onOpenChange: (o: boolean) => void;
  onConfirm: () => void;
}) {
  const { t } = useTranslation();

  return (
    <Dialog open={open} onOpenChange={(o) => !isEmptying && onOpenChange(o)}>
      <DialogContent className="sm:max-w-md border-border bg-card">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-sm font-semibold">
            <AlertTriangle className="size-4 text-destructive shrink-0" />
            {t("workspace.fm_trash_modal_empty_title")}
          </DialogTitle>
          <DialogDescription className="text-xs">
            {t("workspace.fm_trash_modal_empty_desc", {
              count,
              size: formatBytes(totalBytes),
            })}
          </DialogDescription>
        </DialogHeader>

        <DialogFooter className="gap-2 pt-2">
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={isEmptying}
            onClick={() => onOpenChange(false)}
            className="h-7 px-2.5 text-xs font-medium"
          >
            {t("common.cancel")}
          </Button>
          <Button
            type="button"
            size="sm"
            variant="destructive"
            disabled={count <= 0 || isEmptying}
            onClick={onConfirm}
            className="h-7 px-2.5 text-xs font-medium gap-1.5"
          >
            {isEmptying ? <Loader2 className="size-3.5 animate-spin" /> : <Trash2 className="size-3.5" />}
            {t("workspace.fm_trash_btn_empty")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function RetentionPolicyModal({
  open,
  policy,
  isSaving,
  onOpenChange,
  onSubmit,
}: {
  open: boolean;
  policy?: VaultRetentionPolicyDto;
  isSaving: boolean;
  onOpenChange: (o: boolean) => void;
  onSubmit: (payload: UpdateVaultRetentionPolicyRequest) => void;
}) {
  const { t } = useTranslation();
  const [legalDays, setLegalDays] = React.useState(90);
  const [techDays, setTechDays] = React.useState(30);
  const [mediaDays, setMediaDays] = React.useState(14);

  React.useEffect(() => {
    if (open && policy) {
      setLegalDays(policy.legalComplianceDays);
      setTechDays(policy.technicalBillingDays);
      setMediaDays(policy.mediaExportsDays);
    }
  }, [open, policy]);

  const valid =
    legalDays >= 30 &&
    legalDays <= 365 &&
    techDays >= 14 &&
    techDays <= 180 &&
    mediaDays >= 7 &&
    mediaDays <= 90;

  return (
    <Dialog open={open} onOpenChange={(o) => !isSaving && onOpenChange(o)}>
      <DialogContent className="sm:max-w-md border-border bg-card">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-sm font-semibold">
            <Clock className="size-4 text-muted-foreground shrink-0" />
            {t("workspace.fm_trash_modal_retention_title")}
          </DialogTitle>
          <DialogDescription className="text-xs">
            {t("workspace.fm_trash_modal_retention_desc")}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3 py-1">
          <div className="space-y-1.5">
            <Label className="text-xs">{t("workspace.fm_trash_retention_legal")}</Label>
            <Input
              type="number"
              min={30}
              max={365}
              value={legalDays}
              onChange={(e) => setLegalDays(Number(e.target.value))}
              className="h-8 text-xs font-mono"
            />
          </div>

          <div className="space-y-1.5">
            <Label className="text-xs">{t("workspace.fm_trash_retention_tech")}</Label>
            <Input
              type="number"
              min={14}
              max={180}
              value={techDays}
              onChange={(e) => setTechDays(Number(e.target.value))}
              className="h-8 text-xs font-mono"
            />
          </div>

          <div className="space-y-1.5">
            <Label className="text-xs">{t("workspace.fm_trash_retention_media")}</Label>
            <Input
              type="number"
              min={7}
              max={90}
              value={mediaDays}
              onChange={(e) => setMediaDays(Number(e.target.value))}
              className="h-8 text-xs font-mono"
            />
          </div>
        </div>

        <DialogFooter className="gap-2 pt-2">
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={isSaving}
            onClick={() => onOpenChange(false)}
            className="h-7 px-2.5 text-xs font-medium"
          >
            {t("common.cancel")}
          </Button>
          <Button
            type="button"
            size="sm"
            disabled={!valid || isSaving}
            onClick={() =>
              onSubmit({
                legalComplianceDays: legalDays,
                technicalBillingDays: techDays,
                mediaExportsDays: mediaDays,
              })
            }
            className="h-7 px-2.5 text-xs font-medium gap-1.5"
          >
            {isSaving && <Loader2 className="size-3.5 animate-spin" />}
            {t("workspace.fm_trash_retention_save")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function VaultTrashDialogs({
  purgeTrashTarget,
  emptyTrashOpen,
  retentionModalOpen,
  trashTotalCount,
  trashTotalBytes,
  retentionPolicy,
  isPurging,
  isEmptying,
  isSavingPolicy,
  onPurgeClose,
  onPurgeConfirm,
  onEmptyOpenChange,
  onEmptyConfirm,
  onRetentionOpenChange,
  onRetentionSubmit,
}: {
  purgeTrashTarget: TrashItemDto | null;
  emptyTrashOpen: boolean;
  retentionModalOpen: boolean;
  trashTotalCount: number;
  trashTotalBytes: number;
  retentionPolicy?: VaultRetentionPolicyDto;
  isPurging: boolean;
  isEmptying: boolean;
  isSavingPolicy: boolean;
  onPurgeClose: () => void;
  onPurgeConfirm: (id: string) => void;
  onEmptyOpenChange: (o: boolean) => void;
  onEmptyConfirm: () => void;
  onRetentionOpenChange: (o: boolean) => void;
  onRetentionSubmit: (payload: UpdateVaultRetentionPolicyRequest) => void;
}) {
  return (
    <>
      <PurgeTrashItemConfirmDialog
        item={purgeTrashTarget}
        isPurging={isPurging}
        onClose={onPurgeClose}
        onConfirm={onPurgeConfirm}
      />
      <EmptyTrashConfirmDialog
        open={emptyTrashOpen}
        count={trashTotalCount}
        totalBytes={trashTotalBytes}
        isEmptying={isEmptying}
        onOpenChange={onEmptyOpenChange}
        onConfirm={onEmptyConfirm}
      />
      <RetentionPolicyModal
        open={retentionModalOpen}
        policy={retentionPolicy}
        isSaving={isSavingPolicy}
        onOpenChange={onRetentionOpenChange}
        onSubmit={onRetentionSubmit}
      />
    </>
  );
}
