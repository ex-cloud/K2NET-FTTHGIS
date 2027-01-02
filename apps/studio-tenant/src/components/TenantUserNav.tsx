import * as React from "react";
import { useNavigate } from "@tanstack/react-router";
import {
  UserNavShell,
  DropdownMenuGroup,
  DropdownMenuItem,
  useTheme,
  cn,
  clearBrowserStorageForLogout,
  Dialog,
  DialogContent,
  AuthWorkspaceChooser,
  registerAvatarAuthResolver,
  subscribeAvatarUpdatedEvent,
  type UserWorkspaceItem,
} from "@k2net/ui";
import { ShieldAlert, Building, Users, CreditCard, Sparkles, ArrowUpRight, User, Building2 } from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@k2net/auth/client";
import { useTranslation, type SupportedLocale } from "@k2net/i18n";
import { useTenantInfo } from "../hooks/useTenantInfo";
import { useImpersonationSession } from "../lib/useImpersonationSession";
import { usePermissions } from "../hooks/use-permissions";
import { clearAllFieldOpsStorage } from "../lib/field-ops";
import { apiClient, getApiAuthToken } from "../lib/api-client";

function useMonoMode(mounted: boolean) {
  const [isMono, setIsMono] = React.useState(false);

  React.useEffect(() => {
    if (!mounted) return;
    const savedMono = localStorage.getItem("theme-mono") === "true";
    setIsMono(savedMono);

    if (savedMono) {
      document.documentElement.classList.add("mono");
    } else {
      document.documentElement.classList.remove("mono");
    }
  }, [mounted]);

  React.useEffect(() => {
    if (!mounted) return;
    if (isMono) {
      document.documentElement.classList.add("mono");
    } else {
      document.documentElement.classList.remove("mono");
    }
  }, [isMono, mounted]);

  const toggleMono = () => {
    const newState = !isMono;
    setIsMono(newState);
    if (typeof window !== "undefined") {
      localStorage.setItem("theme-mono", newState.toString());
    }
  };

  return { isMono, toggleMono };
}

function useTimezonePreference(mounted: boolean) {
  const [selectedTimezone, setSelectedTimezone] = React.useState<string>("auto");

  React.useEffect(() => {
    if (!mounted) return;
    const saved = localStorage.getItem("k2net_timezone_preference") || "auto";
    setSelectedTimezone(saved);
  }, [mounted]);

  const setTimezone = (tz: string) => {
    setSelectedTimezone(tz);
    if (typeof window !== "undefined") {
      localStorage.setItem("k2net_timezone_preference", tz);
      window.dispatchEvent(new CustomEvent("k2net-timezone-changed", { detail: tz }));
    }
  };

  return { selectedTimezone, setTimezone };
}

function computeNextPlanInfo(
  planTier: string | undefined,
  t: (key: string, params?: Record<string, string | number>) => string
) {
  const rawTier = (planTier || "pro").toLowerCase();
  if (rawTier.includes("enterprise") || rawTier.includes("sla")) {
    return {
      isTopTier: true,
      targetPlan: "Enterprise",
      label: `${t("billing.current_plan")}: Enterprise`,
    };
  }
  if (rawTier.includes("pro") || rawTier.includes("business")) {
    return {
      isTopTier: false,
      targetPlan: "Enterprise",
      label: t("billing.upgrade_to", { planName: "Enterprise" }) || "Upgrade to Enterprise",
    };
  }
  if (rawTier.includes("starter")) {
    return {
      isTopTier: false,
      targetPlan: "Pro",
      label: t("billing.upgrade_to", { planName: "Pro" }) || "Upgrade to Pro",
    };
  }
  return {
    isTopTier: false,
    targetPlan: "Starter",
    label: t("billing.upgrade_to", { planName: "Starter" }) || "Upgrade to Starter",
  };
}

