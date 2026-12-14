import * as React from "react";
import { useTranslation } from "@k2net/i18n";
import {
  Badge,
  Button,
  Card,
  Checkbox,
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
import { Loader2, Signal } from "lucide-react";
import { toast } from "sonner";
import { apiClient } from "../../../lib/api-client";
import { useProjectDefaultCoords } from "../../../hooks/useProjectDefaultCoords";

export interface HomepassRecord {
  id: string;
  projectId: string;
  code: string;
  name?: string;
  address: string;
  buildingType: string;
  status: string;
  nearestOdpId?: string | null;
  nearestOdpCode?: string | null;
  estimatedDropMeters?: number | null;
  estimatedRxDbm?: number | null;
  leadName?: string;
  leadPhone?: string;
  lat?: number;
  lng?: number;
  notes?: string;
}

export interface FeasibilityResult {
  feasibilityStatus: string;
  nearestOdpId?: string;
  nearestOdpCode?: string;
  parentOdcCode?: string;
  distanceMeters?: number;
  freePorts?: number;
  totalPorts?: number;
  estimatedOltTxDbm?: number;
  estimatedFiberLossDb?: number;
  estimatedSplitterAndConnectorLossDb?: number;
  estimatedRxDbm?: number;
  signalThresholdDbm?: number;
  savedHomepassId?: string;
  candidates?: Array<{
    odpId: string;
    odpCode: string;
    distanceMeters: number;
    freePorts: number;
    totalPorts: number;
    estimatedRxDbm: number;
    status: string;
  }>;
}

export function HomepassFormModal({
  open,
  onOpenChange,
  projectId,
  editingItem,
  isSubmitting,
  onSubmit,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  projectId: string;
  editingItem: HomepassRecord | null;
  isSubmitting: boolean;
  onSubmit: (payload: Record<string, unknown>, editId?: string) => void;
}) {
  const { t } = useTranslation();
  const projectCoords = useProjectDefaultCoords(projectId);
  const [code, setCode] = React.useState("");
  const [address, setAddress] = React.useState("");
  const [buildingType, setBuildingType] = React.useState("RESIDENTIAL");
  const [status, setStatus] = React.useState("COVERED");
  const [leadName, setLeadName] = React.useState("");
  const [leadPhone, setLeadPhone] = React.useState("");
  const [lat, setLat] = React.useState("");
  const [lng, setLng] = React.useState("");

  React.useEffect(() => {
    if (!open) return;
    if (editingItem) {
      setCode(editingItem.code || "");
      setAddress(editingItem.address || "");
      setBuildingType(editingItem.buildingType || "RESIDENTIAL");
      setStatus(editingItem.status || "COVERED");
      setLeadName(editingItem.leadName || "");
      setLeadPhone(editingItem.leadPhone || "");
      setLat(String(editingItem.lat ?? projectCoords.lat));
      setLng(String(editingItem.lng ?? projectCoords.lng));
    } else {
      setCode("");
      setAddress("");
      setBuildingType("RESIDENTIAL");
      setStatus("COVERED");
      setLeadName("");
      setLeadPhone("");
      setLat(String(projectCoords.lat));
      setLng(String(projectCoords.lng));
    }
  }, [open, editingItem, projectCoords.lat, projectCoords.lng]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!code.trim() || !address.trim()) return;
    onSubmit(
      {
        projectId,
        code: code.trim().toUpperCase(),
        name: leadName.trim() || code.trim().toUpperCase(),
        address: address.trim(),
        buildingType,
        status,
        leadName: leadName.trim() || undefined,
        leadPhone: leadPhone.trim() || undefined,
        lat: Number.parseFloat(lat) || projectCoords.lat,
        lng: Number.parseFloat(lng) || projectCoords.lng,
      },
      editingItem?.id
    );
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg border-border bg-card">
        <form onSubmit={handleSubmit} className="space-y-3.5">
          <DialogHeader>
            <DialogTitle className="text-sm font-semibold">
              {editingItem ? t("inventory.homepass_edit_btn") : t("inventory.homepass_add_btn")}
            </DialogTitle>
            <DialogDescription className="text-xs">{t("inventory.homepass_subtitle")}</DialogDescription>
          </DialogHeader>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <Label className="text-xs">{t("inventory.asset_code")}</Label>
              <Input
                value={code}
                onChange={(e) => setCode(e.target.value)}
                placeholder="HP-DGO-001"
                className="h-8 text-xs font-mono"
                required
              />
            </div>
            <div className="space-y-1">
              <Label className="text-xs">{t("inventory.homepass_building_type")}</Label>
              <Select value={buildingType} onValueChange={setBuildingType}>
                <SelectTrigger className="h-8 text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="RESIDENTIAL" className="text-xs">RESIDENTIAL</SelectItem>
                  <SelectItem value="RUKO" className="text-xs">RUKO</SelectItem>
                  <SelectItem value="APARTMENT" className="text-xs">APARTMENT</SelectItem>
                  <SelectItem value="CORPORATE" className="text-xs">CORPORATE</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>

          <div className="grid grid-cols-3 gap-3">
            <div className="space-y-1">
              <Label className="text-xs">{t("inventory.homepass_lead_name")}</Label>
              <Input value={leadName} onChange={(e) => setLeadName(e.target.value)} className="h-8 text-xs" />
            </div>
            <div className="space-y-1">
              <Label className="text-xs">{t("inventory.homepass_lead_phone")}</Label>
              <Input value={leadPhone} onChange={(e) => setLeadPhone(e.target.value)} className="h-8 text-xs font-mono" />
            </div>
            <div className="space-y-1">
              <Label className="text-xs">{t("common.status")}</Label>
              <Select value={status} onValueChange={setStatus}>
                <SelectTrigger className="h-8 text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="COVERED" className="text-xs">COVERED</SelectItem>
                  <SelectItem value="UNCOVERED" className="text-xs">UNCOVERED</SelectItem>
                  <SelectItem value="LEAD" className="text-xs">LEAD</SelectItem>
                  <SelectItem value="SURVEYED" className="text-xs">SURVEYED</SelectItem>
                  <SelectItem value="CONVERTED" className="text-xs">CONVERTED</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <Label className="text-xs">{t("inventory.latitude")}</Label>
              <Input type="number" step="0.000001" value={lat} onChange={(e) => setLat(e.target.value)} className="h-8 text-xs font-mono" />
            </div>
            <div className="space-y-1">
              <Label className="text-xs">{t("inventory.longitude")}</Label>
              <Input type="number" step="0.000001" value={lng} onChange={(e) => setLng(e.target.value)} className="h-8 text-xs font-mono" />
            </div>
          </div>

          <div className="space-y-1">
            <Label className="text-xs">{t("inventory.address")}</Label>
            <Textarea rows={2} value={address} onChange={(e) => setAddress(e.target.value)} className="text-xs" required />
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

export function FeasibilityCheckModal({
  open,
  onOpenChange,
  projectId,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  projectId: string;
  onSaved: () => void;
}) {
  const { t } = useTranslation();
  const projectCoords = useProjectDefaultCoords(projectId);
  const [lat, setLat] = React.useState("");
  const [lng, setLng] = React.useState("");
  const [maxDropMeters, setMaxDropMeters] = React.useState("250");
  const [address, setAddress] = React.useState("");
  const [leadName, setLeadName] = React.useState("");
  const [leadPhone, setLeadPhone] = React.useState("");
  const [saveAsHomepass, setSaveAsHomepass] = React.useState(true);
  const [checking, setChecking] = React.useState(false);
  const [result, setResult] = React.useState<FeasibilityResult | null>(null);

  React.useEffect(() => {
    if (open) {
      setLat(String(projectCoords.lat));
      setLng(String(projectCoords.lng));
      setResult(null);
    }
  }, [open, projectCoords.lat, projectCoords.lng]);

  const handleCheck = async (e: React.FormEvent) => {
    e.preventDefault();
    setChecking(true);
    try {
      const res = await apiClient<FeasibilityResult>("/api/v1/network/homepasses/feasibility", {
        method: "POST",
        body: JSON.stringify({
          projectId,
          lat: Number.parseFloat(lat),
          lng: Number.parseFloat(lng),
          maxDropMeters: Number.parseFloat(maxDropMeters) || 250,
          saveAsHomepass,
          address: address.trim() || undefined,
          leadName: leadName.trim() || undefined,
          leadPhone: leadPhone.trim() || undefined,
        }),
      });
      setResult(res);
      if (res.savedHomepassId) {
        onSaved();
      }
    } catch (err: unknown) {
      toast.error((err as Error)?.message || t("common.error_occurred"));
    } finally {
      setChecking(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-xl border-border bg-card">
        <form onSubmit={handleCheck} className="space-y-3.5">
          <DialogHeader>
            <DialogTitle className="text-sm font-semibold">{t("inventory.homepass_feasibility_btn")}</DialogTitle>
            <DialogDescription className="text-xs">{t("inventory.homepass_subtitle")}</DialogDescription>
          </DialogHeader>

          <div className="grid grid-cols-3 gap-3">
            <div className="space-y-1">
              <Label className="text-xs">{t("inventory.latitude")}</Label>
              <Input type="number" step="0.000001" value={lat} onChange={(e) => setLat(e.target.value)} className="h-8 text-xs font-mono" required />
            </div>
            <div className="space-y-1">
              <Label className="text-xs">{t("inventory.longitude")}</Label>
              <Input type="number" step="0.000001" value={lng} onChange={(e) => setLng(e.target.value)} className="h-8 text-xs font-mono" required />
            </div>
            <div className="space-y-1">
              <Label className="text-xs">{t("inventory.homepass_max_drop")}</Label>
              <Input type="number" min={50} value={maxDropMeters} onChange={(e) => setMaxDropMeters(e.target.value)} className="h-8 text-xs font-mono" />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <Label className="text-xs">{t("inventory.homepass_lead_name")}</Label>
              <Input value={leadName} onChange={(e) => setLeadName(e.target.value)} className="h-8 text-xs" />
            </div>
            <div className="space-y-1">
              <Label className="text-xs">{t("inventory.homepass_lead_phone")}</Label>
              <Input value={leadPhone} onChange={(e) => setLeadPhone(e.target.value)} className="h-8 text-xs font-mono" />
            </div>
          </div>

          <div className="space-y-1">
            <Label className="text-xs">{t("inventory.address")}</Label>
            <Input value={address} onChange={(e) => setAddress(e.target.value)} className="h-8 text-xs" />
          </div>

          <label className="flex items-center gap-2 text-xs text-foreground cursor-pointer">
            <Checkbox checked={saveAsHomepass} onCheckedChange={(c) => setSaveAsHomepass(Boolean(c))} />
            <span>{t("inventory.homepass_save_lead")}</span>
          </label>

          {result && (
            <Card className="p-3 border-border bg-muted/20 space-y-2">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Signal className="size-4 text-primary" />
                  <span className="font-mono text-xs font-semibold">
                    {result.nearestOdpCode || "—"} ({result.distanceMeters ?? 0} m)
                  </span>
                </div>
                <Badge
                  variant={result.feasibilityStatus === "FEASIBLE" ? "default" : "destructive"}
                  className="text-[10px] font-mono"
                >
                  {result.feasibilityStatus}
                </Badge>
              </div>
              <div className="grid grid-cols-3 gap-2 text-[11px] font-mono text-muted-foreground">
                <div>Free Ports: {result.freePorts ?? 0}/{result.totalPorts ?? 0}</div>
                <div>Tx: {result.estimatedOltTxDbm ?? 3} dBm</div>
                <div>Est. Rx: {result.estimatedRxDbm ?? "-"} dBm</div>
              </div>
              {(result.candidates || []).length > 1 && (
                <div className="border-t border-border/50 pt-1.5 space-y-1">
                  {result.candidates!.slice(0, 3).map((c) => (
                    <div key={c.odpId} className="flex items-center justify-between text-[11px] font-mono">
                      <span>{c.odpCode}</span>
                      <span>{c.distanceMeters} m · {c.freePorts}/{c.totalPorts} ports · {c.estimatedRxDbm} dBm · {c.status}</span>
                    </div>
                  ))}
                </div>
              )}
            </Card>
          )}

          <DialogFooter className="gap-2 pt-1">
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => onOpenChange(false)}
              className="h-7 px-2.5 text-xs font-medium"
            >
              {t("common.close")}
            </Button>
            <Button type="submit" size="sm" disabled={checking} className="h-7 px-2.5 text-xs font-medium gap-1.5">
              {checking && <Loader2 className="size-3.5 animate-spin" />}
              {t("inventory.homepass_run_check")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
