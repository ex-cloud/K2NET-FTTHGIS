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
import { toast } from "sonner";
import { useTranslation } from "@k2net/i18n";

function parseIdrDigits(raw: string): number {
  const digits = raw.replace(/[^\d]/g, "");
  return digits ? Number.parseInt(digits, 10) : 0;
}

export interface UpstreamBgpPeerRecord {
  id: string;
  popId?: string | null;
  popCode?: string | null;
  providerName: string;
  peerType: string;
  localAsn: number;
  remoteAsn: number;
  peerIp: string;
  routerIp?: string | null;
  snmpPort: number;
  hasSnmpCommunity: boolean;
  interfaceIndex?: number | null;
  committedCapacityMbps: number;
  burstCapacityMbps?: number | null;
  monthlyCostIdr: number;
  slaTargetPercent: number;
  bgpState: string;
  rxMbps: number;
  txMbps: number;
  utilizationPercent: number;
  latencyMs?: number | null;
  prefixesReceived?: number | null;
  lastErrorMessage?: string | null;
  lastPolledAt?: string | null;
  contractEndDate?: string | null;
  notes?: string | null;
}

const PEER_TYPES = ["IP_TRANSIT", "IX_PEERING", "PNI", "CDN_CACHE"] as const;

export function UpstreamBgpFormModal({
  open,
  onOpenChange,
  editing,
  isSubmitting,
  onSubmit,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  editing: UpstreamBgpPeerRecord | null;
  isSubmitting: boolean;
  onSubmit: (payload: Record<string, unknown>) => void;
}) {
  const { t } = useTranslation();
  const [providerName, setProviderName] = React.useState("");
  const [peerType, setPeerType] = React.useState("IP_TRANSIT");
  const [localAsn, setLocalAsn] = React.useState("135000");
  const [remoteAsn, setRemoteAsn] = React.useState("7713");
  const [peerIp, setPeerIp] = React.useState("");
  const [routerIp, setRouterIp] = React.useState("");
  const [snmpCommunity, setSnmpCommunity] = React.useState("");
  const [ifIndex, setIfIndex] = React.useState("");
  const [committed, setCommitted] = React.useState("1000");
  const [burst, setBurst] = React.useState("");
  const [monthlyCost, setMonthlyCost] = React.useState("0");
  const [slaTarget, setSlaTarget] = React.useState("99.90");
  const [contractEnd, setContractEnd] = React.useState("");
  const [notes, setNotes] = React.useState("");

  React.useEffect(() => {
    if (!open) return;
    if (editing) {
      setProviderName(editing.providerName);
      setPeerType(editing.peerType);
      setLocalAsn(String(editing.localAsn));
      setRemoteAsn(String(editing.remoteAsn));
      setPeerIp(editing.peerIp);
      setRouterIp(editing.routerIp || "");
      setSnmpCommunity("");
      setIfIndex(editing.interfaceIndex != null ? String(editing.interfaceIndex) : "");
      setCommitted(String(editing.committedCapacityMbps));
      setBurst(editing.burstCapacityMbps != null ? String(editing.burstCapacityMbps) : "");
      setMonthlyCost(String(editing.monthlyCostIdr));
      setSlaTarget(String(editing.slaTargetPercent));
      setContractEnd(editing.contractEndDate || "");
      setNotes(editing.notes || "");
    } else {
      setProviderName("");
      setPeerType("IP_TRANSIT");
      setLocalAsn("135000");
      setRemoteAsn("7713");
      setPeerIp("");
      setRouterIp("");
      setSnmpCommunity("");
      setIfIndex("");
      setCommitted("1000");
      setBurst("");
      setMonthlyCost("0");
      setSlaTarget("99.90");
      setContractEnd("");
      setNotes("");
    }
  }, [open, editing]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!providerName.trim() || !peerIp.trim()) {
      toast.error(t("inventory.bgp_err_required"));
      return;
    }
    onSubmit({
      providerName: providerName.trim(),
      peerType,
      localAsn: Number.parseInt(localAsn, 10) || 135000,
      remoteAsn: Number.parseInt(remoteAsn, 10) || 7713,
      peerIp: peerIp.trim(),
      routerIp: routerIp.trim() || null,
      snmpCommunity: snmpCommunity.trim() || null,
      interfaceIndex: ifIndex ? Number.parseInt(ifIndex, 10) : null,
      committedCapacityMbps: Number.parseInt(committed, 10) || 1000,
      burstCapacityMbps: burst ? Number.parseInt(burst, 10) : null,
      monthlyCostIdr: parseIdrDigits(monthlyCost),
      slaTargetPercent: Number.parseFloat(slaTarget) || 99.9,
      contractEndDate: contractEnd || null,
      notes: notes.trim() || null,
    });
  };

  const parsedCost = parseIdrDigits(monthlyCost);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg border-border bg-card max-h-[90vh] overflow-y-auto">
        <form onSubmit={handleSubmit} className="space-y-3">
          <DialogHeader>
            <DialogTitle className="text-sm font-semibold">{editing ? t("common.edit") : t("inventory.bgp_btn_add")}</DialogTitle>
            <DialogDescription className="text-xs">{t("inventory.bgp_subtitle")}</DialogDescription>
          </DialogHeader>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1 min-w-0">
              <Label className="text-xs">{t("inventory.bgp_field_provider")} <span className="text-destructive">*</span></Label>
              <Input value={providerName} onChange={(e) => setProviderName(e.target.value)} placeholder="e.g. Telkom Astinet / IIX" className="h-8 text-xs" required />
            </div>
            <div className="space-y-1 min-w-0">
              <Label className="text-xs">{t("inventory.bgp_field_type")}</Label>
              <Select value={peerType} onValueChange={setPeerType}>
                <SelectTrigger className="w-full h-8 text-xs font-mono"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {PEER_TYPES.map((tp) => <SelectItem key={tp} value={tp} className="text-xs font-mono">{tp}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
          </div>
          <div className="grid grid-cols-3 gap-2.5">
            <div className="space-y-1">
              <Label className="text-xs">{t("inventory.bgp_field_local_asn")} <span className="text-destructive">*</span></Label>
              <Input type="number" value={localAsn} onChange={(e) => setLocalAsn(e.target.value)} className="h-8 text-xs font-mono" required />
            </div>
            <div className="space-y-1">
              <Label className="text-xs">{t("inventory.bgp_field_remote_asn")} <span className="text-destructive">*</span></Label>
              <Input type="number" value={remoteAsn} onChange={(e) => setRemoteAsn(e.target.value)} className="h-8 text-xs font-mono" required />
            </div>
            <div className="space-y-1">
              <Label className="text-xs">{t("inventory.bgp_field_peer_ip")} <span className="text-destructive">*</span></Label>
              <Input value={peerIp} onChange={(e) => setPeerIp(e.target.value)} placeholder="e.g. 103.10.10.1" className="h-8 text-xs font-mono" required />
            </div>
          </div>
          <div className="grid grid-cols-3 gap-2.5">
            <div className="space-y-1">
              <Label className="text-xs">{t("inventory.bgp_field_router_ip")}</Label>
              <Input value={routerIp} onChange={(e) => setRouterIp(e.target.value)} placeholder="e.g. 10.10.1.1" className="h-8 text-xs font-mono" />
            </div>
            <div className="space-y-1">
              <Label className="text-xs">{t("inventory.iot_field_snmp_comm")}</Label>
              <Input type="password" value={snmpCommunity} onChange={(e) => setSnmpCommunity(e.target.value)} placeholder={editing?.hasSnmpCommunity ? "••••••" : "public"} className="h-8 text-xs font-mono" />
            </div>
            <div className="space-y-1">
              <Label className="text-xs">{t("inventory.bgp_field_if_index")}</Label>
              <Input type="number" value={ifIndex} onChange={(e) => setIfIndex(e.target.value)} placeholder="1" className="h-8 text-xs font-mono" />
            </div>
          </div>
          <div className="grid grid-cols-3 gap-2.5">
            <div className="space-y-1">
              <Label className="text-xs">{t("inventory.bgp_field_committed")} <span className="text-destructive">*</span></Label>
              <Input type="number" min={1} value={committed} onChange={(e) => setCommitted(e.target.value)} className="h-8 text-xs font-mono" required />
            </div>
            <div className="space-y-1">
              <Label className="text-xs">{t("inventory.bgp_field_burst")}</Label>
              <Input type="number" min={0} value={burst} onChange={(e) => setBurst(e.target.value)} className="h-8 text-xs font-mono" />
            </div>
            <div className="space-y-1">
              <Label className="text-xs">{t("inventory.bgp_field_sla")}</Label>
              <Input type="number" step="0.01" value={slaTarget} onChange={(e) => setSlaTarget(e.target.value)} className="h-8 text-xs font-mono" />
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1 min-w-0">
              <Label className="text-xs">{t("inventory.bgp_field_cost")}</Label>
              <Input type="text" inputMode="numeric" value={monthlyCost} onChange={(e) => setMonthlyCost(e.target.value)} placeholder="15000000" className="h-8 text-xs font-mono" />
              <div className="text-[11px] font-mono text-muted-foreground">
                {t("inventory.bgp_cost_preview", { amount: `IDR ${parsedCost.toLocaleString("en-US")}` })}
              </div>
            </div>
            <div className="space-y-1 min-w-0">
              <Label className="text-xs">{t("inventory.bgp_field_contract_end")}</Label>
              <DatePicker value={contractEnd} onChange={setContractEnd} />
            </div>
          </div>
          <div className="space-y-1">
            <Label className="text-xs">{t("common.notes")}</Label>
            <Textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={2} className="text-xs" />
          </div>
          <DialogFooter className="gap-2 pt-2">
            <Button type="button" size="sm" variant="outline" onClick={() => onOpenChange(false)} className="h-7 px-2.5 text-xs font-medium">{t("common.cancel")}</Button>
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

export function DeleteBgpPeerDialog({
  peer,
  onClose,
  isSubmitting,
  onConfirm,
}: {
  peer: UpstreamBgpPeerRecord | null;
  onClose: () => void;
  isSubmitting: boolean;
  onConfirm: (id: string) => void;
}) {
  const { t } = useTranslation();
  return (
    <Dialog open={Boolean(peer)} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-md border-border bg-card">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-sm font-semibold">
            <AlertTriangle className="size-4 text-destructive" />
            {t("inventory.bgp_delete_title")}
          </DialogTitle>
          <DialogDescription className="text-xs">
            {t("inventory.bgp_delete_desc", { name: peer?.providerName || "", asn: peer?.remoteAsn ?? 0 })}
          </DialogDescription>
        </DialogHeader>
        <DialogFooter className="gap-2 pt-2">
          <Button type="button" size="sm" variant="outline" onClick={onClose} className="h-7 px-2.5 text-xs font-medium">{t("common.cancel")}</Button>
          <Button type="button" size="sm" variant="destructive" disabled={isSubmitting} onClick={() => peer && onConfirm(peer.id)} className="h-7 px-2.5 text-xs font-medium gap-1.5">
            {isSubmitting && <Loader2 className="size-3.5 animate-spin" />}
            {t("common.delete")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
