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
import { useTranslation } from "@k2net/i18n";
import { useProjectDefaultCoords } from "../../../hooks/useProjectDefaultCoords";

export interface NetworkPopRecord {
  id: string;
  code: string;
  name: string;
  siteType: string;
  address?: string;
  rackCount?: number;
  odfPortCapacity?: number;
  powerSource?: string;
  status: string;
  lat?: number;
  lng?: number;
  notes?: string;
  oltCount?: number;
  projectId?: string;
}

export interface PopPayload {
  projectId: string;
  code: string;
  name: string;
  siteType: string;
  address?: string;
  rackCount: number;
  odfPortCapacity: number;
  powerSource: string;
  status: string;
  lat: number;
  lng: number;
  notes?: string;
}

const INITIAL_POP = {
  code: "",
  name: "",
  siteType: "POP",
  address: "",
  rackCount: "2",
  odfPortCapacity: "144",
  powerSource: "PLN + Battery",
  status: "ACTIVE",
  lat: "",
  lng: "",
  notes: "",
};

export function PopFormModal({
  open,
  onOpenChange,
  projectId,
  editingPop,
  isSubmitting,
  onSubmit,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  projectId: string;
  editingPop: NetworkPopRecord | null;
  isSubmitting: boolean;
  onSubmit: (payload: PopPayload, editId?: string) => void;
}) {
  const { t } = useTranslation();
  const projectCoords = useProjectDefaultCoords(projectId);
  const [form, setForm] = React.useState(INITIAL_POP);
  const [error, setError] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (!open) {
      setError(null);
      return;
    }
    if (editingPop) {
      setForm({
        code: editingPop.code || "",
        name: editingPop.name || "",
        siteType: editingPop.siteType || "POP",
        address: editingPop.address || "",
        rackCount: String(editingPop.rackCount ?? 1),
        odfPortCapacity: String(editingPop.odfPortCapacity ?? 144),
        powerSource: editingPop.powerSource || "PLN + Battery",
        status: editingPop.status || "ACTIVE",
        lat: String(editingPop.lat ?? projectCoords.lat),
        lng: String(editingPop.lng ?? projectCoords.lng),
        notes: editingPop.notes || "",
      });
    } else {
      setForm({
        ...INITIAL_POP,
        lat: String(projectCoords.lat),
        lng: String(projectCoords.lng),
      });
    }
  }, [open, editingPop, projectCoords.lat, projectCoords.lng]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.code.trim()) {
      setError(t("inventory.asset_code_required"));
      return;
    }
    if (!form.name.trim()) {
      setError(t("inventory.core_name_required"));
      return;
    }
    setError(null);
    const lat = Number.parseFloat(form.lat);
    const lng = Number.parseFloat(form.lng);
    onSubmit(
      {
        projectId,
        code: form.code.trim().toUpperCase(),
        name: form.name.trim(),
        siteType: form.siteType,
        address: form.address.trim() || undefined,
        rackCount: Math.max(1, Number.parseInt(form.rackCount, 10) || 1),
        odfPortCapacity: Math.max(12, Number.parseInt(form.odfPortCapacity, 10) || 144),
        powerSource: form.powerSource.trim() || "PLN + Battery",
        status: form.status,
        lat: Number.isFinite(lat) ? lat : projectCoords.lat,
        lng: Number.isFinite(lng) ? lng : projectCoords.lng,
        notes: form.notes.trim() || undefined,
      },
      editingPop?.id
    );
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg border-border bg-card">
        <form onSubmit={handleSubmit} className="space-y-4">
          <DialogHeader>
            <DialogTitle>
              {editingPop ? t("inventory.pop_edit_title") : t("inventory.pop_create_title")}
            </DialogTitle>
            <DialogDescription>{t("inventory.pop_form_desc")}</DialogDescription>
          </DialogHeader>

          {error && <p className="text-xs text-destructive font-medium">{error}</p>}

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label className="text-xs">{t("inventory.asset_code")}</Label>
              <Input
                value={form.code}
                onChange={(e) => setForm({ ...form, code: e.target.value.toUpperCase() })}
                placeholder={t("inventory.pop_code_placeholder")}
                className="h-8 text-xs font-mono"
              />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs">{t("inventory.pop_site_type")}</Label>
              <Select
                value={form.siteType}
                onValueChange={(v) => setForm({ ...form, siteType: v })}
              >
                <SelectTrigger className="h-8 text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="POP" className="text-xs">POP</SelectItem>
                  <SelectItem value="SHELTER" className="text-xs">SHELTER</SelectItem>
                  <SelectItem value="DATA_CENTER" className="text-xs">DATA_CENTER</SelectItem>
                  <SelectItem value="MINI_POP" className="text-xs">MINI_POP</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>

          <div className="space-y-1.5">
            <Label className="text-xs">{t("inventory.asset_label")}</Label>
            <Input
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              placeholder={t("inventory.pop_name_placeholder")}
              className="h-8 text-xs"
            />
          </div>

          <div className="grid grid-cols-3 gap-3">
            <div className="space-y-1.5">
              <Label className="text-xs">{t("inventory.pop_racks")}</Label>
              <Input
                type="number"
                min={1}
                value={form.rackCount}
                onChange={(e) => setForm({ ...form, rackCount: e.target.value })}
                className="h-8 text-xs font-mono"
              />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs">{t("inventory.pop_odf_ports")}</Label>
              <Input
                type="number"
                min={12}
                value={form.odfPortCapacity}
                onChange={(e) => setForm({ ...form, odfPortCapacity: e.target.value })}
                className="h-8 text-xs font-mono"
              />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs">{t("common.status")}</Label>
              <Select
                value={form.status}
                onValueChange={(v) => setForm({ ...form, status: v })}
              >
                <SelectTrigger className="h-8 text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="ACTIVE" className="text-xs">ACTIVE</SelectItem>
                  <SelectItem value="PLANNING" className="text-xs">PLANNING</SelectItem>
                  <SelectItem value="MAINTENANCE" className="text-xs">MAINTENANCE</SelectItem>
                  <SelectItem value="OFFLINE" className="text-xs">OFFLINE</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label className="text-xs">{t("inventory.pop_power_source")}</Label>
              <Select
                value={form.powerSource}
                onValueChange={(v) => setForm({ ...form, powerSource: v })}
              >
                <SelectTrigger className="h-8 text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="PLN + Battery" className="text-xs">PLN + Battery</SelectItem>
                  <SelectItem value="PLN + Genset + Battery" className="text-xs">PLN + Genset + Battery</SelectItem>
                  <SelectItem value="PLN Only" className="text-xs">PLN Only</SelectItem>
                  <SelectItem value="Solar Hybrid" className="text-xs">Solar Hybrid</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs">{t("inventory.asset_notes_address")}</Label>
              <Input
                value={form.address}
                onChange={(e) => setForm({ ...form, address: e.target.value })}
                placeholder={t("inventory.asset_notes_placeholder")}
                className="h-8 text-xs"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label className="text-xs">{t("inventory.coordinates_lat")}</Label>
              <Input
                value={form.lat}
                onChange={(e) => setForm({ ...form, lat: e.target.value })}
                className="h-8 text-xs font-mono"
              />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs">{t("inventory.coordinates_lng")}</Label>
              <Input
                value={form.lng}
                onChange={(e) => setForm({ ...form, lng: e.target.value })}
                className="h-8 text-xs font-mono"
              />
            </div>
          </div>

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => onOpenChange(false)}
              className="h-7 px-2.5 text-xs font-medium"
            >
              {t("common.cancel")}
            </Button>
            <Button
              type="submit"
              size="sm"
              disabled={isSubmitting}
              className="h-7 px-2.5 text-xs font-medium"
            >
              {t("common.save")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
