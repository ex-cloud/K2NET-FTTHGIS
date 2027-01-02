import * as React from "react";
import {
  ArrowLeft,
  Building2,
  Camera,
  Check,
  Download,
  Globe,
  Info,
  Loader2,
  Lock,
  LogOut,
  Monitor,
  Moon,
  Navigation,
  Phone,
  Shield,
  Sun,
  Trash2,
  User,
} from "lucide-react";
import { toast } from "sonner";
import {
  Avatar,
  AvatarFallback,
  AvatarImage,
  Badge,
  Button,
  Card,
  CardContent,
  Input,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  emitAvatarUpdatedEvent,
  optimizeAvatarImageFile,
  useAuthenticatedAvatarSrc,
  useTheme,
} from "@k2net/ui";
import { useTranslation } from "@k2net/i18n";
import { apiClient } from "@tenant-field/lib/api-client";
import type {
  FieldAppVersionCheckDto,
  FieldClientPolicyDto,
  StoredOidcSession,
  VerifiedWorkspaceContext,
} from "../native";
import { AppVersionTab } from "./AppVersionTab";
import {
  MobileAccountSecuritySection,
  type MobileAccountSecuritySummary,
  type MobileDeviceSession,
  type MobilePasswordPolicy,
} from "./MobileAccountSecuritySection";
import type { DutyStatus } from "./useMobileFieldHooks";

export type AccountSubTab = "profile" | "security" | "app";

function resolveAvatarInitials(nameOrEmail: string): string {
  const clean = nameOrEmail.trim();
  if (!clean) return "U";
  const parts = clean.split(/[\s@._-]+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  }
  return clean.slice(0, 2).toUpperCase();
}

function MobileProfileHeroCard({
  displayName,
  displayEmail,
  workspace,
  avatarUrl,
  isOnline,
  onAvatarChanged,
  onLockNow,
  onSwitchWorkspace,
  onRequestSignOut,
}: {
  displayName: string;
  displayEmail: string;
  workspace: VerifiedWorkspaceContext;
  avatarUrl?: string | null;
  isOnline: boolean;
  onAvatarChanged: (nextUrl: string | null) => void;
  onLockNow: () => void;
  onSwitchWorkspace: () => void;
  onRequestSignOut: () => void;
}) {
  const { t } = useTranslation();
  const [isUploadingAvatar, setIsUploadingAvatar] = React.useState(false);
  const [isRemovingAvatar, setIsRemovingAvatar] = React.useState(false);
  const avatarInputRef = React.useRef<HTMLInputElement | null>(null);
  const resolvedAvatarSrc = useAuthenticatedAvatarSrc(avatarUrl);
  const initials = resolveAvatarInitials(displayName);

  const handleAvatarFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const rawFile = e.target.files?.[0];
    e.target.value = "";
    if (!rawFile || !isOnline || isUploadingAvatar) return;
    setIsUploadingAvatar(true);
    try {
      const optimized = await optimizeAvatarImageFile(rawFile, 512);
      const formData = new FormData();
      formData.append("file", optimized);
      const res = await apiClient<{ avatarUrl?: string }>("/api/v1/users/me/avatar", {
        method: "POST",
        body: formData,
      });
      const nextUrl = res?.avatarUrl ?? null;
      onAvatarChanged(nextUrl);
      emitAvatarUpdatedEvent(nextUrl);
      toast.success(t("settings.account.avatar_uploaded_success"));
    } catch (err) {
      const code = err instanceof Error ? err.message : "";
      toast.error(
        code === "INVALID_AVATAR_TYPE"
          ? t("settings.account.avatar_invalid_type")
          : t("settings.account.avatar_upload_failed")
      );
    } finally {
      setIsUploadingAvatar(false);
    }
  };

  const handleDeleteAvatar = async () => {
    if (!isOnline || isRemovingAvatar) return;
    setIsRemovingAvatar(true);
    try {
      await apiClient("/api/v1/users/me/avatar", { method: "DELETE" });
      onAvatarChanged(null);
      emitAvatarUpdatedEvent(null);
      toast.success(t("settings.account.avatar_removed_success"));
    } catch {
      toast.error(t("settings.account.avatar_upload_failed"));
    } finally {
      setIsRemovingAvatar(false);
    }
  };

  return (
    <Card>
      <CardContent className="p-4 space-y-3.5">
        <div className="flex items-center gap-3">
          <div className="relative shrink-0">
            <Avatar className="size-12 border border-border">
              <AvatarImage src={resolvedAvatarSrc} alt={displayName} />
              <AvatarFallback className="bg-muted text-sm font-semibold text-foreground">
                {initials}
              </AvatarFallback>
            </Avatar>
            <input
              ref={avatarInputRef}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              className="hidden"
              onChange={(e) => void handleAvatarFileSelected(e)}
            />
            <button
              type="button"
              disabled={!isOnline || isUploadingAvatar || isRemovingAvatar}
              onClick={() => avatarInputRef.current?.click()}
              aria-label={t("settings.account.avatar_upload_btn")}
              className="absolute -bottom-1 -right-1 size-6 rounded-full border border-border bg-card text-foreground flex items-center justify-center hover:bg-accent transition-colors cursor-pointer disabled:opacity-50"
            >
              {isUploadingAvatar ? (
                <Loader2 className="size-3 animate-spin" />
              ) : (
                <Camera className="size-3" />
              )}
            </button>
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-sm font-semibold text-foreground truncate">{displayName}</p>
            <p className="text-[11px] font-mono text-muted-foreground truncate">{displayEmail}</p>
            <div className="flex flex-wrap items-center gap-1.5 mt-1">
              <Badge variant="outline" className="text-[10px] font-mono">
                {workspace.organizationName}
              </Badge>
              <Badge variant="secondary" className="text-[10px] font-mono">
                {workspace.planTier}
              </Badge>
              {avatarUrl && (
                <button
                  type="button"
                  disabled={!isOnline || isUploadingAvatar || isRemovingAvatar}
                  onClick={() => void handleDeleteAvatar()}
                  className="inline-flex items-center gap-1 text-[10px] text-destructive hover:underline cursor-pointer disabled:opacity-50"
                >
                  <Trash2 className="size-2.5" />
                  <span>{t("settings.account.avatar_remove_btn")}</span>
                </button>
              )}
            </div>
          </div>
        </div>

        <div className="grid grid-cols-3 gap-1.5 pt-1 border-t border-border">
          <Button type="button" size="sm" variant="outline" className="px-2" onClick={onLockNow}>
            <Lock className="size-3.5 mr-1 shrink-0" />
            <span className="truncate">{t("fieldOps.native_account_quick_lock")}</span>
          </Button>
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="px-2"
            onClick={onSwitchWorkspace}
          >
            <Building2 className="size-3.5 mr-1 shrink-0" />
            <span className="truncate">{t("fieldOps.native_account_quick_switch_ws")}</span>
          </Button>
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="px-2 text-destructive border-destructive/40 hover:bg-destructive/10"
            onClick={onRequestSignOut}
          >
            <LogOut className="size-3.5 mr-1 shrink-0" />
            <span className="truncate">{t("fieldOps.native_account_quick_signout")}</span>
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}

