import * as React from "react";
import { useQuery } from "@tanstack/react-query";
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
  Checkbox,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@k2net/ui";
import { AlertTriangle, Copy, KeyRound, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { useTranslation } from "@k2net/i18n";
import { apiClient } from "../../../lib/api-client";

export interface IotDeviceRecord {
  id: string;
  projectId: string;
  assetType: string;
  assetId: string;
  assetCode: string;
  deviceCode: string;
  name: string;
  sensorKind: string;
  ingestTokenPrefix: string;
  oneTimeIngestToken?: string | null;
  snmpHost?: string | null;
  snmpPort: number;
  hasSnmpCommunity: boolean;
  status: string;
  acPowerPresent?: boolean | null;
  dcVoltageV?: number | null;
  batterySocPct?: number | null;
  gensetRunning?: boolean | null;
  temperatureC?: number | null;
  humidityPct?: number | null;
  doorOpen?: boolean | null;
  waterFloodDetected?: boolean | null;
  lastAlarmMessage?: string | null;
  lastSeenAt?: string | null;
  notes?: string | null;
}

export interface IotReadingRecord {
  id: string;
  deviceId: string;
  deviceCode: string;
  assetType: string;
  assetCode: string;
  source: string;
  severity: string;
  acPowerPresent?: boolean | null;
  dcVoltageV?: number | null;
  batterySocPct?: number | null;
  gensetRunning?: boolean | null;
  temperatureC?: number | null;
  doorOpen?: boolean | null;
  waterFloodDetected?: boolean | null;
  alertMessage?: string | null;
  recordedAt: string;
}

interface AssetOption {
  id: string;
  code: string;
  name?: string;
}

const SENSOR_KINDS = ["POP_POWER_RECTIFIER", "ODC_DOOR_FLOOD", "RACK_ENVIRONMENT"] as const;

export function IotDeviceFormModal({
  open,
  onOpenChange,
  projectId,
  editing,
  isSubmitting,
  onSubmit,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  projectId: string;
  editing: IotDeviceRecord | null;
  isSubmitting: boolean;
  onSubmit: (payload: Record<string, unknown>) => void;
}) {
  const { t } = useTranslation();
  const [assetType, setAssetType] = React.useState("POP");
  const [assetId, setAssetId] = React.useState("");
  const [deviceCode, setDeviceCode] = React.useState("");
  const [name, setName] = React.useState("");
  const [sensorKind, setSensorKind] = React.useState("POP_POWER_RECTIFIER");
  const [snmpHost, setSnmpHost] = React.useState("");
  const [snmpPort, setSnmpPort] = React.useState("161");
  const [snmpCommunity, setSnmpCommunity] = React.useState("");
  const [notes, setNotes] = React.useState("");

  const { data: candidates = [] } = useQuery<AssetOption[]>({
    queryKey: ["iot-asset-candidates", projectId, assetType],
    enabled: open && !editing && Boolean(projectId),
    queryFn: () =>
      apiClient<AssetOption[]>(
        `/api/v1/network/outages/assets?projectId=${encodeURIComponent(projectId)}&assetType=${encodeURIComponent(assetType)}`
      ),
    staleTime: 15 * 1000,
  });

  React.useEffect(() => {
    if (!open) return;
    if (editing) {
      setAssetType(editing.assetType);
      setAssetId(editing.assetId);
      setDeviceCode(editing.deviceCode);
      setName(editing.name);
      setSensorKind(editing.sensorKind);
      setSnmpHost(editing.snmpHost || "");
      setSnmpPort(String(editing.snmpPort || 161));
      setSnmpCommunity("");
      setNotes(editing.notes || "");
    } else {
      setAssetType("POP");
      setAssetId("");
      setDeviceCode("");
      setName("");
      setSensorKind("POP_POWER_RECTIFIER");
      setSnmpHost("");
      setSnmpPort("161");
      setSnmpCommunity("");
      setNotes("");
    }
  }, [open, editing]);

  React.useEffect(() => {
    if (!open || editing) return;
    if (candidates.length > 0 && !candidates.some((c) => c.id === assetId)) {
      setAssetId(candidates[0].id);
    }
  }, [open, editing, candidates, assetId]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!deviceCode.trim() || !name.trim() || (!editing && !assetId)) return;
    onSubmit({
      projectId,
      assetType,
      assetId,
      deviceCode: deviceCode.trim().toUpperCase(),
      name: name.trim(),
      sensorKind,
      snmpHost: snmpHost.trim() || null,
      snmpPort: Number.parseInt(snmpPort, 10) || 161,
      snmpCommunity: snmpCommunity.trim() || null,
      notes: notes.trim() || null,
    });
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg border-border bg-card max-h-[90vh] overflow-y-auto">
        <form onSubmit={handleSubmit} className="space-y-3.5">
          <DialogHeader>
            <DialogTitle className="text-sm font-semibold">{editing ? t("common.edit") : t("inventory.iot_btn_register")}</DialogTitle>
            <DialogDescription className="text-xs">{t("inventory.iot_subtitle")}</DialogDescription>
          </DialogHeader>
          {!editing && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1 min-w-0">
                <Label className="text-xs">{t("inventory.iot_field_asset_type")}</Label>
                <Select value={assetType} onValueChange={(v) => { setAssetType(v); setAssetId(""); setSensorKind(v === "ODC" ? "ODC_DOOR_FLOOD" : "POP_POWER_RECTIFIER"); }}>
                  <SelectTrigger className="w-full h-8 text-xs font-mono"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="POP" className="text-xs font-mono">POP</SelectItem>
                    <SelectItem value="ODC" className="text-xs font-mono">ODC</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1 min-w-0">
                <Label className="text-xs">{t("inventory.iot_field_asset")}</Label>
                <Select value={assetId} onValueChange={setAssetId}>
                  <SelectTrigger className="w-full h-8 text-xs font-mono"><SelectValue className="truncate" placeholder="—" /></SelectTrigger>
                  <SelectContent>
                    {candidates.map((c) => <SelectItem key={c.id} value={c.id} className="text-xs font-mono">{c.code}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
            </div>
          )}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1 min-w-0">
              <Label className="text-xs">{t("inventory.iot_field_code")}</Label>
              <Input value={deviceCode} onChange={(e) => setDeviceCode(e.target.value)} placeholder="IOT-POP-DGO-01" className="h-8 text-xs font-mono" required />
            </div>
            <div className="space-y-1 min-w-0">
              <Label className="text-xs">{t("inventory.iot_field_kind")}</Label>
              <Select value={sensorKind} onValueChange={setSensorKind}>
                <SelectTrigger className="w-full h-8 text-xs font-mono"><SelectValue className="truncate" /></SelectTrigger>
                <SelectContent>
                  {SENSOR_KINDS.map((k) => <SelectItem key={k} value={k} className="text-xs font-mono">{k}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
          </div>
          <div className="space-y-1">
            <Label className="text-xs">{t("inventory.iot_field_name")}</Label>
            <Input value={name} onChange={(e) => setName(e.target.value)} className="h-8 text-xs" required />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="sm:col-span-2 space-y-1 min-w-0">
              <Label className="text-xs">{t("inventory.iot_field_snmp_host")}</Label>
              <Input value={snmpHost} onChange={(e) => setSnmpHost(e.target.value)} placeholder="10.10.20.5" className="h-8 text-xs font-mono" />
            </div>
            <div className="space-y-1 min-w-0">
              <Label className="text-xs">{t("inventory.iot_field_snmp_port")}</Label>
              <Input type="number" value={snmpPort} onChange={(e) => setSnmpPort(e.target.value)} className="h-8 text-xs font-mono" />
            </div>
          </div>
          <div className="space-y-1">
            <Label className="text-xs">{t("inventory.iot_field_snmp_comm")}</Label>
            <Input type="password" value={snmpCommunity} onChange={(e) => setSnmpCommunity(e.target.value)} placeholder={editing?.hasSnmpCommunity ? "•••••••• (unchanged)" : "public"} className="h-8 text-xs font-mono" />
          </div>
          <div className="space-y-1">
            <Label className="text-xs">{t("common.notes")}</Label>
            <Textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={2} className="text-xs" />
          </div>
          <DialogFooter className="gap-2 pt-2">
            <Button type="button" size="sm" variant="outline" onClick={() => onOpenChange(false)} className="h-7 px-2.5 text-xs font-medium">{t("common.cancel")}</Button>
            <Button type="submit" size="sm" disabled={isSubmitting || !deviceCode.trim() || !name.trim() || (!editing && !assetId)} className="h-7 px-2.5 text-xs font-medium gap-1.5">
              {isSubmitting && <Loader2 className="size-3.5 animate-spin" />}
              {t("common.save")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function IotOneTimeTokenDialog({
  tokenInfo,
  onClose,
}: {
  tokenInfo: { deviceCode: string; token: string } | null;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const origin = typeof window !== "undefined" ? window.location.origin : "https://ops.kdua.net";
  const curlCmd = tokenInfo
    ? `curl -X POST ${origin}/api/v1/public/iot/ingest -H "Content-Type: application/json" -H "X-Device-Token: ${tokenInfo.token}" -d '{"acPowerPresent":true,"dcVoltageV":53.6,"batterySocPct":98,"temperatureC":28.5,"doorOpen":false,"waterFloodDetected":false}'`
    : "";

  return (
    <Dialog open={Boolean(tokenInfo)} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-lg border-border bg-card">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-sm font-semibold">
            <KeyRound className="size-4 text-muted-foreground" />
            {t("inventory.iot_token_title")} — {tokenInfo?.deviceCode}
          </DialogTitle>
          <DialogDescription className="text-xs">{t("inventory.iot_token_desc")}</DialogDescription>
        </DialogHeader>
        {tokenInfo && (
          <div className="space-y-3">
            <div className="flex items-center gap-2 rounded-md border border-border bg-muted/30 p-2.5">
              <code className="text-xs font-mono break-all flex-1 text-foreground">{tokenInfo.token}</code>
              <Button size="xs" variant="outline" onClick={() => { void navigator.clipboard.writeText(tokenInfo.token); toast.success(t("inventory.iot_token_copied")); }} className="h-6 px-2 shrink-0">
                <Copy className="size-3" />
              </Button>
            </div>
            <div className="rounded-md border border-border bg-muted/20 p-2.5 space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-mono text-muted-foreground">cURL Webhook Example</span>
                <Button size="xs" variant="ghost" onClick={() => { void navigator.clipboard.writeText(curlCmd); toast.success(t("inventory.iot_curl_copied")); }} className="h-6 px-2 text-[11px] gap-1">
                  <Copy className="size-3" /> Copy
                </Button>
              </div>
              <pre className="text-[10px] font-mono whitespace-pre-wrap break-all text-muted-foreground max-h-28 overflow-y-auto">{curlCmd}</pre>
            </div>
          </div>
        )}
        <DialogFooter className="pt-2">
          <Button size="sm" onClick={onClose} className="h-7 px-2.5 text-xs font-medium">{t("common.close")}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function IotRecordReadingModal({
  device,
  onClose,
  isSubmitting,
  onSubmit,
}: {
  device: IotDeviceRecord | null;
  onClose: () => void;
  isSubmitting: boolean;
  onSubmit: (deviceId: string, payload: Record<string, unknown>) => void;
}) {
  const { t } = useTranslation();
  const [acPower, setAcPower] = React.useState(true);
  const [dcV, setDcV] = React.useState("53.5");
  const [soc, setSoc] = React.useState("96");
  const [temp, setTemp] = React.useState("29.0");
  const [genset, setGenset] = React.useState(false);
  const [doorOpen, setDoorOpen] = React.useState(false);
  const [flood, setFlood] = React.useState(false);

  React.useEffect(() => {
    if (!device) return;
    setAcPower(device.acPowerPresent ?? true);
    setDcV(device.dcVoltageV != null ? String(device.dcVoltageV) : "53.5");
    setSoc(device.batterySocPct != null ? String(device.batterySocPct) : "96");
    setTemp(device.temperatureC != null ? String(device.temperatureC) : "29.0");
    setGenset(device.gensetRunning ?? false);
    setDoorOpen(device.doorOpen ?? false);
    setFlood(device.waterFloodDetected ?? false);
  }, [device]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!device) return;
    onSubmit(device.id, {
      acPowerPresent: acPower,
      dcVoltageV: Number.parseFloat(dcV) || null,
      batterySocPct: Number.parseFloat(soc) || null,
      temperatureC: Number.parseFloat(temp) || null,
      gensetRunning: genset,
      doorOpen,
      waterFloodDetected: flood,
    });
  };

  return (
    <Dialog open={Boolean(device)} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-md border-border bg-card">
        <form onSubmit={handleSubmit} className="space-y-3">
          <DialogHeader>
            <DialogTitle className="text-sm font-semibold">{t("inventory.iot_btn_push_reading")} — {device?.deviceCode}</DialogTitle>
            <DialogDescription className="text-xs">{device?.assetType} · {device?.assetCode}</DialogDescription>
          </DialogHeader>
          <div className="flex flex-wrap items-center gap-1.5">
            <Button
              type="button"
              size="xs"
              variant="outline"
              onClick={() => { setAcPower(true); setDcV("53.6"); setSoc("98"); setTemp("28.5"); setGenset(false); setDoorOpen(false); setFlood(false); }}
              className="h-6 px-2 text-[11px] font-medium"
            >
              {t("inventory.iot_preset_normal")}
            </Button>
            <Button
              type="button"
              size="xs"
              variant="outline"
              onClick={() => { setAcPower(false); setDcV("44.2"); setSoc("35"); setTemp("47.5"); setGenset(true); setDoorOpen(true); setFlood(false); }}
              className="h-6 px-2 text-[11px] font-medium text-destructive"
            >
              {t("inventory.iot_preset_alarm")}
            </Button>
          </div>
          <div className="grid grid-cols-3 gap-2.5">
            <div className="space-y-1">
              <Label className="text-xs">{t("inventory.iot_field_dc_v")}</Label>
              <Input type="number" step="0.1" value={dcV} onChange={(e) => setDcV(e.target.value)} className="h-8 text-xs font-mono" />
            </div>
            <div className="space-y-1">
              <Label className="text-xs">{t("inventory.iot_field_soc")}</Label>
              <Input type="number" step="0.1" value={soc} onChange={(e) => setSoc(e.target.value)} className="h-8 text-xs font-mono" />
            </div>
            <div className="space-y-1">
              <Label className="text-xs">{t("inventory.iot_field_temp")}</Label>
              <Input type="number" step="0.1" value={temp} onChange={(e) => setTemp(e.target.value)} className="h-8 text-xs font-mono" />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-2 pt-1">
            <label className="flex items-center gap-2 text-xs cursor-pointer"><Checkbox checked={acPower} onCheckedChange={(v) => setAcPower(Boolean(v))} /><span>{t("inventory.iot_field_ac_ok")}</span></label>
            <label className="flex items-center gap-2 text-xs cursor-pointer"><Checkbox checked={genset} onCheckedChange={(v) => setGenset(Boolean(v))} /><span>{t("inventory.iot_field_genset")}</span></label>
            <label className="flex items-center gap-2 text-xs cursor-pointer"><Checkbox checked={doorOpen} onCheckedChange={(v) => setDoorOpen(Boolean(v))} /><span>{t("inventory.iot_field_door")}</span></label>
            <label className="flex items-center gap-2 text-xs cursor-pointer"><Checkbox checked={flood} onCheckedChange={(v) => setFlood(Boolean(v))} /><span>{t("inventory.iot_field_flood")}</span></label>
          </div>
          <DialogFooter className="gap-2 pt-2">
            <Button type="button" size="sm" variant="outline" onClick={onClose} className="h-7 px-2.5 text-xs font-medium">{t("common.cancel")}</Button>
            <Button type="submit" size="sm" disabled={isSubmitting} className="h-7 px-2.5 text-xs font-medium gap-1.5">
              {isSubmitting && <Loader2 className="size-3.5 animate-spin" />}
              {t("common.save")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function IotConfirmDialog({
  open,
  title,
  description,
  destructive,
  confirmLabel,
  isSubmitting,
  onClose,
  onConfirm,
}: {
  open: boolean;
  title: string;
  description: string;
  destructive?: boolean;
  confirmLabel: string;
  isSubmitting: boolean;
  onClose: () => void;
  onConfirm: () => void;
}) {
  const { t } = useTranslation();
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-md border-border bg-card">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-sm font-semibold">
            {destructive && <AlertTriangle className="size-4 text-destructive" />}
            {title}
          </DialogTitle>
          <DialogDescription className="text-xs">{description}</DialogDescription>
        </DialogHeader>
        <DialogFooter className="gap-2 pt-2">
          <Button type="button" size="sm" variant="outline" onClick={onClose} className="h-7 px-2.5 text-xs font-medium">{t("common.cancel")}</Button>
          <Button type="button" size="sm" variant={destructive ? "destructive" : "default"} disabled={isSubmitting} onClick={onConfirm} className="h-7 px-2.5 text-xs font-medium gap-1.5">
            {isSubmitting && <Loader2 className="size-3.5 animate-spin" />}
            {confirmLabel}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
