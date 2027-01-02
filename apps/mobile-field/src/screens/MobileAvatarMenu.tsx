import * as React from "react";
import {
  Building2,
  Download,
  Globe,
  Info,
  Lock,
  LogOut,
  Moon,
  ShieldCheck,
  Sun,
  SunMoon,
  User,
} from "lucide-react";
import {
  Avatar,
  AvatarFallback,
  AvatarImage,
  Badge,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  useAuthenticatedAvatarSrc,
  useTheme,
} from "@k2net/ui";
import { useTranslation } from "@k2net/i18n";
import { getMobileRuntimeConfig, type VerifiedWorkspaceContext } from "../native";
import type { AccountSubTab } from "./MobileAccountTab";

function resolveAvatarLetter(label: string): string {
  const clean = label.trim();
  return clean ? clean[0].toUpperCase() : "U";
}

export function MobileAvatarMenu({
  workspace,
  actorLabel,
  avatarUrl,
  hasUpdateAvailable,
  onOpenAccountSection,
  onOpenOfflineMaps,
  onLockNow,
  onSwitchWorkspace,
  onRequestSignOut,
}: {
  workspace: VerifiedWorkspaceContext;
  actorLabel: string;
  avatarUrl?: string | null;
  hasUpdateAvailable: boolean;
  onOpenAccountSection: (section: AccountSubTab) => void;
  onOpenOfflineMaps: () => void;
  onLockNow: () => void;
  onSwitchWorkspace: () => void;
  onRequestSignOut: () => void;
}) {
  const { t, locale, setLocale } = useTranslation();
  const { theme, setTheme } = useTheme();
  const runtime = getMobileRuntimeConfig();
  const resolvedAvatarSrc = useAuthenticatedAvatarSrc(avatarUrl);

  const cycleTheme = (e: Event) => {
    e.preventDefault();
    const order = ["dark", "light", "system"] as const;
    const idx = order.indexOf(theme as (typeof order)[number]);
    setTheme(order[(idx + 1) % order.length]);
  };

  const toggleLocale = (e: Event) => {
    e.preventDefault();
    setLocale(locale === "id" ? "en" : "id");
  };

  const themeLabel =
    theme === "dark"
      ? t("fieldOps.native_account_theme_dark")
      : theme === "light"
        ? t("fieldOps.native_account_theme_light")
        : t("fieldOps.native_account_theme_system");

  const ThemeIcon = theme === "dark" ? Moon : theme === "light" ? Sun : SunMoon;

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          aria-label={t("fieldOps.native_tab_account")}
          className="relative size-8 rounded-full border border-border bg-muted text-xs font-semibold text-foreground flex items-center justify-center hover:bg-accent transition-colors cursor-pointer shrink-0 p-0"
        >
          <Avatar className="size-8">
            <AvatarImage src={resolvedAvatarSrc} alt={actorLabel} />
            <AvatarFallback className="bg-muted text-foreground text-xs font-semibold">
              {resolveAvatarLetter(actorLabel)}
            </AvatarFallback>
          </Avatar>
          {hasUpdateAvailable && (
            <span className="absolute -top-0.5 -right-0.5 size-2 rounded-full bg-destructive" />
          )}
        </button>
      </DropdownMenuTrigger>

      <DropdownMenuContent align="end" sideOffset={8} className="w-64 p-1.5 rounded-xl">
        {/* Identity Header (matches Web Avatar Popover) */}
        <DropdownMenuLabel className="px-2 py-2 font-normal">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-semibold text-foreground truncate">
              {workspace.organizationName}
            </p>
            {workspace.planTier && (
              <Badge variant="outline" className="text-[9px] font-mono shrink-0">
                {workspace.planTier}
              </Badge>
            )}
          </div>
          <p className="text-[11px] font-mono text-muted-foreground truncate mt-0.5">
            {actorLabel}
          </p>
        </DropdownMenuLabel>

        <DropdownMenuSeparator />

        {/* Navigation Section */}
        <DropdownMenuItem
          className="text-xs cursor-pointer"
          onSelect={() => onOpenAccountSection("profile")}
        >
          <User className="size-3.5 mr-2 text-muted-foreground" />
          <span>{t("fieldOps.native_avatar_menu_preferences")}</span>
        </DropdownMenuItem>

        <DropdownMenuItem
          className="text-xs cursor-pointer"
          onSelect={() => onOpenAccountSection("security")}
        >
          <ShieldCheck className="size-3.5 mr-2 text-muted-foreground" />
          <span>{t("fieldOps.native_account_subtab_security")}</span>
        </DropdownMenuItem>

        <DropdownMenuItem
          className="text-xs cursor-pointer"
          onSelect={() => onOpenOfflineMaps()}
        >
          <Download className="size-3.5 mr-2 text-muted-foreground" />
          <span>{t("fieldOps.native_account_offline_maps")}</span>
        </DropdownMenuItem>

        <DropdownMenuItem
          className="text-xs cursor-pointer flex items-center justify-between"
          onSelect={() => onOpenAccountSection("app")}
        >
          <span className="flex items-center">
            <Info className="size-3.5 mr-2 text-muted-foreground" />
            <span>{t("fieldOps.native_account_subtab_app")}</span>
          </span>
          {hasUpdateAvailable && <span className="size-2 rounded-full bg-destructive shrink-0" />}
        </DropdownMenuItem>

        <DropdownMenuSeparator />

        {/* Instant Preferences (1-Tap inside Popover) */}
        <DropdownMenuItem
          className="text-xs cursor-pointer flex items-center justify-between"
          onSelect={toggleLocale}
        >
          <span className="flex items-center">
            <Globe className="size-3.5 mr-2 text-muted-foreground" />
            <span>{t("fieldOps.native_account_lang_label")}</span>
          </span>
          <span className="text-[11px] font-mono text-muted-foreground uppercase">{locale}</span>
        </DropdownMenuItem>

        <DropdownMenuItem
          className="text-xs cursor-pointer flex items-center justify-between"
          onSelect={cycleTheme}
        >
          <span className="flex items-center">
            <ThemeIcon className="size-3.5 mr-2 text-muted-foreground" />
            <span>{t("fieldOps.native_account_theme_label")}</span>
          </span>
          <span className="text-[11px] text-muted-foreground">{themeLabel}</span>
        </DropdownMenuItem>

        <DropdownMenuItem className="text-xs cursor-pointer" onSelect={() => onLockNow()}>
          <Lock className="size-3.5 mr-2 text-muted-foreground" />
          <span>{t("fieldOps.native_account_quick_lock")}</span>
        </DropdownMenuItem>

        <DropdownMenuSeparator />

        {/* Workspace & Session Actions */}
        <DropdownMenuItem
          className="text-xs cursor-pointer"
          onSelect={() => onSwitchWorkspace()}
        >
          <Building2 className="size-3.5 mr-2 text-muted-foreground" />
          <span>{t("fieldOps.native_account_quick_switch_ws")}</span>
        </DropdownMenuItem>

        <DropdownMenuItem
          className="text-xs cursor-pointer text-destructive focus:text-destructive"
          onSelect={() => onRequestSignOut()}
        >
          <LogOut className="size-3.5 mr-2" />
          <span>{t("fieldOps.native_account_quick_signout")}</span>
        </DropdownMenuItem>

        <DropdownMenuSeparator />

        <div className="px-2 py-1.5 flex items-center justify-between text-[10px] font-mono text-muted-foreground">
          <span>{runtime.appId}</span>
          <span>v{runtime.appVersion}</span>
        </div>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
