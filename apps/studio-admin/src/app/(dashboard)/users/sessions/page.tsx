import * as React from "react";
import type { ColumnDef } from "@tanstack/react-table";
import {
  History,
  Users,
  Globe,
  AppWindow,
  LogOut,
  ShieldAlert,
  Loader2,
} from "lucide-react";
import { toast } from "sonner";
import { useTranslation } from "@k2net/i18n";
import {
  ActionTooltip,
  Badge,
  Button,
  DataTable,
  DataTableColumnHeader,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  EnterpriseCommandCenterShell,
  EnterpriseKpiGrid,
  EnterpriseToolbar,
  RichKpiCard,
} from "@k2net/ui";
import { UserSessionPageWrapper } from "@/components/page-guards/user-session-page-wrapper";
import {
  useSecuritySettings,
  type ActiveSession,
} from "@/hooks/useSecuritySettings";
import { usePermissions } from "@/hooks/use-permissions";

function formatEpoch(epochMs: number): string {
  if (!epochMs) return "—";
  const ms = epochMs < 1e12 ? epochMs * 1000 : epochMs;
  const date = new Date(ms);
  if (isNaN(date.getTime())) return "—";
  return date.toLocaleString(undefined, {
    year: "numeric",
    month: "short",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}

export default function GlobalSessionsPage() {
  const { t } = useTranslation();
  const { canAccess, isSuperAdmin } = usePermissions();
  const canManageSecurity =
    canAccess("system.security.manage") || isSuperAdmin;

  const {
    sessions,
    loadingSessions,
    fetchingSessions,
    refetchSessions,
    revokeSession,
    isRevokingSession,
  } = useSecuritySettings();

  const [searchQuery, setSearchQuery] = React.useState("");
  const [selectedTenant, setSelectedTenant] = React.useState("ALL");
  const [compactView, setCompactView] = React.useState(false);
  const [sessionToRevoke, setSessionToRevoke] =
    React.useState<ActiveSession | null>(null);

  const tenantOptions = React.useMemo(() => {
    const set = new Set<string>();
    for (const s of sessions) {
      set.add(s.tenant || "PLATFORM");
    }
    return Array.from(set).sort();
  }, [sessions]);

  const filteredSessions = React.useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return sessions.filter((s) => {
      const tenantKey = s.tenant || "PLATFORM";
      if (selectedTenant !== "ALL" && tenantKey !== selectedTenant) {
        return false;
      }
      if (!q) return true;
      const inUser = (s.username || "").toLowerCase().includes(q);
      const inIp = (s.ipAddress || "").toLowerCase().includes(q);
      const inId = (s.id || "").toLowerCase().includes(q);
      const inTenant = (s.tenant || "").toLowerCase().includes(q);
      const inClients = (s.clients || []).some((c) =>
        c.toLowerCase().includes(q)
      );
      return inUser || inIp || inId || inTenant || inClients;
    });
  }, [sessions, searchQuery, selectedTenant]);

  const uniqueUsersCount = React.useMemo(
    () => new Set(sessions.map((s) => s.username).filter(Boolean)).size,
    [sessions]
  );

  const uniqueClientsCount = React.useMemo(
    () => new Set(sessions.flatMap((s) => s.clients || [])).size,
    [sessions]
  );

  const handleConfirmRevoke = async () => {
    if (!sessionToRevoke) return;
    try {
      await revokeSession(sessionToRevoke.id);
      toast.success(
        t("users.sessions_toast_revoked", {
          username: sessionToRevoke.username,
        })
      );
      setSessionToRevoke(null);
    } catch (err: unknown) {
      toast.error(
        err instanceof Error
          ? err.message
          : t("users.sessions_toast_revoke_failed")
      );
    }
  };

  const columns = React.useMemo<ColumnDef<ActiveSession>[]>(
    () => [
      {
        accessorKey: "username",
        header: ({ column }) => (
          <DataTableColumnHeader
            column={column}
            title={t("users.sessions_col_user")}
          />
        ),
        cell: ({ row }) => {
          const item = row.original;
          return (
            <div className="min-w-[180px]">
              <div className="text-xs font-semibold text-foreground">
                {item.username || "—"}
              </div>
              <code className="text-[10px] font-mono text-muted-foreground">
                {item.id}
              </code>
            </div>
          );
        },
      },
      {
        accessorKey: "tenant",
        header: ({ column }) => (
          <DataTableColumnHeader
            column={column}
            title={t("users.sessions_col_tenant")}
          />
        ),
        cell: ({ row }) => {
          const tenant = row.original.tenant;
          return (
            <Badge
              variant="outline"
              className="text-[10px] font-mono border-border text-foreground"
            >
              {tenant || t("users.sessions_platform_realm")}
            </Badge>
          );
        },
      },
      {
        accessorKey: "ipAddress",
        header: ({ column }) => (
          <DataTableColumnHeader
            column={column}
            title={t("users.sessions_col_ip")}
          />
        ),
        cell: ({ row }) => (
          <code className="text-xs font-mono text-foreground/90">
            {row.original.ipAddress || "—"}
          </code>
        ),
      },
      {
        id: "clients",
        header: () => <span>{t("users.sessions_col_clients")}</span>,
        cell: ({ row }) => {
          const clients = row.original.clients || [];
          if (clients.length === 0) {
            return <span className="text-xs text-muted-foreground">—</span>;
          }
          return (
            <div className="flex flex-wrap gap-1 max-w-[220px]">
              {clients.map((client) => (
                <Badge
                  key={client}
                  variant="secondary"
                  className="text-[10px] font-mono px-1.5 py-0"
                >
                  {client}
                </Badge>
              ))}
            </div>
          );
        },
      },
      {
        accessorKey: "start",
        header: ({ column }) => (
          <DataTableColumnHeader
            column={column}
            title={t("users.sessions_col_started")}
          />
        ),
        cell: ({ row }) => (
          <span className="text-xs font-mono text-muted-foreground whitespace-nowrap">
            {formatEpoch(row.original.start)}
          </span>
        ),
      },
      {
        accessorKey: "lastAccess",
        header: ({ column }) => (
          <DataTableColumnHeader
            column={column}
            title={t("users.sessions_col_last_access")}
          />
        ),
        cell: ({ row }) => (
          <span className="text-xs font-mono text-foreground whitespace-nowrap">
            {formatEpoch(row.original.lastAccess)}
          </span>
        ),
      },
      {
        id: "actions",
        header: () => (
          <div className="text-right">{t("common.actions")}</div>
        ),
        cell: ({ row }) => {
          const item = row.original;
          return (
            <div className="flex justify-end">
              <ActionTooltip
                label={
                  canManageSecurity
                    ? t("users.sessions_btn_revoke")
                    : t("users.sessions_read_only_tooltip")
                }
              >
                <Button
                  size="xs"
                  variant="outline"
                  disabled={!canManageSecurity || isRevokingSession}
                  onClick={() => setSessionToRevoke(item)}
                  className="h-6 px-2 text-[11px] gap-1 text-destructive border-destructive/30 hover:bg-destructive/10 cursor-pointer"
                >
                  <LogOut className="size-3" />
                  {t("users.sessions_btn_revoke")}
                </Button>
              </ActionTooltip>
            </div>
          );
        },
      },
    ],
    [t, canManageSecurity, isRevokingSession]
  );

  const hasActiveFilters = Boolean(
    searchQuery.trim() || selectedTenant !== "ALL"
  );

  return (
    <UserSessionPageWrapper>
      <EnterpriseCommandCenterShell
        icon={<History className="h-5 w-5" />}
        title={t("users.sessions_title")}
        description={t("users.sessions_subtitle")}
        compactView={compactView}
        metaChips={[
          { label: t("users.sessions_kpi_active"), count: sessions.length },
          { label: t("users.sessions_kpi_users"), count: uniqueUsersCount },
          {
            label: t("users.sessions_kpi_realms"),
            count: tenantOptions.length,
            variant: "muted",
          },
        ]}
        kpiGrid={
          <EnterpriseKpiGrid columns={4}>
            <RichKpiCard
              title={t("users.sessions_kpi_active")}
              icon={<History className="size-3.5" />}
              value={loadingSessions ? "..." : sessions.length}
              description={t("users.sessions_kpi_active_sub")}
            />
            <RichKpiCard
              title={t("users.sessions_kpi_users")}
              icon={<Users className="size-3.5" />}
              value={loadingSessions ? "..." : uniqueUsersCount}
              description={t("users.sessions_kpi_users_sub")}
            />
            <RichKpiCard
              title={t("users.sessions_kpi_realms")}
              icon={<Globe className="size-3.5" />}
              value={loadingSessions ? "..." : tenantOptions.length}
              description={t("users.sessions_kpi_realms_sub")}
            />
            <RichKpiCard
              title={t("users.sessions_kpi_clients")}
              icon={<AppWindow className="size-3.5" />}
              value={loadingSessions ? "..." : uniqueClientsCount}
              description={t("users.sessions_kpi_clients_sub")}
            />
          </EnterpriseKpiGrid>
        }
        toolbar={
          <EnterpriseToolbar
            searchValue={searchQuery}
            onSearchChange={setSearchQuery}
            searchPlaceholder={t("users.sessions_search_placeholder")}
            clearSearchLabel={t("common.clear_search")}
            hasActiveFilters={hasActiveFilters}
            onResetFilters={() => {
              setSearchQuery("");
              setSelectedTenant("ALL");
            }}
            resetLabel={t("common.reset")}
            compactView={compactView}
            onToggleCompactView={() => setCompactView((v) => !v)}
            compactViewLabel={
              compactView
                ? t("common.show_kpi_strip")
                : t("common.hide_kpi_strip")
            }
            onRefresh={() => {
              refetchSessions();
            }}
            isRefreshing={fetchingSessions}
            refreshLabel={t("common.refresh")}
            filters={
              <select
                value={selectedTenant}
                onChange={(e) => setSelectedTenant(e.target.value)}
                className="h-7 rounded-md border border-border/80 bg-card px-2.5 text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-primary font-medium cursor-pointer"
              >
                <option value="ALL">
                  {t("users.sessions_filter_all_tenants")}
                </option>
                {tenantOptions.map((tenant) => (
                  <option key={tenant} value={tenant}>
                    {tenant === "PLATFORM"
                      ? t("users.sessions_platform_realm")
                      : tenant}
                  </option>
                ))}
              </select>
            }
          />
        }
      >
        <DataTable
          columns={columns}
          data={filteredSessions}
          isLoading={loadingSessions}
          density="compact"
          showPagination
          pageSize={15}
          containerClassName="border-0 rounded-none shadow-none bg-transparent"
          emptyState={{
            icon: <History className="size-8 text-muted-foreground/50" />,
            title: t("users.sessions_empty_title"),
            description: t("users.sessions_empty_desc"),
          }}
        />
      </EnterpriseCommandCenterShell>

      <Dialog
        open={Boolean(sessionToRevoke)}
        onOpenChange={(open: boolean) => {
          if (!open) setSessionToRevoke(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-destructive">
              <ShieldAlert className="size-4" />
              {t("users.sessions_confirm_title")}
            </DialogTitle>
            <DialogDescription>
              {t("users.sessions_confirm_desc", {
                username: sessionToRevoke?.username || "",
                ip: sessionToRevoke?.ipAddress || "—",
              })}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              variant="outline"
              size="sm"
              disabled={isRevokingSession}
              onClick={() => setSessionToRevoke(null)}
            >
              {t("common.cancel")}
            </Button>
            <Button
              variant="destructive"
              size="sm"
              onClick={handleConfirmRevoke}
              disabled={isRevokingSession}
              className="gap-1.5"
            >
              {isRevokingSession && (
                <Loader2 className="size-3.5 animate-spin" />
              )}
              {t("users.sessions_confirm_btn")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </UserSessionPageWrapper>
  );
}
