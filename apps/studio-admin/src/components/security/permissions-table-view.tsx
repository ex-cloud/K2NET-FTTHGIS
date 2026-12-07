import * as React from "react";
import type { ColumnDef } from "@tanstack/react-table";
import {
  ActionTooltip,
  Badge,
  Button,
  DataTable,
  DataTableColumnHeader,
} from "@k2net/ui";
import { useTranslation } from "@k2net/i18n";
import { toast } from "sonner";
import { Code2, Copy, ExternalLink, Shield, Trash2 } from "lucide-react";
import { usePermissions } from "@/hooks/use-permissions";
import { type Permission, scopeBadge } from "./permissions-types";

interface PermissionsTableViewProps {
  permissions: Permission[];
  isLoading: boolean;
  normalizeModule: (moduleName?: string) => string;
  onDelete: (permission: Permission) => void;
  onViewUsages: (code: string) => void;
}

export function PermissionsTableView({
  permissions,
  isLoading,
  normalizeModule,
  onDelete,
  onViewUsages,
}: PermissionsTableViewProps) {
  const { t } = useTranslation();
  const { canAccess } = usePermissions();
  const canManageSecurity = canAccess("system.security.manage");

  const handleCopyCode = React.useCallback(
    (code: string) => {
      navigator.clipboard.writeText(code);
      toast.success(`"${code}" ${t("common.copied")}`);
    },
    [t]
  );

  const columns = React.useMemo<ColumnDef<Permission>[]>(
    () => [
      {
        accessorKey: "code",
        header: ({ column }) => (
          <DataTableColumnHeader column={column} title={t("security.perm_col_code")} />
        ),
        cell: ({ row }) => {
          const p = row.original;
          return (
            <ActionTooltip label={t("security.perm_trace_tooltip")}>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onViewUsages(p.code);
                }}
                className="inline-flex items-center gap-1.5 text-xs font-mono text-sky-400 bg-sky-500/10 hover:bg-sky-500/20 px-2 py-0.5 rounded border border-sky-500/20 transition-colors cursor-pointer"
              >
                <span>{p.code}</span>
                <ExternalLink className="size-3 opacity-70" />
              </button>
            </ActionTooltip>
          );
        },
      },
      {
        accessorKey: "name",
        header: ({ column }) => (
          <DataTableColumnHeader column={column} title={t("security.perm_col_name")} />
        ),
        cell: ({ row }) => {
          const p = row.original;
          return (
            <div className="min-w-[200px] max-w-md space-y-0.5">
              <p className="text-xs font-medium text-foreground">{p.name}</p>
              {p.description && (
                <p className="text-[11px] text-muted-foreground line-clamp-1">
                  {p.description}
                </p>
              )}
            </div>
          );
        },
      },
      {
        accessorKey: "module",
        header: ({ column }) => (
          <DataTableColumnHeader column={column} title={t("security.perm_col_module")} />
        ),
        cell: ({ row }) => (
          <Badge variant="outline" className="text-[10px] font-mono capitalize">
            {normalizeModule(row.original.module)}
          </Badge>
        ),
      },
      {
        accessorKey: "scope",
        header: ({ column }) => (
          <DataTableColumnHeader column={column} title={t("security.perm_col_scope")} />
        ),
        cell: ({ row }) => (
          <span
            className={`inline-flex items-center text-[10px] font-medium px-2 py-0.5 rounded-full ${scopeBadge(
              row.original.scope
            )}`}
          >
            {row.original.scope}
          </span>
        ),
      },
      {
        id: "actions",
        header: () => <div className="text-right">{t("common.actions")}</div>,
        cell: ({ row }) => {
          const p = row.original;
          return (
            <div className="flex items-center justify-end gap-1">
              <ActionTooltip label={t("security.perm_trace_tooltip")}>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-xs"
                  onClick={(e) => {
                    e.stopPropagation();
                    onViewUsages(p.code);
                  }}
                >
                  <Code2 className="size-3" />
                </Button>
              </ActionTooltip>
              <ActionTooltip label={t("common.copy")}>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-xs"
                  onClick={(e) => {
                    e.stopPropagation();
                    handleCopyCode(p.code);
                  }}
                >
                  <Copy className="size-3" />
                </Button>
              </ActionTooltip>
              {canManageSecurity && (
                <ActionTooltip label={t("security.delete_permission")}>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-xs"
                    onClick={(e) => {
                      e.stopPropagation();
                      onDelete(p);
                    }}
                    className="text-destructive hover:text-destructive"
                  >
                    <Trash2 className="size-3" />
                  </Button>
                </ActionTooltip>
              )}
            </div>
          );
        },
      },
    ],
    [t, normalizeModule, onViewUsages, handleCopyCode, canManageSecurity, onDelete]
  );

  return (
    <DataTable
      columns={columns}
      data={permissions}
      isLoading={isLoading}
      density="compact"
      showPagination
      pageSize={15}
      onRowClick={(p) => onViewUsages(p.code)}
      containerClassName="border-0 rounded-none shadow-none bg-transparent"
      emptyState={{
        icon: <Shield className="size-8 text-muted-foreground/50" />,
        title: t("security.no_permission_match"),
        description: t("security.roles_matrix_subtitle"),
      }}
    />
  );
}
