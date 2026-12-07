import * as React from "react";
import { Users, UserPlus } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { useAuth } from "@k2net/auth/client";
import { useTranslation } from "@k2net/i18n";
import {
  ActionTooltip,
  Button,
  EnterpriseCommandCenterShell,
  EnterpriseToolbar,
  useViewMode,
} from "@k2net/ui";
import {
  useSearchParams,
  usePathname,
  useRouter,
} from "@/lib/navigation-compat";
import { UserStats } from "@/components/dashboard/users/user-stats";
import {
  UserTable,
  type UserPanelMode,
} from "@/components/dashboard/users/user-table";
import { UsersPageWrapper } from "@/components/page-guards/users-page-wrapper";
import { getUsers, getUserStats } from "@/lib/api/users";
import { usePermissions } from "@/hooks/use-permissions";
import { getBackendBaseUrl } from "@/lib/api-config";
import { httpClient } from "@/lib/httpClient";

type RoleOption = { id: string; label: string };
type LiveRoleRecord = { id: number; name: string; displayName?: string };

function buildSystemRoleOptions(
  liveSystemRoles: LiveRoleRecord[],
  t: ReturnType<typeof useTranslation>["t"]
): RoleOption[] {
  const baseRoles: RoleOption[] = [
    { id: "all", label: t("users.all_roles") },
    { id: "super_admin", label: t("users.role_super_admin") },
    { id: "system_support", label: t("users.role_system_support") },
    { id: "system_auditor", label: t("users.role_system_auditor") },
    { id: "account_manager", label: t("users.role_account_manager") },
  ];
  const seen = new Set(baseRoles.map((r) => r.id));
  for (const r of liveSystemRoles) {
    if (r.name && !seen.has(r.name)) {
      seen.add(r.name);
      baseRoles.push({
        id: r.name,
        label: r.displayName || r.name.toUpperCase(),
      });
    }
  }
  return baseRoles;
}

interface GlobalUsersToolbarProps {
  searchInput: string;
  onSearchChange: (val: string) => void;
  urlRole: string;
  urlStatus: string;
  roleOptions: RoleOption[];
  hasActiveFilters: boolean;
  onUpdateParam: (key: string, value: string) => void;
  onResetFilters: () => void;
  compactView: boolean;
  onToggleCompactView: () => void;
  viewMode: "table" | "card";
  onViewModeChange: (mode: "table" | "card") => void;
  isFetching: boolean;
  onRefresh: () => void;
  canInviteUsers: boolean;
  onOpenInvite: () => void;
}

function GlobalUsersToolbar({
  searchInput,
  onSearchChange,
  urlRole,
  urlStatus,
  roleOptions,
  hasActiveFilters,
  onUpdateParam,
  onResetFilters,
  compactView,
  onToggleCompactView,
  viewMode,
  onViewModeChange,
  isFetching,
  onRefresh,
  canInviteUsers,
  onOpenInvite,
}: GlobalUsersToolbarProps) {
  const { t } = useTranslation();

  return (
    <EnterpriseToolbar
      searchValue={searchInput}
      onSearchChange={onSearchChange}
      searchPlaceholder={t("users.filter_placeholder")}
      clearSearchLabel={t("common.clear_search")}
      hasActiveFilters={hasActiveFilters}
      onResetFilters={onResetFilters}
      resetLabel={t("common.reset")}
      compactView={compactView}
      onToggleCompactView={onToggleCompactView}
      compactViewLabel={
        compactView ? t("common.show_kpi_strip") : t("common.hide_kpi_strip")
      }
      viewMode={viewMode}
      onViewModeChange={onViewModeChange}
      viewModes={["table", "card"] as const}
      viewModeLabels={{
        table: t("common.view_mode_table"),
        card: t("common.view_mode_card"),
      }}
      onRefresh={onRefresh}
      isRefreshing={isFetching}
      refreshLabel={t("common.refresh")}
      filters={
        <>
          <select
            value={urlRole}
            onChange={(e) => onUpdateParam("role", e.target.value)}
            className="h-7 rounded-md border border-border/80 bg-card px-2.5 text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-primary font-medium cursor-pointer"
          >
            {roleOptions.map((r) => (
              <option key={r.id} value={r.id}>
                {r.label}
              </option>
            ))}
          </select>

          <select
            value={urlStatus}
            onChange={(e) => onUpdateParam("status", e.target.value)}
            className="h-7 rounded-md border border-border/80 bg-card px-2.5 text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-primary font-medium cursor-pointer"
          >
            <option value="all">{t("users.all_statuses")}</option>
            <option value="ACTIVE">{t("users.status_active")}</option>
            <option value="SUSPENDED">{t("users.status_suspended")}</option>
          </select>
        </>
      }
      primaryAction={
        canInviteUsers ? (
          <ActionTooltip label={t("users.invite_tooltip")} shortcut="C">
            <Button
              onClick={onOpenInvite}
              size="sm"
              className="h-7 px-2.5 text-xs font-medium gap-1.5 cursor-pointer"
            >
              <UserPlus className="size-3.5" />
              {t("users.add_user_button")}
            </Button>
          </ActionTooltip>
        ) : undefined
      }
    />
  );
}

