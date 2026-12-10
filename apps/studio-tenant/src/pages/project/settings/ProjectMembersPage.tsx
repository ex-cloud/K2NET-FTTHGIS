import * as React from "react";
import { useNavigate, useParams } from "@tanstack/react-router";
import type { ColumnDef } from "@tanstack/react-table";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "@k2net/i18n";
import {
  Badge,
  Button,
  Card,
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
  Label,
  RichKpiCard,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Switch,
} from "@k2net/ui";
import {
  ArrowUpRight,
  Loader2,
  Lock,
  Shield,
  Trash2,
  UserCheck,
  UserPlus,
  Users,
} from "lucide-react";
import { toast } from "sonner";
import { apiClient } from "../../../lib/api-client";
import { useTenantInfo } from "../../../hooks/useTenantInfo";
import { usePermissions } from "../../../hooks/use-permissions";

interface ProjectMemberRecord {
  id: string;
  projectId: string;
  userId: string;
  username?: string;
  email: string;
  fullName?: string;
  roleId: number;
  roleName: string;
  roleDisplayName?: string;
  roleCode?: string;
  assignedAt?: string;
}

interface OrgStaffOption {
  id: string;
  userId?: string;
  email: string;
  fullName?: string;
  username?: string;
  status?: string;
}

interface TenantRoleOption {
  id: number;
  name: string;
  displayName?: string;
  code?: string;
  scope?: string;
}

