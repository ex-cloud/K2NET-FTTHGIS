import * as React from "react";
import { useNavigate } from "@tanstack/react-router";
import type { ColumnDef } from "@tanstack/react-table";
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "@k2net/i18n";
import {
  Badge,
  Button,
  DataTable,
  DataTableColumnHeader,
  EnterpriseCommandCenterShell,
  EnterpriseKpiGrid,
  EnterpriseToolbar,
  RichKpiCard,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@k2net/ui";
import { ArrowUpRight, KeyRound, Lock, ShieldCheck, Sliders } from "lucide-react";
import { apiClient } from "../../../lib/api-client";

interface RolePermission {
  id: number;
  code: string;
  name?: string;
}

interface TenantRoleItem {
  id: number;
  name: string;
  displayName?: string;
  code?: string;
  description?: string;
  scope?: string;
  isSystemRole?: boolean;
  isSystem?: boolean;
  systemRole?: boolean;
  permissions?: RolePermission[];
}

type TypeFilter = "ALL" | "CORE" | "CUSTOM";

function isCoreRole(role: TenantRoleItem): boolean {
  return Boolean(role.isSystemRole || role.isSystem || role.systemRole);
}

export function UserRolesPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();

  const [searchQuery, setSearchQuery] = React.useState("");
  const [typeFilter, setTypeFilter] = React.useState<TypeFilter>("ALL");
  const [compactView, setCompactView] = React.useState(false);

  const { data: roles = [], isLoading, isFetching, refetch } = useQuery<TenantRoleItem[]>({
    queryKey: ["project-tenant-roles"],
    queryFn: async () => {
      const res = await apiClient<TenantRoleItem[]>("/api/v1/roles?scope=TENANT");
      return Array.isArray(res) ? res : [];
    },
    staleTime: 60 * 1000,
  });

  const filteredRoles = React.useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return roles.filter((role) => {
      const core = isCoreRole(role);
      if (typeFilter === "CORE" && !core) return false;
      if (typeFilter === "CUSTOM" && core) return false;
      if (!q) return true;
      return (
        (role.name || "").toLowerCase().includes(q) ||
        (role.displayName || "").toLowerCase().includes(q) ||
        (role.code || "").toLowerCase().includes(q) ||
        (role.description || "").toLowerCase().includes(q)
      );
    });
  }, [roles, searchQuery, typeFilter]);

  const stats = React.useMemo(() => {
    const total = roles.length;
    const core = roles.filter(isCoreRole).length;
    const custom = Math.max(0, total - core);
    const permSet = new Set<string>();
    roles.forEach((r) => {
      (r.permissions || []).forEach((p) => {
        if (p?.code) permSet.add(p.code);
      });
    });
    return { total, core, custom, uniquePermissions: permSet.size };
  }, [roles]);

  const columns = React.useMemo<ColumnDef<TenantRoleItem>[]>(
    () => [
      {
        accessorKey: "name",
        header: ({ column }) => (
          <DataTableColumnHeader column={column} title={t("projects.roles_col_role")} />
        ),
        cell: ({ row }) => (
          <div className="min-w-0">
            <span className="text-xs font-semibold text-foreground block truncate">
              {row.original.displayName || row.original.name}
            </span>
            <span className="font-mono text-[11px] text-muted-foreground block truncate">
              {row.original.code || row.original.name}
            </span>
          </div>
        ),
      },
      {
        id: "classification",
        header: () => <span>{t("projects.roles_col_type")}</span>,
        cell: ({ row }) => (
          <Badge variant="outline" className="text-[10px] font-mono uppercase">
            {isCoreRole(row.original)
              ? t("projects.roles_type_core")
              : t("projects.roles_type_custom")}
          </Badge>
        ),
      },
      {
        id: "permissionsCount",
        header: () => <span>{t("projects.roles_col_permissions")}</span>,
        cell: ({ row }) => (
          <Badge variant="secondary" className="text-[10px] font-mono">
            {t("projects.roles_permissions_count", {
              count: row.original.permissions?.length ?? 0,
            })}
          </Badge>
        ),
      },
      {
        accessorKey: "description",
        header: () => <span>{t("projects.roles_col_description")}</span>,
        cell: ({ row }) => (
          <span className="text-xs text-muted-foreground max-w-md truncate block">
            {row.original.description || t("team.abac_desc")}
          </span>
        ),
      },
    ],
    [t]
  );

  const hasActiveFilters = Boolean(searchQuery.trim()) || typeFilter !== "ALL";

  return (
    <EnterpriseCommandCenterShell
      icon={<ShieldCheck className="size-5" />}
      title={t("security.roles_matrix")}
      description={t("projects.roles_subtitle")}
      compactView={compactView}
      metaChips={[
        { label: t("projects.roles_kpi_total"), count: stats.total },
        { label: t("projects.roles_kpi_core"), count: stats.core, variant: "muted" },
      ]}
      kpiGrid={
        <EnterpriseKpiGrid columns={4}>
          <RichKpiCard
            title={t("projects.roles_kpi_total")}
            value={isLoading ? "..." : stats.total}
            description={t("projects.roles_kpi_total_sub")}
            icon={<ShieldCheck className="size-3.5" />}
          />
          <RichKpiCard
            title={t("projects.roles_kpi_core")}
            value={isLoading ? "..." : stats.core}
            description={t("projects.roles_kpi_core_sub")}
            icon={<Lock className="size-3.5" />}
          />
          <RichKpiCard
            title={t("projects.roles_kpi_custom")}
            value={isLoading ? "..." : stats.custom}
            description={t("projects.roles_kpi_custom_sub")}
            icon={<Sliders className="size-3.5" />}
          />
          <RichKpiCard
            title={t("projects.roles_kpi_permissions")}
            value={isLoading ? "..." : stats.uniquePermissions}
            description={t("projects.roles_kpi_permissions_sub")}
            icon={<KeyRound className="size-3.5" />}
          />
        </EnterpriseKpiGrid>
      }
      toolbar={
        <EnterpriseToolbar
          searchValue={searchQuery}
          onSearchChange={setSearchQuery}
          searchPlaceholder={t("projects.roles_search_placeholder")}
          clearSearchLabel={t("common.clear_search")}
          hasActiveFilters={hasActiveFilters}
          onResetFilters={() => {
            setSearchQuery("");
            setTypeFilter("ALL");
          }}
          resetLabel={t("common.reset")}
          compactView={compactView}
          onToggleCompactView={() => setCompactView((prev) => !prev)}
          compactViewLabel={
            compactView ? t("common.show_kpi_strip") : t("common.hide_kpi_strip")
          }
          onRefresh={() => void refetch()}
          isRefreshing={isFetching}
          refreshLabel={t("common.refresh")}
          filters={
            <Select
              value={typeFilter}
              onValueChange={(v) => setTypeFilter(v as TypeFilter)}
            >
              <SelectTrigger className="h-7 w-[150px] text-xs bg-card border-border/80">
                <SelectValue />
              </SelectTrigger>
              <SelectContent className="bg-popover border-border text-foreground text-xs">
                <SelectItem value="ALL">{t("projects.roles_all_types")}</SelectItem>
                <SelectItem value="CORE">{t("projects.roles_type_core")}</SelectItem>
                <SelectItem value="CUSTOM">{t("projects.roles_type_custom")}</SelectItem>
              </SelectContent>
            </Select>
          }
          primaryAction={
            <Button
              size="sm"
              onClick={() => navigate({ to: "/team/roles" })}
              className="gap-1.5"
            >
              <span>{t("projects.roles_manage_cta")}</span>
              <ArrowUpRight className="size-3.5" />
            </Button>
          }
        />
      }
    >
      <DataTable
        columns={columns}
        data={filteredRoles}
        isLoading={isLoading}
        density="compact"
        showPagination={filteredRoles.length > 15}
        pageSize={15}
        containerClassName="border-0 rounded-none shadow-none bg-transparent"
        emptyState={{
          icon: <ShieldCheck className="size-6 text-muted-foreground/60" />,
          title: t("common.no_results"),
          description: t("projects.roles_subtitle"),
        }}
      />
    </EnterpriseCommandCenterShell>
  );
}
