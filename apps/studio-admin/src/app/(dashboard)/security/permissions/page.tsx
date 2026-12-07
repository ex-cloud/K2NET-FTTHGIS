import { useState, useEffect, useCallback, useMemo } from "react";
import { Shield } from "lucide-react";
import {
  Card,
  EnterpriseCommandCenterShell,
  EnterpriseKpiGrid,
  useViewMode,
  type EnterpriseCommandCenterMetaChip,
} from "@k2net/ui";
import { useSession } from "@/lib/auth-compat";
import { toast } from "sonner";
import { SystemSecurityWrapper } from "@/components/page-guards/system-security-wrapper";
import { GovernanceHealthBanner } from "@/components/governance-health-banner";
import {
  type Permission,
  type NewPermissionForm,
  type PermissionUsageResponse,
} from "@/components/security/permissions-types";
import {
  PermissionsToolbar,
  type PermissionViewMode,
} from "@/components/security/permissions-toolbar";
import { PermissionsGroupList } from "@/components/security/permissions-group-list";
import { PermissionsTableView } from "@/components/security/permissions-table-view";
import { TraceabilityModal } from "@/components/security/permissions-traceability-modal";
import { CreatePermissionDialog } from "@/components/security/permissions-create-dialog";
import { DeleteConfirmDialog } from "@/components/security/permissions-delete-dialog";
import { useTranslation } from "@k2net/i18n";

export function normalizeModuleName(moduleName?: string): string {
  const clean = (moduleName || "other").trim().toLowerCase();
  if (clean === "customers") return "customer";
  if (clean === "integrations") return "integration";
  if (clean === "organizations") return "organization";
  if (clean === "roles") return "security";
  if (clean === "tenants") return "system";
  return clean;
}

function groupByModule(permissions: Permission[]) {
  return permissions.reduce<Record<string, Permission[]>>((acc, p) => {
    const key = normalizeModuleName(p.module);
    (acc[key] = acc[key] || []).push(p);
    return acc;
  }, {});
}

