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
import { AlertTriangle, Loader2 } from "lucide-react";
import { useProjectDefaultCoords } from "../../../hooks/useProjectDefaultCoords";

export interface NetworkPoleRecord {
  id: string;
  projectId: string;
  code: string;
  name: string;
  ownershipType: string;
  structureType: string;
  heightMeters: number;
  monthlyRowFee: number;
  address?: string;
  status: string;
  lat?: number;
  lng?: number;
  notes?: string;
  permitCount?: number;
  closureCount?: number;
}

export interface UtilityPolePermitRecord {
  id: string;
  projectId: string;
  poleId?: string | null;
  poleCode?: string | null;
  permitNumber: string;
  utilityProvider: string;
  poleCount: number;
  monthlyFee: number;
  issuedDate?: string | null;
  expiryDate: string;
  status: string;
  daysUntilExpiry?: number;
  documentUrl?: string;
  notes?: string;
}

export function PoleFormModal({
  open,
  onOpenChange,
  projectId,
  editingPole,
  isSubmitting,
  onSubmit,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  projectId: string;
  editingPole: NetworkPoleRecord | null;
  isSubmitting: boolean;
  onSubmit: (payload: Record<string, unknown>, editId?: string) => void;
}) {
  const { t } = useTranslation();
  const projectCoords = useProjectDefaultCoords(projectId);
  const [code, setCode] = React.useState("");
  const [name, setName] = React.useState("");
  const [ownershipType, setOwnershipType] = React.useState("OWN");
  const [structureType, setStructureType] = React.useState("STEEL_POLE");
  const [heightMeters, setHeightMeters] = React.useState("7");
  const [monthlyRowFee, setMonthlyRowFee] = React.useState("0");
  const [status, setStatus] = React.useState("ACTIVE");
  const [address, setAddress] = React.useState("");
  const [lat, setLat] = React.useState("");
  const [lng, setLng] = React.useState("");
  const [notes, setNotes] = React.useState("");

  React.useEffect(() => {
    if (!open) return;
    if (editingPole) {
      setCode(editingPole.code || "");
      setName(editingPole.name || "");
      setOwnershipType(editingPole.ownershipType || "OWN");
      setStructureType(editingPole.structureType || "STEEL_POLE");
      setHeightMeters(String(editingPole.heightMeters ?? 7));
      setMonthlyRowFee(String(editingPole.monthlyRowFee ?? 0));
      setStatus(editingPole.status || "ACTIVE");
      setAddress(editingPole.address || "");
      setLat(String(editingPole.lat ?? projectCoords.lat));
      setLng(String(editingPole.lng ?? projectCoords.lng));
      setNotes(editingPole.notes || "");
    } else {
      setCode("");
      setName("");
      setOwnershipType("OWN");
      setStructureType("STEEL_POLE");
      setHeightMeters("7");
      setMonthlyRowFee("0");
      setStatus("ACTIVE");
      setAddress("");
      setLat(String(projectCoords.lat));
      setLng(String(projectCoords.lng));
      setNotes("");
    }
  }, [open, editingPole, projectCoords.lat, projectCoords.lng]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!code.trim() || !name.trim()) return;
    onSubmit(
      {
        projectId,
        code: code.trim().toUpperCase(),
        name: name.trim(),
        ownershipType,
        structureType,
        heightMeters: Number.parseFloat(heightMeters) || 7.0,
        monthlyRowFee: Number.parseFloat(monthlyRowFee) || 0,
        status,
        address: address.trim() || undefined,
        lat: Number.parseFloat(lat) || projectCoords.lat,
        lng: Number.parseFloat(lng) || projectCoords.lng,
        notes: notes.trim() || undefined,
      },
      editingPole?.id
    );
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg border-border bg-card">
        <form onSubmit={handleSubmit} className="space-y-3.5">
          <DialogHeader>
            <DialogTitle className="text-sm font-semibold">
              {editingPole ? t("inventory.poles_edit_btn") : t("inventory.poles_add_btn")}
            </DialogTitle>
            <DialogDescription className="text-xs">{t("inventory.poles_subtitle")}</DialogDescription>
          </DialogHeader>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <Label className="text-xs">{t("inventory.asset_code")}</Label>
              <Input
                value={code}
                onChange={(e) => setCode(e.target.value)}
                placeholder="POLE-DGO-001"
                className="h-8 text-xs font-mono"
                required
              />
            </div>
            <div className="space-y-1">
              <Label className="text-xs">{t("inventory.asset_name")}</Label>
              <Input
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Tiang Dago Simpang"
                className="h-8 text-xs"
                required
              />
            </div>
          </div>

          <div className="grid grid-cols-3 gap-3">
            <div className="space-y-1">
              <Label className="text-xs">{t("inventory.poles_ownership")}</Label>
              <Select value={ownershipType} onValueChange={setOwnershipType}>
                <SelectTrigger className="h-8 text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="OWN" className="text-xs">OWN</SelectItem>
                  <SelectItem value="PLN_RENT" className="text-xs">PLN_RENT</SelectItem>
                  <SelectItem value="TELKOM_RENT" className="text-xs">TELKOM_RENT</SelectItem>
                  <SelectItem value="JOINT" className="text-xs">JOINT</SelectItem>
                  <SelectItem value="PEMDA_DUCT" className="text-xs">PEMDA_DUCT</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1">
              <Label className="text-xs">{t("inventory.poles_structure")}</Label>
              <Select value={structureType} onValueChange={setStructureType}>
                <SelectTrigger className="h-8 text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="STEEL_POLE" className="text-xs">STEEL_POLE</SelectItem>
                  <SelectItem value="CONCRETE_POLE" className="text-xs">CONCRETE_POLE</SelectItem>
                  <SelectItem value="MANHOLE" className="text-xs">MANHOLE</SelectItem>
                  <SelectItem value="HANDHOLE" className="text-xs">HANDHOLE</SelectItem>
                  <SelectItem value="DUCT" className="text-xs">DUCT</SelectItem>
                </SelectContent>
              </Select>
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
                  <SelectItem value="PLANNED" className="text-xs">PLANNED</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <Label className="text-xs">{t("inventory.poles_height")}</Label>
              <Input
                type="number"
                step="0.5"
                min="3"
                value={heightMeters}
                onChange={(e) => setHeightMeters(e.target.value)}
                className="h-8 text-xs font-mono"
              />
            </div>
            <div className="space-y-1">
              <Label className="text-xs">{t("inventory.poles_row_fee")}</Label>
              <Input
                type="number"
                min="0"
                value={monthlyRowFee}
                onChange={(e) => setMonthlyRowFee(e.target.value)}
                className="h-8 text-xs font-mono"
              />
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
            <Label className="text-xs">{t("inventory.address")}</Label>
            <Textarea
              rows={2}
              value={address}
              onChange={(e) => setAddress(e.target.value)}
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

export function PermitFormModal({
  open,
  onOpenChange,
  projectId,
  poles,
  editingPermit,
  isSubmitting,
  onSubmit,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  projectId: string;
  poles: NetworkPoleRecord[];
  editingPermit: UtilityPolePermitRecord | null;
  isSubmitting: boolean;
  onSubmit: (payload: Record<string, unknown>, editId?: string) => void;
}) {
  const { t } = useTranslation();
  const [permitNumber, setPermitNumber] = React.useState("");
  const [utilityProvider, setUtilityProvider] = React.useState("PLN");
  const [poleId, setPoleId] = React.useState("NONE");
  const [poleCount, setPoleCount] = React.useState("1");
  const [monthlyFee, setMonthlyFee] = React.useState("25000");
  const [issuedDate, setIssuedDate] = React.useState("");
  const [expiryDate, setExpiryDate] = React.useState("");
  const [documentUrl, setDocumentUrl] = React.useState("");

  React.useEffect(() => {
    if (!open) return;
    if (editingPermit) {
      setPermitNumber(editingPermit.permitNumber || "");
      setUtilityProvider(editingPermit.utilityProvider || "PLN");
      setPoleId(editingPermit.poleId || "NONE");
      setPoleCount(String(editingPermit.poleCount ?? 1));
      setMonthlyFee(String(editingPermit.monthlyFee ?? 0));
      setIssuedDate(editingPermit.issuedDate || "");
      setExpiryDate(editingPermit.expiryDate || "");
      setDocumentUrl(editingPermit.documentUrl || "");
      return;
    }
    const today = new Date().toISOString().slice(0, 10);
    const nextYear = new Date(Date.now() + 365 * 86400_000).toISOString().slice(0, 10);
    setPermitNumber("");
    setUtilityProvider("PLN");
    setPoleId("NONE");
    setPoleCount("1");
    setMonthlyFee("25000");
    setIssuedDate(today);
    setExpiryDate(nextYear);
    setDocumentUrl("");
  }, [open, editingPermit]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!permitNumber.trim() || !expiryDate) return;
    onSubmit(
      {
        projectId,
        poleId: poleId !== "NONE" ? poleId : null,
        permitNumber: permitNumber.trim().toUpperCase(),
        utilityProvider,
        poleCount: Number.parseInt(poleCount, 10) || 1,
        monthlyFee: Number.parseFloat(monthlyFee) || 0,
        issuedDate: issuedDate || undefined,
        expiryDate,
        documentUrl: documentUrl.trim() || undefined,
      },
      editingPermit?.id
    );
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md border-border bg-card">
        <form onSubmit={handleSubmit} className="space-y-3.5">
          <DialogHeader>
            <DialogTitle className="text-sm font-semibold">
              {editingPermit ? t("common.edit") : t("inventory.poles_add_permit_btn")}
            </DialogTitle>
            <DialogDescription className="text-xs">{t("inventory.poles_subtitle")}</DialogDescription>
          </DialogHeader>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <Label className="text-xs">{t("inventory.permits_number")}</Label>
              <Input
                value={permitNumber}
                onChange={(e) => setPermitNumber(e.target.value)}
                placeholder="PLN-ROW-2026-001"
                className="h-8 text-xs font-mono"
                required
              />
            </div>
            <div className="space-y-1">
              <Label className="text-xs">{t("inventory.permits_provider")}</Label>
              <Select value={utilityProvider} onValueChange={setUtilityProvider}>
                <SelectTrigger className="h-8 text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="PLN" className="text-xs">PLN</SelectItem>
                  <SelectItem value="TELKOM" className="text-xs">TELKOM</SelectItem>
                  <SelectItem value="PEMDA" className="text-xs">PEMDA</SelectItem>
                  <SelectItem value="JASA_MARGA" className="text-xs">JASA_MARGA</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>

          <div className="space-y-1">
            <Label className="text-xs">{t("inventory.poles_col_pole")}</Label>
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

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <Label className="text-xs">{t("inventory.permits_pole_count")}</Label>
              <Input
                type="number"
                min={1}
                value={poleCount}
                onChange={(e) => setPoleCount(e.target.value)}
                className="h-8 text-xs font-mono"
              />
            </div>
            <div className="space-y-1">
              <Label className="text-xs">{t("inventory.poles_row_fee")}</Label>
              <Input
                type="number"
                min={0}
                value={monthlyFee}
                onChange={(e) => setMonthlyFee(e.target.value)}
                className="h-8 text-xs font-mono"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <Label className="text-xs">{t("inventory.permits_issued")}</Label>
              <Input
                type="date"
                value={issuedDate}
                onChange={(e) => setIssuedDate(e.target.value)}
                className="h-8 text-xs font-mono"
              />
            </div>
            <div className="space-y-1">
              <Label className="text-xs">{t("inventory.permits_expiry")}</Label>
              <Input
                type="date"
                value={expiryDate}
                onChange={(e) => setExpiryDate(e.target.value)}
                className="h-8 text-xs font-mono"
                required
              />
            </div>
          </div>

          <div className="space-y-1">
            <Label className="text-xs">{t("inventory.permits_doc_url")}</Label>
            <Input
              value={documentUrl}
              onChange={(e) => setDocumentUrl(e.target.value)}
              placeholder="https://..."
              className="h-8 text-xs"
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

export function ConfirmDeleteOspDialog({
  open,
  title,
  description,
  isDeleting,
  onClose,
  onConfirm,
}: {
  open: boolean;
  title: string;
  description: string;
  isDeleting: boolean;
  onClose: () => void;
  onConfirm: () => void;
}) {
  const { t } = useTranslation();
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-md border-border bg-card">
        <DialogHeader>
          <div className="flex items-center gap-2.5">
            <div className="size-8 rounded-md bg-destructive/10 text-destructive flex items-center justify-center shrink-0">
              <AlertTriangle className="size-4" />
            </div>
            <DialogTitle className="text-sm font-semibold">{title}</DialogTitle>
          </div>
          <DialogDescription className="text-xs pt-1">{description}</DialogDescription>
        </DialogHeader>
        <DialogFooter className="gap-2 pt-2">
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={isDeleting}
            onClick={onClose}
            className="h-7 px-2.5 text-xs font-medium"
          >
            {t("common.cancel")}
          </Button>
          <Button
            type="button"
            size="sm"
            variant="destructive"
            disabled={isDeleting}
            onClick={onConfirm}
            className="h-7 px-2.5 text-xs font-medium gap-1.5"
          >
            {isDeleting && <Loader2 className="size-3.5 animate-spin" />}
            {t("common.delete")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
