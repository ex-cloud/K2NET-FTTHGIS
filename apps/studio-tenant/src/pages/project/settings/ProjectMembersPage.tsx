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
import { ArrowUpRight, CheckCircle2, Shield, ShieldCheck, Users } from "lucide-react";
import { apiClient } from "../../../lib/api-client";
import { useTenantInfo } from "../../../hooks/useTenantInfo";

interface OrgMemberRecord {
  id: string;
  userId?: string;
  username?: string;
  email: string;
  fullName?: string;
  jobTitle?: string;
  roleName?: string;
  roleDisplayName?: string;
  roleCode?: string;
  status?: string;
  mfaEnabled?: boolean;
  lastLoginAt?: string;
  lastLoginIp?: string;
}

export function ProjectMembersPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { slug } = useTenantInfo();

  const [searchQuery, setSearchQuery] = React.useState("");
  const [roleFilter, setRoleFilter] = React.useState("ALL");
  const [compactView, setCompactView] = React.useState(false);

  const { data: members = [], isLoading, isFetching, refetch } = useQuery<OrgMemberRecord[]>({
    queryKey: ["project-org-members", slug],
    enabled: Boolean(slug),
    queryFn: async () => {
      const res = await apiClient<OrgMemberRecord[]>(
        `/api/v1/organizations/${encodeURIComponent(slug)}/members`
      );
      return Array.isArray(res) ? res : [];
    },
    staleTime: 30 * 1000,
  });

  const roleOptions = React.useMemo(() => {
    const unique = new Set<string>();
    members.forEach((m) => {
      const label = m.roleDisplayName || m.roleName;
      if (label) unique.add(label);
    });
    return Array.from(unique).sort();
  }, [members]);

  const filteredMembers = React.useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return members.filter((m) => {
      const roleLabel = m.roleDisplayName || m.roleName || "";
      if (roleFilter !== "ALL" && roleLabel !== roleFilter) return false;
      if (!q) return true;
      return (
        (m.fullName || "").toLowerCase().includes(q) ||
        (m.username || "").toLowerCase().includes(q) ||
        (m.email || "").toLowerCase().includes(q) ||
        roleLabel.toLowerCase().includes(q) ||
        (m.roleCode || "").toLowerCase().includes(q)
      );
    });
  }, [members, searchQuery, roleFilter]);

  const stats = React.useMemo(() => {
    const total = members.length;
    const active = members.filter((m) => (m.status || "ACTIVE").toUpperCase() === "ACTIVE").length;
    const mfaCount = members.filter((m) => Boolean(m.mfaEnabled)).length;
    return { total, active, mfaCount, distinctRoles: roleOptions.length };
  }, [members, roleOptions]);

  const columns = React.useMemo<ColumnDef<OrgMemberRecord>[]>(
    () => [
      {
        accessorKey: "fullName",
        header: ({ column }) => (
          <DataTableColumnHeader column={column} title={t("projects.members_col_staff")} />
        ),
        cell: ({ row }) => (
          <div className="min-w-0">
            <span className="text-xs font-semibold text-foreground block truncate">
              {row.original.fullName || row.original.username || row.original.email}
            </span>
            <span className="font-mono text-[11px] text-muted-foreground block truncate">
              {row.original.email}
            </span>
          </div>
        ),
      },
      {
        accessorKey: "roleName",
        header: ({ column }) => (
          <DataTableColumnHeader column={column} title={t("projects.member_role")} />
        ),
        cell: ({ row }) => (
          <Badge variant="outline" className="text-[10px] font-mono uppercase">
            {row.original.roleDisplayName || row.original.roleName || "MEMBER"}
            {row.original.roleCode ? ` (${row.original.roleCode})` : ""}
          </Badge>
        ),
      },
      {
        id: "mfa",
        header: () => <span>{t("projects.members_col_mfa")}</span>,
        cell: ({ row }) => (
          <Badge
            variant={row.original.mfaEnabled ? "outline" : "secondary"}
            className="text-[10px] font-mono uppercase"
          >
            {row.original.mfaEnabled
              ? t("projects.members_mfa_enabled")
              : t("projects.members_mfa_disabled")}
          </Badge>
        ),
      },
      {
        accessorKey: "status",
        header: ({ column }) => (
          <DataTableColumnHeader column={column} title={t("common.status")} />
        ),
        cell: ({ row }) => (
          <Badge variant="outline" className="text-[10px] font-mono uppercase">
            {row.original.status || "ACTIVE"}
          </Badge>
        ),
      },
      {
        accessorKey: "lastLoginAt",
        header: () => <span>{t("projects.members_col_last_login")}</span>,
        cell: ({ row }) => (
          <div className="text-[11px] text-muted-foreground font-mono">
            {row.original.lastLoginAt
              ? new Date(row.original.lastLoginAt).toLocaleDateString()
              : "—"}
          </div>
        ),
      },
    ],
    [t]
  );

  const hasActiveFilters = Boolean(searchQuery.trim()) || roleFilter !== "ALL";

  return (
    <EnterpriseCommandCenterShell
      icon={<Users className="size-5" />}
      title={t("projects.members_title")}
      description={t("projects.members_subtitle")}
      compactView={compactView}
      metaChips={[
        { label: t("projects.members_kpi_active"), count: stats.active },
        { label: t("projects.members_kpi_total"), count: stats.total, variant: "muted" },
      ]}
      kpiGrid={
        <EnterpriseKpiGrid columns={4}>
          <RichKpiCard
            title={t("projects.members_kpi_total")}
            value={isLoading ? "..." : stats.total}
            description={t("projects.members_kpi_total_sub")}
            icon={<Users className="size-3.5" />}
          />
          <RichKpiCard
            title={t("projects.members_kpi_active")}
            value={isLoading ? "..." : stats.active}
            description={t("projects.members_kpi_active_sub")}
            icon={<CheckCircle2 className="size-3.5" />}
          />
          <RichKpiCard
            title={t("projects.members_kpi_mfa")}
            value={isLoading ? "..." : stats.mfaCount}
            description={t("projects.members_kpi_mfa_sub")}
            icon={<ShieldCheck className="size-3.5" />}
          />
          <RichKpiCard
            title={t("projects.members_kpi_roles")}
            value={isLoading ? "..." : stats.distinctRoles}
            description={t("projects.members_kpi_roles_sub")}
            icon={<Shield className="size-3.5" />}
          />
        </EnterpriseKpiGrid>
      }
      toolbar={
        <EnterpriseToolbar
          searchValue={searchQuery}
          onSearchChange={setSearchQuery}
          searchPlaceholder={t("projects.members_search_placeholder")}
          clearSearchLabel={t("common.clear_search")}
          hasActiveFilters={hasActiveFilters}
          onResetFilters={() => {
            setSearchQuery("");
            setRoleFilter("ALL");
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
            <Select value={roleFilter} onValueChange={setRoleFilter}>
              <SelectTrigger className="h-7 w-[150px] text-xs bg-card border-border/80">
                <SelectValue />
              </SelectTrigger>
              <SelectContent className="bg-popover border-border text-foreground text-xs">
                <SelectItem value="ALL">{t("projects.members_all_roles")}</SelectItem>
                {roleOptions.map((r) => (
                  <SelectItem key={r} value={r}>
                    {r}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          }
          primaryAction={
            <Button
              size="sm"
              onClick={() => navigate({ to: "/team/members" })}
              className="gap-1.5"
            >
              <span>{t("projects.members_manage_cta")}</span>
              <ArrowUpRight className="size-3.5" />
            </Button>
          }
        />
      }
    >
      <DataTable
        columns={columns}
        data={filteredMembers}
        isLoading={isLoading}
        density="compact"
        showPagination={filteredMembers.length > 15}
        pageSize={15}
        containerClassName="border-0 rounded-none shadow-none bg-transparent"
        emptyState={{
          icon: <Users className="size-6 text-muted-foreground/60" />,
          title: t("common.no_results"),
          description: t("projects.members_subtitle"),
        }}
      />
    </EnterpriseCommandCenterShell>
  );
}
