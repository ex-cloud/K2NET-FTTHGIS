import * as React from "react";
import { useQuery } from "@tanstack/react-query";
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
import { apiClient } from "../../lib/api-client";
import { networkApi } from "../../lib/api/network";
import { useTranslation } from "@k2net/i18n";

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

interface ParentOption {
  id: string;
  code: string;
  name?: string;
  portIndex?: string;
  oltCode?: string;
  usedPort?: number;
  totalPort?: number;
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
  lat: "-6.9175",
  lng: "107.6191",
  address: "",
  oltId: "NONE",
  ponPortId: "NONE",
  odcId: "NONE",
  odpId: "NONE",
  splitterPortNumber: "",
};

type FormState = typeof INITIAL_FORM;

function recordToForm(record: EditableAssetRecord): FormState {
  return {
    code: record.code || "",
    name: record.name || record.lastNote || "",
    phone: record.phone || "",
    capacity: String(record.capacity ?? 144),
    totalPort: String(record.totalPort ?? 16),
    coreCount: String(record.fiberCount ?? 24),
    lengthMeters: String(record.lengthMeters ?? 0),
    status: (record.status || "ACTIVE").toUpperCase(),
    lat: String(record.lat ?? -6.9175),
    lng: String(record.lng ?? 107.6191),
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
  projectId?: string
): Record<string, unknown> {
  const latNum = Number.parseFloat(form.lat);
  const lngNum = Number.parseFloat(form.lng);
  const lat = Number.isFinite(latNum) ? latNum : -6.9175;
  const lng = Number.isFinite(lngNum) ? lngNum : 107.6191;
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

function extractList(raw: unknown): ParentOption[] {
  if (!raw) return [];
  if (Array.isArray(raw)) return raw as ParentOption[];
  const obj = raw as { content?: ParentOption[] };
  return Array.isArray(obj.content) ? obj.content : [];
}

function AssetParentFields({
  type,
  open,
  projectId,
  formData,
  setFormData,
}: {
  type: InventoryAssetType;
  open: boolean;
  projectId?: string;
  formData: FormState;
  setFormData: React.Dispatch<React.SetStateAction<FormState>>;
}) {
  const { t } = useTranslation();
  const { data: oltsRaw } = useQuery({
    queryKey: ["parent-olts", projectId],
    enabled: Boolean(open && type === "ODC" && projectId),
    queryFn: () =>
      apiClient(
        `/api/v1/network/olts?size=100${projectId ? `&projectId=${encodeURIComponent(projectId)}` : ""}`
      ),
    staleTime: 30 * 1000,
  });

  const { data: ponPortsRaw } = useQuery({
    queryKey: ["parent-pon-ports", projectId],
    enabled: Boolean(open && type === "ODC" && projectId),
    queryFn: () =>
      apiClient(`/api/v1/network/olts/pon-ports/by-project/${encodeURIComponent(projectId || "")}`),
    staleTime: 30 * 1000,
  });

  const { data: odcsRaw } = useQuery({
    queryKey: ["parent-odcs", projectId],
    enabled: Boolean(open && type === "ODP" && projectId),
    queryFn: () =>
      apiClient(
        `/api/v1/network/odcs?size=100${projectId ? `&projectId=${encodeURIComponent(projectId)}` : ""}`
      ),
    staleTime: 30 * 1000,
  });

  const { data: odpsRaw } = useQuery({
    queryKey: ["parent-odps", projectId],
    enabled: Boolean(open && type === "CUSTOMER" && projectId),
    queryFn: () =>
      apiClient(
        `/api/v1/network/odps?size=100${projectId ? `&projectId=${encodeURIComponent(projectId)}` : ""}`
      ),
    staleTime: 30 * 1000,
  });

  if (type === "ODC") {
    const olts = extractList(oltsRaw);
    const ponPorts = extractList(ponPortsRaw);
    return (
      <div className="grid grid-cols-2 gap-3">
        <div className="space-y-1.5">
          <Label className="text-xs font-medium">{t("inventory.parent_olt")}</Label>
          <Select
            value={formData.oltId}
            onValueChange={(val) => setFormData((prev) => ({ ...prev, oltId: val }))}
          >
            <SelectTrigger className="h-8 text-xs">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="NONE" className="text-xs">{t("inventory.none_unassigned")}</SelectItem>
              {olts.map((o) => (
                <SelectItem key={o.id} value={o.id} className="text-xs font-mono">
                  {o.code}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-1.5">
          <Label className="text-xs font-medium">{t("inventory.parent_pon_port")}</Label>
          <Select
            value={formData.ponPortId}
            onValueChange={(val) => setFormData((prev) => ({ ...prev, ponPortId: val }))}
          >
            <SelectTrigger className="h-8 text-xs">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="NONE" className="text-xs">{t("inventory.none_unassigned")}</SelectItem>
              {ponPorts.map((p) => (
                <SelectItem key={p.id} value={p.id} className="text-xs font-mono">
                  {p.oltCode ? `${p.oltCode} ` : ""}{p.portIndex}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>
    );
  }

  if (type === "ODP") {
    const odcs = extractList(odcsRaw);
    return (
      <div className="space-y-1.5">
        <Label className="text-xs font-medium">{t("inventory.parent_odc_select")}</Label>
        <Select
          value={formData.odcId}
          onValueChange={(val) => setFormData((prev) => ({ ...prev, odcId: val }))}
        >
          <SelectTrigger className="h-8 text-xs">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="NONE" className="text-xs">{t("inventory.none_unassigned")}</SelectItem>
            {odcs.map((c) => (
              <SelectItem key={c.id} value={c.id} className="text-xs font-mono">
                {c.code}{c.name ? ` — ${c.name}` : ""}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
    );
  }

  if (type === "CUSTOMER") {
    const odps = extractList(odpsRaw);
    return (
      <div className="grid grid-cols-2 gap-3">
        <div className="space-y-1.5">
          <Label className="text-xs font-medium">{t("inventory.parent_odp_select")}</Label>
          <Select
            value={formData.odpId}
            onValueChange={(val) => setFormData((prev) => ({ ...prev, odpId: val }))}
          >
            <SelectTrigger className="h-8 text-xs">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="NONE" className="text-xs">{t("inventory.none_unassigned")}</SelectItem>
              {odps.map((p) => (
                <SelectItem key={p.id} value={p.id} className="text-xs font-mono">
                  {p.code} ({p.usedPort ?? 0}/{p.totalPort ?? 16})
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-1.5">
          <Label className="text-xs font-medium">{t("inventory.splitter_port_number")}</Label>
          <Input
            type="number"
            min={1}
            max={32}
            placeholder="1..16"
            value={formData.splitterPortNumber}
            onChange={(e) =>
              setFormData((prev) => ({ ...prev, splitterPortNumber: e.target.value }))
            }
            className="h-8 text-xs font-mono"
          />
        </div>
      </div>
    );
  }

  return null;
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
  const [formData, setFormData] = React.useState<FormState>(INITIAL_FORM);
  const [isSubmitting, setIsSubmitting] = React.useState(false);

  React.useEffect(() => {
    if (open) {
      setFormData(editRecord ? recordToForm(editRecord) : INITIAL_FORM);
    }
  }, [open, type, editRecord]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formData.code.trim()) {
      toast.error(t("inventory.asset_code_required"));
      return;
    }

    setIsSubmitting(true);
    try {
      const payload = buildAssetPayload(type, formData, projectId);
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
