import * as React from "react";
import { useTranslation } from "@k2net/i18n";
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Label,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@k2net/ui";
import { AlertTriangle, Loader2 } from "lucide-react";

export interface ProjectMemberRecord {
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

export interface OrgStaffOption {
  id: string;
  userId?: string;
  email: string;
  fullName?: string;
  username?: string;
  status?: string;
}

export interface TenantRoleOption {
  id: number;
  name: string;
  displayName?: string;
  code?: string;
  scope?: string;
}

export function AssignProjectMemberDialog({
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

          <DialogFooter className="gap-2 pt-2">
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

export function RemoveProjectMemberDialog({
  target,
  isRemoving,
  onClose,
  onConfirm,
}: {
  target: ProjectMemberRecord | null;
  isRemoving: boolean;
  onClose: () => void;
  onConfirm: () => void;
}) {
  const { t } = useTranslation();
  const displayName = target?.fullName || target?.username || target?.email || "";

  return (
    <Dialog open={Boolean(target)} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-md border-border bg-card">
        <DialogHeader>
          <div className="flex items-center gap-2.5">
            <div className="size-8 rounded-md bg-destructive/10 text-destructive flex items-center justify-center shrink-0">
              <AlertTriangle className="size-4" />
            </div>
            <DialogTitle className="text-sm font-semibold">
              {t("projects.members_remove_confirm_title")}
            </DialogTitle>
          </div>
          <DialogDescription className="text-xs pt-1.5">
            {t("projects.members_remove_confirm_desc", {
              name: displayName,
              email: target?.email || "",
            })}
          </DialogDescription>
        </DialogHeader>

        <DialogFooter className="gap-2 pt-2">
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={isRemoving}
            onClick={onClose}
            className="h-7 px-2.5 text-xs font-medium"
          >
            {t("common.cancel")}
          </Button>
          <Button
            type="button"
            size="sm"
            variant="destructive"
            disabled={isRemoving}
            onClick={onConfirm}
            className="h-7 px-2.5 text-xs font-medium gap-1.5"
          >
            {isRemoving && <Loader2 className="size-3.5 animate-spin" />}
            {t("projects.members_remove_confirm_btn")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
