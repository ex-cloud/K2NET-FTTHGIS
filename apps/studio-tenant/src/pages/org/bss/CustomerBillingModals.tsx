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
import type { SubscriberSubscriptionRecord } from "./BssModals";

export interface SubscriberInvoiceRecord {
  id: string;
  projectId: string;
  projectName?: string;
  customerId: string;
  customerCode?: string;
  customerName?: string;
  customerPhone?: string;
  subscriptionId: string;
  contractNumber?: string;
  pppoeUsername?: string;
  subscriptionStatus?: string;
  invoiceNumber: string;
  billingPeriod: string;
  planNameSnapshot: string;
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
  publicPayToken: string;
  publicPayPath: string;
  gatewayProvider?: string | null;
  gatewayCheckoutUrl?: string | null;
  waLastRemindedAt?: string | null;
  waReminderCount: number;
  notes?: string | null;
}

function getCurrentBillingPeriod(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  return `${y}-${m}`;
}

export function ManualInvoiceModal({
  open,
  onOpenChange,
  subscriptions,
  isSubmitting,
  onSubmit,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  subscriptions: SubscriberSubscriptionRecord[];
  isSubmitting: boolean;
  onSubmit: (payload: Record<string, unknown>) => void;
}) {
  const { t } = useTranslation();
  const activeSubs = React.useMemo(
    () => subscriptions.filter((s) => s.status !== "TERMINATED"),
    [subscriptions]
  );
  const [subscriptionId, setSubscriptionId] = React.useState("");
  const [billingPeriod, setBillingPeriod] = React.useState(getCurrentBillingPeriod);
  const [discountAmount, setDiscountAmount] = React.useState("");
  const [lateFeeAmount, setLateFeeAmount] = React.useState("");
  const [dueDate, setDueDate] = React.useState("");
  const [notes, setNotes] = React.useState("");

  React.useEffect(() => {
    if (!open) return;
    setSubscriptionId(activeSubs[0]?.id || "");
    setBillingPeriod(getCurrentBillingPeriod());
    setDiscountAmount("");
    setLateFeeAmount("");
    setDueDate("");
    setNotes("");
  }, [open, activeSubs]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!subscriptionId) return;
    onSubmit({
      subscriptionId,
      billingPeriod: billingPeriod.trim() || getCurrentBillingPeriod(),
      discountAmount: discountAmount.trim() ? Number.parseFloat(discountAmount) : null,
      lateFeeAmount: lateFeeAmount.trim() ? Number.parseFloat(lateFeeAmount) : null,
      dueDate: dueDate.trim() || null,
      notes: notes.trim() || null,
    });
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md border-border bg-card">
        <form onSubmit={handleSubmit} className="space-y-3.5">
          <DialogHeader>
            <DialogTitle className="text-sm font-semibold">{t("billing.bss_inv_create_manual")}</DialogTitle>
            <DialogDescription className="text-xs">{t("billing.bss_inv_subtitle")}</DialogDescription>
          </DialogHeader>
          <div className="space-y-1">
            <Label className="text-xs">{t("billing.bss_inv_select_sub")}</Label>
            <Select value={subscriptionId} onValueChange={setSubscriptionId}>
              <SelectTrigger className="h-8 text-xs font-mono">
                <SelectValue placeholder={t("billing.bss_inv_select_sub")} />
              </SelectTrigger>
              <SelectContent>
                {activeSubs.map((s) => (
                  <SelectItem key={s.id} value={s.id} className="text-xs font-mono">
                    {s.customerName || s.customerCode} — {s.contractNumber} ({s.planName})
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <Label className="text-xs">{t("billing.bss_inv_period_label")}</Label>
              <Input
                type="month"
                value={billingPeriod}
                onChange={(e) => setBillingPeriod(e.target.value)}
                className="h-8 text-xs font-mono"
                required
              />
            </div>
            <div className="space-y-1">
              <Label className="text-xs">{t("billing.bss_inv_due_date_label")}</Label>
              <Input
                type="date"
                value={dueDate}
                onChange={(e) => setDueDate(e.target.value)}
                className="h-8 text-xs font-mono"
              />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <Label className="text-xs">{t("billing.bss_inv_discount_label")}</Label>
              <Input
                type="number"
                min={0}
                step="any"
                value={discountAmount}
                onChange={(e) => setDiscountAmount(e.target.value)}
                placeholder="0"
                className="h-8 text-xs font-mono"
              />
            </div>
            <div className="space-y-1">
              <Label className="text-xs">{t("billing.bss_inv_late_fee_label")}</Label>
              <Input
                type="number"
                min={0}
                step="any"
                value={lateFeeAmount}
                onChange={(e) => setLateFeeAmount(e.target.value)}
                placeholder="0"
                className="h-8 text-xs font-mono"
              />
            </div>
          </div>
          <div className="space-y-1">
            <Label className="text-xs">{t("common.notes")}</Label>
            <Textarea rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} className="text-xs" />
          </div>
          <DialogFooter className="gap-2 pt-2">
            <Button type="button" size="sm" variant="outline" onClick={() => onOpenChange(false)} className="h-7 px-2.5 text-xs font-medium">
              {t("common.cancel")}
            </Button>
            <Button type="submit" size="sm" disabled={isSubmitting || !subscriptionId} className="h-7 px-2.5 text-xs font-medium gap-1.5">
              {isSubmitting && <Loader2 className="size-3.5 animate-spin" />}
              {t("common.save")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function RecordManualPaymentModal({
  invoice,
  onClose,
  isSubmitting,
  onSubmit,
}: {
  invoice: SubscriberInvoiceRecord | null;
  onClose: () => void;
  isSubmitting: boolean;
  onSubmit: (invoiceId: string, payload: Record<string, unknown>) => void;
}) {
  const { t } = useTranslation();
  const [paymentMethod, setPaymentMethod] = React.useState("CASH");
  const [channelCode, setChannelCode] = React.useState("COUNTER");
  const [amount, setAmount] = React.useState("");
  const [referenceNote, setReferenceNote] = React.useState("");

  React.useEffect(() => {
    if (!invoice) return;
    setPaymentMethod("CASH");
    setChannelCode("COUNTER");
    setAmount(String(invoice.remainingAmount ?? invoice.totalAmount ?? 0));
    setReferenceNote("");
  }, [invoice]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!invoice) return;
    onSubmit(invoice.id, {
      paymentMethod,
      channelCode: channelCode.trim() || paymentMethod,
      amount: Number.parseFloat(amount) || invoice.remainingAmount,
      referenceNote: referenceNote.trim() || null,
    });
  };

  return (
    <Dialog open={Boolean(invoice)} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-md border-border bg-card">
        <form onSubmit={handleSubmit} className="space-y-3.5">
          <DialogHeader>
            <DialogTitle className="text-sm font-semibold">{t("billing.bss_pay_modal_title")}</DialogTitle>
            <DialogDescription className="text-xs">
              {t("billing.bss_pay_modal_desc", { invoice: invoice?.invoiceNumber || "" })}
            </DialogDescription>
          </DialogHeader>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <Label className="text-xs">{t("billing.bss_pay_method_label")}</Label>
              <Select
                value={paymentMethod}
                onValueChange={(v) => {
                  setPaymentMethod(v);
                  setChannelCode(v === "CASH" ? "COUNTER" : "BCA_TRANSFER");
                }}
              >
                <SelectTrigger className="h-8 text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="CASH" className="text-xs">CASH</SelectItem>
                  <SelectItem value="BANK_TRANSFER" className="text-xs">BANK_TRANSFER</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1">
              <Label className="text-xs">{t("billing.bss_pay_channel_label")}</Label>
              <Input value={channelCode} onChange={(e) => setChannelCode(e.target.value)} className="h-8 text-xs font-mono" />
            </div>
          </div>
          <div className="space-y-1">
            <Label className="text-xs">{t("billing.bss_pay_amount_label")}</Label>
            <Input
              type="number"
              min={1}
              max={invoice ? Number(invoice.remainingAmount ?? invoice.totalAmount ?? 0) || undefined : undefined}
              step="any"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              className="h-8 text-xs font-mono"
              required
            />
          </div>
          <div className="space-y-1">
            <Label className="text-xs">{t("billing.bss_pay_note_label")}</Label>
            <Textarea rows={2} value={referenceNote} onChange={(e) => setReferenceNote(e.target.value)} className="text-xs" />
          </div>
          <DialogFooter className="gap-2 pt-2">
            <Button type="button" size="sm" variant="outline" onClick={onClose} className="h-7 px-2.5 text-xs font-medium">
              {t("common.cancel")}
            </Button>
            <Button type="submit" size="sm" disabled={isSubmitting} className="h-7 px-2.5 text-xs font-medium gap-1.5">
              {isSubmitting && <Loader2 className="size-3.5 animate-spin" />}
              {t("billing.bss_inv_action_pay")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function VoidInvoiceDialog({
  invoice,
  onClose,
  isSubmitting,
  onConfirm,
}: {
  invoice: SubscriberInvoiceRecord | null;
  onClose: () => void;
  isSubmitting: boolean;
  onConfirm: (id: string) => void;
}) {
  const { t } = useTranslation();
  return (
    <Dialog open={Boolean(invoice)} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-md border-border bg-card">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-sm font-semibold text-foreground">
            <AlertTriangle className="size-4 text-destructive" />
            {t("billing.bss_inv_void_confirm_title")}
          </DialogTitle>
          <DialogDescription className="text-xs leading-relaxed">
            {t("billing.bss_inv_void_confirm_desc", { invoice: invoice?.invoiceNumber || "" })}
          </DialogDescription>
        </DialogHeader>
        <DialogFooter className="gap-2 pt-2">
          <Button type="button" size="sm" variant="outline" onClick={onClose} disabled={isSubmitting} className="h-7 px-2.5 text-xs font-medium">
            {t("common.cancel")}
          </Button>
          <Button
            type="button"
            size="sm"
            variant="destructive"
            disabled={isSubmitting}
            onClick={() => invoice && onConfirm(invoice.id)}
            className="h-7 px-2.5 text-xs font-medium gap-1.5"
          >
            {isSubmitting && <Loader2 className="size-3.5 animate-spin" />}
            {t("billing.bss_inv_action_void")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
