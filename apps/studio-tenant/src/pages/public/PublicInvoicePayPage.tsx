import * as React from "react";
import { useParams } from "@tanstack/react-router";
import { useTranslation } from "@k2net/i18n";
import { Badge, Button, Card, CardContent, CardHeader, CardTitle } from "@k2net/ui";
import { AlertTriangle, Building2, CheckCircle2, CreditCard, ExternalLink, Loader2, Printer, ShieldCheck } from "lucide-react";
import { toast } from "sonner";

interface PublicInvoiceData {
  organizationName: string;
  organizationSlug: string;
  organizationLogoUrl?: string | null;
  invoiceNumber: string;
  billingPeriod: string;
  planName: string;
  maskedCustomerName: string;
  maskedCustomerCode: string;
  maskedPhone?: string | null;
  subtotalAmount: number;
  taxRatePercent: number;
  taxAmount: number;
  lateFeeAmount: number;
  discountAmount: number;
  totalAmount: number;
  paidAmount: number;
  remainingAmount: number;
  currency: string;
  issueDate: string;
  dueDate: string;
  paidAt?: string | null;
  status: string;
  onlinePaymentEnabled: boolean;
  gatewayProvider?: string | null;
  gatewayCheckoutUrl?: string | null;
  bankTransferInstructions?: string | null;
}

function getStatusMeta(status: string, t: ReturnType<typeof useTranslation>["t"]) {
  if (status === "PAID") {
    return { label: t("billing.bss_public_status_paid"), variant: "secondary" as const };
  }
  if (status === "VOID") {
    return { label: t("billing.bss_public_status_void"), variant: "destructive" as const };
  }
  if (status === "OVERDUE") {
    return { label: t("billing.bss_public_status_overdue"), variant: "destructive" as const };
  }
  return { label: t("billing.bss_public_status_unpaid"), variant: "outline" as const };
}

function PublicInvoiceBreakdown({
  invoice,
  t,
  formatCurrency,
}: {
  invoice: PublicInvoiceData;
  t: ReturnType<typeof useTranslation>["t"];
  formatCurrency: (val: number) => string;
}) {
  const isClosed = invoice.status === "PAID" || invoice.status === "VOID";
  return (
    <div className="rounded-md border border-border/60 bg-muted/20 p-3 space-y-2 text-xs">
      <div className="flex justify-between">
        <span className="text-muted-foreground">{invoice.planName}</span>
        <span className="font-mono font-medium">{formatCurrency(Number(invoice.subtotalAmount || 0))}</span>
      </div>
      {Number(invoice.discountAmount || 0) > 0 && (
        <div className="flex justify-between">
          <span className="text-muted-foreground">{t("billing.bss_public_discount")}</span>
          <span className="font-mono">-{formatCurrency(Number(invoice.discountAmount))}</span>
        </div>
      )}
      {Number(invoice.taxAmount || 0) > 0 && (
        <div className="flex justify-between">
          <span className="text-muted-foreground">{t("billing.bss_public_tax", { rate: invoice.taxRatePercent })}</span>
          <span className="font-mono">{formatCurrency(Number(invoice.taxAmount))}</span>
        </div>
      )}
      {Number(invoice.lateFeeAmount || 0) > 0 && (
        <div className="flex justify-between">
          <span className="text-muted-foreground">{t("billing.bss_public_late_fee")}</span>
          <span className="font-mono">{formatCurrency(Number(invoice.lateFeeAmount))}</span>
        </div>
      )}
      <div className="border-t border-border/60 pt-2 flex justify-between text-sm font-semibold">
        <span>{t("billing.bss_public_total")}</span>
        <span className="font-mono">{formatCurrency(Number(invoice.totalAmount || 0))}</span>
      </div>
      {Number(invoice.paidAmount || 0) > 0 && (
        <div className="flex justify-between text-xs text-muted-foreground">
          <span>{t("billing.bss_public_paid_amount")}</span>
          <span className="font-mono">{formatCurrency(Number(invoice.paidAmount))}</span>
        </div>
      )}
      {!isClosed && (
        <div className="flex justify-between text-xs font-semibold text-foreground">
          <span>{t("billing.bss_public_remaining")}</span>
          <span className="font-mono">{formatCurrency(Number(invoice.remainingAmount || 0))}</span>
        </div>
      )}
    </div>
  );
}

