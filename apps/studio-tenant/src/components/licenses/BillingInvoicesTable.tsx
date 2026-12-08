import * as React from "react";
import type { ColumnDef } from "@tanstack/react-table";
import {
  Badge,
  Button,
  DataTable,
  DataTableColumnHeader,
} from "@k2net/ui";
import { useTranslation } from "@k2net/i18n";
import {
  ExternalLink,
  CheckCircle,
  Clock,
  AlertTriangle,
  FileText,
  FileDown,
} from "lucide-react";
import { toast } from "sonner";
import type { BillingInvoiceItem } from "../../hooks/useTenantLicense";
import { generateInvoicePdf } from "../../lib/invoicePdfGenerator";

interface BillingInvoicesTableProps {
  invoices: BillingInvoiceItem[];
  isLoading: boolean;
  tenantSlug?: string;
  flush?: boolean;
}

export function BillingInvoicesTable({
  invoices,
  isLoading,
  tenantSlug,
  flush = false,
}: BillingInvoicesTableProps) {
  const { t, formatCurrency, formatDate } = useTranslation();

  const handleDownloadPdf = React.useCallback(
    (inv: BillingInvoiceItem) => {
      try {
        generateInvoicePdf(inv, { tenantSlug });
        toast.success(t("billing.pdf.download_success"));
      } catch (err) {
        console.error("Failed to generate invoice PDF:", err);
        toast.error(t("billing.pdf.download_error"));
      }
    },
    [t, tenantSlug]
  );

  const renderStatusBadge = React.useCallback(
    (status: BillingInvoiceItem["status"]) => {
      switch (status) {
        case "PAID":
          return (
            <Badge
              variant="outline"
              className="text-[10px] font-mono gap-1 h-5 bg-primary/10 text-primary border-primary/20"
            >
              <CheckCircle className="h-3 w-3" />
              {t("billing.status_paid")}
            </Badge>
          );
        case "PENDING":
          return (
            <Badge
              variant="outline"
              className="text-[10px] font-mono gap-1 h-5 border-border/80 bg-muted/30 text-foreground"
            >
              <Clock className="h-3 w-3 text-muted-foreground" />
              {t("common.pending")}
            </Badge>
          );
        case "OVERDUE":
          return (
            <Badge
              variant="outline"
              className="text-[10px] font-mono gap-1 h-5 border-destructive/40 bg-destructive/10 text-destructive"
            >
              <AlertTriangle className="h-3 w-3" />
              {t("common.warning")}
            </Badge>
          );
        default:
          return (
            <Badge
              variant="outline"
              className="text-[10px] font-mono h-5 border-border/60 text-muted-foreground"
            >
              {status}
            </Badge>
          );
      }
    },
    [t]
  );

  const columns = React.useMemo<ColumnDef<BillingInvoiceItem>[]>(
    () => [
      {
        accessorKey: "invoiceNumber",
        header: ({ column }) => (
          <DataTableColumnHeader
            column={column}
            title={t("license.tenant.invoice_number")}
          />
        ),
        cell: ({ row }) => (
          <span className="font-mono text-xs font-semibold text-foreground">
            {row.original.invoiceNumber}
          </span>
        ),
      },
      {
        accessorKey: "description",
        header: t("common.details"),
        cell: ({ row }) => (
          <span
            className="text-xs text-muted-foreground block max-w-xs truncate"
            title={row.original.description || undefined}
          >
            {row.original.description || "—"}
          </span>
        ),
      },
      {
        accessorKey: "amount",
        header: ({ column }) => (
          <DataTableColumnHeader
            column={column}
            title={t("license.tenant.invoice_amount")}
          />
        ),
        cell: ({ row }) => (
          <span className="font-mono text-xs font-semibold text-foreground">
            {formatCurrency(row.original.amount)}
          </span>
        ),
      },
      {
        accessorKey: "status",
        header: ({ column }) => (
          <DataTableColumnHeader
            column={column}
            title={t("license.tenant.invoice_status")}
          />
        ),
        cell: ({ row }) => renderStatusBadge(row.original.status),
      },
      {
        accessorKey: "dueDate",
        header: ({ column }) => (
          <DataTableColumnHeader
            column={column}
            title={t("license.tenant.invoice_due_date")}
          />
        ),
        cell: ({ row }) => (
          <span className="font-mono text-xs text-muted-foreground">
            {row.original.dueDate ? formatDate(row.original.dueDate) : "—"}
          </span>
        ),
      },
      {
        accessorKey: "paidAt",
        header: ({ column }) => (
          <DataTableColumnHeader
            column={column}
            title={t("license.tenant.invoice_paid_at")}
          />
        ),
        cell: ({ row }) => (
          <span className="font-mono text-xs text-muted-foreground">
            {row.original.paidAt ? formatDate(row.original.paidAt) : "—"}
          </span>
        ),
      },
      {
        id: "actions",
        header: () => <div className="text-right">{t("common.actions")}</div>,
        enableSorting: false,
        cell: ({ row }) => {
          const inv = row.original;
          const hasSafeExternalUrl = Boolean(
            inv.externalInvoiceUrl && /^https:\/\//i.test(inv.externalInvoiceUrl)
          );
          return (
            <div className="flex items-center justify-end gap-1.5">
              <Button
                size="xs"
                variant="outline"
                onClick={() => handleDownloadPdf(inv)}
                title={t("billing.download_pdf")}
                className="h-6 px-2 text-[11px] font-medium gap-1 rounded-md border-border/80 hover:bg-muted/40 cursor-pointer"
              >
                <FileDown className="h-3 w-3" />
                <span>{t("billing.download_pdf")}</span>
              </Button>
              {inv.status === "PENDING" && hasSafeExternalUrl ? (
                <Button
                  size="xs"
                  variant="default"
                  onClick={() =>
                    window.open(inv.externalInvoiceUrl!, "_blank", "noopener,noreferrer")
                  }
                  className="h-6 px-2 text-[11px] font-medium gap-1 rounded-md shadow-xs cursor-pointer"
                >
                  <ExternalLink className="h-3 w-3" />
                  <span>{t("license.tenant.invoice_action_pay")}</span>
                </Button>
              ) : hasSafeExternalUrl ? (
                <Button
                  size="xs"
                  variant="outline"
                  onClick={() =>
                    window.open(inv.externalInvoiceUrl!, "_blank", "noopener,noreferrer")
                  }
                  className="h-6 px-2 text-[11px] font-medium gap-1 rounded-md border-border/80 cursor-pointer"
                >
                  <ExternalLink className="h-3 w-3" />
                  <span>{t("license.tenant.invoice_action_view")}</span>
                </Button>
              ) : null}
            </div>
          );
        },
      },
    ],
    [t, formatCurrency, formatDate, renderStatusBadge, handleDownloadPdf]
  );

  return (
    <DataTable
      columns={columns}
      data={invoices}
      isLoading={isLoading}
      density="compact"
      showPagination={invoices.length > 10}
      pageSize={10}
      containerClassName={
        flush ? "border-0 rounded-none shadow-none bg-transparent" : undefined
      }
      emptyState={{
        icon: <FileText className="h-6 w-6 text-muted-foreground/50" />,
        title: t("license.tenant.no_invoices"),
      }}
    />
  );
}
