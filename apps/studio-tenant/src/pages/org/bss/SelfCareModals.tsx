import * as React from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "@k2net/i18n";
import {
  Badge,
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
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@k2net/ui";
import { Bot, Copy, ExternalLink, KeyRound, Loader2, Send } from "lucide-react";
import { toast } from "sonner";
import { apiClient } from "../../../lib/api-client";
import type {
  IssuedMagicLinkItem,
  SelfCareCustomerOption,
  WaBotLogItem,
} from "./self-care-types";

const DEFAULT_BOT_COMMANDS = ["MENU", "TAGIHAN", "BAYAR", "GANGGUAN", "STATUS", "TIKET"];

function buildQuickCommandValue(cmd: string): string {
  return cmd === "TIKET" ? "TIKET Lampu LOS merah sejak pagi" : cmd;
}

export function IssueMagicLinkModal({
  open,
  onOpenChange,
  customers,
  defaultTtlHours,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  customers: SelfCareCustomerOption[];
  defaultTtlHours: number;
}) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();

  const [search, setSearch] = React.useState("");
  const [customerId, setCustomerId] = React.useState("");
  const [ttlHours, setTtlHours] = React.useState(String(defaultTtlHours || 168));
  const [sendViaWhatsApp, setSendViaWhatsApp] = React.useState(false);
  const [issued, setIssued] = React.useState<IssuedMagicLinkItem | null>(null);

  React.useEffect(() => {
    if (open) {
      setSearch("");
      setCustomerId("");
      setTtlHours(String(defaultTtlHours || 168));
      setSendViaWhatsApp(false);
      setIssued(null);
    }
  }, [open, defaultTtlHours]);

  const filteredCustomers = React.useMemo(() => {
    const list = Array.isArray(customers) ? customers : [];
    const q = search.trim().toLowerCase();
    if (!q) return list;
    return list.filter(
      (c) =>
        c.name.toLowerCase().includes(q) ||
        c.code.toLowerCase().includes(q) ||
        (c.phone || "").toLowerCase().includes(q)
    );
  }, [customers, search]);

  const issueMutation = useMutation({
    mutationFn: async () =>
      apiClient<IssuedMagicLinkItem>("/api/v1/bss/self-care/sessions/magic-link", {
        method: "POST",
        body: JSON.stringify({
          customerId,
          ttlHours: Number(ttlHours) || 168,
          sendViaWhatsApp,
        }),
      }),
    onSuccess: (data) => {
      setIssued(data);
      void queryClient.invalidateQueries({ queryKey: ["self-care-sessions"] });
      void queryClient.invalidateQueries({ queryKey: ["self-care-summary"] });
      toast.success(t("billing.sc_magic_issued_toast"));
    },
    onError: (err: unknown) => {
      toast.error((err as Error)?.message || t("common.error_occurred"));
    },
  });

  const handleCopy = (val: string) => {
    void navigator.clipboard.writeText(val);
    toast.success(t("billing.sc_copied_toast"));
  };

  const localOriginUrl = React.useMemo(() => {
    if (!issued) return "";
    try {
      const parsed = new URL(issued.portalMagicUrl);
      return `${window.location.origin}${parsed.pathname}${parsed.search}`;
    } catch {
      return issued.portalMagicUrl;
    }
  }, [issued]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-xl bg-card border-border">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-sm font-semibold">
            <KeyRound className="size-4 text-muted-foreground" />
            {t("billing.sc_magic_modal_title")}
          </DialogTitle>
          <DialogDescription className="text-xs">
            {t("billing.sc_magic_modal_desc")}
          </DialogDescription>
        </DialogHeader>

        {!issued ? (
          <div className="space-y-4 py-1">
            <div className="space-y-1.5">
              <Label className="text-xs">{t("billing.sc_select_subscriber")}</Label>
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={t("billing.sc_search_subscriber_ph")}
                className="h-8 text-xs"
              />
              <Select value={customerId} onValueChange={setCustomerId}>
                <SelectTrigger className="w-full h-8 text-xs">
                  <SelectValue placeholder={t("billing.sc_select_subscriber_ph")} />
                </SelectTrigger>
                <SelectContent position="popper" className="max-h-60">
                  {filteredCustomers.length === 0 ? (
                    <div className="px-2 py-2 text-xs text-muted-foreground">
                      {t("billing.sc_no_subscribers_found")}
                    </div>
                  ) : (
                    filteredCustomers.map((c) => (
                      <SelectItem key={c.id} value={c.id} className="text-xs">
                        {c.name} ({c.code}){c.phone ? ` · ${c.phone}` : ""}
                      </SelectItem>
                    ))
                  )}
                </SelectContent>
              </Select>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label className="text-xs">{t("billing.sc_ttl_hours_label")}</Label>
                <Input
                  type="number"
                  min={1}
                  max={720}
                  value={ttlHours}
                  onChange={(e) => setTtlHours(e.target.value)}
                  className="h-8 text-xs font-mono"
                />
              </div>
              <div className="flex items-end pb-1.5">
                <label className="flex items-center gap-2 text-xs cursor-pointer">
                  <Checkbox
                    checked={sendViaWhatsApp}
                    onCheckedChange={(v) => setSendViaWhatsApp(Boolean(v))}
                  />
                  <span>{t("billing.sc_send_via_wa")}</span>
                </label>
              </div>
            </div>

            <DialogFooter>
              <Button size="sm" variant="outline" onClick={() => onOpenChange(false)}>
                {t("common.cancel")}
              </Button>
              <Button
                size="sm"
                disabled={!customerId || issueMutation.isPending}
                onClick={() => issueMutation.mutate()}
                className="gap-1.5"
              >
                {issueMutation.isPending && <Loader2 className="size-3.5 animate-spin" />}
                {t("billing.sc_issue_magic_btn")}
              </Button>
            </DialogFooter>
          </div>
        ) : (
          <div className="space-y-4 py-1">
            <div className="rounded-md border border-border bg-muted/30 p-3 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-semibold text-foreground">
                  {t("billing.sc_onetime_magic_url")}
                </span>
                <Badge variant="outline" className="text-[10px] font-mono">
                  {issued.whatsAppSent ? t("billing.sc_wa_dispatched") : t("billing.sc_wa_manual_copy")}
                </Badge>
              </div>
              <p className="font-mono text-[11px] break-all text-foreground bg-background border border-border/70 rounded p-2">
                {localOriginUrl}
              </p>
              <p className="text-[11px] text-muted-foreground">
                {t("billing.sc_onetime_token_note")}
              </p>
            </div>

            <DialogFooter className="gap-2 sm:justify-between">
              <Button
                size="sm"
                variant="outline"
                onClick={() => handleCopy(localOriginUrl)}
                className="gap-1.5"
              >
                <Copy className="size-3.5" />
                {t("billing.sc_copy_link_btn")}
              </Button>
              <div className="flex items-center gap-2">
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => window.open(localOriginUrl, "_blank", "noopener,noreferrer")}
                  className="gap-1.5"
                >
                  <ExternalLink className="size-3.5" />
                  {t("billing.sc_open_portal_btn")}
                </Button>
                <Button size="sm" onClick={() => onOpenChange(false)}>
                  {t("common.close")}
                </Button>
              </div>
            </DialogFooter>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

export function WaBotSimulatorModal({
  open,
  onOpenChange,
  customers,
  botCommands,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  customers: SelfCareCustomerOption[];
  botCommands?: string[];
}) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();

  const [phone, setPhone] = React.useState("");
  const [selectedSubscriberId, setSelectedSubscriberId] = React.useState("");
  const [message, setMessage] = React.useState("MENU");
  const [history, setHistory] = React.useState<WaBotLogItem[]>([]);
  const wasOpenRef = React.useRef(false);

  const safeCustomers = React.useMemo(() => (Array.isArray(customers) ? customers : []), [customers]);
  const customersWithPhone = React.useMemo(
    () => safeCustomers.filter((c) => Boolean(c.phone)),
    [safeCustomers]
  );
  const commandChips = React.useMemo(() => {
    const src = Array.isArray(botCommands) && botCommands.length > 0 ? botCommands : DEFAULT_BOT_COMMANDS;
    return src.map(buildQuickCommandValue);
  }, [botCommands]);

  React.useEffect(() => {
    if (open && !wasOpenRef.current) {
      const firstWithPhone = safeCustomers.find((c) => Boolean(c.phone));
      if (firstWithPhone?.phone) {
        setPhone(firstWithPhone.phone);
        setSelectedSubscriberId(firstWithPhone.id);
      } else {
        setSelectedSubscriberId("");
      }
    }
    wasOpenRef.current = open;
  }, [open, safeCustomers]);

  const simMutation = useMutation({
    mutationFn: async (payload: { phone: string; message: string }) =>
      apiClient<WaBotLogItem>("/api/v1/bss/self-care/bot-simulator", {
        method: "POST",
        body: JSON.stringify(payload),
      }),
    onSuccess: (res) => {
      setHistory((prev) => [res, ...prev]);
      void queryClient.invalidateQueries({ queryKey: ["self-care-bot-logs"] });
      void queryClient.invalidateQueries({ queryKey: ["self-care-summary"] });
    },
    onError: (err: unknown) => {
      toast.error((err as Error)?.message || t("common.error_occurred"));
    },
  });

  const handleSend = (overrideMsg?: string) => {
    const text = (overrideMsg ?? message).trim();
    if (!phone.trim() || !text) return;
    simMutation.mutate({ phone: phone.trim(), message: text });
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-2xl bg-card border-border">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-sm font-semibold">
            <Bot className="size-4 text-muted-foreground" />
            {t("billing.sc_sim_modal_title")}
          </DialogTitle>
          <DialogDescription className="text-xs">
            {t("billing.sc_sim_modal_desc")}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1">
              <Label className="text-xs">{t("billing.sc_sim_phone_label")}</Label>
              <Input
                value={phone}
                onChange={(e) => {
                  const val = e.target.value;
                  setPhone(val);
                  const matched = safeCustomers.find((c) => c.phone === val);
                  setSelectedSubscriberId(matched ? matched.id : "");
                }}
                placeholder="081234567890"
                className="h-8 text-xs font-mono"
              />
            </div>
            <div className="space-y-1">
              <Label className="text-xs">{t("billing.sc_sim_pick_subscriber")}</Label>
              <Select
                value={selectedSubscriberId}
                onValueChange={(val) => {
                  setSelectedSubscriberId(val);
                  const found = safeCustomers.find((c) => c.id === val);
                  if (found?.phone) setPhone(found.phone);
                }}
              >
                <SelectTrigger className="w-full h-8 text-xs">
                  <SelectValue placeholder={t("billing.sc_sim_pick_ph")} />
                </SelectTrigger>
                <SelectContent position="popper" className="max-h-56">
                  {customersWithPhone.length === 0 ? (
                    <div className="px-2 py-2 text-xs text-muted-foreground">
                      {t("billing.sc_no_subscribers_found")}
                    </div>
                  ) : (
                    customersWithPhone.map((c) => (
                      <SelectItem key={c.id} value={c.id} className="text-xs">
                        {c.name} · {c.phone}
                      </SelectItem>
                    ))
                  )}
                </SelectContent>
              </Select>
            </div>
          </div>

          <div className="flex flex-wrap gap-1.5">
            {commandChips.map((cmd) => (
              <Button
                key={cmd}
                type="button"
                size="xs"
                variant="outline"
                disabled={!phone.trim() || simMutation.isPending}
                onClick={() => {
                  setMessage(cmd);
                  handleSend(cmd);
                }}
                className="font-mono"
              >
                {cmd}
              </Button>
            ))}
          </div>

          <div className="flex items-center gap-2">
            <Input
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  handleSend();
                }
              }}
              placeholder={t("billing.sc_sim_input_ph")}
              className="h-8 text-xs font-mono"
            />
            <Button
              size="sm"
              disabled={!phone.trim() || !message.trim() || simMutation.isPending}
              onClick={() => handleSend()}
              className="gap-1.5 shrink-0"
            >
              {simMutation.isPending ? (
                <Loader2 className="size-3.5 animate-spin" />
              ) : (
                <Send className="size-3.5" />
              )}
              {t("billing.sc_sim_send_btn")}
            </Button>
          </div>

          <div className="max-h-72 overflow-y-auto rounded-md border border-border bg-muted/20 p-3 space-y-3">
            {history.length === 0 ? (
              <p className="text-xs text-muted-foreground text-center py-6">
                {t("billing.sc_sim_empty")}
              </p>
            ) : (
              history.map((item) => (
                <div key={item.id} className="space-y-1.5 border-b border-border/50 pb-2.5 last:border-b-0 last:pb-0">
                  <div className="flex items-center justify-between gap-2 text-[11px]">
                    <span className="font-mono font-semibold text-foreground">
                      → {item.inboundPreview}
                    </span>
                    <div className="flex items-center gap-1.5">
                      <Badge variant="outline" className="text-[10px] font-mono">
                        {item.commandKey}
                      </Badge>
                      <Badge
                        variant={item.status === "REPLIED" ? "secondary" : "destructive"}
                        className="text-[10px] font-mono"
                      >
                        {item.status} · {item.processingMs}ms
                      </Badge>
                    </div>
                  </div>
                  <pre className="whitespace-pre-wrap rounded border border-border/60 bg-background p-2.5 text-xs text-foreground font-sans">
                    {item.replyPreview}
                  </pre>
                </div>
              ))
            )}
          </div>
        </div>

        <DialogFooter>
          <Button size="sm" variant="outline" onClick={() => onOpenChange(false)}>
            {t("common.close")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
