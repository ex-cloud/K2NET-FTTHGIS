import * as React from "react";
import { useTranslation } from "@k2net/i18n";
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Input,
  Label,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Textarea,
} from "@k2net/ui";
import {
  AlertTriangle,
  CalendarClock,
  CheckCircle2,
  CreditCard,
  Download,
  ExternalLink,
  FileCheck2,
  Loader2,
  Plus,
  Receipt,
  Ticket,
  Wifi,
} from "lucide-react";
import type {
  PublicActivationReport,
  PublicSubscriberInvoice,
  PublicSubscriberOverview,
  PublicSubscriberTicket,
} from "../org/bss/self-care-types";

function getInvoiceBadgeVariant(status: string): "secondary" | "destructive" | "outline" {
  if (status === "PAID") return "secondary";
  if (status === "OVERDUE" || status === "VOID") return "destructive";
  return "outline";
}

function getTicketBadgeVariant(status: string): "secondary" | "destructive" | "outline" {
  if (status === "RESOLVED" || status === "CLOSED") return "secondary";
  if (status === "IN_PROGRESS") return "outline";
  return "outline";
}

// ============================================================================
// TAB 1: OVERVIEW & LIVE OUTAGE RADAR
// ============================================================================

export function PublicOverviewTab({
  overview,
  activationReports,
  busyReportId,
  onDownloadReport,
  onJumpInvoices,
  onJumpTickets,
}: {
  overview: PublicSubscriberOverview;
  activationReports?: PublicActivationReport[];
  busyReportId?: string | null;
  onDownloadReport?: (report: PublicActivationReport) => void;
  onJumpInvoices: () => void;
  onJumpTickets: () => void;
}) {
  const { t, formatCurrency } = useTranslation();
  const isIsolated = overview.subscriptionStatus === "ISOLATED";

  return (
    <div className="space-y-4">
      {overview.customPortalBanner && (
        <div className="rounded-md border border-border bg-muted/30 px-3.5 py-2.5 text-xs text-foreground">
          {overview.customPortalBanner}
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <Card className="border-border/70 bg-card">
          <CardHeader className="pb-2">
            <CardDescription className="text-[11px] uppercase tracking-wider flex items-center justify-between">
              <span>{t("billing.sc_pub_service_plan")}</span>
              <Wifi className="size-3.5 text-muted-foreground" />
            </CardDescription>
            <CardTitle className="text-sm font-semibold">
              {overview.planName || t("billing.sc_pub_standard_plan")}
            </CardTitle>
          </CardHeader>
          <CardContent className="pt-0 space-y-1.5 text-xs">
            <div className="flex items-center justify-between">
              <span className="text-muted-foreground">{t("common.status")}</span>
              <Badge variant={isIsolated ? "destructive" : "secondary"} className="text-[10px] font-mono">
                {overview.subscriptionStatus}
              </Badge>
            </div>
            {overview.downloadMbps ? (
              <div className="flex items-center justify-between font-mono text-[11px] text-muted-foreground">
                <span>{t("billing.sc_pub_speed")}</span>
                <span>{overview.downloadMbps} / {overview.uploadMbps || overview.downloadMbps} Mbps</span>
              </div>
            ) : null}
            {overview.odpCode ? (
              <div className="flex items-center justify-between font-mono text-[11px] text-muted-foreground">
                <span>ODP</span>
                <span>{overview.odpCode}</span>
              </div>
            ) : null}
          </CardContent>
        </Card>

        <Card className="border-border/70 bg-card">
          <CardHeader className="pb-2">
            <CardDescription className="text-[11px] uppercase tracking-wider flex items-center justify-between">
              <span>{t("billing.sc_pub_outstanding")}</span>
              <Receipt className="size-3.5 text-muted-foreground" />
            </CardDescription>
            <CardTitle className="text-sm font-mono font-semibold">
              {formatCurrency(Number(overview.totalOutstandingAmount || 0))}
            </CardTitle>
          </CardHeader>
          <CardContent className="pt-0 space-y-2 text-xs">
            <p className="text-[11px] text-muted-foreground">
              {overview.unpaidInvoicesCount > 0
                ? t("billing.sc_pub_unpaid_summary", {
                    count: overview.unpaidInvoicesCount,
                    due: overview.nextDueDate || "-",
                  })
                : t("billing.sc_pub_all_paid")}
            </p>
            <Button size="xs" variant="outline" onClick={onJumpInvoices} className="w-full">
              {t("billing.sc_pub_view_invoices")}
            </Button>
          </CardContent>
        </Card>

        <Card className="border-border/70 bg-card">
          <CardHeader className="pb-2">
            <CardDescription className="text-[11px] uppercase tracking-wider flex items-center justify-between">
              <span>{t("billing.sc_pub_open_tickets")}</span>
              <Ticket className="size-3.5 text-muted-foreground" />
            </CardDescription>
            <CardTitle className="text-sm font-mono font-semibold">
              {overview.openTicketsCount} / {overview.maxOpenTickets}
            </CardTitle>
          </CardHeader>
          <CardContent className="pt-0 space-y-2 text-xs">
            <p className="text-[11px] text-muted-foreground">{t("billing.sc_pub_tickets_hint")}</p>
            <Button size="xs" variant="outline" onClick={onJumpTickets} className="w-full">
              {t("billing.sc_pub_manage_tickets")}
            </Button>
          </CardContent>
        </Card>
      </div>

      {overview.allowOutageRadar && (
        <Card className="border-border/70 bg-card">
          <CardHeader className="pb-3">
            <CardTitle className="text-sm font-semibold flex items-center gap-2">
              {overview.clusterOutageActive ? (
                <AlertTriangle className="size-4 text-destructive" />
              ) : (
                <CheckCircle2 className="size-4 text-foreground" />
              )}
              {t("billing.sc_pub_outage_radar_title")}
            </CardTitle>
            <CardDescription className="text-xs">
              {overview.clusterOutageActive
                ? t("billing.sc_pub_outage_active_desc")
                : t("billing.sc_pub_outage_normal_desc")}
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            {overview.activeOutages.length > 0 && (
              <div className="space-y-2">
                {overview.activeOutages.map((o) => (
                  <div key={o.id} className="rounded-md border border-destructive/40 bg-destructive/5 p-3 space-y-1 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-foreground">{o.title}</span>
                      <Badge variant="destructive" className="text-[10px] font-mono">
                        {o.severity} · {o.status}
                      </Badge>
                    </div>
                    <div className="text-[11px] font-mono text-muted-foreground">
                      {o.rootAssetType}: {o.rootAssetCode} · {new Date(o.startedAt).toLocaleString()}
                    </div>
                    {o.description && <p className="text-xs text-muted-foreground pt-1">{o.description}</p>}
                  </div>
                ))}
              </div>
            )}

            {overview.upcomingMaintenances.length > 0 && (
              <div className="space-y-2">
                <div className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                  <CalendarClock className="size-3.5" />
                  {t("billing.sc_pub_maintenance_title")}
                </div>
                {overview.upcomingMaintenances.map((m) => (
                  <div key={m.id} className="rounded-md border border-border bg-muted/20 p-3 space-y-1 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-medium text-foreground">{m.title}</span>
                      <Badge variant="outline" className="text-[10px] font-mono">{m.status}</Badge>
                    </div>
                    <div className="text-[11px] font-mono text-muted-foreground">
                      {new Date(m.scheduledStart).toLocaleString()} → {new Date(m.scheduledEnd).toLocaleString()}
                    </div>
                    {m.description && <p className="text-xs text-muted-foreground">{m.description}</p>}
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {activationReports && activationReports.length > 0 && (
        <Card className="border-border/70 bg-card">
          <CardHeader className="pb-3">
            <CardTitle className="text-sm font-semibold flex items-center gap-2">
              <FileCheck2 className="size-4 text-muted-foreground" />
              {t("billing.sc_pub_baa_title")}
            </CardTitle>
            <CardDescription className="text-xs">
              {t("billing.sc_pub_baa_desc")}
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-2">
            {activationReports.map((r) => (
              <div
                key={r.id}
                className="rounded-md border border-border bg-muted/20 px-3 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
              >
                <div className="space-y-0.5 min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="font-mono font-semibold text-foreground">
                      {r.contractNumber}
                    </span>
                    <Badge variant="outline" className="text-[10px] font-mono">
                      {r.signerRelation}
                    </Badge>
                  </div>
                  <p className="text-[11px] text-muted-foreground">
                    {r.signerName} · {new Date(r.signedAt).toLocaleString()}
                  </p>
                </div>
                {r.pdfAvailable && onDownloadReport && (
                  <Button
                    type="button"
                    size="xs"
                    variant="outline"
                    disabled={busyReportId === r.id}
                    onClick={() => onDownloadReport(r)}
                    className="shrink-0"
                  >
                    {busyReportId === r.id ? (
                      <Loader2 className="size-3 mr-1 animate-spin" />
                    ) : (
                      <Download className="size-3 mr-1" />
                    )}
                    {t("billing.sc_pub_baa_download")}
                  </Button>
                )}
              </div>
            ))}
          </CardContent>
        </Card>
      )}
    </div>
  );
}

// ============================================================================
// TAB 2: INVOICES & ONLINE PAYMENT
// ============================================================================

export function PublicInvoicesTab({
  invoices,
  busyInvoiceId,
  onPayOnline,
}: {
  invoices: PublicSubscriberInvoice[];
  busyInvoiceId: string | null;
  onPayOnline: (inv: PublicSubscriberInvoice) => void;
}) {
  const { t, formatCurrency } = useTranslation();

  if (invoices.length === 0) {
    return (
      <Card className="border-border/70 bg-card p-8 text-center space-y-2">
        <Receipt className="size-7 text-muted-foreground mx-auto" />
        <p className="text-sm font-medium text-foreground">{t("billing.sc_pub_no_invoices")}</p>
      </Card>
    );
  }

  return (
    <div className="space-y-2.5">
      {invoices.map((inv) => {
        const isClosed = inv.status === "PAID" || inv.status === "VOID";
        const payPath = `/pay/${encodeURIComponent(inv.publicPayToken)}`;
        return (
          <Card key={inv.id} className="border-border/70 bg-card">
            <CardContent className="p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
              <div className="space-y-1 min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="font-mono text-xs font-semibold text-foreground">{inv.invoiceNumber}</span>
                  <Badge variant={getInvoiceBadgeVariant(inv.status)} className="text-[10px] font-mono">
                    {inv.status}
                  </Badge>
                  <span className="font-mono text-[11px] text-muted-foreground">{inv.billingPeriod}</span>
                </div>
                <div className="text-xs text-muted-foreground">{inv.planName}</div>
                <div className="text-[11px] font-mono text-muted-foreground">
                  {t("billing.sc_pub_due_date", { date: inv.dueDate })}
                </div>
              </div>

              <div className="flex flex-col sm:items-end gap-2 shrink-0">
                <div className="text-sm font-mono font-semibold text-foreground">
                  {formatCurrency(Number(isClosed ? inv.totalAmount : inv.remainingAmount))}
                </div>
                <div className="flex items-center gap-1.5">
                  <Button
                    size="xs"
                    variant="outline"
                    onClick={() => window.open(payPath, "_blank", "noopener,noreferrer")}
                    className="gap-1"
                  >
                    <ExternalLink className="size-3" />
                    {t("billing.sc_pub_receipt_btn")}
                  </Button>
                  {!isClosed && inv.onlinePaymentEnabled && (
                    <Button
                      size="xs"
                      disabled={busyInvoiceId === inv.id}
                      onClick={() => onPayOnline(inv)}
                      className="gap-1"
                    >
                      {busyInvoiceId === inv.id ? (
                        <Loader2 className="size-3 animate-spin" />
                      ) : (
                        <CreditCard className="size-3" />
                      )}
                      {t("billing.bss_public_pay_online")}
                    </Button>
                  )}
                </div>
              </div>
            </CardContent>
          </Card>
        );
      })}
    </div>
  );
}

// ============================================================================
// TAB 3: SUBSCRIBER TROUBLE TICKETS
// ============================================================================

export function PublicTicketsTab({
  tickets,
  allowSelfTicket,
  openCount,
  maxOpenTickets,
  creating,
  onCreateTicket,
}: {
  tickets: PublicSubscriberTicket[];
  allowSelfTicket: boolean;
  openCount: number;
  maxOpenTickets: number;
  creating: boolean;
  onCreateTicket: (payload: { title: string; description: string; priority: string }) => Promise<boolean>;
}) {
  const { t } = useTranslation();
  const [title, setTitle] = React.useState("");
  const [priority, setPriority] = React.useState("NORMAL");
  const [description, setDescription] = React.useState("");

  const limitReached = openCount >= maxOpenTickets;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    const ok = await onCreateTicket({
      title: title.trim(),
      description: description.trim(),
      priority,
    });
    if (ok) {
      setTitle("");
      setDescription("");
      setPriority("NORMAL");
    }
  };

  return (
    <div className="space-y-4">
      {allowSelfTicket && (
        <Card className="border-border/70 bg-card">
          <CardHeader className="pb-3">
            <CardTitle className="text-sm font-semibold flex items-center gap-2">
              <Plus className="size-4 text-muted-foreground" />
              {t("billing.sc_pub_new_ticket_title")}
            </CardTitle>
            <CardDescription className="text-xs">
              {limitReached
                ? t("billing.sc_pub_ticket_limit_reached", { max: maxOpenTickets })
                : t("billing.sc_pub_new_ticket_desc")}
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={(e) => void handleSubmit(e)} className="space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="sm:col-span-2 space-y-1">
                  <Label className="text-xs">{t("billing.sc_pub_ticket_subject")}</Label>
                  <Input
                    value={title}
                    disabled={limitReached || creating}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder={t("billing.sc_pub_ticket_subject_ph")}
                    className="h-8 text-xs"
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs">{t("billing.sc_pub_ticket_priority")}</Label>
                  <Select value={priority} disabled={limitReached || creating} onValueChange={setPriority}>
                    <SelectTrigger className="w-full h-8 text-xs">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="NORMAL" className="text-xs">NORMAL</SelectItem>
                      <SelectItem value="HIGH" className="text-xs">HIGH (LOS / Down)</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>
              <div className="space-y-1">
                <Label className="text-xs">{t("billing.sc_pub_ticket_desc")}</Label>
                <Textarea
                  value={description}
                  disabled={limitReached || creating}
                  onChange={(e) => setDescription(e.target.value)}
                  rows={3}
                  placeholder={t("billing.sc_pub_ticket_desc_ph")}
                  className="text-xs"
                />
              </div>
              <div className="flex justify-end">
                <Button size="sm" type="submit" disabled={!title.trim() || limitReached || creating} className="gap-1.5">
                  {creating && <Loader2 className="size-3.5 animate-spin" />}
                  {t("billing.sc_pub_submit_ticket_btn")}
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      )}

      {tickets.length === 0 ? (
        <Card className="border-border/70 bg-card p-8 text-center space-y-2">
          <Ticket className="size-7 text-muted-foreground mx-auto" />
          <p className="text-sm font-medium text-foreground">{t("billing.sc_pub_no_tickets")}</p>
        </Card>
      ) : (
        <div className="space-y-2.5">
          {tickets.map((tk) => (
            <Card key={tk.id || tk.ticketRef} className="border-border/70 bg-card">
              <CardContent className="p-4 space-y-1.5">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-xs font-semibold text-foreground">{tk.ticketRef}</span>
                    <Badge variant={getTicketBadgeVariant(tk.status)} className="text-[10px] font-mono">
                      {tk.status}
                    </Badge>
                    <Badge variant="outline" className="text-[10px] font-mono">
                      {tk.priority}
                    </Badge>
                  </div>
                  <span className="font-mono text-[11px] text-muted-foreground">
                    {new Date(tk.createdAt).toLocaleString()}
                  </span>
                </div>
                <div className="text-xs font-medium text-foreground">{tk.title}</div>
                {tk.description && (
                  <p className="text-xs text-muted-foreground whitespace-pre-line">{tk.description}</p>
                )}
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