function TenantNavDropdownItems({
  canAccessSettings,
  canAccessTeam,
  canAccessBilling,
  hasMultipleWorkspaces,
  onNavigate,
  onOpenSwitcher,
}: {
  canAccessSettings: boolean;
  canAccessTeam: boolean;
  canAccessBilling: boolean;
  hasMultipleWorkspaces: boolean;
  onNavigate: (to: string) => void;
  onOpenSwitcher: () => void;
}) {
  const { t } = useTranslation();
  return (
    <DropdownMenuGroup>
      <DropdownMenuItem
        className="focus:bg-accent focus:text-accent-foreground text-xs font-medium cursor-pointer gap-2"
        onClick={() => onNavigate("/account/preferences")}
      >
        <User className="size-3.5 text-muted-foreground" />
        <span>{t("nav.account_preferences")}</span>
      </DropdownMenuItem>
      {canAccessSettings && (
        <DropdownMenuItem
          className="focus:bg-accent focus:text-accent-foreground text-xs font-medium cursor-pointer gap-2"
          onClick={() => onNavigate("/settings")}
        >
          <Building className="size-3.5 text-muted-foreground" />
          <span>{t("nav.tenant_settings")}</span>
        </DropdownMenuItem>
      )}
      {canAccessTeam && (
        <DropdownMenuItem
          className="focus:bg-accent focus:text-accent-foreground text-xs font-medium cursor-pointer gap-2"
          onClick={() => onNavigate("/team")}
        >
          <Users className="size-3.5 text-muted-foreground" />
          <span>{t("nav.tenant_team")}</span>
        </DropdownMenuItem>
      )}
      {canAccessBilling && (
        <DropdownMenuItem
          className="focus:bg-accent focus:text-accent-foreground text-xs font-medium cursor-pointer gap-2"
          onClick={() => onNavigate("/billing")}
        >
          <CreditCard className="size-3.5 text-muted-foreground" />
          <span>{t("nav.tenant_billing")}</span>
        </DropdownMenuItem>
      )}
      {hasMultipleWorkspaces && (
        <DropdownMenuItem
          className="focus:bg-accent focus:text-accent-foreground text-xs font-medium cursor-pointer gap-2 text-primary"
          onClick={onOpenSwitcher}
        >
          <Building2 className="size-3.5 text-primary" />
          <span>{t("nav.switch_workspace")}</span>
        </DropdownMenuItem>
      )}
    </DropdownMenuGroup>
  );
}

