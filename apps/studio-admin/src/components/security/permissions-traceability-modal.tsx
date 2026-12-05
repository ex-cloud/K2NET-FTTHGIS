import { useMemo } from "react";
import { Code2 } from "lucide-react";
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DataTable,
  DataTableColumnHeader,
  type ColumnDef,
} from "@k2net/ui";
import { useTranslation } from "@k2net/i18n";
import type { PermissionUsageResponse } from "./permissions-types";

type PermissionUsageRow = PermissionUsageResponse["usages"][number];

interface TraceabilityModalProps {
  code: string | null;
  data: PermissionUsageResponse | null;
  loading: boolean;
  onClose: () => void;
}

export function TraceabilityModal({ code, data, loading, onClose }: TraceabilityModalProps) {
  const { t } = useTranslation();

  const columns = useMemo<ColumnDef<PermissionUsageRow, unknown>[]>(
    () => [
      {
        accessorKey: "path",
        header: ({ column }) => (
          <DataTableColumnHeader column={column} title="HTTP & Path" />
        ),
        cell: ({ row }) => {
          const u = row.original;
          return (
            <div>
              <span className="font-bold text-sky-400 font-mono text-[10px] mr-1.5 px-1.5 py-0.5 rounded bg-sky-500/10 border border-sky-500/20">
                {u.httpMethod}
              </span>
              <span className="font-mono text-foreground">{u.path}</span>
            </div>
          );
        },
      },
      {
        accessorKey: "controller",
        header: ({ column }) => (
          <DataTableColumnHeader column={column} title="Controller & Method" />
        ),
        cell: ({ row }) => {
          const u = row.original;
          return (
            <span className="font-mono text-muted-foreground">
              <span className="text-foreground font-medium">{u.controller}</span>.{u.method}()
            </span>
          );
        },
      },
      {
        accessorKey: "authorizationExpression",
        enableSorting: false,
        header: ({ column }) => (
          <DataTableColumnHeader column={column} title="Otorisasi (SpEL)" />
        ),
        cell: ({ row }) => (
          <span className="font-mono text-[10px] text-muted-foreground break-all">
            {row.original.authorizationExpression}
          </span>
        ),
      },
    ],
    []
  );

  if (!code) return null;

  return (
    <Dialog open={!!code} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-2xl bg-card border-border">
        <DialogHeader>
          <div className="flex items-center gap-3 mb-2">
            <div className="p-2 rounded-full bg-sky-500/10 text-sky-400">
              <Code2 className="w-5 h-5" />
            </div>
            <div>
              <DialogTitle className="text-lg font-bold tracking-tight text-foreground flex items-center gap-2">
                Traceability Endpoint
                <code className="text-xs font-mono text-sky-400 bg-sky-500/15 px-2 py-0.5 rounded border border-sky-500/30">
                  {code}
                </code>
              </DialogTitle>
              <DialogDescription className="text-xs text-muted-foreground">
                Daftar endpoint controller backend yang diproteksi oleh kode hak akses ini.
              </DialogDescription>
            </div>
          </div>
        </DialogHeader>

        <div className="my-2 max-h-[380px] overflow-y-auto custom-scrollbar">
          <DataTable
            columns={columns}
            data={data?.usages ?? []}
            isLoading={loading}
            skeletonRowCount={4}
            density="compact"
            stickyHeader
            showPagination={(data?.usages?.length ?? 0) > 10}
            pageSize={10}
            emptyState={{
              title: "Belum Digunakan (Dead Entry)",
              description:
                "Permission ini belum diterapkan pada anotasi @PreAuthorize di controller backend manapun.",
            }}
          />
        </div>

        <DialogFooter>
          <Button variant="outline" size="sm" onClick={onClose} className="border-border">
            {t("common.close")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