export default function PermissionsPage() {
  const { t } = useTranslation();
  const { data: session } = useSession();

  const [permissions, setPermissions] = useState<Permission[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);

  // Filter & layout state
  const [search, setSearch] = useState("");
  const [scopeFilter, setScopeFilter] = useState<string>("ALL");
  const [compactView, setCompactView] = useState(false);
  const [viewMode, setViewMode] = useViewMode<PermissionViewMode>({
    storageKey: "k2net.view.admin.permissions",
    defaultMode: "table",
    allowedModes: ["table", "card"] as const,
    queryParam: "view",
  });

  // Dialog state
  const [showDialog, setShowDialog] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<Permission | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Traceability Modal state
  const [selectedUsageCode, setSelectedUsageCode] = useState<string | null>(null);
  const [usageData, setUsageData] = useState<PermissionUsageResponse | null>(null);
  const [loadingUsage, setLoadingUsage] = useState(false);

  // Form state
  const [form, setForm] = useState<NewPermissionForm>({
    code: "",
    name: "",
    description: "",
    module: "",
    scope: "TENANT",
  });

  const fetchPermissions = useCallback(
    async (silent = false) => {
      if (!session?.accessToken) return;
      if (!silent) setIsLoading(true);
      else setIsRefreshing(true);
      try {
        const res = await fetch("/api/v1/roles/permissions", {
          headers: { Authorization: `Bearer ${session.accessToken}` },
        });
        if (!res.ok) throw new Error(t("security.failed_load_permissions"));
        const data: Permission[] = await res.json();
        setPermissions(data);
      } catch (err) {
        toast.error(err instanceof Error ? err.message : t("common.error"));
      } finally {
        setIsLoading(false);
        setIsRefreshing(false);
      }
    },
    [session?.accessToken, t]
  );

  useEffect(() => {
    fetchPermissions();
  }, [fetchPermissions]);

  const fetchUsages = useCallback(
    async (code: string) => {
      setSelectedUsageCode(code);
      setLoadingUsage(true);
      try {
        const res = await fetch(
          `/api/v1/security/permissions/${encodeURIComponent(code)}/usages`,
          {
            headers: { Authorization: `Bearer ${session?.accessToken}` },
          }
        );
        if (!res.ok) throw new Error(t("security.failed_load_endpoint_trace"));
        const data: PermissionUsageResponse = await res.json();
        setUsageData(data);
      } catch {
        toast.error(t("security.failed_load_endpoint_trace"));
      } finally {
        setLoadingUsage(false);
      }
    },
    [session?.accessToken, t]
  );

  async function handleCreate() {
    if (!form.code.trim() || !form.name.trim() || !form.module.trim()) {
      toast.error(t("common.required"));
      return;
    }
    setIsSubmitting(true);
    try {
      const res = await fetch("/api/v1/roles/permissions", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${session?.accessToken}`,
        },
        body: JSON.stringify(form),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.message || t("security.failed_create_permission"));
      }
      toast.success(t("security.permission_created_success", { code: form.code }));
      setShowDialog(false);
      setForm({ code: "", name: "", description: "", module: "", scope: "TENANT" });
      await fetchPermissions(true);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t("common.error"));
    } finally {
      setIsSubmitting(false);
    }
  }

  async function handleDelete() {
    if (!deleteTarget) return;
    setIsSubmitting(true);
    try {
      const res = await fetch(`/api/v1/roles/permissions/${deleteTarget.id}`, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${session?.accessToken}` },
      });
      if (!res.ok) throw new Error(t("security.failed_delete_permission"));
      toast.success(t("security.permission_deleted_success", { code: deleteTarget.code }));
      setDeleteTarget(null);
      await fetchPermissions(true);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t("common.error"));
    } finally {
      setIsSubmitting(false);
    }
  }

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return permissions.filter((p) => {
      const matchSearch =
        !q ||
        p.code.toLowerCase().includes(q) ||
        p.name.toLowerCase().includes(q) ||
        p.module.toLowerCase().includes(q);
      const matchScope = scopeFilter === "ALL" || p.scope === scopeFilter;
      return matchSearch && matchScope;
    });
  }, [permissions, search, scopeFilter]);

  const grouped = useMemo(() => groupByModule(filtered), [filtered]);
  const moduleKeys = useMemo(() => Object.keys(grouped).sort(), [grouped]);

  const scopePermissions = useMemo(() => {
    if (scopeFilter === "ALL") return permissions;
    return permissions.filter((p) => p.scope === scopeFilter);
  }, [permissions, scopeFilter]);

  const activeModulesCount = useMemo(
    () => Object.keys(groupByModule(scopePermissions)).length,
    [scopePermissions]
  );

  const systemCount = useMemo(
    () => permissions.filter((p) => p.scope === "SYSTEM").length,
    [permissions]
  );
  const tenantCount = useMemo(
    () => permissions.filter((p) => p.scope === "TENANT").length,
    [permissions]
  );

  const metaChips = useMemo<EnterpriseCommandCenterMetaChip[]>(
    () => [
      { label: t("security.perm_stat_total"), count: permissions.length },
      { label: t("security.perm_stat_modules"), count: activeModulesCount },
      { label: t("security.perm_stat_system"), count: systemCount },
      { label: t("security.perm_stat_tenant"), count: tenantCount },
    ],
    [t, permissions.length, activeModulesCount, systemCount, tenantCount]
  );

  const stats = useMemo(
    () => [
      {
        label: t("security.perm_stat_total"),
        value: scopeFilter === "ALL" ? permissions.length : scopePermissions.length,
        color: "text-foreground",
      },
      {
        label: t("security.perm_stat_modules"),
        value: activeModulesCount,
        color: "text-primary",
      },
      {
        label: t("security.perm_stat_system"),
        value: systemCount,
        color: "text-primary",
      },
      {
        label: t("security.perm_stat_tenant"),
        value: tenantCount,
        color: "text-primary",
      },
    ],
    [
      t,
      permissions.length,
      scopeFilter,
      scopePermissions.length,
      activeModulesCount,
      systemCount,
      tenantCount,
    ]
  );

  return (
    <SystemSecurityWrapper>
      <EnterpriseCommandCenterShell
        title={t("security.permissions_title")}
        description={t("security.roles_matrix_subtitle")}
        icon={<Shield className="h-5 w-5 text-primary" />}
        metaChips={metaChips}
        compactView={compactView}
        kpiGrid={
          <div className="space-y-4">
            <GovernanceHealthBanner onSelectPermission={(code) => setSearch(code)} />
            <EnterpriseKpiGrid columns={4}>
              {stats.map((stat) => (
                <Card
                  key={stat.label}
                  glowingEffect
                  className="rounded-xl border border-border bg-card/60 backdrop-blur-md p-4"
                >
                  <p className="text-xs text-foreground/75 dark:text-muted-foreground mb-1">
                    {stat.label}
                  </p>
                  <p className={`text-2xl font-bold font-mono ${stat.color}`}>
                    {stat.value}
                  </p>
                </Card>
              ))}
            </EnterpriseKpiGrid>
          </div>
        }
        toolbar={
          <PermissionsToolbar
            onRefresh={() => fetchPermissions(true)}
            isRefreshing={isRefreshing}
            onOpenCreate={() => setShowDialog(true)}
            search={search}
            onSearchChange={setSearch}
            scopeFilter={scopeFilter}
            onScopeFilterChange={setScopeFilter}
            compactView={compactView}
            onToggleCompactView={() => setCompactView((prev) => !prev)}
            viewMode={viewMode}
            onViewModeChange={setViewMode}
          />
        }
      >
        {viewMode === "table" ? (
          <PermissionsTableView
            permissions={filtered}
            isLoading={isLoading}
            normalizeModule={normalizeModuleName}
            onDelete={(p) => setDeleteTarget(p)}
            onViewUsages={fetchUsages}
          />
        ) : (
          <div className="p-4 md:p-6">
            <PermissionsGroupList
              isLoading={isLoading}
              moduleKeys={moduleKeys}
              grouped={grouped}
              onDelete={(p) => setDeleteTarget(p)}
              onViewUsages={fetchUsages}
            />
          </div>
        )}
      </EnterpriseCommandCenterShell>

      {/* Dialogs */}
      {showDialog && (
        <CreatePermissionDialog
          form={form}
          setForm={setForm}
          onClose={() => setShowDialog(false)}
          onSubmit={handleCreate}
          isSubmitting={isSubmitting}
        />
      )}

      {deleteTarget && (
        <DeleteConfirmDialog
          permission={deleteTarget}
          onClose={() => setDeleteTarget(null)}
          onConfirm={handleDelete}
          isSubmitting={isSubmitting}
        />
      )}

      <TraceabilityModal
        code={selectedUsageCode}
        data={usageData}
        loading={loadingUsage}
        onClose={() => setSelectedUsageCode(null)}
      />
    </SystemSecurityWrapper>
  );
}
