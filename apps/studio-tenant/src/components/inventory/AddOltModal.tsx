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
} from "@k2net/ui";
import { useTranslation } from "@k2net/i18n";

export interface CreateOltPayload {
  projectId: string;
  code: string;
  name: string;
  ipAddress?: string;
  snmpCommunity?: string;
  address?: string;
  lat: number;
  lng: number;
  status: string;
}

interface AddOltModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  projectId: string;
  isSubmitting: boolean;
  onSubmit: (payload: CreateOltPayload) => void;
}

export function AddOltModal({
  open,
  onOpenChange,
  projectId,
  isSubmitting,
  onSubmit,
}: AddOltModalProps) {
  const { t } = useTranslation();
  const [code, setCode] = React.useState("");
  const [name, setName] = React.useState("");
  const [ipAddress, setIpAddress] = React.useState("");
  const [snmpCommunity, setSnmpCommunity] = React.useState("");
  const [address, setAddress] = React.useState("");
  const [lat, setLat] = React.useState("-6.9175");
  const [lng, setLng] = React.useState("107.6191");
  const [formError, setFormError] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (!open) {
      setCode("");
      setName("");
      setIpAddress("");
      setSnmpCommunity("");
      setAddress("");
      setFormError(null);
    }
  }, [open]);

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
    onSubmit({
      projectId,
      code: code.trim().toUpperCase(),
      name: name.trim(),
      ipAddress: ipAddress.trim() || undefined,
      snmpCommunity: snmpCommunity.trim() || undefined,
      address: address.trim() || undefined,
      lat: Number.isFinite(parsedLat) ? parsedLat : -6.9175,
      lng: Number.isFinite(parsedLng) ? parsedLng : 107.6191,
      status: "ACTIVE",
    });
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md border-border bg-card">
        <form onSubmit={handleSubmit} className="space-y-4">
          <DialogHeader>
            <DialogTitle>{t("inventory.core_add_olt_title")}</DialogTitle>
            <DialogDescription>{t("inventory.core_add_olt_desc")}</DialogDescription>
          </DialogHeader>

          {formError && (
            <p className="text-xs text-destructive font-medium">{formError}</p>
          )}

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
              className="h-7 px-2.5 text-xs cursor-pointer"
            >
              {t("common.cancel")}
            </Button>
            <Button
              type="submit"
              size="sm"
              disabled={isSubmitting}
              className="h-7 px-2.5 text-xs cursor-pointer"
            >
              {isSubmitting ? t("inventory.saving") : t("inventory.save_asset")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