const INVITE_PERMISSIONS = [
  "users.invite",
  "system.users.create",
  "users.manage",
  "system.users.manage",
  "system.security.manage",
] as const;

function useGlobalUsersFilters() {
  const searchParams = useSearchParams();
  const pathname = usePathname();
  const { replace } = useRouter();

  const page = Number(searchParams.get("page")) || 0;
  const urlSearch = searchParams.get("q") || "";
  const urlRole = searchParams.get("role") || "all";
  const urlStatus = searchParams.get("status") || "all";
  const urlOrg = searchParams.get("org") || "";

  const [searchInput, setSearchInput] = React.useState(urlSearch);

  React.useEffect(() => {
    setSearchInput(urlSearch);
  }, [urlSearch]);

  React.useEffect(() => {
    const timer = setTimeout(() => {
      if (searchInput === urlSearch) return;
      const params = new URLSearchParams(searchParams.toString());
      if (searchInput.trim()) {
        params.set("q", searchInput.trim());
      } else {
        params.delete("q");
      }
      params.set("page", "0");
      replace(`${pathname}?${params.toString()}`);
    }, 300);
    return () => clearTimeout(timer);
  }, [searchInput, urlSearch, searchParams, pathname, replace]);

  const updateParam = React.useCallback(
    (key: string, value: string) => {
      const params = new URLSearchParams(searchParams.toString());
      if (value && value !== "all") {
        params.set(key, value);
      } else {
        params.delete(key);
      }
      params.set("page", "0");
      replace(`${pathname}?${params.toString()}`);
    },
    [searchParams, pathname, replace]
  );

  const resetFilters = React.useCallback(() => {
    setSearchInput("");
    replace(pathname);
  }, [pathname, replace]);

  const activeRole = urlRole !== "all" ? urlRole : undefined;
  const activeStatus = urlStatus !== "all" ? urlStatus : undefined;
  const hasActiveFilters = Boolean(
    searchInput.trim() || activeRole || activeStatus || urlOrg
  );

  return {
    page,
    urlSearch,
    urlRole,
    urlStatus,
    urlOrg,
    activeRole,
    activeStatus,
    searchInput,
    setSearchInput,
    updateParam,
    resetFilters,
    hasActiveFilters,
  };
}