function AssignProjectMemberDialog({
  open,
  onOpenChange,
  orgMembers,
  roles,
  assignedUserIds,
  isSubmitting,
  onAssign,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  orgMembers: OrgStaffOption[];
  roles: TenantRoleOption[];
  assignedUserIds: Set<string>;
  isSubmitting: boolean;
  onAssign: (userId: string, roleId: number) => void;
}) {
  const { t } = useTranslation();
  const [selectedUserId, setSelectedUserId] = React.useState("");
  const [selectedRoleId, setSelectedRoleId] = React.useState("");

  const availableStaff = React.useMemo(
    () =>
      orgMembers.filter((m) => {
        const uid = m.userId || m.id;
        return uid && !assignedUserIds.has(uid);
      }),
    [orgMembers, assignedUserIds]
  );

  React.useEffect(() => {
    if (!open) {
      setSelectedUserId("");
      setSelectedRoleId("");
    }
  }, [open]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedUserId || !selectedRoleId) return;
    onAssign(selectedUserId, Number(selectedRoleId));
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md border-border bg-card">
        <form onSubmit={handleSubmit} className="space-y-4">
          <DialogHeader>
            <DialogTitle>{t("projects.members_assign_title")}</DialogTitle>
            <DialogDescription>{t("projects.members_assign_desc")}</DialogDescription>
          </DialogHeader>

          <div className="space-y-1.5">
            <Label className="text-xs">{t("projects.members_select_staff")}</Label>
            <Select value={selectedUserId} onValueChange={setSelectedUserId}>
              <SelectTrigger className="h-8 text-xs">
                <SelectValue placeholder={t("projects.members_select_staff")} />
              </SelectTrigger>
              <SelectContent>
                {availableStaff.map((staff) => {
                  const uid = staff.userId || staff.id;
                  return (
                    <SelectItem key={uid} value={uid} className="text-xs">
                      {staff.fullName || staff.username || staff.email} ({staff.email})
                    </SelectItem>
                  );
                })}
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-1.5">
            <Label className="text-xs">{t("projects.members_select_role")}</Label>
            <Select value={selectedRoleId} onValueChange={setSelectedRoleId}>
              <SelectTrigger className="h-8 text-xs">
                <SelectValue placeholder={t("projects.members_select_role")} />
              </SelectTrigger>
              <SelectContent>
                {roles.map((role) => (
                  <SelectItem key={role.id} value={String(role.id)} className="text-xs">
                    {role.displayName || role.name}
                    {role.code ? ` (${role.code})` : ""}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <DialogFooter>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => onOpenChange(false)}
              className="h-7 px-2.5 text-xs font-medium"
            >
              {t("common.cancel")}
            </Button>
            <Button
              type="submit"
              size="sm"
              disabled={isSubmitting || !selectedUserId || !selectedRoleId}
              className="h-7 px-2.5 text-xs font-medium gap-1.5"
            >
              {isSubmitting && <Loader2 className="size-3.5 animate-spin" />}
              {t("projects.members_assign_btn")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function ProjectMembersPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { slug } = useTenantInfo();
  const { canAccess } = usePermissions();
  const canManage = canAccess("project.members.manage") || canAccess("members.manage");
  const params = useParams({ strict: false }) as { projectId?: string };
  const projectId = params?.projectId || "";

  const [searchQuery, setSearchQuery] = React.useState("");
  const [roleFilter, setRoleFilter] = React.useState("ALL");
  const [compactView, setCompactView] = React.useState(false);
  const [assignModalOpen, setAssignModalOpen] = React.useState(false);

  const membersKey = ["project-explicit-members", projectId];
  const isolationKey = ["project-isolation-mode", projectId];

  const {
    data: projectMembers = [],
    isLoading,
    isFetching,
    refetch,
  } = useQuery<ProjectMemberRecord[]>({
    queryKey: membersKey,
    enabled: Boolean(projectId),
    queryFn: async () => {
      const res = await apiClient<ProjectMemberRecord[]>(
        `/api/v1/projects/${encodeURIComponent(projectId)}/members`
      );
      return Array.isArray(res) ? res : [];
    },
    staleTime: 20 * 1000,
  });

  const { data: isolationData } = useQuery<{ strictProjectIsolation: boolean }>({
    queryKey: isolationKey,
    enabled: Boolean(projectId),
    queryFn: () =>
      apiClient<{ strictProjectIsolation: boolean }>(
        `/api/v1/projects/${encodeURIComponent(projectId)}/members/isolation-mode`
      ),
    staleTime: 30 * 1000,
  });

  const { data: orgMembers = [] } = useQuery<OrgStaffOption[]>({
    queryKey: ["project-org-staff-pool", slug],
    enabled: Boolean(slug),
    queryFn: async () => {
      const res = await apiClient<OrgStaffOption[]>(
        `/api/v1/organizations/${encodeURIComponent(slug)}/members`
      );
      return Array.isArray(res) ? res : [];
    },
    staleTime: 60 * 1000,
  });

  const { data: tenantRoles = [] } = useQuery<TenantRoleOption[]>({
    queryKey: ["project-tenant-roles-options"],
    queryFn: async () => {
      const res = await apiClient<TenantRoleOption[]>("/api/v1/roles?scope=TENANT");
      return Array.isArray(res) ? res : [];
    },
    staleTime: 60 * 1000,
  });

  const assignMutation = useMutation({
    mutationFn: ({ userId, roleId }: { userId: string; roleId: number }) =>
      apiClient(`/api/v1/projects/${encodeURIComponent(projectId)}/members`, {
        method: "POST",
        body: JSON.stringify({ userId, roleId }),
      }),
    onSuccess: () => {
      setAssignModalOpen(false);
      toast.success(t("projects.members_assigned_success"));
      void queryClient.invalidateQueries({ queryKey: membersKey });
    },
    onError: (err: unknown) => {
      toast.error((err as Error)?.message || t("common.error_occurred"));
    },
  });

  const updateRoleMutation = useMutation({
    mutationFn: ({ memberId, roleId }: { memberId: string; roleId: number }) =>
      apiClient(`/api/v1/projects/${encodeURIComponent(projectId)}/members/${memberId}`, {
        method: "PUT",
        body: JSON.stringify({ roleId }),
      }),
    onSuccess: () => {
      toast.success(t("projects.members_role_updated"));
      void queryClient.invalidateQueries({ queryKey: membersKey });
    },
    onError: (err: unknown) => {
      toast.error((err as Error)?.message || t("common.error_occurred"));
    },
  });

  const removeMutation = useMutation({
    mutationFn: (memberId: string) =>
      apiClient(`/api/v1/projects/${encodeURIComponent(projectId)}/members/${memberId}`, {
        method: "DELETE",
      }),
    onSuccess: () => {
      toast.success(t("projects.members_removed_success"));
      void queryClient.invalidateQueries({ queryKey: membersKey });
    },
    onError: (err: unknown) => {
      toast.error((err as Error)?.message || t("common.error_occurred"));
    },
  });

  const isolationMutation = useMutation({
    mutationFn: (strictProjectIsolation: boolean) =>
      apiClient(`/api/v1/projects/${encodeURIComponent(projectId)}/members/isolation-mode`, {
        method: "PUT",
        body: JSON.stringify({ strictProjectIsolation }),
      }),
    onSuccess: (_, strictEnabled) => {
      toast.success(
        strictEnabled
          ? t("projects.members_strict_enabled_toast")
          : t("projects.members_strict_disabled_toast")
      );
      void queryClient.invalidateQueries({ queryKey: isolationKey });
    },
    onError: (err: unknown) => {
      toast.error((err as Error)?.message || t("common.error_occurred"));
    },
  });

  const strictIsolation = Boolean(isolationData?.strictProjectIsolation);

  const assignedUserIds = React.useMemo(
    () => new Set(projectMembers.map((m) => m.userId)),
    [projectMembers]
  );

  const roleOptions = React.useMemo(() => {
    const unique = new Set<string>();
    projectMembers.forEach((m) => {
      const label = m.roleDisplayName || m.roleName;
      if (label) unique.add(label);
    });
    return Array.from(unique).sort();
  }, [projectMembers]);

  const filteredMembers = React.useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return projectMembers.filter((m) => {
      const roleLabel = m.roleDisplayName || m.roleName || "";
      if (roleFilter !== "ALL" && roleLabel !== roleFilter) return false;
      if (!q) return true;
      return (
        (m.fullName || "").toLowerCase().includes(q) ||
        (m.username || "").toLowerCase().includes(q) ||
        (m.email || "").toLowerCase().includes(q) ||
        roleLabel.toLowerCase().includes(q)
      );
    });
  }, [projectMembers, searchQuery, roleFilter]);

  const columns = React.useMemo<ColumnDef<ProjectMemberRecord>[]>(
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
        cell: ({ row }) =>
          canManage && tenantRoles.length > 0 ? (
            <Select
              value={String(row.original.roleId)}
              onValueChange={(val) =>
                updateRoleMutation.mutate({ memberId: row.original.id, roleId: Number(val) })
              }
              disabled={updateRoleMutation.isPending}
            >
              <SelectTrigger className="h-6 w-[180px] text-[11px]">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {tenantRoles.map((r) => (
                  <SelectItem key={r.id} value={String(r.id)} className="text-xs">
                    {r.displayName || r.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          ) : (
            <Badge variant="outline" className="text-[10px] font-mono uppercase">
              {row.original.roleDisplayName || row.original.roleName}
            </Badge>
          ),
      },
      {
        accessorKey: "assignedAt",
        header: () => <span>{t("projects.members_col_assigned_at")}</span>,
        cell: ({ row }) => (
          <span className="text-[11px] font-mono text-muted-foreground">
            {row.original.assignedAt
              ? new Date(row.original.assignedAt).toLocaleDateString()
              : "—"}
          </span>
        ),
      },
      {
        id: "actions",
        header: () => <div className="text-right">{t("common.actions")}</div>,
        cell: ({ row }) =>
          canManage ? (
            <div className="flex justify-end">
              <Button
                size="xs"
                variant="ghost"
                className="text-destructive"
                disabled={removeMutation.isPending}
                onClick={() => removeMutation.mutate(row.original.id)}
                aria-label={t("projects.remove_member")}
              >
                <Trash2 className="size-3" />
              </Button>
            </div>
          ) : null,
      },
    ],
    [canManage, removeMutation, t, tenantRoles, updateRoleMutation]
  );

  return (
    <>
      <EnterpriseCommandCenterShell
        icon={<Users className="size-5" />}
        title={t("projects.members_title")}
        description={t("projects.members_subtitle")}
        compactView={compactView}
        metaChips={[
          { label: t("projects.members_project_assigned_kpi"), count: projectMembers.length },
          { label: t("projects.members_org_pool_kpi"), count: orgMembers.length, variant: "muted" },
        ]}
        kpiGrid={
          <div className="space-y-4">
            <EnterpriseKpiGrid columns={4}>
              <RichKpiCard
                title={t("projects.members_project_assigned_kpi")}
                value={isLoading ? "..." : projectMembers.length}
                description={t("projects.members_project_assigned_sub")}
                icon={<UserCheck className="size-3.5" />}
              />
              <RichKpiCard
                title={t("projects.members_org_pool_kpi")}
                value={orgMembers.length}
                description={t("projects.members_org_pool_sub")}
                icon={<Users className="size-3.5" />}
              />
              <RichKpiCard
                title={t("projects.members_kpi_roles")}
                value={roleOptions.length}
                description={t("projects.members_kpi_roles_sub")}
                icon={<Shield className="size-3.5" />}
              />
              <RichKpiCard
                title={t("projects.members_isolation_mode_kpi")}
                value={
                  strictIsolation
                    ? t("projects.members_isolation_strict")
                    : t("projects.members_isolation_open")
                }
                description={
                  strictIsolation
                    ? t("projects.members_isolation_strict_sub")
                    : t("projects.members_isolation_open_sub")
                }
                icon={<Lock className="size-3.5" />}
              />
            </EnterpriseKpiGrid>

            <Card className="p-4 border-border/60 bg-card flex flex-wrap items-center justify-between gap-4">
              <div className="space-y-0.5 max-w-2xl">
                <div className="flex items-center gap-2">
                  <Lock className="size-3.5 text-primary" />
                  <h4 className="text-xs font-semibold text-foreground">
                    {t("projects.members_strict_title")}
                  </h4>
                  <Badge variant={strictIsolation ? "secondary" : "outline"} className="text-[10px] font-mono">
                    {strictIsolation
                      ? t("projects.members_isolation_strict")
                      : t("projects.members_isolation_open")}
                  </Badge>
                </div>
                <p className="text-xs text-muted-foreground">
                  {t("projects.members_strict_desc")}
                </p>
              </div>
              <Switch
                checked={strictIsolation}
                disabled={!canManage || isolationMutation.isPending}
                onCheckedChange={(checked) => isolationMutation.mutate(checked)}
              />
            </Card>
          </div>
        }
        toolbar={
          <EnterpriseToolbar
            searchValue={searchQuery}
            onSearchChange={setSearchQuery}
            searchPlaceholder={t("projects.members_search_placeholder")}
            compactView={compactView}
            onToggleCompactView={() => setCompactView((v) => !v)}
            onRefresh={() => void refetch()}
            isRefreshing={isFetching}
            filters={
              <Select value={roleFilter} onValueChange={setRoleFilter}>
                <SelectTrigger className="h-7 w-[150px] text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="ALL" className="text-xs">
                    {t("projects.members_all_roles")}
                  </SelectItem>
                  {roleOptions.map((r) => (
                    <SelectItem key={r} value={r} className="text-xs">
                      {r}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            }
            secondaryActions={
              <Button
                size="sm"
                variant="outline"
                onClick={() => void navigate({ to: "/team/members" })}
                className="h-7 px-2.5 text-xs font-medium gap-1.5"
              >
                {t("projects.members_manage_cta")}
                <ArrowUpRight className="size-3.5" />
              </Button>
            }
            primaryAction={
              canManage ? (
                <Button
                  size="sm"
                  onClick={() => setAssignModalOpen(true)}
                  className="h-7 px-2.5 text-xs font-medium gap-1.5"
                >
                  <UserPlus className="size-3.5" />
                  {t("projects.members_assign_btn")}
                </Button>
              ) : undefined
            }
          />
        }
      >
        <DataTable
          columns={columns}
          data={filteredMembers}
          isLoading={isLoading}
          density="compact"
          containerClassName="border-0 rounded-none shadow-none bg-transparent"
          emptyState={{
            icon: <Users className="size-6 text-muted-foreground" />,
            title: t("projects.members_empty_project_title"),
            description: t("projects.members_empty_project_desc"),
          }}
        />
      </EnterpriseCommandCenterShell>

      <AssignProjectMemberDialog
        open={assignModalOpen}
        onOpenChange={setAssignModalOpen}
        orgMembers={orgMembers}
        roles={tenantRoles}
        assignedUserIds={assignedUserIds}
        isSubmitting={assignMutation.isPending}
        onAssign={(userId, roleId) => assignMutation.mutate({ userId, roleId })}
      />
    </>
  );
}
