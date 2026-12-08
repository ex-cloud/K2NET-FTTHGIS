import * as React from "react";
import {
  Copy,
  KeyRound,
  Mail,
  Pencil,
  Shield,
  Trash2,
  UserCheck,
  UserX,
  Users,
} from "lucide-react";
import { Badge, Button, Card, EmptyState, Skeleton } from "@k2net/ui";
import { useTranslation } from "@k2net/i18n";
import type { UserDto } from "./TeamMembersTableSection";

interface TeamMembersCardGridProps {
  members: UserDto[];
  isLoading: boolean;
  canManageMembers: boolean;
  resendingMemberId?: string | null;
  onEditMember: (member: UserDto) => void;
  onResetPassword?: (member: UserDto) => void;
  onCopyEmail: (email: string) => void;
  onResendVerification?: (member: UserDto) => void;
  onRemoveMember: (member: UserDto) => void;
}

function getInitials(member: UserDto): string {
  const source = member.fullName || member.username || member.email || "?";
  const parts = source.trim().split(/\s+/);
  if (parts.length >= 2) return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  return source.slice(0, 2).toUpperCase();
}

export function TeamMembersCardGrid({
  members,
  isLoading,
  canManageMembers,
  resendingMemberId,
  onEditMember,
  onResetPassword,
  onCopyEmail,
  onResendVerification,
  onRemoveMember,
}: TeamMembersCardGridProps) {
  const { t } = useTranslation();

  if (isLoading) {
    return (
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3.5 p-4">
        {Array.from({ length: 6 }).map((_, idx) => (
          <Skeleton key={idx} className="h-44 w-full rounded-xl" />
        ))}
      </div>
    );
  }

  if (members.length === 0) {
    return (
      <div className="p-6">
        <EmptyState
          icon={<Users className="size-6 text-muted-foreground/70" />}
          title={t("users.team_empty_cards")}
        />
      </div>
    );
  }

  return (
    <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3.5 p-4">
      {members.map((member) => {
        const isActive = (member.status || "ACTIVE").toUpperCase() === "ACTIVE";
        const isVerified = member.emailVerified !== false;
        const roleLabel = member.roleDisplayName || member.roleName || "viewer";

        return (
          <Card
            key={member.id}
            className="flex flex-col justify-between p-4 border-border/80 bg-card hover:border-border transition-colors shadow-2xs space-y-3"
          >
            <div className="space-y-3">
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-border/80 bg-muted/40 text-xs font-semibold text-foreground">
                    {getInitials(member)}
                  </div>
                  <div className="min-w-0">
                    <h3 className="text-xs font-semibold text-foreground truncate">
                      {member.fullName || member.username || member.email}
                    </h3>
                    <button
                      type="button"
                      onClick={() => member.email && onCopyEmail(member.email)}
                      className="inline-flex items-center gap-1 text-[11px] font-mono text-muted-foreground hover:text-foreground truncate max-w-full cursor-pointer"
                      title={member.email}
                    >
                      <span className="truncate">{member.email}</span>
                      <Copy className="size-2.5 shrink-0 opacity-60" />
                    </button>
                  </div>
                </div>

                <Badge
                  variant="outline"
                  className={
                    isActive
                      ? "text-[10px] font-mono px-1.5 py-0 h-5 bg-primary/10 text-primary border-primary/20 shrink-0"
                      : "text-[10px] font-mono px-1.5 py-0 h-5 bg-muted/40 text-muted-foreground border-border shrink-0"
                  }
                >
                  {isActive ? (
                    <UserCheck className="size-2.5 mr-1" />
                  ) : (
                    <UserX className="size-2.5 mr-1" />
                  )}
                  {isActive ? t("common.active") : t("common.inactive")}
                </Badge>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                <Badge
                  variant="outline"
                  className="text-[10px] font-mono px-1.5 py-0 h-5 border-border/80 bg-muted/30 text-foreground gap-1"
                >
                  <Shield className="size-2.5 text-muted-foreground" />
                  {roleLabel}
                </Badge>
                {!isVerified && (
                  <Badge
                    variant="outline"
                    className="text-[10px] font-mono px-1.5 py-0 h-5 border-border/80 bg-muted/20 text-muted-foreground"
                  >
                    {t("common.pending")}
                  </Badge>
                )}
              </div>
            </div>

            <div className="pt-2.5 border-t border-border/60 flex items-center justify-between gap-1.5">
              <div className="flex items-center gap-1">
                {!isVerified && onResendVerification && canManageMembers && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={resendingMemberId === member.id}
                    onClick={() => onResendVerification(member)}
                    className="h-7 px-2 text-xs gap-1 cursor-pointer"
                  >
                    <Mail className="size-3.5" />
                    <span className="hidden sm:inline">{t("users.ctx_resend_verification")}</span>
                  </Button>
                )}
                {canManageMembers && onResetPassword && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => onResetPassword(member)}
                    className="h-7 px-2 text-xs gap-1 cursor-pointer"
                    title={t("users.cf_reset_password_toggle")}
                  >
                    <KeyRound className="size-3.5" />
                  </Button>
                )}
              </div>

              {canManageMembers && (
                <div className="flex items-center gap-1.5">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => onEditMember(member)}
                    className="h-7 px-2.5 text-xs gap-1 cursor-pointer"
                  >
                    <Pencil className="size-3.5" />
                    <span>{t("common.edit")}</span>
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => onRemoveMember(member)}
                    className="h-7 px-2 text-xs text-destructive hover:bg-destructive/10 hover:text-destructive border-border/80 cursor-pointer"
                    aria-label={t("common.delete")}
                  >
                    <Trash2 className="size-3.5" />
                  </Button>
                </div>
              )}
            </div>
          </Card>
        );
      })}
    </div>
  );
}
