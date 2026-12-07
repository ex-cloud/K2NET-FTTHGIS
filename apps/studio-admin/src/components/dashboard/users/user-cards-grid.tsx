import * as React from "react";
import {
  Edit,
  KeyRound,
  Mail,
  ShieldCheck,
  ShieldAlert,
  UserX,
  UserCheck,
  Users,
} from "lucide-react";
import { Badge, Button, Card } from "@k2net/ui";
import { useTranslation } from "@k2net/i18n";
import type { User } from "@/types/user";
import { UserWorkspaceBadges } from "./user-workspace-badges";

export interface UserCardsGridProps {
  users: User[];
  isLoading: boolean;
  canManageUsers: boolean;
  onEditUser: (user: User, focusPasswordReset: boolean) => void;
  onToggleStatus: (user: User) => void;
  pagination: React.ReactNode;
}

export function UserCardsGrid({
  users,
  isLoading,
  canManageUsers,
  onEditUser,
  onToggleStatus,
  pagination,
}: UserCardsGridProps) {
  const { t } = useTranslation();

  return (
    <div className="flex flex-col h-full">
      {isLoading ? (
        <div className="p-4 md:p-6 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 flex-1">
          {[1, 2, 3, 4, 5, 6].map((idx) => (
            <Card
              key={idx}
              className="p-4 h-44 animate-pulse bg-muted/20 border-border"
            />
          ))}
        </div>
      ) : users.length === 0 ? (
        <div className="p-12 text-center flex flex-col items-center justify-center gap-2 flex-1">
          <Users className="size-8 text-muted-foreground/50" />
          <p className="text-sm font-semibold text-foreground">
            {t("users.no_users_found")}
          </p>
        </div>
      ) : (
        <div className="p-4 md:p-6 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 flex-1">
          {users.map((u) => {
            const isSuspended =
              (u.status || "").toUpperCase() === "SUSPENDED";
            const initials = (u.fullName || u.username || u.email || "U")
              .slice(0, 2)
              .toUpperCase();
            return (
              <Card
                key={u.id}
                glowingEffect
                className="p-4 flex flex-col justify-between gap-3 bg-card border-border hover:border-primary/40 transition-colors"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="h-9 w-9 rounded-lg bg-muted border border-border flex items-center justify-center text-xs font-bold font-mono text-foreground shrink-0">
                      {initials}
                    </div>
                    <div className="min-w-0">
                      <h3 className="text-sm font-semibold text-foreground truncate">
                        {u.fullName || u.username}
                      </h3>
                      <p className="text-[11px] font-mono text-muted-foreground truncate flex items-center gap-1">
                        <Mail className="size-3 shrink-0" />
                        <span className="truncate">{u.email}</span>
                      </p>
                    </div>
                  </div>
                  <Badge
                    variant="outline"
                    className={
                      isSuspended
                        ? "text-[10px] font-mono border-destructive/30 text-destructive bg-destructive/10 shrink-0"
                        : "text-[10px] font-mono border-primary/30 text-primary bg-primary/10 shrink-0"
                    }
                  >
                    {isSuspended
                      ? t("users.status_suspended")
                      : t("users.status_active")}
                  </Badge>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  <Badge
                    variant="outline"
                    className="text-[10px] font-mono border-border text-foreground"
                  >
                    {u.roleDisplayName || u.roleName || "—"}
                  </Badge>
                  <Badge
                    variant="outline"
                    className="text-[10px] font-mono border-border text-muted-foreground gap-1"
                  >
                    {u.mfaEnabled ? (
                      <ShieldCheck className="size-3 text-primary" />
                    ) : (
                      <ShieldAlert className="size-3 text-muted-foreground" />
                    )}
                    {u.mfaEnabled
                      ? t("users.mfa_enabled")
                      : t("users.mfa_disabled")}
                  </Badge>
                </div>

                <div className="pt-2 border-t border-border/60">
                  <UserWorkspaceBadges user={u} />
                </div>

                {canManageUsers && (
                  <div className="pt-2 border-t border-border/60 flex items-center justify-between gap-1.5">
                    <div className="flex items-center gap-1">
                      <Button
                        size="xs"
                        variant="outline"
                        onClick={() => onEditUser(u, false)}
                        className="h-6 px-2 text-[11px] gap-1 cursor-pointer"
                      >
                        <Edit className="size-3" />
                        {t("common.edit")}
                      </Button>
                      <Button
                        size="xs"
                        variant="ghost"
                        onClick={() => onEditUser(u, true)}
                        className="h-6 px-2 text-[11px] gap-1 text-muted-foreground hover:text-foreground cursor-pointer"
                      >
                        <KeyRound className="size-3" />
                      </Button>
                    </div>

                    <Button
                      size="xs"
                      variant="ghost"
                      onClick={() => onToggleStatus(u)}
                      className={
                        isSuspended
                          ? "h-6 px-2 text-[11px] gap-1 text-primary cursor-pointer"
                          : "h-6 px-2 text-[11px] gap-1 text-destructive hover:bg-destructive/10 cursor-pointer"
                      }
                    >
                      {isSuspended ? (
                        <>
                          <UserCheck className="size-3" />
                          {t("users.ctx_activate_account")}
                        </>
                      ) : (
                        <>
                          <UserX className="size-3" />
                          {t("users.ctx_suspend_account")}
                        </>
                      )}
                    </Button>
                  </div>
                )}
              </Card>
            );
          })}
        </div>
      )}

      {pagination}
    </div>
  );
}
