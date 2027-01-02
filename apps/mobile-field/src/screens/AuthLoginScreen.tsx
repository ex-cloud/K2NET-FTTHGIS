import * as React from "react";
import {
  ArrowLeft,
  ExternalLink,
  Eye,
  EyeOff,
  Loader2,
  LockKeyhole,
  ShieldAlert,
} from "lucide-react";
import { Badge, Button, Card, CardContent, Input } from "@k2net/ui";
import { useTranslation } from "@k2net/i18n";
import type { VerifiedWorkspaceContext } from "../native";
import { GateStepIndicator } from "./GateStepIndicator";

export function AuthLoginScreen({
  workspace,
  isAuthenticating,
  isRegisteringDevice,
  errorMessage,
  onPasswordSignIn,
  onSignIn,
  onChangeWorkspace,
}: {
  workspace: VerifiedWorkspaceContext;
  isAuthenticating: boolean;
  isRegisteringDevice: boolean;
  errorMessage: string | null;
  onPasswordSignIn: (username: string, password: string) => void;
  onSignIn: () => void;
  onChangeWorkspace: () => void;
}) {
  const { t } = useTranslation();
  const [username, setUsername] = React.useState("");
  const [password, setPassword] = React.useState("");
  const [showPassword, setShowPassword] = React.useState(false);

  const busy = isAuthenticating || isRegisteringDevice;
  const enforceSso = Boolean(workspace.enforceSso);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (busy || !username.trim() || !password) return;
    onPasswordSignIn(username.trim(), password);
  };

  return (
    <div className="min-h-[100dvh] w-full overflow-x-hidden bg-background text-foreground flex flex-col">
      <GateStepIndicator activeStep={3} />

      <main className="flex-1 w-full max-w-md mx-auto px-5 pt-2 pb-[max(env(safe-area-inset-bottom),1.5rem)] flex flex-col justify-between gap-5">
        <div className="space-y-4">
          <div className="space-y-2">
            <Badge variant="outline" className="text-[11px] font-mono max-w-full truncate">
              {t("fieldOps.native_auth_workspace_badge", {
                workspace: `${workspace.organizationName} (${workspace.slug})`,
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
                  {workspace.workspaceOrigin}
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
                </form>
              )}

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