function PublicInvoicePaymentAction({
  invoice,
  t,
  checkoutBusy,
  onPayOnline,
}: {
  invoice: PublicInvoiceData;
  t: ReturnType<typeof useTranslation>["t"];
  checkoutBusy: boolean;
  onPayOnline: () => void;
}) {
  if (invoice.status === "PAID") {
    return (
      <div className="rounded-md border border-border/60 bg-muted/30 p-3 flex items-center gap-2.5 text-xs text-foreground">
        <CheckCircle2 className="size-4 shrink-0" />
        <span>
          {t("billing.bss_public_status_paid")}
          {invoice.paidAt ? ` · ${new Date(invoice.paidAt).toLocaleString()}` : ""}
        </span>
      </div>
    );
  }
  if (invoice.status === "VOID") return null;

  const hasCheckout = Boolean(invoice.gatewayCheckoutUrl);
  return (
    <>
      {invoice.onlinePaymentEnabled && (
        <Button
          size="sm"
          disabled={checkoutBusy}
          onClick={onPayOnline}
          className="w-full h-8 text-xs font-medium gap-1.5"
        >
          {checkoutBusy ? (
            <Loader2 className="size-3.5 animate-spin" />
          ) : hasCheckout ? (
            <ExternalLink className="size-3.5" />
          ) : (
            <CreditCard className="size-3.5" />
          )}
          {hasCheckout ? t("billing.bss_public_open_checkout") : t("billing.bss_public_pay_online")}
        </Button>
      )}
      {invoice.bankTransferInstructions && (
        <div className="rounded-md border border-border/60 bg-muted/20 p-3 space-y-1">
          <div className="text-[11px] font-semibold text-foreground">{t("billing.bss_public_bank_transfer_title")}</div>
          <p className="text-xs text-muted-foreground whitespace-pre-line">{invoice.bankTransferInstructions}</p>
        </div>
      )}
    </>
  );
}