export function TenantUserNav() {
  const { t, locale, setLocale } = useTranslation();
  const { user, logout, initialized, token } = useAuth();
  const { setTheme, resolvedTheme } = useTheme();
  const { organizationName, planTier } = useTenantInfo();
  const { isImpersonating, exitSession, isExiting } = useImpersonationSession();
  const { canAccess } = usePermissions();
  const navigate = useNavigate();

  const canAccessSettings = canAccess([
    "organizations.view",
    "organizations.update",
    "security.policy.view",
    "security.policy.manage",
    "security.sso.view",
    "security.sso.manage",
    "organizations.webhooks.manage",
  ]);
  const canAccessTeam = canAccess([
    "team.view",
    "team.manage",
    "members.view",
    "members.manage",
    "users.view",
    "roles.view",
    "roles.update",
    "roles.manage",
  ]);
  const canAccessBilling = canAccess([
    "billing.view",
    "billing.manage",
    "billing.packages.view",
    "billing.packages.subscribe",
  ]);

  const mounted = React.useSyncExternalStore(
    () => () => {},
    () => true,
    () => false
  );

  const { isMono, toggleMono } = useMonoMode(mounted);
  const { selectedTimezone, setTimezone } = useTimezonePreference(mounted);

  const [workspaces, setWorkspaces] = React.useState<UserWorkspaceItem[]>([]);
  const [isSwitcherOpen, setIsSwitcherOpen] = React.useState(false);
  const [loadingOrgId, setLoadingOrgId] = React.useState<string | undefined>();
  const [liveAvatarUrl, setLiveAvatarUrl] = React.useState<string | null | undefined>(undefined);

  React.useEffect(() => {
    registerAvatarAuthResolver({
      getAuthToken: () => getApiAuthToken() || token || null,
    });
  }, [token]);

  React.useEffect(() => {
    const unsub = subscribeAvatarUpdatedEvent((next) => setLiveAvatarUrl(next));
    return unsub;
  }, []);

  React.useEffect(() => {
    if (!mounted || !initialized || !user || !token) return;
    let active = true;
    void apiClient<{ avatarUrl?: string | null }>("/api/v1/me/security")
      .then((data) => {
        if (active && data && data.avatarUrl !== undefined) {
          setLiveAvatarUrl(data.avatarUrl);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [mounted, initialized, user, token]);

  React.useEffect(() => {
    if (!mounted || !initialized || !user || !token) return;
    fetch("/api/v1/users/me/workspaces", {
      headers: { Authorization: `Bearer ${token}` },
    })
      .then((res) => (res.ok ? res.json() : []))
      .then((data) => {
        if (Array.isArray(data)) {
          setWorkspaces(data);
        }
      })
      .catch(() => {});
  }, [mounted, initialized, user, token]);

  const handleSelectWorkspace = async (ws: UserWorkspaceItem) => {
    if (ws.isActiveContext) {
      setIsSwitcherOpen(false);
      return;
    }
    setLoadingOrgId(ws.organizationId);
    try {
      const res = await fetch("/api/v1/users/me/workspaces/switch-context", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({ targetOrganizationId: ws.organizationId }),
      });
      if (res.ok) {
        const data = await res.json();
        await clearAllFieldOpsStorage();
        toast.success(t("auth.workspace_switch_success"));
        if (data.redirectUrl) {
          window.location.href = data.redirectUrl;
        } else {
          window.location.reload();
        }
      } else {
        toast.error(t("common.error"));
      }
    } catch {
      toast.error(t("common.error"));
    } finally {
      setLoadingOrgId(undefined);
    }
  };

  const handleLogout = async () => {
    // Preserves `k2net_saved_profiles` so the Account Chooser / "View saved profiles" survives logout.
    clearBrowserStorageForLogout();
    await clearAllFieldOpsStorage();
    await logout({
      redirectUri: `${window.location.origin}/login`,
    });
  };

  const nextPlanInfo = React.useMemo(
    () => computeNextPlanInfo(planTier, t),
    [planTier, t]
  );

  const displayName = isImpersonating
    ? `Super Admin (${t("security.impersonation_active_title")})`
    : (user?.name || user?.username || "Tenant Admin");
  const defaultWorkspaceLabel = organizationName ? `${organizationName} Workspace` : "Organization Workspace";
  const subText = isImpersonating ? defaultWorkspaceLabel : (user?.email || defaultWorkspaceLabel);

  return (
    <>
      <UserNavShell
      isLoading={!mounted || !initialized}
      portalName="Tenant"
      user={{
        name: displayName,
        username: isImpersonating ? "Super Admin" : user?.username,
        email: subText,
        avatarUrl: liveAvatarUrl !== undefined ? liveAvatarUrl ?? undefined : user?.avatarUrl,
        badgeText: isImpersonating ? "ASSIST" : undefined,
        badgeVariant: isImpersonating ? "assist" : "default",
      }}
      theme={resolvedTheme}
      onSetTheme={setTheme}
      isMono={isMono}
      onToggleMono={toggleMono}
      locale={locale}
      onSetLocale={(l) => setLocale(l as SupportedLocale)}
      selectedTimezone={selectedTimezone}
      onTimezoneChange={setTimezone}
      onLogout={handleLogout}
      labels={{
        themeTitle: t("nav.theme"),
        themeSystem: t("common.theme_system"),
        themeDark: t("common.theme_dark"),
        themeLight: t("common.theme_light"),
        modeTitle: t("nav.mode"),
        modeMono: t("common.mode_mono"),
        languageTitle: t("nav.language"),
        timezoneTitle: t("nav.timezone"),
        autoDetect: t("nav.auto_detect"),
        searchTimezone: t("nav.search_timezone"),
        signOut: t("nav.sign_out"),
      }}
      navigationSlot={
        <TenantNavDropdownItems
          canAccessSettings={canAccessSettings}
          canAccessTeam={canAccessTeam}
          canAccessBilling={canAccessBilling}
          hasMultipleWorkspaces={workspaces.length > 1}
          onNavigate={(to) => navigate({ to })}
          onOpenSwitcher={() => setIsSwitcherOpen(true)}
        />
      }
      impersonationSlot={
        isImpersonating ? (
          <DropdownMenuGroup>
            <DropdownMenuItem
              className="focus:bg-amber-500/10 focus:text-amber-500 text-xs font-bold cursor-pointer gap-2 text-amber-500"
              onClick={exitSession}
              disabled={isExiting}
            >
              <ShieldAlert className="size-3.5 text-amber-500" />
              <span>{isExiting ? t("common.processing") : t("security.end_session_btn")}</span>
            </DropdownMenuItem>
          </DropdownMenuGroup>
        ) : undefined
      }
      actionSlot={
        !isImpersonating && canAccessBilling ? (
          <div className="p-0.5">
            <button
              type="button"
              onClick={() => navigate({ to: "/billing" })}
              className={cn(
                "w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer group shadow-xs select-none",
                nextPlanInfo.isTopTier
                  ? "bg-purple-500/10 hover:bg-purple-500/15 text-purple-600 dark:text-purple-400 border border-purple-500/30"
                  : "bg-primary/10 hover:bg-primary/15 text-primary border border-primary/30"
              )}
            >
              <div className="flex items-center gap-1.5 min-w-0">
                <Sparkles className="size-3.5 shrink-0 transition-transform group-hover:scale-110" />
                <span className="truncate">{nextPlanInfo.label}</span>
              </div>
              <ArrowUpRight className="size-3.5 opacity-70 group-hover:opacity-100 transition-opacity shrink-0 ml-1" />
            </button>
          </div>
        ) : undefined
      }
    />
    <Dialog open={isSwitcherOpen} onOpenChange={setIsSwitcherOpen}>
      <DialogContent className="sm:max-w-md p-5 bg-card border-border">
        <AuthWorkspaceChooser
          workspaces={workspaces}
          userEmail={user?.email}
          onSelectWorkspace={handleSelectWorkspace}
          loadingOrgId={loadingOrgId}
          copy={{
            title: t("auth.workspace_chooser_title"),
            description: t("auth.workspace_chooser_desc"),
            enterWorkspace: t("auth.workspace_enter_btn"),
            activeBadge: t("auth.workspace_active_badge"),
          }}
        />
      </DialogContent>
    </Dialog>
  </>
);
}
