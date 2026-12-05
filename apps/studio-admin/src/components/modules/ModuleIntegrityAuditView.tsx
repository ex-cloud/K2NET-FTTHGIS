import * as React from "react";
import type { ColumnDef } from "@tanstack/react-table";
import { Card, Button, Badge, DataTable, DataTableColumnHeader } from "@k2net/ui";
import { useTranslation } from "@k2net/i18n";
import { ShieldCheck, ShieldAlert, RefreshCw } from "lucide-react";
import type { PlatformModuleItem, OrphanAuditResult } from "@/hooks/usePlatformModules";

interface ModuleIntegrityAuditSummaryProps {
  modules: PlatformModuleItem[];
  audit?: OrphanAuditResult;
  isLoading: boolean;
  onRefresh: () => void;
}

export function ModuleIntegrityAuditSummary({
  modules,
  audit,
  isLoading,
  onRefresh,
}: ModuleIntegrityAuditSummaryProps) {
  const { t } = useTranslation();

  const orphanAlertCount =
    (audit?.orphanPermissions?.length || 0) + (audit?.unmappedModules?.length || 0);

  return (
    <div className="space-y-4">
      <Card className="p-4 border-border/80 bg-card/90 shadow-xs">
        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
          <div className="flex items-center gap-3.5">
            <div
              className={`flex h-10 w-10 items-center justify-center rounded-xl border shrink-0 ${
                orphanAlertCount === 0
                  ? "bg-primary/10 text-primary border-primary/20"
                  : "bg-destructive/10 text-destructive border-destructive/20"
              }`}
            >
              {orphanAlertCount === 0 ? (
                <ShieldCheck className="h-5 w-5" />
              ) : (
                <ShieldAlert className="h-5 w-5" />
              )}
            </div>
            <div className="space-y-0.5">
              <h3 className="text-sm font-bold text-foreground">
                {orphanAlertCount === 0
                  ? t("modules.audit_healthy_title")
                  : t("modules.kpi_discrepancy")}
              </h3>
              <p className="text-xs text-muted-foreground">
                {orphanAlertCount === 0
                  ? t("modules.audit_healthy_desc")
                  : `${orphanAlertCount} issues detected across modules & permissions.`}
              </p>
            </div>
          </div>

          <Button
            variant="outline"
            size="sm"
            onClick={onRefresh}
            disabled={isLoading}
            className="gap-1.5 text-xs h-7 px-2.5 font-medium shrink-0"
          >
            <RefreshCw className={`size-3.5 ${isLoading ? "animate-spin" : ""}`} />
            {t("modules.action_refresh")}
          </Button>
        </div>
      </Card>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <Card className="p-4 border-border/80 bg-card/60">
          <span className="text-xs text-muted-foreground font-medium block mb-1">
            Registered Platform Modules
          </span>
          <span className="text-2xl font-bold font-mono text-foreground">
            {audit?.registeredModuleCount ?? modules.length}
          </span>
          <span className="text-[10px] text-muted-foreground block mt-1">
            Canonical SSOT in platform_modules
          </span>
        </Card>

        <Card className="p-4 border-border/80 bg-card/60">
          <span className="text-xs text-muted-foreground font-medium block mb-1">
            Live PostgreSQL Permissions
          </span>
          <span className="text-2xl font-bold font-mono text-foreground">
            {audit?.livePermissionCount ?? 0}
          </span>
          <span className="text-[10px] text-muted-foreground block mt-1">
            Granular PBAC entries verified
          </span>
        </Card>

        <Card className="p-4 border-border/80 bg-card/60">
          <span className="text-xs text-muted-foreground font-medium block mb-1">
            Orphan Discrepancies
          </span>
          <span
            className={`text-2xl font-bold font-mono ${
              orphanAlertCount === 0 ? "text-primary" : "text-destructive"
            }`}
          >
            {orphanAlertCount}
          </span>
          <span className="text-[10px] text-muted-foreground block mt-1">
            Unregistered modules or unmapped codes
          </span>
        </Card>
      </div>
    </div>
  );
}

interface ModuleIntegrityAuditViewProps {
  modules: PlatformModuleItem[];
  isLoading: boolean;
}

export function ModuleIntegrityAuditView({
  modules,
  isLoading,
}: ModuleIntegrityAuditViewProps) {
  const { t } = useTranslation();

  const columns = React.useMemo<ColumnDef<PlatformModuleItem>[]>(
    () => [
      {
        accessorKey: "code",
        header: ({ column }) => (
          <DataTableColumnHeader column={column} title={t("modules.table_code")} />
        ),
        cell: ({ row }) => (
          <span className="px-1.5 py-0.5 rounded bg-muted/60 border border-border/80 font-mono font-semibold text-foreground text-[11px]">
            {row.original.code}
          </span>
        ),
      },
      {
        accessorKey: "name",
        header: ({ column }) => (
          <DataTableColumnHeader column={column} title={t("modules.table_name")} />
        ),
        cell: ({ row }) => (
          <span className="font-semibold text-foreground">{row.original.name}</span>
        ),
      },
      {
        accessorKey: "scope",
        header: ({ column }) => (
          <DataTableColumnHeader column={column} title={t("modules.table_scope")} />
        ),
        cell: ({ row }) => (
          <Badge
            variant={row.original.scope === "SYSTEM" ? "secondary" : "outline"}
            className="text-[10px]"
          >
            {row.original.scope}
          </Badge>
        ),
      },
      {
        id: "permissionsCount",
        accessorFn: (row) => row.permissions?.length ?? 0,
        header: ({ column }) => (
          <DataTableColumnHeader column={column} title={t("modules.table_permissions")} />
        ),
        cell: ({ row }) => (
          <span className="font-mono font-semibold text-foreground">
            {row.original.permissions?.length ?? 0}
          </span>
        ),
      },
      {
        id: "mappedCodes",
        header: "Mapped PBAC Codes",
        cell: ({ row }) => (
          <div className="flex flex-wrap gap-1 max-w-[500px]">
            {(row.original.permissions || []).map((p) => (
              <span
                key={p.code}
                className="px-1.5 py-0.5 rounded font-mono text-[10px] bg-muted/80 text-foreground border border-border/80"
              >
                {p.code}
              </span>
            ))}
          </div>
        ),
      },
    ],
    [t]
  );

  return (
    <DataTable
      columns={columns}
      data={modules}
      isLoading={isLoading}
      density="compact"
      showPagination
      pageSize={15}
      containerClassName="border-0 rounded-none shadow-none bg-transparent"
    />
  );
}
