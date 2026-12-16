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
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@k2net/ui";
import { Loader2, Move, Scissors } from "lucide-react";
import { useTranslation } from "@k2net/i18n";
import type { PendingRedlineMove, PendingSplitCable } from "./cad-types";

export function CadRedlineConfirmModal({
  pending,
  isPending,
  onClose,
  onConfirm,
}: {
  pending: PendingRedlineMove | null;
  isPending: boolean;
  onClose: () => void;
  onConfirm: () => void;
}) {
  const { t } = useTranslation();
  return (
    <Dialog open={Boolean(pending)} onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="sm:max-w-md border-border bg-card">
        <DialogHeader>
          <DialogTitle className="text-sm font-semibold">{t("gis.cad_redline_confirm_title")}</DialogTitle>
          <DialogDescription className="text-xs">
            {pending
              ? t("gis.cad_redline_confirm_desc", {
                  code: pending.target.code,
                  type: pending.target.assetType,
                  lat: pending.newCoords[1].toFixed(6),
                  lng: pending.newCoords[0].toFixed(6),
                })
              : ""}
          </DialogDescription>
        </DialogHeader>
        {pending && (
          <div className="rounded-lg border border-border bg-muted/20 p-3 space-y-1.5 text-xs font-mono">
            <div className="flex justify-between">
              <span className="text-muted-foreground">Asset</span>
              <strong className="text-foreground">{pending.target.code} ({pending.target.assetType})</strong>
            </div>
            <div className="flex justify-between">
              <span className="text-muted-foreground">From</span>
              <span className="text-muted-foreground">
                {pending.target.oldCoords[1].toFixed(6)}, {pending.target.oldCoords[0].toFixed(6)}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted-foreground">To</span>
              <strong className="text-foreground">
                {pending.newCoords[1].toFixed(6)}, {pending.newCoords[0].toFixed(6)}
              </strong>
            </div>
          </div>
        )}
        <DialogFooter className="gap-2 pt-2">
          <Button type="button" size="sm" variant="outline" onClick={onClose} className="h-7 px-2.5 text-xs font-medium">
            {t("common.cancel")}
          </Button>
          <Button type="button" size="sm" disabled={isPending} onClick={onConfirm} className="h-7 px-2.5 text-xs font-medium gap-1.5">
            {isPending ? <Loader2 className="size-3.5 animate-spin" /> : <Move className="size-3.5" />}
            {t("gis.cad_redline_confirm_btn")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function CadSplitCableModal({
  pending,
  isPending,
  onClose,
  onConfirm,
}: {
  pending: PendingSplitCable | null;
  isPending: boolean;
  onClose: () => void;
  onConfirm: (closureCode: string, closureType: string) => void;
}) {
  const { t } = useTranslation();
  const [closureCode, setClosureCode] = React.useState("");
  const [closureType, setClosureType] = React.useState("DOME");

  React.useEffect(() => {
    if (pending) {
      setClosureCode(`JC-SPL-${String(Date.now()).slice(-4)}`);
      setClosureType("DOME");
    }
  }, [pending]);

  return (
    <Dialog open={Boolean(pending)} onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="sm:max-w-md border-border bg-card">
        <DialogHeader>
          <DialogTitle className="text-sm font-semibold">{t("gis.cad_split_confirm_title")}</DialogTitle>
          <DialogDescription className="text-xs">
            {pending
              ? t("gis.cad_split_confirm_desc", {
                  code: pending.cableCode,
                  lat: pending.splitCoords[1].toFixed(6),
                  lng: pending.splitCoords[0].toFixed(6),
                })
              : ""}
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div className="space-y-1">
            <Label className="text-xs">{t("gis.cad_split_closure_code")}</Label>
            <Input
              value={closureCode}
              onChange={(e) => setClosureCode(e.target.value)}
              className="h-8 text-xs font-mono"
            />
          </div>
          <div className="space-y-1">
            <Label className="text-xs">{t("gis.cad_split_closure_type")}</Label>
            <Select value={closureType} onValueChange={setClosureType}>
              <SelectTrigger className="h-8 text-xs font-mono"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="DOME" className="text-xs font-mono">DOME</SelectItem>
                <SelectItem value="INLINE" className="text-xs font-mono">INLINE</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </div>
        <DialogFooter className="gap-2 pt-2">
          <Button type="button" size="sm" variant="outline" onClick={onClose} className="h-7 px-2.5 text-xs font-medium">
            {t("common.cancel")}
          </Button>
          <Button
            type="button"
            size="sm"
            disabled={isPending || !closureCode.trim()}
            onClick={() => onConfirm(closureCode.trim(), closureType)}
            className="h-7 px-2.5 text-xs font-medium gap-1.5"
          >
            {isPending ? <Loader2 className="size-3.5 animate-spin" /> : <Scissors className="size-3.5" />}
            {t("gis.cad_split_confirm_btn")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
