import * as React from "react";
import { useQuery } from "@tanstack/react-query";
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
import { apiClient } from "../../lib/api-client";
import { useProjectDefaultCoords } from "../../hooks/useProjectDefaultCoords";
import type { OltItem } from "./OltCardsGrid";

export interface CreateOltPayload {
  projectId: string;
  code: string;
  name: string;
  vendor?: string;
  popId?: string | null;
  ipAddress?: string;
  snmpCommunity?: string;
  address?: string;
  lat: number;
  lng: number;
  status: string;
}

interface PopOption {
  id: string;
  code: string;
  name: string;
}

interface AddOltModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  projectId: string;
  editingOlt?: OltItem | null;
  isSubmitting: boolean;
  onSubmit: (payload: CreateOltPayload, editId?: string) => void;
}

export function AddOltModal({
  open,
  onOpenChange,
  projectId,
  editingOlt,
  isSubmitting,
  onSubmit,
}: AddOltModalProps) {
  const { t } = useTranslation();
  const projectCoords = useProjectDefaultCoords(projectId);
  const [code, setCode] = React.useState("");
  const [name, setName] = React.useState("");
  const [vendor, setVendor] = React.useState("HUAWEI");
  const [popId, setPopId] = React.useState<string>("NONE");
  const [status, setStatus] = React.useState("ACTIVE");
  const [ipAddress, setIpAddress] = React.useState("");
  const [snmpCommunity, setSnmpCommunity] = React.useState("");
  const [address, setAddress] = React.useState("");
  const [lat, setLat] = React.useState("");
  const [lng, setLng] = React.useState("");
  const [formError, setFormError] = React.useState<string | null>(null);

  const { data: popRaw } = useQuery<{ content: PopOption[] } | PopOption[]>({
    queryKey: ["project-pops-options", projectId],
    enabled: Boolean(open && projectId),
    queryFn: () =>
      apiClient<{ content: PopOption[] } | PopOption[]>(
        `/api/v1/network/pops?size=100&projectId=${encodeURIComponent(projectId)}`
      ),
    staleTime: 30 * 1000,
  });

  const popOptions = React.useMemo<PopOption[]>(() => {
    if (!popRaw) return [];
    if (Array.isArray(popRaw)) return popRaw;
    return Array.isArray(popRaw.content) ? popRaw.content : [];
  }, [popRaw]);

  React.useEffect(() => {
    if (!open) {
      setFormError(null);
      return;
    }
    if (editingOlt) {
      setCode(editingOlt.code || "");
      setName(editingOlt.name || "");
      setVendor((editingOlt.vendor || editingOlt.brand || "HUAWEI").toUpperCase());
      setPopId(editingOlt.popId || "NONE");
      setStatus((editingOlt.status || "ACTIVE").toUpperCase());
      setIpAddress(editingOlt.ipAddress || "");
      setSnmpCommunity(editingOlt.snmpCommunity || "");
      setAddress(editingOlt.address || "");
      setLat(String(editingOlt.lat ?? projectCoords.lat));
      setLng(String(editingOlt.lng ?? projectCoords.lng));
    } else {
      setCode("");
      setName("");
      setVendor("HUAWEI");
      setPopId("NONE");
      setStatus("ACTIVE");
      setIpAddress("");
      setSnmpCommunity("");
      setAddress("");
      setLat(String(projectCoords.lat));
      setLng(String(projectCoords.lng));
    }
  }, [open, editingOlt, projectCoords.lat, projectCoords.lng]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!code.trim()) {
      setFormError(t("inventory.asset_code_required"));
      return;
    }
    if (!name.trim()) {
      setFormError(t("inventory.core_name_required"));
      return;
    }
    const parsedLat = Number.parseFloat(lat);
    const parsedLng = Number.parseFloat(lng);
    setFormError(null);
    onSubmit(
      {
        projectId,
        code: code.trim().toUpperCase(),
        name: name.trim(),
        vendor,
        popId: popId !== "NONE" ? popId : null,
        ipAddress: ipAddress.trim() || undefined,
        snmpCommunity: snmpCommunity.trim() || undefined,
        address: address.trim() || undefined,
        lat: Number.isFinite(parsedLat) ? parsedLat : projectCoords.lat,
        lng: Number.isFinite(parsedLng) ? parsedLng : projectCoords.lng,
        status,
      },
      editingOlt?.id
    );
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg border-border bg-card">
        <form onSubmit={handleSubmit} className="space-y-4">
          <DialogHeader>
            <DialogTitle>
              {editingOlt ? t("inventory.core_edit_olt_title") : t("inventory.core_add_olt_title")}
            </DialogTitle>
            <DialogDescription>{t("inventory.core_add_olt_desc")}</DialogDescription>
          </DialogHeader>

          {formError && <p className="text-xs text-destructive font-medium">{formError}</p>}

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="olt-code" className="text-xs">
                {t("inventory.asset_code")}
              </Label>
              <Input
                id="olt-code"
                value={code}
                onChange={(e) => setCode(e.target.value)}
                placeholder={t("inventory.core_olt_code_placeholder")}
                className="h-8 text-xs font-mono"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="olt-ip" className="text-xs">
                {t("inventory.ip_address")}
              </Label>
              <Input
                id="olt-ip"
                value={ipAddress}
                onChange={(e) => setIpAddress(e.target.value)}
                placeholder={t("inventory.core_olt_ip_placeholder")}
                className="h-8 text-xs font-mono"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="olt-name" className="text-xs">
                {t("inventory.olt_name")}
              </Label>
              <Input
                id="olt-name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder={t("inventory.core_olt_name_placeholder")}
                className="h-8 text-xs"
              />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs">{t("inventory.core_olt_vendor")}</Label>
              <Select value={vendor} onValueChange={setVendor}>
                <SelectTrigger className="h-8 text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="HUAWEI" className="text-xs">HUAWEI</SelectItem>
                  <SelectItem value="ZTE" className="text-xs">ZTE</SelectItem>
                  <SelectItem value="FIBERHOME" className="text-xs">FIBERHOME</SelectItem>
                  <SelectItem value="VSOL" className="text-xs">VSOL</SelectItem>
                  <SelectItem value="NOKIA" className="text-xs">NOKIA</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label className="text-xs">{t("inventory.parent_pop")}</Label>
              <Select value={popId} onValueChange={setPopId}>
                <SelectTrigger className="h-8 text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="NONE" className="text-xs">
                    {t("inventory.none_unassigned")}
                  </SelectItem>
                  {popOptions.map((pop) => (
                    <SelectItem key={pop.id} value={pop.id} className="text-xs font-mono">
                      {pop.code} — {pop.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs">{t("common.status")}</Label>
              <Select value={status} onValueChange={setStatus}>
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
              <Label htmlFor="olt-lat" className="text-xs">
                {t("inventory.coordinates_lat")}
              </Label>
              <Input
                id="olt-lat"
                value={lat}
                onChange={(e) => setLat(e.target.value)}
                className="h-8 text-xs font-mono"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="olt-lng" className="text-xs">
                {t("inventory.coordinates_lng")}
              </Label>
              <Input
                id="olt-lng"
                value={lng}
                onChange={(e) => setLng(e.target.value)}
                className="h-8 text-xs font-mono"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="olt-snmp" className="text-xs">
                {t("inventory.core_olt_snmp_label")}
              </Label>
              <Input
                id="olt-snmp"
                value={snmpCommunity}
                onChange={(e) => setSnmpCommunity(e.target.value)}
                placeholder={t("inventory.core_olt_snmp_placeholder")}
                className="h-8 text-xs font-mono"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="olt-address" className="text-xs">
                {t("inventory.asset_notes_address")}
              </Label>
              <Input
                id="olt-address"
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                placeholder={t("inventory.asset_notes_placeholder")}
                className="h-8 text-xs"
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