export function PublicInvoicePayPage() {
  const { t, formatCurrency } = useTranslation();
  const params = useParams({ strict: false }) as { token?: string };
  const token = params?.token || "";

  const [invoice, setInvoice] = React.useState<PublicInvoiceData | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [errorMsg, setErrorMsg] = React.useState<string | null>(null);
  const [checkoutBusy, setCheckoutBusy] = React.useState(false);

  React.useEffect(() => {
    if (!token) {
      setErrorMsg(t("billing.bss_public_not_found"));
      setLoading(false);
      return;
    }
    let cancelled = false;
    setLoading(true);
    fetch(`/api/v1/public/pay/${encodeURIComponent(token)}`, { credentials: "omit" })
      .then(async (res) => {
        if (!res.ok) {
          const payload = await res.json().catch(() => null);
          throw new Error(payload?.message || t("billing.bss_public_not_found"));
        }
        return (await res.json()) as PublicInvoiceData;
      })
      .then((data) => {
        if (!cancelled) {
          setInvoice(data);
          setErrorMsg(null);
        }
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setErrorMsg((err as Error)?.message || t("billing.bss_public_not_found"));
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [token, t]);

  const handlePayOnline = async () => {
    if (!invoice) return;
    if (invoice.gatewayCheckoutUrl) {
      window.open(invoice.gatewayCheckoutUrl, "_blank", "noopener,noreferrer");
      return;
    }
    setCheckoutBusy(true);
    try {
      const res = await fetch(`/api/v1/public/pay/${encodeURIComponent(token)}/checkout`, {
        method: "POST",
        credentials: "omit",
      });
      if (!res.ok) {
        const payload = await res.json().catch(() => null);
        throw new Error(payload?.message || t("common.error_occurred"));
      }
      const updated = (await res.json()) as PublicInvoiceData;
      setInvoice(updated);
      if (updated.gatewayCheckoutUrl) {
        window.open(updated.gatewayCheckoutUrl, "_blank", "noopener,noreferrer");
      }
    } catch (err: unknown) {
      toast.error((err as Error)?.message || t("common.error_occurred"));
    } finally {
      setCheckoutBusy(false);
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-background text-foreground flex flex-col items-center justify-center p-6 gap-3">
        <Loader2 className="size-6 animate-spin text-muted-foreground" />
        <p className="text-xs text-muted-foreground">{t("billing.bss_public_loading")}</p>
      </div>
    );
  }

  if (errorMsg || !invoice) {
    return (
      <div className="min-h-screen bg-background text-foreground flex items-center justify-center p-6">
        <Card className="max-w-md w-full border-border/60 bg-card text-center p-8 space-y-3">
          <AlertTriangle className="size-8 text-destructive mx-auto" />
          <h1 className="text-base font-semibold text-foreground">{errorMsg || t("billing.bss_public_not_found")}</h1>
          <p className="text-xs text-muted-foreground">{t("billing.bss_public_not_found_desc")}</p>
        </Card>
      </div>
    );
  }

  const statusMeta = getStatusMeta(invoice.status, t);

  return (
    <div className="min-h-screen bg-background text-foreground py-8 px-4">
      <div className="max-w-lg mx-auto space-y-4">
        <Card className="border-border/70 bg-card overflow-hidden">
          <CardHeader className="border-b border-border/60 pb-4 space-y-3">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                {invoice.organizationLogoUrl ? (
                  <img src={invoice.organizationLogoUrl} alt={invoice.organizationName} className="size-8 rounded-md object-contain border border-border/60" />
                ) : (
                  <div className="size-8 rounded-md bg-muted flex items-center justify-center border border-border/60">
                    <Building2 className="size-4 text-muted-foreground" />
                  </div>
                )}
                <div className="min-w-0">
                  <CardTitle className="text-sm font-semibold truncate">{invoice.organizationName}</CardTitle>
                  <p className="text-[11px] text-muted-foreground">{t("billing.bss_public_title")}</p>
                </div>
              </div>
              <Badge variant={statusMeta.variant} className="text-[10px] font-mono shrink-0">
                {statusMeta.label}
              </Badge>
            </div>

            <div className="grid grid-cols-2 gap-2 pt-2 text-xs">
              <div>
                <div className="text-[10px] text-muted-foreground uppercase tracking-wider">{t("billing.bss_inv_col_invoice")}</div>
                <div className="font-mono font-semibold text-foreground">{invoice.invoiceNumber}</div>
                <div className="font-mono text-[11px] text-muted-foreground">{invoice.billingPeriod}</div>
              </div>
              <div className="text-right">
                <div className="text-[10px] text-muted-foreground uppercase tracking-wider">{t("billing.bss_inv_col_dates")}</div>
                <div className="font-mono font-semibold text-foreground">{invoice.dueDate}</div>
                <div className="font-mono text-[11px] text-muted-foreground">{invoice.maskedCustomerName} ({invoice.maskedCustomerCode})</div>
              </div>
            </div>
          </CardHeader>

          <CardContent className="pt-4 space-y-4">
            <PublicInvoiceBreakdown invoice={invoice} t={t} formatCurrency={formatCurrency} />
            <PublicInvoicePaymentAction
              invoice={invoice}
              t={t}
              checkoutBusy={checkoutBusy}
              onPayOnline={() => void handlePayOnline()}
            />
            <div className="flex items-center justify-between pt-2 border-t border-border/60">
              <div className="flex items-center gap-1.5 text-[10px] text-muted-foreground">
                <ShieldCheck className="size-3.5" />
                <span>{t("billing.bss_public_secured_by")}</span>
              </div>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => window.print()}
                className="h-7 px-2.5 text-xs font-medium gap-1.5 print:hidden"
              >
                <Printer className="size-3.5" />
                {t("billing.bss_public_print_receipt")}
              </Button>
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
