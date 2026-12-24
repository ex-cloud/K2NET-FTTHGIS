import * as React from "react";
import { useNavigate } from "@tanstack/react-router";
import { Plus, Shield, Users } from "lucide-react";
import {
  PageHero,
  PageLayout,
  Button,
  UnifiedUserInvitePanel,
  UnifiedUserEditPolicyPanel,
} from "@k2net/ui";
import { TenantRoleBuilderDialog } from "../../components/team/TenantRoleBuilderDialog";
import {
  TeamRolesGrid,
  TeamConfirmDialogs,
} from "../../components/team/TeamRolesAndDialogs";
import {
  TeamMembersTableSection,
  type UserDto,
} from "../../components/team/TeamMembersTableSection";
import { useTenantTeamPage } from "../../components/team/useTenantTeamPage";
import { usePublicModules } from "../../hooks/use-public-modules";
import { TenantAuditExplorer } from "../../components/audit";
import { TenantFeatureUpgradeModal } from "../../components/system/TenantFeatureUpgradeModal";

export function TeamPage() {
  const navigate = useNavigate();
  const state = useTenantTeamPage();
  const { data: publicModules = [] } = usePublicModules();
  const tenantModulesMeta = React.useMemo(
    () =>
      publicModules
        .filter((m) => (m.scope || "").toUpperCase() === "TENANT")
        .map((m) => ({ code: m.code, name: m.name, description: m.description, scope: m.scope })),
    [publicModules]
  );
  const { t, translate, orgSlug, subView, memberViewMode, selectedMember } = state;

  const isMembersDirectory = subView === "members" && memberViewMode === "list";
  const isTeamActivity = subView === "activity";

  const heroTitle =
    subView === "roles"
      ? t("security.roles_matrix")
      : t("users.title");

  const heroSubtitle =
    subView === "roles"
      ? t("security.roles_matrix_subtitle")
      : t("users.manage_team_subtitle");

  const scopeAccountName = `${orgSlug.toUpperCase()} Workspace (${orgSlug}.kdua.net)`;

  return (
    <>
      {isTeamActivity ? (
        <div className="h-[calc(100vh-3.5rem)] w-full overflow-hidden">
          <TenantAuditExplorer scope="TEAM" defaultSidebarCollapsed />
        </div>
      ) : isMembersDirectory ? (
        <TeamMembersTableSection
          isLoading={state.isLoading}
          members={state.members}
          filteredMembers={state.filteredMembers}
          maxMembers={state.maxMembers}
          rolesCount={state.rolesList.length || state.unifiedRoleOptions.length}
          searchQuery={state.searchQuery}
          onSearchQueryChange={state.setSearchQuery}
          statusFilter={state.statusFilter}
          onStatusFilterChange={state.setStatusFilter}
          roleFilter={state.roleFilter}
          onRoleFilterChange={state.setRoleFilter}
          availableRoles={state.availableRoles}
          canManageMembers={state.canManageMembers}
          canInviteUsers={state.canInviteUsers}
          resendingMemberId={state.resendingMemberId}
          onRefresh={state.refetchMembers}
          onOpenInvite={state.handleOpenInvite}
          onEditMember={(member) => {
            state.setSelectedMember(member);
            state.setFocusPasswordReset(false);
            state.setMemberViewMode("edit");
          }}
          onResetPassword={(member) => {
            state.setSelectedMember(member);
            state.setFocusPasswordReset(true);
            state.setMemberViewMode("edit");
          }}
          onToggleStatus={state.handleToggleStatus}
          onCopyEmail={state.handleCopyEmail}
          onResendVerification={state.handleResendVerification}
          onRemoveMember={(member) => state.setRemovingMember(member)}
        />
      ) : (
        <PageLayout variant="workspace" spaceY="space-y-6">
          <PageHero
            bordered={false}
            className="pb-0"
            eyebrow={t("nav.team_members")}
            title={heroTitle}
            icon={subView === "roles" ? Shield : Users}
            subtitle={heroSubtitle}
            actions={
              subView === "roles" && state.canManageRoles ? (
                <Button
                  size="sm"
                  onClick={() => {
                    state.setEditingRole(null);
                    state.setRoleBuilderOpen(true);
                  }}
                  className="h-7 px-2.5 text-xs font-medium gap-1.5 shadow-xs"
                >
                  <Plus className="size-3.5" />
                  {t("security.new_role_btn")}
                </Button>
              ) : undefined
            }
          />

          <div className="w-full space-y-4">
            {subView === "members" && memberViewMode === "invite" && (
              <UnifiedUserInvitePanel
                scope="tenant"
                scopeAccountName={scopeAccountName}
                roles={state.unifiedRoleOptions}
                projects={state.tenantProjects}
                modules={tenantModulesMeta}
                isSubmitting={state.isSubmittingInvite}
                t={translate}
                onCancel={() => state.setMemberViewMode("list")}
                onSubmit={state.handleInviteSubmit}
              />
            )}

            {subView === "members" &&
              memberViewMode === "edit" &&
              selectedMember && (
                <UnifiedUserEditPolicyPanel
                  scope="tenant"
                  scopeAccountName={scopeAccountName}
                  user={selectedMember}
                  roles={state.unifiedRoleOptions}
                  projects={state.tenantProjects}
                  modules={tenantModulesMeta}
                  isSaving={state.isSavingEdit}
                  isDeleting={state.isRemovingMember}
                  isResendingVerification={
                    state.resendingMemberId === selectedMember.id
                  }
                  isResettingPassword={state.isResettingPassword}
                  initialShowPasswordReset={state.focusPasswordReset}
                  t={translate}
                  onCancel={() => {
                    state.setMemberViewMode("list");
                    state.setSelectedMember(null);
                    state.setFocusPasswordReset(false);
                  }}
                  onSave={state.handleSaveEdit}
                  onDelete={(u) => state.handleDeleteFromEditPanel(u.id)}
                  onResendVerification={(u) =>
                    state.handleResendVerification(u as UserDto)
                  }
                  onResetPassword={state.handleResetPassword}
                />
              )}

            {subView === "roles" && (
              <TeamRolesGrid
                isLoading={state.isLoadingRoles}
                rolesList={state.rolesList}
                canManageRoles={state.canManageRoles}
                onEditRole={(role) => {
                  state.setEditingRole(role);
                  state.setRoleBuilderOpen(true);
                }}
                onDeleteRole={(role) => state.setDeletingRole(role)}
              />
            )}
          </div>
        </PageLayout>
      )}

      <TenantRoleBuilderDialog
        open={state.roleBuilderOpen}
        onOpenChange={state.setRoleBuilderOpen}
        editingRole={state.editingRole}
        onSuccess={() => {
          state.queryClient.invalidateQueries({
            queryKey: ["tenant-roles-catalog", orgSlug],
          });
          state.queryClient.invalidateQueries({
            queryKey: ["tenant-team-members", orgSlug],
          });
        }}
      />

      <TeamConfirmDialogs
        removingMember={state.removingMember}
        onCloseRemoveMember={() => state.setRemovingMember(null)}
        onConfirmRemoveMember={state.handleConfirmRemoveMember}
        isRemovingMember={state.isRemovingMember}
        deletingRole={state.deletingRole}
        onCloseDeleteRole={() => state.setDeletingRole(null)}
        onConfirmDeleteRole={state.handleConfirmDeleteRole}
        isDeletingRole={state.isDeletingRole}
      />

      <TenantFeatureUpgradeModal
        open={state.upgradeModalOpen}
        onOpenChange={state.setUpgradeModalOpen}
        featureName={t("users.total_users")}
        featureDescription={t("billing.upgrade_prompt")}
        onUpgradeClick={() => navigate({ to: "/billing" })}
      />
    </>
  );
}
