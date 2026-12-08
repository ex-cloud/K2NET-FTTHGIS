import * as React from "react";
import { Plus, Shield, UserCheck, UserX, Users } from "lucide-react";
import {
  Button,
  EnterpriseCommandCenterShell,
  EnterpriseKpiGrid,
  EnterpriseToolbar,
  RichKpiCard,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  UnifiedUserManagementTable,
  useViewMode,
  type UnifiedUserRecord,
  type UnifiedTranslateFn,
} from "@k2net/ui";
import { useTranslation, type TranslationKey } from "@k2net/i18n";
import { TeamMembersCardGrid } from "./TeamMembersCardGrid";

export interface UserProjectRole {
  projectId: string;
  projectName: string;
  roleName: string;
  roleDisplayName: string;
}

export interface UserDto extends UnifiedUserRecord {
  timezone?: string;
  permissions?: string[];
}

interface TeamMembersTableSectionProps {
  isLoading: boolean;
  members: UserDto[];
  filteredMembers: UserDto[];
  maxMembers: number;
  rolesCount: number;
  searchQuery: string;
  onSearchQueryChange: (value: string) => void;
  statusFilter: "ALL" | "ACTIVE" | "INACTIVE";
  onStatusFilterChange: (value: "ALL" | "ACTIVE" | "INACTIVE") => void;
  roleFilter: string;
  onRoleFilterChange: (value: string) => void;
  availableRoles: string[];
  canManageMembers: boolean;
  canInviteUsers?: boolean;
  resendingMemberId?: string | null;
  onRefresh: () => void;
  onOpenInvite: () => void;
  onEditMember: (member: UserDto) => void;
  onResetPassword?: (member: UserDto) => void;
  onToggleStatus?: (member: UserDto) => void;
  onCopyEmail: (email: string) => void;
  onResendVerification?: (member: UserDto) => void;
  onRemoveMember: (member: UserDto) => void;
}

