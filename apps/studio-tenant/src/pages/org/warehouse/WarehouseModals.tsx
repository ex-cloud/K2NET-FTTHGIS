import * as React from "react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Button,
  Input,
  Label,
  Textarea,
  DatePicker,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@k2net/ui";
import { AlertTriangle, Loader2 } from "lucide-react";
import { useTranslation } from "@k2net/i18n";

export interface WarehouseItemRecord {
  id: string;
  projectId?: string | null;
  projectName?: string | null;
  sku: string;
  name: string;
  category: string;
  unit: string;
  quantityOnHand: number;
  minStockThreshold: number;
  lowStock: boolean;
  unitCostIdr: number;
  totalValuationIdr: number;
  warehouseLocation?: string | null;
  notes?: string | null;
}

export interface CpeOntAssetRecord {
  id: string;
  itemId?: string | null;
  itemSku?: string | null;
  projectId?: string | null;
  projectName?: string | null;
  customerId?: string | null;
  customerCode?: string | null;
  customerName?: string | null;
  subscriptionId?: string | null;
  contractNumber?: string | null;
  serialNumber: string;
  macAddress?: string | null;
  vendor: string;
  model: string;
  status: string;
  assignedTechnician?: string | null;
  warehouseLocation?: string | null;
  purchaseDate?: string | null;
  warrantyUntil?: string | null;
  notes?: string | null;
}

export interface SubscriberContractOption {
  id: string;
  contractNumber: string;
  customerName?: string;
  customerCode?: string;
  status: string;
}

const MATERIAL_CATEGORIES = [
  "ONT_CPE", "SPLITTER", "ODP_BOX", "DROP_CABLE", "PATCHCORD", "CONNECTOR", "POLE", "CLOSURE", "OTHER",
] as const;

const ONT_VENDORS = ["HUAWEI", "ZTE", "FIBERHOME", "NOKIA", "MIKROTIK", "TP-LINK", "OTHER"] as const;
const ONT_STATUSES = ["IN_WAREHOUSE", "ASSIGNED_TECH", "INSTALLED_SUBSCRIBER", "RMA", "RETIRED"] as const;

