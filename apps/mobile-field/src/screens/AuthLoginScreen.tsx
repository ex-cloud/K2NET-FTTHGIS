import { ExternalLink, Loader2, LockKeyhole, ShieldAlert } from "lucide-react";
import { Badge, Button, Card, CardContent } from "@k2net/ui";
import { useTranslation } from "@k2net/i18n";
import type { VerifiedWorkspaceContext } from "../native";
import { GateStepIndicator } from "./GateStepIndicator";

export function AuthLoginScreen({
  workspace,
  isAuthenticating,
  isRegisteringDevice,
  errorMessage,
  onSignIn,
  onChangeWorkspace,
}: {
  workspace: VerifiedWorkspaceContext;
  isAuthenticating: boolean;
  isRegisteringDevice: boolean;
  errorMessage: string | null;
  onSignIn: () => void;
  onChangeWorkspace: () => void;
}) {
  const { t } = useTranslation();
  const busy = isAuthenticating || isRegisteringDevice;

  return (
    <div className="min-h-screen bg-background text-foreground flex flex-col">
      <GateStepIndicator activeStep={3} />

      <main className="flex-1 w-full max-w-md mx-auto px-4 py-4 flex flex-col justify-between gap-4 pb-[calc(env(safe-area-inset-bottom)+1.25rem)]">
        <div className="space-y-4">
          <div className="space-y-1.5">
            <Badge variant="outline" className="text-[11px] font-mono">
              {t("fieldOps.native_auth_workspace_badge", {
                workspace: `${workspace.organizationName} (${workspace.slug})`,
              })}
            </Badge>
            <h1 className="text-lg font-semibold tracking-tight pt-1">
              {t("fieldOps.native_auth_title")}
            </h1>
            <p className="text-xs text-muted-foreground leading-relaxed">
              {t("fieldOps.native_auth_desc")}
            </p>
          </div>

          <Card>
            <CardContent className="p-4 space-y-3">
              <div className="rounded-md border border-border bg-muted/30 px-3 py-2.5 flex items-center gap-2.5">
                <LockKeyhole className="size-4 text-foreground shrink-0" />
                <div className="min-w-0 text-[11px] font-mono text-muted-foreground truncate">
                  {workspace.workspaceOrigin}
                </div>
              </div>

              {errorMessage && (
                <div className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive flex items-start gap-2">
                  <ShieldAlert className="size-4 shrink-0 mt-0.5" />
                  <span>{errorMessage}</span>
                </div>
              )}

              <Button
                type="button"
                size="sm"
                className="w-full"
                disabled={busy}
                onClick={onSignIn}
              >
                {busy ? (
                  <Loader2 className="size-3.5 mr-1.5 animate-spin" />
                ) : (
                  <ExternalLink className="size-3.5 mr-1.5" />
                )}
                {isRegisteringDevice
                  ? t("fieldOps.native_auth_registering_device")
                  : isAuthenticating
                    ? t("fieldOps.native_auth_signing_in")
                    : t("fieldOps.native_auth_btn_signin")}
              </Button>
            </CardContent>
          </Card>
        </div>

        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="w-full"
          disabled={busy}
          onClick={onChangeWorkspace}
        >
          {t("fieldOps.native_auth_change_workspace")}
        </Button>
      </main>
    </div>
  );
}
