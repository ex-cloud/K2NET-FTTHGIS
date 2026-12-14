import * as React from "react";
import { useTranslation } from "@k2net/i18n";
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
  Textarea,
} from "@k2net/ui";
import { Loader2 } from "lucide-react";
import { useProjectDefaultCoords } from "../../../hooks/useProjectDefaultCoords";
import type { NetworkPoleRecord } from "./PoleModals";

export interface JointClosureRecord {
  id: string;
  projectId: string;
  poleId?: string | null;
  poleCode?: string | null;
  code: string;
  name: string;
  closureType: string;
  trayCapacity: number;
  coreCapacity: number;
  status: string;
  lat?: number;
  lng?: number;
  notes?: string;
  spliceCount?: number;
}

export function ClosureFormModal({
  open,
  onOpenChange,
  projectId,
  poles,
  editingClosure,
  isSubmitting,
  onSubmit,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  projectId: string;
  poles: NetworkPoleRecord[];
  editingClosure: JointClosureRecord | null;
  isSubmitting: boolean;
  onSubmit: (payload: Record<string, unknown>, editId?: string) => void;
}) {
  const { t } = useTranslation();
  const projectCoords = useProjectDefaultCoords(projectId);
  const [code, setCode] = React.useState("");
  const [name, setName] = React.useState("");
  const [closureType, setClosureType] = React.useState("DOME");
  const [poleId, setPoleId] = React.useState("NONE");
  const [trayCapacity, setTrayCapacity] = React.useState("4");
  const [coreCapacity, setCoreCapacity] = React.useState("96");
  const [status, setStatus] = React.useState("ACTIVE");
  const [lat, setLat] = React.useState("");
  const [lng, setLng] = React.useState("");
  const [notes, setNotes] = React.useState("");

  React.useEffect(() => {
    if (!open) return;
    if (editingClosure) {
      setCode(editingClosure.code || "");
      setName(editingClosure.name || "");
      setClosureType(editingClosure.closureType || "DOME");
      setPoleId(editingClosure.poleId || "NONE");
      setTrayCapacity(String(editingClosure.trayCapacity ?? 4));
      setCoreCapacity(String(editingClosure.coreCapacity ?? 96));
      setStatus(editingClosure.status || "ACTIVE");
      setLat(String(editingClosure.lat ?? projectCoords.lat));
      setLng(String(editingClosure.lng ?? projectCoords.lng));
      setNotes(editingClosure.notes || "");
    } else {
      setCode("");
      setName("");
      setClosureType("DOME");
      setPoleId("NONE");
      setTrayCapacity("4");
      setCoreCapacity("96");
      setStatus("ACTIVE");
      setLat(String(projectCoords.lat));
      setLng(String(projectCoords.lng));
      setNotes("");
    }
  }, [open, editingClosure, projectCoords.lat, projectCoords.lng]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!code.trim() || !name.trim()) return;
    onSubmit(
      {
        projectId,
        poleId: poleId !== "NONE" ? poleId : null,
        code: code.trim().toUpperCase(),
        name: name.trim(),
        closureType,
        trayCapacity: Number.parseInt(trayCapacity, 10) || 4,
        coreCapacity: Number.parseInt(coreCapacity, 10) || 96,
        status,
        lat: Number.parseFloat(lat) || projectCoords.lat,
        lng: Number.parseFloat(lng) || projectCoords.lng,
        notes: notes.trim() || undefined,
      },
      editingClosure?.id
    );
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg border-border bg-card">
        <form onSubmit={handleSubmit} className="space-y-3.5">
          <DialogHeader>
            <DialogTitle className="text-sm font-semibold">
              {editingClosure ? t("inventory.closures_edit_btn") : t("inventory.closures_add_btn")}
            </DialogTitle>
            <DialogDescription className="text-xs">{t("inventory.closures_subtitle")}</DialogDescription>
          </DialogHeader>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <Label className="text-xs">{t("inventory.asset_code")}</Label>
              <Input
                value={code}
                onChange={(e) => setCode(e.target.value)}
                placeholder="JC-DGO-001"
                className="h-8 text-xs font-mono"
                required
              />
            </div>
            <div className="space-y-1">
              <Label className="text-xs">{t("inventory.asset_name")}</Label>
              <Input
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Joint Closure Simpang Dago"
                className="h-8 text-xs"
                required
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <Label className="text-xs">{t("inventory.closures_type")}</Label>
              <Select value={closureType} onValueChange={setClosureType}>
                <SelectTrigger className="h-8 text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="DOME" className="text-xs">DOME</SelectItem>
                  <SelectItem value="INLINE" className="text-xs">INLINE</SelectItem>
                  <SelectItem value="NAP" className="text-xs">NAP</SelectItem>
                  <SelectItem value="SPLICE_BOX" className="text-xs">SPLICE_BOX</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1">
              <Label className="text-xs">{t("inventory.closures_mounted_pole")}</Label>
              <Select value={poleId} onValueChange={setPoleId}>
                <SelectTrigger className="h-8 text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="NONE" className="text-xs">{t("inventory.none_unassigned")}</SelectItem>
                  {poles.map((p) => (
                    <SelectItem key={p.id} value={p.id} className="text-xs font-mono">
                      {p.code} — {p.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          <div className="grid grid-cols-3 gap-3">
            <div className="space-y-1">
              <Label className="text-xs">{t("inventory.closures_trays")}</Label>
              <Input
                type="number"
                min={1}
                value={trayCapacity}
                onChange={(e) => setTrayCapacity(e.target.value)}
                className="h-8 text-xs font-mono"
              />
            </div>
            <div className="space-y-1">
              <Label className="text-xs">{t("inventory.closures_cores")}</Label>
              <Input
                type="number"
                min={12}
                value={coreCapacity}
                onChange={(e) => setCoreCapacity(e.target.value)}
                className="h-8 text-xs font-mono"
              />
            </div>
            <div className="space-y-1">
              <Label className="text-xs">{t("common.status")}</Label>
              <Select value={status} onValueChange={setStatus}>
                <SelectTrigger className="h-8 text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="ACTIVE" className="text-xs">ACTIVE</SelectItem>
                  <SelectItem value="MAINTENANCE" className="text-xs">MAINTENANCE</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <Label className="text-xs">{t("inventory.latitude")}</Label>
              <Input
                type="number"
                step="0.000001"
                value={lat}
                onChange={(e) => setLat(e.target.value)}
                className="h-8 text-xs font-mono"
              />
            </div>
            <div className="space-y-1">
              <Label className="text-xs">{t("inventory.longitude")}</Label>
              <Input
                type="number"
                step="0.000001"
                value={lng}
                onChange={(e) => setLng(e.target.value)}
                className="h-8 text-xs font-mono"
              />
            </div>
          </div>

          <div className="space-y-1">
            <Label className="text-xs">{t("common.notes")}</Label>
            <Textarea
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className="text-xs"
            />
          </div>

          <DialogFooter className="gap-2 pt-2">
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => onOpenChange(false)}
              className="h-7 px-2.5 text-xs font-medium"
            >
              {t("common.cancel")}
            </Button>
            <Button
              type="submit"
              size="sm"
              disabled={isSubmitting}
              className="h-7 px-2.5 text-xs font-medium gap-1.5"
            >
              {isSubmitting && <Loader2 className="size-3.5 animate-spin" />}
              {t("common.save")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