export function WarehouseItemModal({
  open,
  onOpenChange,
  editing,
  isSubmitting,
  onSubmit,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  editing: WarehouseItemRecord | null;
  isSubmitting: boolean;
  onSubmit: (payload: Record<string, unknown>) => void;
}) {
  const { t } = useTranslation();
  const [sku, setSku] = React.useState("");
  const [name, setName] = React.useState("");
  const [category, setCategory] = React.useState("ONT_CPE");
  const [unit, setUnit] = React.useState("PCS");
  const [qty, setQty] = React.useState("0");
  const [minThreshold, setMinThreshold] = React.useState("10");
  const [unitCost, setUnitCost] = React.useState("0");
  const [location, setLocation] = React.useState("");
  const [notes, setNotes] = React.useState("");

  React.useEffect(() => {
    if (!open) return;
    if (editing) {
      setSku(editing.sku);
      setName(editing.name);
      setCategory(editing.category);
      setUnit(editing.unit);
      setQty(String(editing.quantityOnHand));
      setMinThreshold(String(editing.minStockThreshold));
      setUnitCost(String(editing.unitCostIdr));
      setLocation(editing.warehouseLocation || "");
      setNotes(editing.notes || "");
    } else {
      setSku("");
      setName("");
      setCategory("ONT_CPE");
      setUnit("PCS");
      setQty("0");
      setMinThreshold("10");
      setUnitCost("0");
      setLocation("");
      setNotes("");
    }
  }, [open, editing]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!sku.trim() || !name.trim()) return;
    onSubmit({
      sku: sku.trim().toUpperCase(),
      name: name.trim(),
      category,
      unit: unit.trim().toUpperCase() || "PCS",
      quantityOnHand: Number.parseInt(qty, 10) || 0,
      minStockThreshold: Number.parseInt(minThreshold, 10) || 0,
      unitCostIdr: Number.parseFloat(unitCost) || 0,
      warehouseLocation: location.trim() || null,
      notes: notes.trim() || null,
    });
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg border-border bg-card">
        <form onSubmit={handleSubmit} className="space-y-3.5">
          <DialogHeader>
            <DialogTitle className="text-sm font-semibold">{editing ? t("common.edit") : t("inventory.wh_btn_add_item")}</DialogTitle>
            <DialogDescription className="text-xs">{t("inventory.wh_inv_subtitle")}</DialogDescription>
          </DialogHeader>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1 min-w-0">
              <Label className="text-xs">{t("inventory.wh_field_sku")}</Label>
              <Input value={sku} onChange={(e) => setSku(e.target.value)} placeholder="ONT-HG8245H5" className="h-8 text-xs font-mono" required />
            </div>
            <div className="space-y-1 min-w-0">
              <Label className="text-xs">{t("inventory.wh_field_category")}</Label>
              <Select value={category} onValueChange={setCategory}>
                <SelectTrigger className="w-full h-8 text-xs font-mono"><SelectValue className="truncate" /></SelectTrigger>
                <SelectContent>
                  {MATERIAL_CATEGORIES.map((c) => <SelectItem key={c} value={c} className="text-xs font-mono">{c}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
          </div>
          <div className="space-y-1">
            <Label className="text-xs">{t("inventory.wh_field_name")}</Label>
            <Input value={name} onChange={(e) => setName(e.target.value)} className="h-8 text-xs" required />
          </div>
          <div className="grid grid-cols-3 gap-3">
            <div className="space-y-1 min-w-0">
              <Label className="text-xs">{t("inventory.wh_field_unit")}</Label>
              <Input value={unit} onChange={(e) => setUnit(e.target.value)} placeholder="PCS" className="h-8 text-xs font-mono" />
            </div>
            {!editing && (
              <div className="space-y-1 min-w-0">
                <Label className="text-xs">{t("inventory.wh_field_qty")}</Label>
                <Input type="number" min={0} value={qty} onChange={(e) => setQty(e.target.value)} className="h-8 text-xs font-mono" />
              </div>
            )}
            <div className="space-y-1 min-w-0">
              <Label className="text-xs">{t("inventory.wh_field_min")}</Label>
              <Input type="number" min={0} value={minThreshold} onChange={(e) => setMinThreshold(e.target.value)} className="h-8 text-xs font-mono" />
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1 min-w-0">
              <Label className="text-xs">{t("inventory.wh_field_cost")}</Label>
              <Input type="number" min={0} value={unitCost} onChange={(e) => setUnitCost(e.target.value)} className="h-8 text-xs font-mono" />
            </div>
            <div className="space-y-1 min-w-0">
              <Label className="text-xs">{t("inventory.wh_field_location")}</Label>
              <Input value={location} onChange={(e) => setLocation(e.target.value)} className="h-8 text-xs" />
            </div>
          </div>
          <div className="space-y-1">
            <Label className="text-xs">{t("common.notes")}</Label>
            <Textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={2} className="text-xs" />
          </div>
          <DialogFooter className="gap-2 pt-2">
            <Button type="button" size="sm" variant="outline" onClick={() => onOpenChange(false)} className="h-7 px-2.5 text-xs font-medium">{t("common.cancel")}</Button>
            <Button type="submit" size="sm" disabled={isSubmitting || !sku.trim() || !name.trim()} className="h-7 px-2.5 text-xs font-medium gap-1.5">
              {isSubmitting && <Loader2 className="size-3.5 animate-spin" />}
              {t("common.save")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function StockAdjustModal({
  item,
  onClose,
  isSubmitting,
  onSubmit,
}: {
  item: WarehouseItemRecord | null;
  onClose: () => void;
  isSubmitting: boolean;
  onSubmit: (id: string, delta: number, refCode: string, notes: string) => void;
}) {
  const { t } = useTranslation();
  const [delta, setDelta] = React.useState("10");
  const [refCode, setRefCode] = React.useState("");
  const [notes, setNotes] = React.useState("");

  React.useEffect(() => {
    if (item) {
      setDelta("10");
      setRefCode("");
      setNotes("");
    }
  }, [item]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const num = Number.parseInt(delta, 10);
    if (!item || !num) return;
    onSubmit(item.id, num, refCode.trim(), notes.trim());
  };

  return (
    <Dialog open={Boolean(item)} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-md border-border bg-card">
        <form onSubmit={handleSubmit} className="space-y-3.5">
          <DialogHeader>
            <DialogTitle className="text-sm font-semibold">{t("inventory.wh_btn_adjust")} — {item?.sku}</DialogTitle>
            <DialogDescription className="text-xs">{item?.name} ({item?.quantityOnHand} {item?.unit})</DialogDescription>
          </DialogHeader>
          <div className="space-y-1">
            <Label className="text-xs">{t("inventory.wh_field_delta")}</Label>
            <Input type="number" value={delta} onChange={(e) => setDelta(e.target.value)} className="h-8 text-xs font-mono" required />
          </div>
          <div className="space-y-1">
            <Label className="text-xs">{t("inventory.wh_field_ref")}</Label>
            <Input value={refCode} onChange={(e) => setRefCode(e.target.value)} placeholder="PO-2026-001 / WO-PSB-01" className="h-8 text-xs font-mono" />
          </div>
          <div className="space-y-1">
            <Label className="text-xs">{t("common.notes")}</Label>
            <Textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={2} className="text-xs" />
          </div>
          <DialogFooter className="gap-2 pt-2">
            <Button type="button" size="sm" variant="outline" onClick={onClose} className="h-7 px-2.5 text-xs font-medium">{t("common.cancel")}</Button>
            <Button type="submit" size="sm" disabled={isSubmitting || !Number.parseInt(delta, 10)} className="h-7 px-2.5 text-xs font-medium gap-1.5">
              {isSubmitting && <Loader2 className="size-3.5 animate-spin" />}
              {t("common.save")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function DeleteWarehouseItemDialog({
  item,
  onClose,
  isSubmitting,
  onConfirm,
}: {
  item: WarehouseItemRecord | null;
  onClose: () => void;
  isSubmitting: boolean;
  onConfirm: (id: string) => void;
}) {
  const { t } = useTranslation();
  return (
    <Dialog open={Boolean(item)} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-md border-border bg-card">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-sm font-semibold">
            <AlertTriangle className="size-4 text-destructive" />
            {t("inventory.wh_delete_item_title")}
          </DialogTitle>
          <DialogDescription className="text-xs">
            {t("inventory.wh_delete_item_desc", { sku: item?.sku || "", name: item?.name || "" })}
          </DialogDescription>
        </DialogHeader>
        <DialogFooter className="gap-2 pt-2">
          <Button type="button" size="sm" variant="outline" onClick={onClose} className="h-7 px-2.5 text-xs font-medium">{t("common.cancel")}</Button>
          <Button type="button" size="sm" variant="destructive" disabled={isSubmitting} onClick={() => item && onConfirm(item.id)} className="h-7 px-2.5 text-xs font-medium gap-1.5">
            {isSubmitting && <Loader2 className="size-3.5 animate-spin" />}
            {t("common.delete")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function RegisterOntModal({
  open,
  onOpenChange,
  editing,
  skuItems,
  isSubmitting,
  onSubmit,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  editing?: CpeOntAssetRecord | null;
  skuItems: WarehouseItemRecord[];
  isSubmitting: boolean;
  onSubmit: (payload: Record<string, unknown>) => void;
}) {
  const { t } = useTranslation();
  const [serialNumber, setSerialNumber] = React.useState("");
  const [macAddress, setMacAddress] = React.useState("");
  const [vendor, setVendor] = React.useState("HUAWEI");
  const [model, setModel] = React.useState("");
  const [itemId, setItemId] = React.useState("NONE");
  const [location, setLocation] = React.useState("");
  const [purchaseDate, setPurchaseDate] = React.useState("");
  const [warrantyUntil, setWarrantyUntil] = React.useState("");
  const [notes, setNotes] = React.useState("");

  React.useEffect(() => {
    if (!open) return;
    if (editing) {
      setSerialNumber(editing.serialNumber || "");
      setMacAddress(editing.macAddress || "");
      setVendor(editing.vendor || "HUAWEI");
      setModel(editing.model || "");
      setItemId(editing.itemId || "NONE");
      setLocation(editing.warehouseLocation || "");
      setPurchaseDate(editing.purchaseDate || "");
      setWarrantyUntil(editing.warrantyUntil || "");
      setNotes(editing.notes || "");
    } else {
      setSerialNumber("");
      setMacAddress("");
      setVendor("HUAWEI");
      setModel("");
      setItemId("NONE");
      setLocation("");
      setPurchaseDate("");
      setWarrantyUntil("");
      setNotes("");
    }
  }, [open, editing]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!serialNumber.trim() || !model.trim()) return;
    onSubmit({
      serialNumber: serialNumber.trim().toUpperCase(),
      macAddress: macAddress.trim().toUpperCase() || null,
      vendor,
      model: model.trim(),
      itemId: itemId !== "NONE" ? itemId : null,
      warehouseLocation: location.trim() || null,
      purchaseDate: purchaseDate || null,
      warrantyUntil: warrantyUntil || null,
      notes: notes.trim() || null,
    });
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg border-border bg-card max-h-[90vh] overflow-y-auto">
        <form onSubmit={handleSubmit} className="space-y-3.5">
          <DialogHeader>
            <DialogTitle className="text-sm font-semibold">
              {editing ? t("inventory.wh_btn_edit_ont") : t("inventory.wh_btn_register_ont")}
            </DialogTitle>
            <DialogDescription className="text-xs">{t("inventory.wh_ont_subtitle")}</DialogDescription>
          </DialogHeader>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1 min-w-0">
              <Label className="text-xs">{t("inventory.wh_field_sn")}</Label>
              <Input value={serialNumber} onChange={(e) => setSerialNumber(e.target.value)} placeholder="HWTC8899AABB" className="h-8 text-xs font-mono" required />
            </div>
            <div className="space-y-1 min-w-0">
              <Label className="text-xs">{t("inventory.wh_field_mac")}</Label>
              <Input value={macAddress} onChange={(e) => setMacAddress(e.target.value)} placeholder="AA:BB:CC:11:22:33" className="h-8 text-xs font-mono" />
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1 min-w-0">
              <Label className="text-xs">{t("inventory.wh_field_vendor")}</Label>
              <Select value={vendor} onValueChange={setVendor}>
                <SelectTrigger className="w-full h-8 text-xs font-mono"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {ONT_VENDORS.map((v) => <SelectItem key={v} value={v} className="text-xs font-mono">{v}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1 min-w-0">
              <Label className="text-xs">{t("inventory.wh_field_model")}</Label>
              <Input value={model} onChange={(e) => setModel(e.target.value)} placeholder="HG8245H5" className="h-8 text-xs font-mono" required />
            </div>
          </div>
          <div className="space-y-1 min-w-0">
            <Label className="text-xs">{t("inventory.wh_field_sku_link")}</Label>
            <Select value={itemId} onValueChange={setItemId}>
              <SelectTrigger className="w-full h-8 text-xs font-mono"><SelectValue className="truncate" /></SelectTrigger>
              <SelectContent>
                <SelectItem value="NONE" className="text-xs">—</SelectItem>
                {skuItems.map((i) => <SelectItem key={i.id} value={i.id} className="text-xs font-mono">{i.sku} — {i.name}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1 min-w-0">
              <Label className="text-xs">{t("inventory.wh_field_purchase_date")}</Label>
              <DatePicker value={purchaseDate} onChange={setPurchaseDate} />
            </div>
            <div className="space-y-1 min-w-0">
              <Label className="text-xs">{t("inventory.wh_field_warranty_until")}</Label>
              <DatePicker value={warrantyUntil} onChange={setWarrantyUntil} />
            </div>
          </div>
          <div className="space-y-1">
            <Label className="text-xs">{t("inventory.wh_field_location")}</Label>
            <Input value={location} onChange={(e) => setLocation(e.target.value)} className="h-8 text-xs" />
          </div>
          <div className="space-y-1">
            <Label className="text-xs">{t("common.notes")}</Label>
            <Textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={2} className="text-xs" />
          </div>
          <DialogFooter className="gap-2 pt-2">
            <Button type="button" size="sm" variant="outline" onClick={() => onOpenChange(false)} className="h-7 px-2.5 text-xs font-medium">{t("common.cancel")}</Button>
            <Button type="submit" size="sm" disabled={isSubmitting || !serialNumber.trim() || !model.trim()} className="h-7 px-2.5 text-xs font-medium gap-1.5">
              {isSubmitting && <Loader2 className="size-3.5 animate-spin" />}
              {t("common.save")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function OntLifecycleModal({
  ont,
  onClose,
  contracts,
  isSubmitting,
  onSubmit,
}: {
  ont: CpeOntAssetRecord | null;
  onClose: () => void;
  contracts: SubscriberContractOption[];
  isSubmitting: boolean;
  onSubmit: (id: string, payload: Record<string, unknown>) => void;
}) {
  const { t } = useTranslation();
  const [targetStatus, setTargetStatus] = React.useState("ASSIGNED_TECH");
  const [technician, setTechnician] = React.useState("");
  const [subscriptionId, setSubscriptionId] = React.useState("NONE");
  const [notes, setNotes] = React.useState("");

  React.useEffect(() => {
    if (!ont) return;
    const defaultNext = ont.status === "IN_WAREHOUSE" ? "ASSIGNED_TECH" : ont.status === "ASSIGNED_TECH" ? "INSTALLED_SUBSCRIBER" : "IN_WAREHOUSE";
    setTargetStatus(defaultNext);
    setTechnician(ont.assignedTechnician || "");
    setSubscriptionId(ont.subscriptionId || "NONE");
    setNotes("");
  }, [ont]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!ont) return;
    onSubmit(ont.id, {
      targetStatus,
      assignedTechnician: technician.trim() || null,
      subscriptionId: subscriptionId !== "NONE" ? subscriptionId : null,
      notes: notes.trim() || null,
    });
  };

  const availableStatuses = ONT_STATUSES.filter((s) => s !== ont?.status);

  return (
    <Dialog open={Boolean(ont)} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-md border-border bg-card">
        <form onSubmit={handleSubmit} className="space-y-3.5">
          <DialogHeader>
            <DialogTitle className="text-sm font-semibold">{t("inventory.wh_btn_transition")} — {ont?.serialNumber}</DialogTitle>
            <DialogDescription className="text-xs">{ont?.vendor} {ont?.model} · {ont?.status}</DialogDescription>
          </DialogHeader>
          <div className="space-y-1 min-w-0">
            <Label className="text-xs">{t("inventory.wh_field_target_status")}</Label>
            <Select value={targetStatus} onValueChange={setTargetStatus}>
              <SelectTrigger className="w-full h-8 text-xs font-mono"><SelectValue /></SelectTrigger>
              <SelectContent>
                {availableStatuses.map((st) => <SelectItem key={st} value={st} className="text-xs font-mono">{st}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          {(targetStatus === "ASSIGNED_TECH" || targetStatus === "INSTALLED_SUBSCRIBER") && (
            <div className="space-y-1">
              <Label className="text-xs">{t("inventory.wh_field_tech")}</Label>
              <Input value={technician} onChange={(e) => setTechnician(e.target.value)} className="h-8 text-xs" required={targetStatus === "ASSIGNED_TECH"} />
            </div>
          )}
          {targetStatus === "INSTALLED_SUBSCRIBER" && (
            <div className="space-y-1 min-w-0">
              <Label className="text-xs">{t("inventory.wh_field_sub_contract")}</Label>
              <Select value={subscriptionId} onValueChange={setSubscriptionId}>
                <SelectTrigger className="w-full h-8 text-xs font-mono"><SelectValue className="truncate" /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="NONE" className="text-xs">—</SelectItem>
                  {contracts.map((c) => (
                    <SelectItem key={c.id} value={c.id} className="text-xs font-mono">
                      {c.customerName || c.customerCode} — {c.contractNumber}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}
          <div className="space-y-1">
            <Label className="text-xs">{t("common.notes")}</Label>
            <Textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={2} className="text-xs" />
          </div>
          <DialogFooter className="gap-2 pt-2">
            <Button type="button" size="sm" variant="outline" onClick={onClose} className="h-7 px-2.5 text-xs font-medium">{t("common.cancel")}</Button>
            <Button type="submit" size="sm" disabled={isSubmitting || (targetStatus === "INSTALLED_SUBSCRIBER" && subscriptionId === "NONE")} className="h-7 px-2.5 text-xs font-medium gap-1.5">
              {isSubmitting && <Loader2 className="size-3.5 animate-spin" />}
              {t("common.save")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function DeleteOntDialog({
  ont,
  onClose,
  isSubmitting,
  onConfirm,
}: {
  ont: CpeOntAssetRecord | null;
  onClose: () => void;
  isSubmitting: boolean;
  onConfirm: (id: string) => void;
}) {
  const { t } = useTranslation();
  return (
    <Dialog open={Boolean(ont)} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-md border-border bg-card">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-sm font-semibold">
            <AlertTriangle className="size-4 text-destructive" />
            {t("inventory.wh_delete_ont_title")}
          </DialogTitle>
          <DialogDescription className="text-xs">
            {t("inventory.wh_delete_ont_desc", { sn: ont?.serialNumber || "" })}
          </DialogDescription>
        </DialogHeader>
        <DialogFooter className="gap-2 pt-2">
          <Button type="button" size="sm" variant="outline" onClick={onClose} className="h-7 px-2.5 text-xs font-medium">{t("common.cancel")}</Button>
          <Button type="button" size="sm" variant="destructive" disabled={isSubmitting} onClick={() => ont && onConfirm(ont.id)} className="h-7 px-2.5 text-xs font-medium gap-1.5">
            {isSubmitting && <Loader2 className="size-3.5 animate-spin" />}
            {t("common.delete")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