export function TeamMembersTableSection({
  isLoading,
  members,
  filteredMembers,
  maxMembers,
  rolesCount,
  searchQuery,
  onSearchQueryChange,
  statusFilter,
  onStatusFilterChange,
  roleFilter,
  onRoleFilterChange,
  availableRoles,
  canManageMembers,
  canInviteUsers = false,
  resendingMemberId,
  onRefresh,
  onOpenInvite,
  onEditMember,
  onResetPassword,
  onToggleStatus,
  onCopyEmail,
  onResendVerification,
  onRemoveMember,
}: TeamMembersTableSectionProps) {
  const { t, formatDate } = useTranslation();
  const [compactView, setCompactView] = React.useState(false);

  const [viewMode, setViewMode] = useViewMode({
    storageKey: "k2net:tenant:team-members:view",
    defaultMode: "table",
    allowedModes: ["table", "card"] as const,
  });

  const translate: UnifiedTranslateFn = React.useCallback(
    (key, params) => t(key as TranslationKey, params as Record<string, string>),
    [t]
  );

  const activeCount = React.useMemo(
    () =>
      members.filter(
        (m) =>
          (m.status || "ACTIVE").toUpperCase() === "ACTIVE" &&
          m.emailVerified !== false
      ).length,
    [members]
  );
  const pendingOrDisabledCount = members.length - activeCount;
  const hasActiveFilters =
    Boolean(searchQuery.trim()) || statusFilter !== "ALL" || roleFilter !== "ALL";

  return (
    <EnterpriseCommandCenterShell
      icon={<Users className="h-5 w-5" />}
      title={t("users.title")}
      description={t("users.manage_team_subtitle")}
      compactView={compactView}
      metaChips={[
        { label: t("users.active_now"), count: `${members.length}/${maxMembers}` },
        { label: t("common.active"), count: activeCount, variant: "muted" },
      ]}
      kpiGrid={
        <EnterpriseKpiGrid columns={4}>
          <RichKpiCard
            title={t("users.total_users")}
            icon={<Users className="size-3.5" />}
            value={isLoading ? "..." : members.length}
            subValue={`/ ${maxMembers}`}
            description={t("users.team_kpi_quota_sub")}
          />
          <RichKpiCard
            title={t("common.active")}
            icon={<UserCheck className="size-3.5" />}
            value={isLoading ? "..." : activeCount}
            description={t("users.team_kpi_active_sub")}
          />
          <RichKpiCard
            title={t("common.pending")}
            icon={<UserX className="size-3.5" />}
            value={isLoading ? "..." : pendingOrDisabledCount}
            description={t("users.team_kpi_pending_sub")}
          />
          <RichKpiCard
            title={t("security.roles_matrix")}
            icon={<Shield className="size-3.5" />}
            value={isLoading ? "..." : rolesCount}
            description={t("users.team_kpi_roles_sub")}
          />
        </EnterpriseKpiGrid>
      }
      toolbar={
        <EnterpriseToolbar
          searchValue={searchQuery}
          onSearchChange={onSearchQueryChange}
          searchPlaceholder={t("users.filter_placeholder")}
          clearSearchLabel={t("common.clear_search")}
          hasActiveFilters={hasActiveFilters}
          onResetFilters={() => {
            onSearchQueryChange("");
            onStatusFilterChange("ALL");
            onRoleFilterChange("ALL");
          }}
          resetLabel={t("common.reset")}
          compactView={compactView}
          onToggleCompactView={() => setCompactView((v) => !v)}
          compactViewLabel={
            compactView ? t("common.show_kpi_strip") : t("common.hide_kpi_strip")
          }
          viewMode={viewMode}
          onViewModeChange={setViewMode}
          viewModes={["table", "card"] as const}
          onRefresh={onRefresh}
          isRefreshing={isLoading}
          refreshLabel={t("common.refresh")}
          filters={
            <>
              <Select
                value={statusFilter}
                onValueChange={(v) =>
                  onStatusFilterChange(v as "ALL" | "ACTIVE" | "INACTIVE")
                }
              >
                <SelectTrigger className="h-7 text-xs w-[135px] bg-card border-border/80">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent className="bg-popover border-border text-foreground text-xs">
                  <SelectItem value="ALL">
                    {t("users.team_filter_all_statuses")}
                  </SelectItem>
                  <SelectItem value="ACTIVE">{t("common.active")}</SelectItem>
                  <SelectItem value="INACTIVE">{t("common.inactive")}</SelectItem>
                </SelectContent>
              </Select>

              {availableRoles.length > 0 && (
                <Select value={roleFilter} onValueChange={onRoleFilterChange}>
                  <SelectTrigger className="h-7 text-xs w-[145px] bg-card border-border/80">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent className="bg-popover border-border text-foreground text-xs">
                    <SelectItem value="ALL">
                      {t("users.team_filter_all_roles")}
                    </SelectItem>
                    {availableRoles.map((r) => (
                      <SelectItem key={r} value={r}>
                        {r}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            </>
          }
          primaryAction={
            canInviteUsers ? (
              <Button
                size="sm"
                onClick={onOpenInvite}
                className="h-7 px-2.5 text-xs font-medium gap-1.5 shadow-xs cursor-pointer"
              >
                <Plus className="size-3.5" />
                <span>{t("users.add_user_button")}</span>
              </Button>
            ) : undefined
          }
        />
      }
    >
      {viewMode === "card" ? (
        <TeamMembersCardGrid
          members={filteredMembers}
          isLoading={isLoading}
          canManageMembers={canManageMembers}
          resendingMemberId={resendingMemberId}
          onEditMember={onEditMember}
          onResetPassword={onResetPassword}
          onCopyEmail={onCopyEmail}
          onResendVerification={onResendVerification}
          onRemoveMember={onRemoveMember}
        />
      ) : (
        <UnifiedUserManagementTable
          scope="tenant"
          users={filteredMembers}
          isLoading={isLoading}
          canManageUsers={canManageMembers}
          canInviteUsers={canInviteUsers}
          resendingUserId={resendingMemberId}
          t={translate}
          formatDate={formatDate}
          onEditUser={(u) => onEditMember(u as UserDto)}
          onResetPassword={
            onResetPassword ? (u) => onResetPassword(u as UserDto) : undefined
          }
          onToggleStatus={
            onToggleStatus ? (u) => onToggleStatus(u as UserDto) : undefined
          }
          onResendVerification={
            onResendVerification
              ? (u) => onResendVerification(u as UserDto)
              : undefined
          }
          onCopyEmail={onCopyEmail}
          onCopyUserId={onCopyEmail}
          onRemoveUser={(u) => onRemoveMember(u as UserDto)}
        />
      )}
    </EnterpriseCommandCenterShell>
  );
}
