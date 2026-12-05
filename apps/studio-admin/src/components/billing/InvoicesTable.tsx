import * as React from "react";
import {
  Button,
  DataTable,
  DataTableColumnHeader,
  type ColumnDef,
} from "@k2net/ui";
import { useTranslation } from "@k2net/i18n";
import { Receipt, ExternalLink, Check, Ban } from "lucide-react";
import { LifecycleStatusBadge } from "@/components/common/LifecycleStatusBadge";
import { formatIdr } from "@/lib/formatters";
import type { BillingInvoiceItem } from "@/hooks/useBillingInvoices";

export interface InvoicesTableProps {
  invoices: BillingInvoiceItem[];
  isLoading: boolean;
  onSettle: (inv: BillingInvoiceItem) => void;
  onCancel: (inv: BillingInvoiceItem) => void;
}

export function InvoicesTable({
  invoices,
  isLoading,
  onSettle,
  onCancel,
}: InvoicesTableProps) {
  const { t } = useTranslation();

  const columns = React.useMemo<ColumnDef<BillingInvoiceItem, unknown>[]>(
    () => [
      {
        accessorKey: "invoiceNumber",
        header: ({ column }) => (
          <DataTableColumnHeader column={column} title={t("billing.th_invoice_num")} />
        ),
        cell: ({ row }) => (
          <span className="font-mono font-medium text-foreground">
            {row.original.invoiceNumber}
          </span>
        ),
      },
      {
        accessorKey: "organizationName",
        header: ({ column }) => (
          <DataTableColumnHeader column={column} title={t("billing.th_tenant")} />
        ),
        cell: ({ row }) => {
          const inv = row.original;
          return (
            <div className="flex flex-col">
              <span className="font-medium text-foreground">
                {inv.organizationName || "—"}
              </span>
              {inv.organizationSlug && (
                <span className="text-[10px] font-mono text-muted-foreground">
                  {inv.organizationSlug}
                </span>
              )}
            </div>
          );
        },
      },
      {
        accessorKey: "description",
        enableSorting: false,
        header: ({ column }) => (
          <DataTableColumnHeader column={column} title={t("billing.form_description")} />
        ),
        cell: ({ row }) => (
          <span className="text-muted-foreground block max-w-[200px] truncate">
            {row.original.description || "—"}
          </span>
        ),
      },
      {
        accessorKey: "amount",
        header: ({ column }) => (
          <DataTableColumnHeader column={column} title={t("billing.th_amount")} />
        ),
        cell: ({ row }) => (
          <span className="font-mono font-semibold text-foreground">
            {formatIdr(Number(row.original.amount))}
          </span>
        ),
      },
      {
        accessorKey: "dueDate",
        header: ({ column }) => (
          <DataTableColumnHeader column={column} title={t("billing.th_due_date")} />
        ),
        cell: ({ row }) => {
          const inv = row.original;
          const isOverdue =
            inv.status === "PENDING" &&
            inv.dueDate &&
            new Date(inv.dueDate).getTime() < Date.now();
          return (
            <div className="flex flex-col">
              <span
                className={`font-mono ${isOverdue ? "text-destructive font-medium" : "text-muted-foreground"}`}
              >
                {inv.dueDate ? new Date(inv.dueDate).toLocaleDateString() : "—"}
              </span>
              {inv.paidAt && (
                <span className="text-[10px] text-primary font-mono">
                  {new Date(inv.paidAt).toLocaleDateString()}
                </span>
              )}
            </div>
          );
        },
      },
      {
        accessorKey: "paymentMethod",
        enableSorting: false,
        header: ({ column }) => (
          <DataTableColumnHeader column={column} title={t("billing.th_method")} />
        ),
        cell: ({ row }) => {
          const inv = row.original;
          return (
            <span className="text-[11px] font-mono text-muted-foreground">
              {inv.paymentMethod || "—"}
              {inv.paymentChannel ? ` (${inv.paymentChannel})` : ""}
            </span>
          );
        },
      },
      {
        accessorKey: "status",
        header: ({ column }) => (
          <DataTableColumnHeader column={column} title={t("billing.th_status")} />
        ),
        cell: ({ row }) => {
          const inv = row.original;
          const isOverdue =
            inv.status === "PENDING" &&
            inv.dueDate &&
            new Date(inv.dueDate).getTime() < Date.now();
          const displayStatus = isOverdue ? "OVERDUE" : inv.status;
          return <LifecycleStatusBadge status={displayStatus} size="xs" />;
        },
      },
      {
        id: "actions",
        enableSorting: false,
        header: ({ column }) => (
          <DataTableColumnHeader
            column={column}
            title={t("billing.th_actions")}
            className="justify-end"
          />
        ),
        cell: ({ row }) => {
          const inv = row.original;
          const isOverdue =
            inv.status === "PENDING" &&
            inv.dueDate &&
            new Date(inv.dueDate).getTime() < Date.now();
          const displayStatus = isOverdue ? "OVERDUE" : inv.status;
          return (
            <div className="flex items-center justify-end gap-1.5">
              {inv.externalInvoiceUrl && (
                <a
                  href={inv.externalInvoiceUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center justify-center h-6 px-2 text-[11px] font-medium rounded border border-border bg-background hover:bg-muted text-muted-foreground hover:text-foreground transition-all gap-1"
                  title={t("billing.action_pay_link")}
                >
                  <ExternalLink className="size-3" />
                  <span>{t("billing.action_pay_link")}</span>
                </a>
              )}

              {(inv.status === "PENDING" || displayStatus === "OVERDUE") && (
                <>
                  <Button
                    variant="outline"
                    size="xs"
                    onClick={() => onSettle(inv)}
                    className="h-6 px-2 text-[11px] font-medium border-primary/40 text-primary hover:bg-primary/10 gap-1"
                  >
                    <Check className="size-3" />
                    <span>{t("billing.action_settle")}</span>
                  </Button>

                  <Button
                    variant="outline"
                    size="xs"
                    onClick={() => onCancel(inv)}
                    className="h-6 px-2 text-[11px] font-medium border-destructive/40 text-destructive hover:bg-destructive/10 gap-1"
                  >
                    <Ban className="size-3" />
                    <span>{t("billing.action_cancel")}</span>
                  </Button>
                </>
              )}
            </div>
          );
        },
      },
    ],
    [t, onSettle, onCancel]
  );

  return (
    <DataTable
      columns={columns}
      data={invoices}
      isLoading={isLoading}
      skeletonRowCount={6}
      density="compact"
      stickyHeader
      showPagination
      pageSize={10}
      emptyState={{
        icon: <Receipt className="size-6 opacity-40" />,
        title: t("billing.empty_invoices"),
      }}
    />
  );
}
