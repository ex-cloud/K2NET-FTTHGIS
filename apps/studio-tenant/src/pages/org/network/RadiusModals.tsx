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
import { AlertTriangle, Copy, Loader2, Terminal } from "lucide-react";
import { toast } from "sonner";

export interface RadiusNasRecord {
  id: string;
  projectId: string;
  projectName?: string;
  popId?: string | null;
  popName?: string | null;
  name: string;
  nasIdentifier?: string;
  vendor: string;
  nasIp?: string | null;
  wireguardIp: string;
  wireguardPublicKey?: string | null;
  wireguardServerPubkey?: string | null;
  wireguardEndpoint?: string | null;
  hasSharedSecret: boolean;
  hasWireguardKey: boolean;
  coaPort: number;
  authPort: number;
  acctPort: number;
  isActive: boolean;
  lastSeenAt?: string | null;
  description?: string | null;
}

export interface ProjectOption {
  id: string;
  name: string;
}

export function NasFormModal({
  open,
  onOpenChange,
  editing,
  projects,
  isSubmitting,
  onSubmit,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  editing: RadiusNasRecord | null;
  projects: ProjectOption[];
  isSubmitting: boolean;
  onSubmit: (payload: Record<string, unknown>, editId?: string) => void;
}) {
  const { t } = useTranslation();
  const [name, setName] = React.useState("");
  const [projectId, setProjectId] = React.useState("");
  const [vendor, setVendor] = React.useState("MIKROTIK");
  const [nasIp, setNasIp] = React.useState("");
  const [wireguardIp, setWireguardIp] = React.useState("");
  const [sharedSecret, setSharedSecret] = React.useState("");
  const [coaPort, setCoaPort] = React.useState("3799");
  const [description, setDescription] = React.useState("");

  React.useEffect(() => {
    if (!open) return;
    if (editing) {
      setName(editing.name || "");
      setProjectId(editing.projectId || projects[0]?.id || "");
      setVendor(editing.vendor || "MIKROTIK");
      setNasIp(editing.nasIp || "");
      setWireguardIp(editing.wireguardIp || "");
      setSharedSecret("");
      setCoaPort(String(editing.coaPort ?? 3799));
      setDescription(editing.description || "");
      return;
    }
    setName("");
    setProjectId(projects[0]?.id || "");
    setVendor("MIKROTIK");
    setNasIp("");
    setWireguardIp("");
    setSharedSecret("");
    setCoaPort("3799");
    setDescription("");
  }, [open, editing, projects]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !projectId) return;
    onSubmit(
      {
        name: name.trim(),
        projectId,
        vendor,
        nasIp: nasIp.trim() || null,
        wireguardIp: wireguardIp.trim() || undefined,
        sharedSecret: sharedSecret.trim() || undefined,
        coaPort: Number.parseInt(coaPort, 10) || 3799,
        description: description.trim() || null,
      },
      editing?.id
    );
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg border-border bg-card max-h-[90vh] overflow-y-auto">
        <form onSubmit={handleSubmit} className="space-y-3.5">
          <DialogHeader>
            <DialogTitle className="text-sm font-semibold">
              {editing ? t("inventory.radius_nas_edit_btn") : t("inventory.radius_nas_add_btn")}
            </DialogTitle>
            <DialogDescription className="text-xs">{t("inventory.radius_nas_subtitle")}</DialogDescription>
          </DialogHeader>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <Label className="text-xs">{t("inventory.radius_nas_field_name")}</Label>
              <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="CCR2116-POP-DAGO" className="h-8 text-xs font-mono" required />
            </div>
            <div className="space-y-1">
              <Label className="text-xs">{t("inventory.radius_nas_field_vendor")}</Label>
              <Select value={vendor} onValueChange={setVendor}>
                <SelectTrigger className="h-8 text-xs font-mono">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="MIKROTIK" className="text-xs font-mono">MIKROTIK</SelectItem>
                  <SelectItem value="HUAWEI" className="text-xs font-mono">HUAWEI</SelectItem>
                  <SelectItem value="CISCO" className="text-xs font-mono">CISCO</SelectItem>
                  <SelectItem value="JUNIPER" className="text-xs font-mono">JUNIPER</SelectItem>
                  <SelectItem value="OTHER" className="text-xs font-mono">OTHER</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
          {!editing && (
            <div className="space-y-1">
              <Label className="text-xs">{t("inventory.radius_nas_field_project")}</Label>
              <Select value={projectId} onValueChange={setProjectId}>
                <SelectTrigger className="h-8 text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {projects.map((p) => (
                    <SelectItem key={p.id} value={p.id} className="text-xs">{p.name}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <Label className="text-xs">{t("inventory.radius_nas_field_nas_ip")}</Label>
              <Input value={nasIp} onChange={(e) => setNasIp(e.target.value)} placeholder="203.0.113.10" className="h-8 text-xs font-mono" />
            </div>
            <div className="space-y-1">
              <Label className="text-xs">{t("inventory.radius_nas_field_coa_port")}</Label>
              <Input type="number" min={1} max={65535} value={coaPort} onChange={(e) => setCoaPort(e.target.value)} className="h-8 text-xs font-mono" />
            </div>
          </div>
          {!editing && (
            <div className="space-y-1">
              <Label className="text-xs">{t("inventory.radius_nas_field_wg_ip")}</Label>
              <Input value={wireguardIp} onChange={(e) => setWireguardIp(e.target.value)} placeholder="10.200.x.y" className="h-8 text-xs font-mono" />
            </div>
          )}
          <div className="space-y-1">
            <Label className="text-xs">{t("inventory.radius_nas_field_secret")}</Label>
            <Input
              type="password"
              value={sharedSecret}
              onChange={(e) => setSharedSecret(e.target.value)}
              placeholder={t("inventory.radius_nas_field_secret_hint")}
              className="h-8 text-xs font-mono"
            />
          </div>
          <div className="space-y-1">
            <Label className="text-xs">{t("common.notes")}</Label>
            <Textarea rows={2} value={description} onChange={(e) => setDescription(e.target.value)} className="text-xs" />
          </div>
          <DialogFooter className="gap-2 pt-2">
            <Button type="button" size="sm" variant="outline" onClick={() => onOpenChange(false)} className="h-7 px-2.5 text-xs font-medium">
              {t("common.cancel")}
            </Button>
            <Button type="submit" size="sm" disabled={isSubmitting || !name.trim() || !projectId} className="h-7 px-2.5 text-xs font-medium gap-1.5">
              {isSubmitting && <Loader2 className="size-3.5 animate-spin" />}
              {t("common.save")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function MikrotikScriptModal({
  scriptData,
  onClose,
}: {
  scriptData: { nasName: string; wireguardIp: string; wireguardPublicKey?: string; routerOsV7Script: string } | null;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const handleCopy = () => {
    if (!scriptData?.routerOsV7Script) return;
    void navigator.clipboard.writeText(scriptData.routerOsV7Script);
    toast.success(t("inventory.radius_nas_script_copied"));
  };

  return (
    <Dialog open={Boolean(scriptData)} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-2xl border-border bg-card flex flex-col max-h-[85vh] overflow-hidden">
        <DialogHeader className="shrink-0">
          <DialogTitle className="flex items-center gap-2 text-sm font-semibold pr-6">
            <Terminal className="size-4 text-muted-foreground shrink-0" />
            <span className="truncate">{t("inventory.radius_nas_script_title")} — {scriptData?.nasName}</span>
          </DialogTitle>
          <DialogDescription className="text-xs">{t("inventory.radius_nas_script_desc")}</DialogDescription>
        </DialogHeader>
        <div className="space-y-2 min-w-0 flex-1 overflow-y-auto pr-0.5">
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono text-muted-foreground rounded-md border border-border/60 bg-muted/30 px-3 py-1.5 min-w-0">
            <span className="shrink-0">{t("inventory.radius_nas_wg_label")}: {scriptData?.wireguardIp}</span>
            <span className="truncate min-w-0">{t("inventory.radius_nas_pubkey_label")}: {scriptData?.wireguardPublicKey || "—"}</span>
          </div>
          <pre className="w-full max-w-full rounded-md border border-border bg-muted/40 p-3 text-[11px] font-mono leading-relaxed overflow-x-auto whitespace-pre text-foreground">
            {scriptData?.routerOsV7Script || ""}
          </pre>
        </div>
        <DialogFooter className="gap-2 pt-2 shrink-0 border-t border-border/60">
          <Button type="button" size="sm" variant="outline" onClick={onClose} className="h-7 px-2.5 text-xs font-medium">
            {t("common.close")}
          </Button>
          <Button type="button" size="sm" onClick={handleCopy} className="h-7 px-2.5 text-xs font-medium gap-1.5">
            <Copy className="size-3.5" />
            {t("common.copy")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function DeleteNasDialog({
  nas,
  onClose,
  isSubmitting,
  onConfirm,
}: {
  nas: RadiusNasRecord | null;
  onClose: () => void;
  isSubmitting: boolean;
  onConfirm: (id: string) => void;
}) {
  const { t } = useTranslation();
  return (
    <Dialog open={Boolean(nas)} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-md border-border bg-card">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-sm font-semibold">
            <AlertTriangle className="size-4 text-destructive" />
            {t("inventory.radius_nas_delete_title")}
          </DialogTitle>
          <DialogDescription className="text-xs">
            {t("inventory.radius_nas_delete_desc", { name: nas?.name || "" })}
          </DialogDescription>
        </DialogHeader>
        <DialogFooter className="gap-2 pt-2">
          <Button type="button" size="sm" variant="outline" onClick={onClose} disabled={isSubmitting} className="h-7 px-2.5 text-xs font-medium">
            {t("common.cancel")}
          </Button>
          <Button type="button" size="sm" variant="destructive" disabled={isSubmitting} onClick={() => nas && onConfirm(nas.id)} className="h-7 px-2.5 text-xs font-medium gap-1.5">
            {isSubmitting && <Loader2 className="size-3.5 animate-spin" />}
            {t("common.delete")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function ManualCoaModal({
  open,
  onOpenChange,
  nasList,
  initialUsername,
  initialNasId,
  initialSessionId,
  initialFramedIp,
  isSubmitting,
  onConfirm,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  nasList: RadiusNasRecord[];
  initialUsername?: string;
  initialNasId?: string;
  initialSessionId?: string;
  initialFramedIp?: string;
  isSubmitting: boolean;
  onConfirm: (payload: { nasId: string; username: string; acctSessionId?: string; framedIp?: string; actionType: string }) => void;
}) {
  const { t } = useTranslation();
  const [nasId, setNasId] = React.useState("");
  const [username, setUsername] = React.useState("");
  const [sessionId, setSessionId] = React.useState("");
  const [framedIp, setFramedIp] = React.useState("");

  React.useEffect(() => {
    if (!open) return;
    setNasId(initialNasId || nasList[0]?.id || "");
    setUsername(initialUsername || "");
    setSessionId(initialSessionId || "");
    setFramedIp(initialFramedIp || "");
  }, [open, initialNasId, initialUsername, initialSessionId, initialFramedIp, nasList]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!nasId || !username.trim()) return;
    onConfirm({
      nasId,
      username: username.trim(),
      acctSessionId: sessionId.trim() || undefined,
      framedIp: framedIp.trim() || undefined,
      actionType: "DISCONNECT",
    });
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md border-border bg-card">
        <form onSubmit={handleSubmit} className="space-y-3.5">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-sm font-semibold">
              <AlertTriangle className="size-4 text-destructive" />
              {t("inventory.radius_sess_coa_confirm_title")}
            </DialogTitle>
            <DialogDescription className="text-xs">
              {t("inventory.radius_sess_coa_confirm_desc", { username: username || "—" })}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-1">
            <Label className="text-xs">{t("inventory.radius_nas_col_router")}</Label>
            <Select value={nasId} onValueChange={setNasId}>
              <SelectTrigger className="h-8 text-xs font-mono">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {nasList.map((n) => (
                  <SelectItem key={n.id} value={n.id} className="text-xs font-mono">
                    {n.name} ({n.nasIp || n.wireguardIp})
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1">
            <Label className="text-xs">{t("billing.bss_sub_pppoe_user")}</Label>
            <Input value={username} onChange={(e) => setUsername(e.target.value)} placeholder="cust001@isp.net" className="h-8 text-xs font-mono" required />
          </div>
          <DialogFooter className="gap-2 pt-2">
            <Button type="button" size="sm" variant="outline" onClick={() => onOpenChange(false)} className="h-7 px-2.5 text-xs font-medium">
              {t("common.cancel")}
            </Button>
            <Button type="submit" size="sm" variant="destructive" disabled={isSubmitting || !nasId || !username.trim()} className="h-7 px-2.5 text-xs font-medium gap-1.5">
              {isSubmitting && <Loader2 className="size-3.5 animate-spin" />}
              {t("inventory.radius_sess_coa_btn")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
