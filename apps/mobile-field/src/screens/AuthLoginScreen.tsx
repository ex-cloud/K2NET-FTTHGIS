import * as React from "react";
import {
  ArrowLeft,
  ArrowRight,
  ExternalLink,
  Eye,
  EyeOff,
  Loader2,
  LockKeyhole,
  ShieldAlert,
  User,
  UserPlus,
  X,
} from "lucide-react";
import { Badge, Button, Card, CardContent, Input } from "@k2net/ui";
import { useTranslation } from "@k2net/i18n";
import {
  loadSavedAccountProfiles,
  removeSavedAccountProfile,
  verifyWorkspacePublicContext,
  type SavedMobileAccountProfile,
  type VerifiedWorkspaceContext,
} from "../native";
import { GateStepIndicator } from "./GateStepIndicator";

export function AuthLoginScreen({
  workspace,
  isAuthenticating,
  isRegisteringDevice,
  errorMessage,
  onWorkspaceContextRefreshed,
  onPasswordSignIn,
  onSignIn,
  onChangeWorkspace,
}: {
  workspace: VerifiedWorkspaceContext;
  isAuthenticating: boolean;
  isRegisteringDevice: boolean;
  errorMessage: string | null;
  onWorkspaceContextRefreshed?: (next: VerifiedWorkspaceContext) => void;
  onPasswordSignIn: (username: string, password: string, saveProfile: boolean) => void;
  onSignIn: () => void;
  onChangeWorkspace: () => void;
}) {
  const { t } = useTranslation();
  const [liveWorkspace, setLiveWorkspace] = React.useState<VerifiedWorkspaceContext>(workspace);
  const [savedProfiles, setSavedProfiles] = React.useState<SavedMobileAccountProfile[]>([]);
  const [showProfilePicker, setShowProfilePicker] = React.useState(false);
  const [username, setUsername] = React.useState("");
  const [password, setPassword] = React.useState("");
  const [saveProfile, setSaveProfile] = React.useState(true);
  const [showPassword, setShowPassword] = React.useState(false);
  const passwordInputRef = React.useRef<HTMLInputElement | null>(null);

  const busy = isAuthenticating || isRegisteringDevice;

  // Dynamically refresh live tenant auth policy (hasSso, allowSocialLogin, enforceSso)
  // and load saved account profiles for this workspace.
  React.useEffect(() => {
    setLiveWorkspace(workspace);
    let active = true;

    void loadSavedAccountProfiles(workspace.slug).then((profiles) => {
      if (!active) return;
      setSavedProfiles(profiles);
      if (profiles.length > 0 && !username) {
        setShowProfilePicker(true);
      }
    });

    const host = workspace.workspaceOrigin.replace(/^https?:\/\//i, "");
    void verifyWorkspacePublicContext({
      slug: workspace.slug,
      origin: workspace.workspaceOrigin,
      host,
    })
      .then((fresh) => {
        if (!active) return;
        setLiveWorkspace(fresh);
        onWorkspaceContextRefreshed?.(fresh);
      })
      .catch(() => {
        // Keep last verified workspace context when temporarily offline
      });

    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [workspace.slug, workspace.workspaceOrigin]);

  const enforceSso = Boolean(liveWorkspace.enforceSso);
  const showSsoOrSocialButton = Boolean(
    liveWorkspace.hasSso || liveWorkspace.allowSocialLogin || liveWorkspace.enforceSso
  );

  const handleSelectSavedProfile = (profile: SavedMobileAccountProfile) => {
    setUsername(profile.email);
    setShowProfilePicker(false);
    window.setTimeout(() => passwordInputRef.current?.focus(), 60);
  };

  const handleRemoveSavedProfile = async (
    e: React.MouseEvent,
    profile: SavedMobileAccountProfile
  ) => {
    e.stopPropagation();
    await removeSavedAccountProfile(profile.workspaceSlug, profile.email);
    const next = savedProfiles.filter((p) => p.email !== profile.email);
    setSavedProfiles(next);
    if (next.length === 0) setShowProfilePicker(false);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (busy || !username.trim() || !password) return;
    onPasswordSignIn(username.trim(), password, saveProfile);
  };

  return (
    <div className="min-h-[100dvh] w-full overflow-x-hidden bg-background text-foreground flex flex-col">
      <GateStepIndicator activeStep={3} />

      <main className="flex-1 w-full max-w-md mx-auto px-5 pt-2 pb-[max(env(safe-area-inset-bottom),1.5rem)] flex flex-col justify-between gap-5">
        <div className="space-y-4">
          <div className="space-y-2">
            <Badge variant="outline" className="text-[11px] font-mono max-w-full truncate">
              {t("fieldOps.native_auth_workspace_badge", {
                workspace: `${liveWorkspace.organizationName} (${liveWorkspace.slug})`,
              })}
            </Badge>
            <h1 className="text-xl font-semibold tracking-tight leading-snug">
              {t("fieldOps.native_auth_title")}
            </h1>
            <p className="text-xs text-muted-foreground leading-relaxed">
              {t("fieldOps.native_auth_desc")}
            </p>
          </div>

          <Card className="overflow-hidden">
            <CardContent className="p-4 space-y-4">
              <div className="rounded-lg border border-border bg-muted/30 px-3 py-2 flex items-center gap-2">
                <LockKeyhole className="size-3.5 text-foreground shrink-0" />
                <span className="min-w-0 text-[11px] font-mono text-muted-foreground truncate">
                  {liveWorkspace.workspaceOrigin}
                </span>
              </div>

              {errorMessage && (
                <div className="rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2.5 text-xs text-destructive flex items-start gap-2">
                  <ShieldAlert className="size-4 shrink-0 mt-0.5" />
                  <span className="leading-relaxed">{errorMessage}</span>
                </div>
              )}

              {enforceSso ? (
                <p className="text-xs text-muted-foreground leading-relaxed rounded-lg border border-border bg-muted/30 px-3 py-2.5">
                  {t("fieldOps.native_auth_enforce_sso_notice")}
                </p>
              ) : showProfilePicker && savedProfiles.length > 0 ? (
                <div className="space-y-2.5">
                  <p className="text-xs font-medium text-foreground">
                    {t("fieldOps.native_auth_saved_profiles_title")}
                  </p>
                  <div className="space-y-2">
                    {savedProfiles.map((profile, idx) => (
                      <div
                        key={profile.email}
                        role="button"
                        tabIndex={0}
                        onClick={() => handleSelectSavedProfile(profile)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter" || e.key === " ") handleSelectSavedProfile(profile);
                        }}
                        className="rounded-lg border border-border bg-card hover:bg-muted/40 px-3 py-2.5 flex items-center justify-between gap-2 transition-colors cursor-pointer"
                      >
                        <div className="flex items-center gap-2.5 min-w-0 flex-1">
                          <div className="size-8 rounded-full border border-border bg-muted flex items-center justify-center shrink-0">
                            <User className="size-4 text-muted-foreground" />
                          </div>
                          <div className="min-w-0 flex-1">
                            <p className="text-xs font-medium text-foreground truncate">
                              {profile.email}
                            </p>
                            <div className="flex items-center gap-1.5 mt-0.5">
                              {profile.displayName && profile.displayName !== profile.email && (
                                <span className="text-[11px] text-muted-foreground truncate">
                                  {profile.displayName}
                                </span>
                              )}
                              {idx === 0 && (
                                <Badge variant="secondary" className="text-[9px] px-1.5 py-0">
                                  {t("fieldOps.native_auth_saved_last_used")}
                                </Badge>
                              )}
                            </div>
                          </div>
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          <ArrowRight className="size-3.5 text-muted-foreground" />
                          <button
                            type="button"
                            onClick={(e) => void handleRemoveSavedProfile(e, profile)}
                            className="p-1 text-muted-foreground hover:text-destructive cursor-pointer"
                            aria-label={t("fieldOps.native_auth_remove_profile")}
                          >
                            <X className="size-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="w-full h-9 text-xs"
                    onClick={() => {
                      setUsername("");
                      setPassword("");
                      setShowProfilePicker(false);
                    }}
                  >
                    <UserPlus className="size-3.5 mr-1.5" />
                    <span>{t("fieldOps.native_auth_use_another_account")}</span>
                  </Button>
                </div>
              ) : (
                <form onSubmit={handleSubmit} className="space-y-3">
                  <div className="space-y-1.5">
                    <label
                      htmlFor="mobile-login-email"
                      className="text-xs font-medium text-foreground block"
                    >
                      {t("fieldOps.native_auth_email_label")}
                    </label>
                    <Input
                      id="mobile-login-email"
                      type="email"
                      inputMode="email"
                      autoComplete="username"
                      autoCapitalize="none"
                      autoCorrect="off"
                      spellCheck={false}
                      value={username}
                      onChange={(e) => setUsername(e.target.value)}
                      placeholder={t("fieldOps.native_auth_email_placeholder")}
                      disabled={busy}
                      className="h-10 text-xs"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <label
                      htmlFor="mobile-login-password"
                      className="text-xs font-medium text-foreground block"
                    >
                      {t("fieldOps.native_auth_password_label")}
                    </label>
                    <div className="relative">
                      <Input
                        ref={passwordInputRef}
                        id="mobile-login-password"
                        type={showPassword ? "text" : "password"}
                        autoComplete="current-password"
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder={t("fieldOps.native_auth_password_placeholder")}
                        disabled={busy}
                        className="h-10 text-xs pr-9"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword((prev) => !prev)}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground cursor-pointer"
                        aria-label={showPassword ? "Hide password" : "Show password"}
                      >
                        {showPassword ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                      </button>
                    </div>
                  </div>

                  <label className="flex items-center gap-2 text-[11px] text-muted-foreground cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={saveProfile}
                      onChange={(e) => setSaveProfile(e.target.checked)}
                      className="size-3.5 rounded border-border accent-foreground"
                    />
                    <span>{t("fieldOps.native_auth_save_profile_label")}</span>
                  </label>

                  <Button
                    type="submit"
                    size="sm"
                    className="w-full h-10 text-xs font-medium"
                    disabled={busy || !username.trim() || !password}
                  >
                    {busy ? (
                      <>
                        <Loader2 className="size-3.5 mr-1.5 animate-spin" />
                        <span>
                          {isRegisteringDevice
                            ? t("fieldOps.native_auth_registering_device")
                            : t("fieldOps.native_auth_signing_in")}
                        </span>
                      </>
                    ) : (
                      <span>{t("fieldOps.native_auth_btn_submit")}</span>
                    )}
                  </Button>

                  {savedProfiles.length > 0 && (
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      className="w-full h-8 text-xs text-muted-foreground"
                      disabled={busy}
                      onClick={() => setShowProfilePicker(true)}
                    >
                      {t("fieldOps.native_auth_view_saved_profiles")}
                    </Button>
                  )}
                </form>
              )}

              {/* Dynamic SSO / Social button: ONLY visible when Tenant Admin enables SSO or Social Login */}
              {showSsoOrSocialButton && (
                <>
                  {!enforceSso && (
                    <div className="relative flex items-center py-0.5">
                      <div className="flex-1 border-t border-border" />
                      <span className="px-2.5 text-[10px] uppercase tracking-wider text-muted-foreground">
                        {t("fieldOps.native_auth_or_sso")}
                      </span>
                      <div className="flex-1 border-t border-border" />
                    </div>
                  )}

                  <Button
                    type="button"
                    size="sm"
                    variant={enforceSso ? "default" : "outline"}
                    className="w-full h-9 text-xs"
                    disabled={busy}
                    onClick={onSignIn}
                  >
                    {busy ? (
                      <Loader2 className="size-3.5 mr-1.5 animate-spin" />
                    ) : (
                      <ExternalLink className="size-3.5 mr-1.5" />
                    )}
                    <span>{t("fieldOps.native_auth_btn_signin")}</span>
                  </Button>
                </>
              )}
            </CardContent>
          </Card>
        </div>

        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="w-full h-9 text-xs text-muted-foreground"
          disabled={busy}
          onClick={onChangeWorkspace}
        >
          <ArrowLeft className="size-3.5 mr-1.5" />
          <span>{t("fieldOps.native_auth_change_workspace")}</span>
        </Button>
      </main>
    </div>
  );
}