export function MobileAccountTab({
  workspace,
  oidcSession,
  clientPolicy,
  dutyStatus,
  onDutyStatusChange,
  installedPatch,
  versionInfo,
  isOnline,
  isCheckingVersion,
  onCheckUpdates,
  onPatchApplied,
  onOpenOfflineMaps,
  onLockNow,
  onSwitchWorkspace,
  onRequestSignOut,
  initialSubTab = "profile",
  onBackToWorkOrders,
}: {
  workspace: VerifiedWorkspaceContext;
  oidcSession: StoredOidcSession;
  clientPolicy: FieldClientPolicyDto | null;
  dutyStatus: DutyStatus;
  onDutyStatusChange: (status: DutyStatus) => void;
  installedPatch: string;
  versionInfo: FieldAppVersionCheckDto | null;
  isOnline: boolean;
  isCheckingVersion: boolean;
  onCheckUpdates: () => Promise<void>;
  onPatchApplied: (patch: string) => void;
  onOpenOfflineMaps: () => void;
  onLockNow: () => void;
  onSwitchWorkspace: () => void;
  onRequestSignOut: () => void;
  initialSubTab?: AccountSubTab;
  onBackToWorkOrders?: () => void;
}) {
  const { t, locale, setLocale } = useTranslation();
  const { theme, setTheme } = useTheme();

  const [subTab, setSubTab] = React.useState<AccountSubTab>(initialSubTab);

  React.useEffect(() => {
    setSubTab(initialSubTab);
  }, [initialSubTab]);
  const [securitySummary, setSecuritySummary] =
    React.useState<MobileAccountSecuritySummary | null>(null);
  const [passwordPolicy, setPasswordPolicy] = React.useState<MobilePasswordPolicy | null>(null);
  const [devices, setDevices] = React.useState<MobileDeviceSession[]>([]);
  const [fullName, setFullName] = React.useState("");
  const [phone, setPhone] = React.useState("");
  const [isSavingProfile, setIsSavingProfile] = React.useState(false);

  const loadAccountData = React.useCallback(async () => {
    if (!isOnline) return;
    const [sec, pol, devs] = await Promise.all([
      apiClient<MobileAccountSecuritySummary>("/api/v1/me/security").catch(() => null),
      apiClient<MobilePasswordPolicy>("/api/v1/users/password-policy").catch(() => null),
      apiClient<MobileDeviceSession[]>("/api/v1/me/devices").catch(() => []),
    ]);
    if (sec) {
      setSecuritySummary(sec);
      setFullName(sec.fullName || "");
      setPhone(sec.phone || "");
    }
    if (pol) setPasswordPolicy(pol);
    if (Array.isArray(devs)) setDevices(devs);
  }, [isOnline]);

  React.useEffect(() => {
    void loadAccountData();
  }, [loadAccountData]);

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isOnline || isSavingProfile) return;
    setIsSavingProfile(true);
    try {
      await apiClient("/api/v1/users/me/profile", {
        method: "PUT",
        body: JSON.stringify({
          fullName: fullName.trim(),
          email: securitySummary?.email || oidcSession.actorLabel,
          phone: phone.trim(),
        }),
      });
      toast.success(t("settings.account.profile_saved_success"));
      void loadAccountData();
    } catch {
      toast.error(t("settings.account.profile_save_failed"));
    } finally {
      setIsSavingProfile(false);
    }
  };

  const displayName = securitySummary?.fullName || oidcSession.actorLabel;
  const displayEmail = securitySummary?.email || oidcSession.actorLabel;
  const gpsInterval = clientPolicy?.gpsPingIntervalSeconds ?? 60;

  return (
    <div className="space-y-3">
      {onBackToWorkOrders && (
        <Button
          type="button"
          size="sm"
          variant="ghost"
          className="px-2 text-muted-foreground hover:text-foreground"
          onClick={onBackToWorkOrders}
        >
          <ArrowLeft className="size-3.5 mr-1.5" />
          {t("fieldOps.native_account_back_to_wo")}
        </Button>
      )}

      <MobileProfileHeroCard
        displayName={displayName}
        displayEmail={displayEmail}
        workspace={workspace}
        avatarUrl={securitySummary?.avatarUrl}
        isOnline={isOnline}
        onAvatarChanged={(nextUrl) =>
          setSecuritySummary((prev) => (prev ? { ...prev, avatarUrl: nextUrl } : { avatarUrl: nextUrl }))
        }
        onLockNow={onLockNow}
        onSwitchWorkspace={onSwitchWorkspace}
        onRequestSignOut={onRequestSignOut}
      />

      {/* Segmented Sub-Tabs */}
      <div className="grid grid-cols-3 gap-1 rounded-lg border border-border bg-muted/40 p-1">
        {(
          [
            ["profile", User, "fieldOps.native_account_subtab_profile"],
            ["security", Shield, "fieldOps.native_account_subtab_security"],
            ["app", Info, "fieldOps.native_account_subtab_app"],
          ] as const
        ).map(([key, Icon, labelKey]) => {
          const active = subTab === key;
          return (
            <button
              key={key}
              type="button"
              onClick={() => setSubTab(key)}
              className={`h-8 rounded-md text-xs font-medium flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                active
                  ? "bg-background text-foreground shadow-xs border border-border"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              <Icon className="size-3.5 shrink-0" />
              <span className="truncate">{t(labelKey)}</span>
            </button>
          );
        })}
      </div>

      {/* Sub-Tab 1: Personal Profile + App & GPS Preferences */}
      {subTab === "profile" && (
        <div className="space-y-3">
          <Card>
            <CardContent className="p-4 space-y-3">
              <div>
                <h3 className="text-xs font-semibold text-foreground">
                  {t("settings.account.profile_title")}
                </h3>
                <p className="text-[11px] text-muted-foreground mt-0.5">
                  {t("settings.account.profile_desc")}
                </p>
              </div>

              <form onSubmit={(e) => void handleSaveProfile(e)} className="space-y-2.5">
                <div className="space-y-1">
                  <label className="text-[11px] font-medium text-foreground block">
                    {t("settings.account.full_name_label")}
                  </label>
                  <Input
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder={t("settings.account.full_name_placeholder")}
                    disabled={!isOnline || isSavingProfile}
                    className="h-9 text-xs"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-[11px] font-medium text-foreground block">
                    {t("settings.account.email_label")}
                  </label>
                  <Input
                    value={displayEmail}
                    disabled
                    className="h-9 text-xs font-mono text-muted-foreground"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-[11px] font-medium text-foreground flex items-center gap-1">
                    <Phone className="size-3 text-muted-foreground" />
                    <span>{t("settings.account.phone_label")}</span>
                  </label>
                  <Input
                    type="tel"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder={t("settings.account.phone_placeholder")}
                    disabled={!isOnline || isSavingProfile}
                    className="h-9 text-xs font-mono"
                  />
                </div>

                <Button
                  type="submit"
                  size="sm"
                  className="w-full"
                  disabled={!isOnline || isSavingProfile || !fullName.trim()}
                >
                  {isSavingProfile ? (
                    <Loader2 className="size-3.5 mr-1.5 animate-spin" />
                  ) : (
                    <Check className="size-3.5 mr-1.5" />
                  )}
                  {t("settings.account.save_profile_btn")}
                </Button>
              </form>
            </CardContent>
          </Card>

          {/* App & GPS Preferences */}
          <Card>
            <CardContent className="p-4 space-y-3.5">
              <h3 className="text-xs font-semibold text-foreground">
                {t("fieldOps.native_account_prefs_title")}
              </h3>

              {/* Language */}
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs text-muted-foreground flex items-center gap-1.5">
                  <Globe className="size-3.5" />
                  {t("fieldOps.native_account_prefs_language")}
                </span>
                <div className="flex items-center gap-1">
                  {(["id", "en"] as const).map((lang) => (
                    <Button
                      key={lang}
                      type="button"
                      size="xs"
                      variant={locale === lang ? "default" : "outline"}
                      onClick={() => setLocale(lang)}
                    >
                      {lang.toUpperCase()}
                    </Button>
                  ))}
                </div>
              </div>

              {/* Theme */}
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs text-muted-foreground">
                  {t("fieldOps.native_account_prefs_theme")}
                </span>
                <div className="flex items-center gap-1">
                  {(
                    [
                      ["dark", Moon, "fieldOps.native_account_theme_dark"],
                      ["light", Sun, "fieldOps.native_account_theme_light"],
                      ["system", Monitor, "fieldOps.native_account_theme_system"],
                    ] as const
                  ).map(([mode, Icon, labelKey]) => (
                    <Button
                      key={mode}
                      type="button"
                      size="xs"
                      variant={theme === mode ? "default" : "outline"}
                      onClick={() => setTheme(mode)}
                    >
                      <Icon className="size-3 mr-1" />
                      {t(labelKey)}
                    </Button>
                  ))}
                </div>
              </div>

              {/* GPS Duty Setting */}
              <div className="space-y-1.5 pt-2 border-t border-border">
                <label className="text-xs font-medium text-foreground flex items-center gap-1.5">
                  <Navigation className="size-3.5" />
                  <span>{t("fieldOps.native_account_gps_duty_label")}</span>
                </label>
                <Select
                  value={dutyStatus}
                  onValueChange={(v) => onDutyStatusChange(v as DutyStatus)}
                >
                  <SelectTrigger className="h-9 text-xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="OFF_DUTY">{t("fieldOps.native_duty_off")}</SelectItem>
                    <SelectItem value="ON_DUTY">{t("fieldOps.native_duty_on")}</SelectItem>
                    <SelectItem value="EN_ROUTE">{t("fieldOps.native_duty_en_route")}</SelectItem>
                    <SelectItem value="ON_SITE">{t("fieldOps.native_duty_on_site")}</SelectItem>
                  </SelectContent>
                </Select>
                <p className="text-[11px] font-mono text-muted-foreground">
                  {t("fieldOps.native_account_gps_interval_hint", { sec: gpsInterval })}
                </p>
              </div>

              {/* Offline Maps Manager Shortcut */}
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="w-full"
                onClick={onOpenOfflineMaps}
              >
                <Download className="size-3.5 mr-1.5" />
                {t("fieldOps.native_account_offline_maps")}
              </Button>
            </CardContent>
          </Card>
        </div>
      )}

      {/* Sub-Tab 2: Security, Password & Sessions */}
      {subTab === "security" && (
        <MobileAccountSecuritySection
          securitySummary={securitySummary}
          passwordPolicy={passwordPolicy}
          devices={devices}
          isOnline={isOnline}
          onLockNow={onLockNow}
          onSessionsChanged={() => void loadAccountData()}
        />
      )}

      {/* Sub-Tab 3: App Version & Patch Updater */}
      {subTab === "app" && (
        <AppVersionTab
          workspace={workspace}
          installedPatch={installedPatch}
          versionInfo={versionInfo}
          isOnline={isOnline}
          isChecking={isCheckingVersion}
          onCheckUpdates={onCheckUpdates}
          onPatchApplied={onPatchApplied}
        />
      )}
    </div>
  );
}
