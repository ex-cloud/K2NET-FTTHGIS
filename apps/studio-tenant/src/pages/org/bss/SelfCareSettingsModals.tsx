import * as React from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "@k2net/i18n";
import {
  Button,
  Checkbox,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Input,
  Label,
  Textarea,
} from "@k2net/ui";
import { AlertTriangle, Bot, Copy, Loader2, SlidersHorizontal } from "lucide-react";
import { toast } from "sonner";
import { apiClient } from "../../../lib/api-client";
import type { PortalSessionItem, SelfCareConfigItem, WaBotLogItem } from "./self-care-types";

export function SelfCareSettingsModal({
  open,
  onOpenChange,
  config,
  canManage,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  config: SelfCareConfigItem | undefined;
  canManage: boolean;
}) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();

  const [portalEnabled, setPortalEnabled] = React.useState(true);
  const [waBotEnabled, setWaBotEnabled] = React.useState(true);
  const [allowSelfTicket, setAllowSelfTicket] = React.useState(true);
  const [allowOutageRadar, setAllowOutageRadar] = React.useState(true);
  const [allowOnlinePayment, setAllowOnlinePayment] = React.useState(true);
  const [maxTickets, setMaxTickets] = React.useState("3");
  const [sessionTtl, setSessionTtl] = React.useState("24");
  const [magicTtl, setMagicTtl] = React.useState("168");
  const [hotline, setHotline] = React.useState("");
  const [banner, setBanner] = React.useState("");
  const [welcome, setWelcome] = React.useState("");
  const [suppressOutage, setSuppressOutage] = React.useState(true);
  const [sessionRetDays, setSessionRetDays] = React.useState("30");
  const [botLogRetDays, setBotLogRetDays] = React.useState("30");
  const [ticketArchiveDays, setTicketArchiveDays] = React.useState("90");
  const [autoArchiveTickets, setAutoArchiveTickets] = React.useState(false);

  React.useEffect(() => {
    if (open && config) {
      setPortalEnabled(config.portalEnabled);
      setWaBotEnabled(config.waBotEnabled);
      setAllowSelfTicket(config.allowSelfTicket);
      setAllowOutageRadar(config.allowOutageRadar);
      setAllowOnlinePayment(config.allowOnlinePayment);
      setMaxTickets(String(config.maxOpenTicketsPerCustomer));
      setSessionTtl(String(config.sessionTtlHours));
      setMagicTtl(String(config.magicLinkTtlHours));
      setHotline(config.supportHotline || "");
      setBanner(config.customPortalBanner || "");
      setWelcome(config.welcomeMessage || "");
      setSuppressOutage(config.suppressTicketsDuringActiveOutage ?? true);
      setSessionRetDays(String(config.sessionRetentionDays ?? 30));
      setBotLogRetDays(String(config.botLogRetentionDays ?? 30));
      setTicketArchiveDays(String(config.resolvedTicketArchiveDays ?? 90));
      setAutoArchiveTickets(Boolean(config.autoArchiveResolvedTickets));
    }
  }, [open, config]);

  const saveMutation = useMutation({
    mutationFn: async () =>
      apiClient<SelfCareConfigItem>("/api/v1/bss/self-care/config", {
        method: "PUT",
        body: JSON.stringify({
          portalEnabled,
          waBotEnabled,
          allowSelfTicket,
          allowOutageRadar,
          allowOnlinePayment,
          maxOpenTicketsPerCustomer: Number(maxTickets) || 3,
          sessionTtlHours: Number(sessionTtl) || 24,
          magicLinkTtlHours: Number(magicTtl) || 168,
          supportHotline: hotline,
          customPortalBanner: banner,
          welcomeMessage: welcome,
          suppressTicketsDuringActiveOutage: suppressOutage,
          sessionRetentionDays: Number(sessionRetDays) || 30,
          botLogRetentionDays: Number(botLogRetDays) || 30,
          resolvedTicketArchiveDays: Number(ticketArchiveDays) || 90,
          autoArchiveResolvedTickets: autoArchiveTickets,
        }),
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["self-care-config"] });
      void queryClient.invalidateQueries({ queryKey: ["self-care-summary"] });
      toast.success(t("billing.sc_cfg_saved_toast"));
      onOpenChange(false);
    },
    onError: (err: unknown) => {
      toast.error((err as Error)?.message || t("common.error_occurred"));
    },
  });

  const copyText = (val: string) => {
    void navigator.clipboard.writeText(val);
    toast.success(t("billing.sc_copied_toast"));
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-2xl bg-card border-border max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-sm font-semibold">
            <SlidersHorizontal className="size-4 text-muted-foreground" />
            {t("billing.sc_cfg_modal_title")}
          </DialogTitle>
          <DialogDescription className="text-xs">
            {t("billing.sc_cfg_modal_desc")}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          {config && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 rounded-md border border-border/70 bg-muted/20 p-3">
              <div className="space-y-1">
                <span className="text-[10px] uppercase tracking-wider text-muted-foreground">
                  {t("billing.sc_cfg_portal_url")}
                </span>
                <div className="flex items-center gap-1.5">
                  <code className="text-[11px] font-mono truncate flex-1">{config.portalBaseUrl}</code>
                  <Button size="icon-xs" variant="outline" onClick={() => copyText(config.portalBaseUrl)}>
                    <Copy className="size-3" />
                  </Button>
                </div>
              </div>
              <div className="space-y-1">
                <span className="text-[10px] uppercase tracking-wider text-muted-foreground">
                  {t("billing.sc_cfg_webhook_url")}
                </span>
                <div className="flex items-center gap-1.5">
                  <code className="text-[11px] font-mono truncate flex-1">{config.waWebhookUrl}</code>
                  <Button size="icon-xs" variant="outline" onClick={() => copyText(config.waWebhookUrl)}>
                    <Copy className="size-3" />
                  </Button>
                </div>
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
            <label className="flex items-center gap-2 cursor-pointer">
              <Checkbox checked={portalEnabled} disabled={!canManage} onCheckedChange={(v) => setPortalEnabled(Boolean(v))} />
              <span>{t("billing.sc_cfg_portal_enabled")}</span>
            </label>
            <label className="flex items-center gap-2 cursor-pointer">
              <Checkbox checked={waBotEnabled} disabled={!canManage} onCheckedChange={(v) => setWaBotEnabled(Boolean(v))} />
              <span>{t("billing.sc_cfg_wabot_enabled")}</span>
            </label>
            <label className="flex items-center gap-2 cursor-pointer">
              <Checkbox checked={allowOutageRadar} disabled={!canManage} onCheckedChange={(v) => setAllowOutageRadar(Boolean(v))} />
              <span>{t("billing.sc_cfg_allow_outage")}</span>
            </label>
            <label className="flex items-center gap-2 cursor-pointer">
              <Checkbox checked={allowSelfTicket} disabled={!canManage} onCheckedChange={(v) => setAllowSelfTicket(Boolean(v))} />
              <span>{t("billing.sc_cfg_allow_ticket")}</span>
            </label>
            <label className="flex items-center gap-2 cursor-pointer">
              <Checkbox checked={allowOnlinePayment} disabled={!canManage} onCheckedChange={(v) => setAllowOnlinePayment(Boolean(v))} />
              <span>{t("billing.sc_cfg_allow_online_pay")}</span>
            </label>
            <label className="flex items-center gap-2 cursor-pointer">
              <Checkbox checked={suppressOutage} disabled={!canManage} onCheckedChange={(v) => setSuppressOutage(Boolean(v))} />
              <span>{t("billing.sc_cfg_suppress_outage")}</span>
            </label>
          </div>

          <div className="rounded-md border border-border/70 bg-muted/20 p-3 space-y-2.5">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
              {t("billing.sc_cfg_retention_title")}
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="space-y-1">
                <Label className="text-xs">{t("billing.sc_cfg_session_retention")}</Label>
                <Input type="number" min={7} max={90} disabled={!canManage} value={sessionRetDays} onChange={(e) => setSessionRetDays(e.target.value)} className="h-8 text-xs font-mono" />
              </div>
              <div className="space-y-1">
                <Label className="text-xs">{t("billing.sc_cfg_log_retention")}</Label>
                <Input type="number" min={14} max={180} disabled={!canManage} value={botLogRetDays} onChange={(e) => setBotLogRetDays(e.target.value)} className="h-8 text-xs font-mono" />
              </div>
              <div className="space-y-1">
                <Label className="text-xs">{t("billing.sc_cfg_ticket_archive_days")}</Label>
                <Input type="number" min={30} max={365} disabled={!canManage} value={ticketArchiveDays} onChange={(e) => setTicketArchiveDays(e.target.value)} className="h-8 text-xs font-mono" />
              </div>
            </div>
            <label className="flex items-center gap-2 cursor-pointer text-xs pt-1">
              <Checkbox checked={autoArchiveTickets} disabled={!canManage} onCheckedChange={(v) => setAutoArchiveTickets(Boolean(v))} />
              <span>{t("billing.sc_cfg_auto_archive_tickets")}</span>
            </label>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="space-y-1">
              <Label className="text-xs">{t("billing.sc_cfg_max_tickets")}</Label>
              <Input type="number" min={1} max={20} disabled={!canManage} value={maxTickets} onChange={(e) => setMaxTickets(e.target.value)} className="h-8 text-xs font-mono" />
            </div>
            <div className="space-y-1">
              <Label className="text-xs">{t("billing.sc_cfg_session_ttl")}</Label>
              <Input type="number" min={1} max={168} disabled={!canManage} value={sessionTtl} onChange={(e) => setSessionTtl(e.target.value)} className="h-8 text-xs font-mono" />
            </div>
            <div className="space-y-1">
              <Label className="text-xs">{t("billing.sc_cfg_magic_ttl")}</Label>
              <Input type="number" min={1} max={720} disabled={!canManage} value={magicTtl} onChange={(e) => setMagicTtl(e.target.value)} className="h-8 text-xs font-mono" />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1">
              <Label className="text-xs">{t("billing.sc_cfg_hotline")}</Label>
              <Input disabled={!canManage} value={hotline} onChange={(e) => setHotline(e.target.value)} placeholder="+62 811-2233-4455" className="h-8 text-xs font-mono" />
            </div>
            <div className="space-y-1">
              <Label className="text-xs">{t("billing.sc_cfg_banner")}</Label>
              <Input disabled={!canManage} value={banner} onChange={(e) => setBanner(e.target.value)} placeholder={t("billing.sc_cfg_banner_ph")} className="h-8 text-xs" />
            </div>
          </div>

          <div className="space-y-1">
            <Label className="text-xs">{t("billing.sc_cfg_welcome")}</Label>
            <Textarea disabled={!canManage} value={welcome} onChange={(e) => setWelcome(e.target.value)} rows={3} placeholder={t("billing.sc_cfg_welcome_ph")} className="text-xs" />
          </div>
        </div>

        <DialogFooter>
          <Button size="sm" variant="outline" onClick={() => onOpenChange(false)}>
            {t("common.cancel")}
          </Button>
          {canManage && (
            <Button size="sm" disabled={saveMutation.isPending} onClick={() => saveMutation.mutate()} className="gap-1.5">
              {saveMutation.isPending && <Loader2 className="size-3.5 animate-spin" />}
              {t("common.save")}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function RevokeSessionConfirmModal({
  session,
  onClose,
  onConfirm,
  busy,
}: {
  session: PortalSessionItem | null;
  onClose: () => void;
  onConfirm: () => void;
  busy: boolean;
}) {
  const { t } = useTranslation();
  return (
    <Dialog open={Boolean(session)} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-md bg-card border-border">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-sm font-semibold text-destructive">
            <AlertTriangle className="size-4" />
            {t("billing.sc_revoke_confirm_title")}
          </DialogTitle>
          <DialogDescription className="text-xs">
            {t("billing.sc_revoke_confirm_desc", {
              name: session?.customerName || "",
              code: session?.customerCode || "",
            })}
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button size="sm" variant="outline" onClick={onClose}>
            {t("common.cancel")}
          </Button>
          <Button size="sm" variant="destructive" disabled={busy} onClick={onConfirm} className="gap-1.5">
            {busy && <Loader2 className="size-3.5 animate-spin" />}
            {t("billing.sc_revoke_btn")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function BotLogDetailModal({
  logItem,
  onClose,
}: {
  logItem: WaBotLogItem | null;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  return (
    <Dialog open={Boolean(logItem)} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-2xl bg-card border-border">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-sm font-semibold">
            <Bot className="size-4 text-muted-foreground" />
            {t("billing.sc_log_detail_title")} · {logItem?.commandKey}
          </DialogTitle>
          <DialogDescription className="text-xs font-mono">
            {logItem?.senderPhoneMasked} · {logItem?.channel} · {logItem?.processingMs}ms
          </DialogDescription>
        </DialogHeader>
        {logItem && (
          <div className="space-y-3 text-xs">
            <div className="space-y-1">
              <div className="text-[11px] font-medium text-muted-foreground">{t("billing.sc_log_col_inbound")}</div>
              <div className="rounded border border-border bg-muted/20 p-2.5 font-mono">
                {logItem.inboundPreview || "-"}
              </div>
            </div>
            <div className="space-y-1">
              <div className="text-[11px] font-medium text-muted-foreground">{t("billing.sc_log_col_reply")}</div>
              <pre className="whitespace-pre-wrap rounded border border-border bg-background p-3 text-xs font-sans max-h-72 overflow-y-auto">
                {logItem.replyPreview || "-"}
              </pre>
            </div>
          </div>
        )}
        <DialogFooter>
          <Button size="sm" variant="outline" onClick={onClose}>
            {t("common.close")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function PurgeInactiveSessionsModal({
  open,
  onOpenChange,
  busy,
  onConfirm,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  busy: boolean;
  onConfirm: () => void;
}) {
  const { t } = useTranslation();
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md bg-card border-border">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-sm font-semibold">
            <AlertTriangle className="size-4 text-destructive" />
            {t("billing.sc_purge_inactive_title")}
          </DialogTitle>
          <DialogDescription className="text-xs">
            {t("billing.sc_purge_inactive_desc")}
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button size="sm" variant="outline" onClick={() => onOpenChange(false)}>
            {t("common.cancel")}
          </Button>
          <Button size="sm" variant="destructive" disabled={busy} onClick={onConfirm} className="gap-1.5">
            {busy && <Loader2 className="size-3.5 animate-spin" />}
            {t("billing.sc_purge_inactive_confirm")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