export default function GlobalUsersPage() {
  const { t } = useTranslation();
  const { token } = useAuth();
  const { canAccess, isSuperAdmin } = usePermissions();
  const filters = useGlobalUsersFilters();

  const [compactView, setCompactView] = React.useState(false);
  const [panelMode, setPanelMode] = React.useState<UserPanelMode>("list");

  const [viewMode, setViewMode] = useViewMode({
    storageKey: "k2net_view_admin_users",
    defaultMode: "table",
    allowedModes: ["table", "card"] as const,
  });

  const canInviteUsers =
    isSuperAdmin || INVITE_PERMISSIONS.some((perm) => canAccess(perm));

  const {
    data: usersData,
    isLoading: isUsersLoading,
    isFetching: isUsersFetching,
    refetch: refetchUsers,
  } = useQuery({
    queryKey: [
      "users",
      filters.page,
      filters.urlSearch,
      filters.activeRole,
      filters.activeStatus,
      filters.urlOrg || undefined,
      "platform",
      token,
    ],
    queryFn: () =>
      getUsers({
        page: filters.page,
        size: 10,
        search: filters.urlSearch || undefined,
        role: filters.activeRole,
        status: filters.activeStatus,
        org: filters.urlOrg || undefined,
        scope: "platform",
        token: token || "",
      }),
    enabled: !!token,
  });

  const {
    data: statsData,
    isLoading: isStatsLoading,
    refetch: refetchStats,
  } = useQuery({
    queryKey: ["userStats", token],
    queryFn: () => getUserStats(token || ""),
    enabled: !!token,
  });

  const { data: liveSystemRoles = [] } = useQuery<LiveRoleRecord[]>({
    queryKey: ["system-roles-filter", token],
    queryFn: async () => {
      if (!token) return [];
      const res = await httpClient(`${getBackendBaseUrl()}/roles?scope=SYSTEM`, {
        token,
      });
      return res.ok ? res.json() : [];
    },
    enabled: Boolean(token),
    staleTime: 60 * 1000,
  });

  const roleOptions = React.useMemo(
    () => buildSystemRoleOptions(liveSystemRoles, t),
    [liveSystemRoles, t]
  );

  const handleRefresh = () => {
    refetchUsers();
    refetchStats();
  };

  return (
    <UsersPageWrapper>
      <EnterpriseCommandCenterShell
        icon={<Users className="h-5 w-5" />}
        title={t("users.title")}
        description={t("users.subtitle")}
        compactView={compactView || panelMode !== "list"}
        metaChips={[
          {
            label: t("users.total_users"),
            count: statsData?.totalUsers ?? usersData?.totalElements ?? 0,
          },
          {
            label: t("users.active_now"),
            count: statsData?.activeUsers ?? 0,
          },
          {
            label: t("users.open_requests"),
            count: statsData?.pendingRequests ?? 0,
            variant: "muted",
          },
        ]}
        kpiGrid={
          <UserStats stats={statsData ?? null} loading={isStatsLoading} />
        }
        toolbar={
          panelMode === "list" ? (
            <GlobalUsersToolbar
              searchInput={filters.searchInput}
              onSearchChange={filters.setSearchInput}
              urlRole={filters.urlRole}
              urlStatus={filters.urlStatus}
              roleOptions={roleOptions}
              hasActiveFilters={filters.hasActiveFilters}
              onUpdateParam={filters.updateParam}
              onResetFilters={filters.resetFilters}
              compactView={compactView}
              onToggleCompactView={() => setCompactView((v) => !v)}
              viewMode={viewMode}
              onViewModeChange={setViewMode}
              isFetching={isUsersFetching}
              onRefresh={handleRefresh}
              canInviteUsers={canInviteUsers}
              onOpenInvite={() => setPanelMode("invite")}
            />
          ) : undefined
        }
      >
        <UserTable
          data={usersData ?? null}
          currentPage={filters.page}
          isGlobalView={true}
          token={token || undefined}
          displayMode={viewMode}
          panelMode={panelMode}
          onPanelModeChange={setPanelMode}
          isLoading={isUsersLoading}
        />
      </EnterpriseCommandCenterShell>
    </UsersPageWrapper>
  );
}
