import * as React from "react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
  Button,
  Input,
  Label,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Textarea,
} from "@k2net/ui";
import { Layers, Radio, Network, UserCheck, CheckCircle2, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { networkApi } from "../../lib/api/network";
import { useProjectDefaultCoords } from "../../hooks/useProjectDefaultCoords";
import { useTranslation } from "@k2net/i18n";
import { AssetParentFields } from "./AssetParentFields";

export type InventoryAssetType = "ODC" | "ODP" | "CABLE" | "CUSTOMER";

export interface EditableAssetRecord {
  id: string;
  code: string;
  name?: string;
  phone?: string;
  capacity?: number;
  totalPort?: number;
  usedPort?: number;
  fiberCount?: number;
  lengthMeters?: number;
  status?: string;
  lat?: number;
  lng?: number;
  address?: string;
  lastNote?: string;
  oltId?: string;
  ponPortId?: string;
  odcId?: string;
  odpId?: string;
  splitterPortNumber?: number;
}

interface AssetDialogProps {
  type: InventoryAssetType;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  projectId?: string;
  editRecord?: EditableAssetRecord | null;
  onSuccess?: () => void;
}

const INITIAL_FORM = {
  code: "",
  name: "",
  phone: "",
  capacity: "144",
  totalPort: "16",
  coreCount: "48",
  lengthMeters: "250",
  status: "ACTIVE",
  lat: "",
  lng: "",
  address: "",
  oltId: "NONE",
  ponPortId: "NONE",
  odcId: "NONE",
  odpId: "NONE",
  splitterPortNumber: "",
};

type FormState = typeof INITIAL_FORM;

function recordToForm(
  record: EditableAssetRecord,
  fallback: { lat: number; lng: number }
): FormState {
  return {
    code: record.code || "",
    name: record.name || record.lastNote || "",
    phone: record.phone || "",
    capacity: String(record.capacity ?? 144),
    totalPort: String(record.totalPort ?? 16),
    coreCount: String(record.fiberCount ?? 24),
    lengthMeters: String(record.lengthMeters ?? 0),
    status: (record.status || "ACTIVE").toUpperCase(),
    lat: String(record.lat ?? fallback.lat),
    lng: String(record.lng ?? fallback.lng),
    address: record.address || "",
    oltId: record.oltId || "NONE",
    ponPortId: record.ponPortId || "NONE",
    odcId: record.odcId || "NONE",
    odpId: record.odpId || "NONE",
    splitterPortNumber: record.splitterPortNumber ? String(record.splitterPortNumber) : "",
  };
}

function buildAssetPayload(
  type: InventoryAssetType,
  form: FormState,
  fallbackCoords: { lat: number; lng: number },
  projectId?: string
): Record<string, unknown> {
  const latNum = Number.parseFloat(form.lat);
  const lngNum = Number.parseFloat(form.lng);
  const lat = Number.isFinite(latNum) ? latNum : fallbackCoords.lat;
  const lng = Number.isFinite(lngNum) ? lngNum : fallbackCoords.lng;
  const code = form.code.trim().toUpperCase();
  const name = form.name.trim();
  const address = form.address.trim() || undefined;
  const base: Record<string, unknown> = {
    code,
    status: form.status || "ACTIVE",
    lat,
    lng,
    ...(projectId ? { projectId } : {}),
  };

  if (type === "ODC") {
    return {
      ...base,
      name: name || code,
      capacity: Number.parseInt(form.capacity, 10) || 144,
      oltId: form.oltId !== "NONE" ? form.oltId : null,
      ponPortId: form.ponPortId !== "NONE" ? form.ponPortId : null,
      address,
    };
  }
  if (type === "ODP") {
    return {
      ...base,
      totalPort: Number.parseInt(form.totalPort, 10) || 16,
      odcId: form.odcId !== "NONE" ? form.odcId : null,
      address,
      ...(name ? { lastNote: name } : {}),
    };
  }
  if (type === "CABLE") {
    const lengthVal = Number.parseFloat(form.lengthMeters);
    return {
      ...base,
      fiberCount: Number.parseInt(form.coreCount, 10) || 24,
      lengthMeters: Number.isFinite(lengthVal) && lengthVal >= 0 ? lengthVal : 0,
      lastNote: [name, address].filter(Boolean).join(" — ") || undefined,
    };
  }
  const portNum = Number.parseInt(form.splitterPortNumber, 10);
  return {
    ...base,
    name: name || code,
    phone: form.phone.trim() || undefined,
    odpId: form.odpId !== "NONE" ? form.odpId : null,
    splitterPortNumber: Number.isFinite(portNum) && portNum > 0 ? portNum : null,
    address,
  };
}

export function AssetDialog({
  type,
  open,
  onOpenChange,
  projectId,
  editRecord,
  onSuccess,
}: AssetDialogProps) {
  const { t } = useTranslation();
  const projectCoords = useProjectDefaultCoords(projectId);
  const [formData, setFormData] = React.useState<FormState>(INITIAL_FORM);
  const [isSubmitting, setIsSubmitting] = React.useState(false);

  React.useEffect(() => {
    if (open) {
      setFormData(
        editRecord
          ? recordToForm(editRecord, { lat: projectCoords.lat, lng: projectCoords.lng })
          : {
              ...INITIAL_FORM,
              lat: String(projectCoords.lat),
              lng: String(projectCoords.lng),
            }
      );
    }
  }, [open, type, editRecord, projectCoords.lat, projectCoords.lng]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formData.code.trim()) {
      toast.error(t("inventory.asset_code_required"));
      return;
    }

    setIsSubmitting(true);
    try {
      const payload = buildAssetPayload(type, formData, projectCoords, projectId);
      if (editRecord?.id) {
        await networkApi.updateAsset(type, editRecord.id, payload, projectId);
        toast.success(
          t("inventory.asset_updated", {
            type,
            code: formData.code.trim().toUpperCase(),
          })
        );
      } else {
        await networkApi.createAsset(type, payload, projectId);
        toast.success(
          t("inventory.asset_saved", {
            type,
            code: formData.code.trim().toUpperCase(),
          })
        );
      }
      onOpenChange(false);
      onSuccess?.();
    } catch (err: unknown) {
      const msg = (err as Error)?.message || t("common.error_occurred");
      toast.error(msg);
    } finally {
      setIsSubmitting(false);
    }
  };

  const titleByType: Record<InventoryAssetType, string> = editRecord
    ? {
        ODC: t("inventory.edit_odc_title"),
        ODP: t("inventory.edit_odp_title"),
        CABLE: t("inventory.edit_cable_title"),
        CUSTOMER: t("inventory.edit_customer_title"),
      }
    : {
        ODC: t("inventory.add_odc_title"),
        ODP: t("inventory.add_odp_title"),
        CABLE: t("inventory.add_cable_title"),
        CUSTOMER: t("inventory.add_customer_title"),
      };

  const iconByType: Record<InventoryAssetType, React.ElementType> = {
    ODC: Layers,
    ODP: Radio,
    CABLE: Network,
    CUSTOMER: UserCheck,
  };

  const codePlaceholderByType: Record<InventoryAssetType, string> = {
    ODC: "ODC-DGO-01",
    ODP: "ODP-DGO-04",
    CABLE: "CBL-FDR-01",
    CUSTOMER: "CUST-0001",
  };

  const Icon = iconByType[type];

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg border-border bg-card">
        <DialogHeader>
          <div className="flex items-center gap-2.5">
            <div className="flex size-8 items-center justify-center rounded-lg bg-muted text-foreground border border-border">
              <Icon className="size-4" />
            </div>
            <div>
              <DialogTitle className="text-base font-semibold">{titleByType[type]}</DialogTitle>
              <DialogDescription className="text-xs text-muted-foreground">
                {t("inventory.asset_desc")}
              </DialogDescription>
            </div>
          </div>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-3 py-2">
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label className="text-xs font-medium">{t("inventory.asset_code")}</Label>
              <Input
                placeholder={codePlaceholderByType[type]}
                value={formData.code}
                onChange={(e) => setFormData({ ...formData, code: e.target.value.toUpperCase() })}
                className="h-8 text-xs font-mono"
                required
              />
            </div>

            <div className="space-y-1.5">
              <Label className="text-xs font-medium">{t("inventory.asset_label")}</Label>
              <Input
                placeholder={t("inventory.inv_asset_label_placeholder")}
                value={formData.name}
                onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                className="h-8 text-xs"
              />
            </div>
          </div>

          <AssetParentFields
            type={type}
            open={open}
            projectId={projectId}
            formData={formData}
            setFormData={setFormData}
          />

          <div className="grid grid-cols-2 gap-3">
            {type === "ODC" && (
              <div className="space-y-1.5">
                <Label className="text-xs font-medium">{t("inventory.odc_splitter_capacity")}</Label>
                <Select
                  value={formData.capacity}
                  onValueChange={(val) => setFormData({ ...formData, capacity: val })}
                >
                  <SelectTrigger className="h-8 text-xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="48">48 {t("inventory.inv_odc_cores_unit")}</SelectItem>
                    <SelectItem value="72">72 {t("inventory.inv_odc_cores_unit")}</SelectItem>
                    <SelectItem value="144">144 {t("inventory.inv_odc_cores_unit")}</SelectItem>
                    <SelectItem value="288">288 {t("inventory.inv_odc_cores_unit")}</SelectItem>
                    <SelectItem value="576">576 {t("inventory.inv_odc_cores_unit")}</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            )}

            {type === "ODP" && (
              <div className="space-y-1.5">
                <Label className="text-xs font-medium">{t("inventory.odp_drop_ports")}</Label>
                <Select
                  value={formData.totalPort}
                  onValueChange={(val) => setFormData({ ...formData, totalPort: val })}
                >
                  <SelectTrigger className="h-8 text-xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="8">8 {t("inventory.inv_odp_ports_unit")}</SelectItem>
                    <SelectItem value="16">16 {t("inventory.inv_odp_ports_unit")}</SelectItem>
                    <SelectItem value="24">24 {t("inventory.inv_odp_ports_unit")}</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            )}

            {type === "CABLE" && (
              <div className="space-y-1.5">
                <Label className="text-xs font-medium">{t("inventory.cable_core_count")}</Label>
                <Select
                  value={formData.coreCount}
                  onValueChange={(val) => setFormData({ ...formData, coreCount: val })}
                >
                  <SelectTrigger className="h-8 text-xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="4">4 {t("inventory.inv_odc_cores_unit")}</SelectItem>
                    <SelectItem value="12">12 {t("inventory.inv_odc_cores_unit")}</SelectItem>
                    <SelectItem value="24">24 {t("inventory.inv_odc_cores_unit")}</SelectItem>
                    <SelectItem value="48">48 {t("inventory.inv_odc_cores_unit")}</SelectItem>
                    <SelectItem value="96">96 {t("inventory.inv_odc_cores_unit")}</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            )}

            {type === "CUSTOMER" && (
              <div className="space-y-1.5">
                <Label className="text-xs font-medium">{t("inventory.inv_contact")}</Label>
                <Input
                  placeholder={t("inventory.inv_customer_phone_placeholder")}
                  value={formData.phone}
                  onChange={(e) => setFormData({ ...formData, phone: e.target.value })}
                  className="h-8 text-xs font-mono"
                />
              </div>
            )}

            <div className="space-y-1.5">
              <Label className="text-xs font-medium">{t("common.status")}</Label>
              <Select
                value={formData.status}
                onValueChange={(val) => setFormData({ ...formData, status: val })}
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

          {type === "CABLE" && (
            <div className="space-y-1.5">
              <Label className="text-xs font-medium">{t("inventory.cable_length_meters")}</Label>
              <Input
                type="number"
                min={0}
                value={formData.lengthMeters}
                onChange={(e) => setFormData({ ...formData, lengthMeters: e.target.value })}
                className="h-8 text-xs font-mono"
              />
            </div>
          )}

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label className="text-xs font-medium">{t("inventory.coordinates_lat")}</Label>
              <Input
                value={formData.lat}
                onChange={(e) => setFormData({ ...formData, lat: e.target.value })}
                className="h-8 text-xs font-mono"
              />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs font-medium">{t("inventory.coordinates_lng")}</Label>
              <Input
                value={formData.lng}
                onChange={(e) => setFormData({ ...formData, lng: e.target.value })}
                className="h-8 text-xs font-mono"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <Label className="text-xs font-medium">{t("inventory.asset_notes_address")}</Label>
            <Textarea
              rows={2}
              placeholder={t("inventory.asset_notes_placeholder")}
              value={formData.address}
              onChange={(e) => setFormData({ ...formData, address: e.target.value })}
              className="text-xs resize-none"
            />
          </div>

          <DialogFooter className="pt-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => onOpenChange(false)}
              disabled={isSubmitting}
            >
              {t("common.cancel")}
            </Button>
            <Button type="submit" size="sm" disabled={isSubmitting} className="gap-1.5">
              {isSubmitting ? (
                <Loader2 className="size-3.5 animate-spin" />
              ) : (
                <CheckCircle2 className="size-3.5" />
              )}
              {t("common.save")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
