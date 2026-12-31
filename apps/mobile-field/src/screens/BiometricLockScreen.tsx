import { Fingerprint, LogOut, ShieldOff } from "lucide-react";
import { Button, Card, CardContent } from "@k2net/ui";
import { useTranslation } from "@k2net/i18n";

export function BiometricLockScreen({
  actorLabel,
  workspaceName,
  errorMessage,
  onUnlock,
  onSignOutAndWipe,
}: {
  actorLabel: string;
  workspaceName: string;
  errorMessage: string | null;
  onUnlock: () => void;
  onSignOutAndWipe: () => void;
}) {
  const { t } = useTranslation();

  return (
    <div className="min-h-screen bg-background text-foreground flex items-center justify-center p-4">
      <Card className="w-full max-w-sm">
        <CardContent className="p-6 text-center space-y-4">
          <div className="size-11 rounded-full border border-border bg-muted/40 mx-auto flex items-center justify-center">
            <Fingerprint className="size-5 text-foreground" />
          </div>
          <div className="space-y-1">
            <h1 className="text-base font-semibold">{t("fieldOps.native_biometric_title")}</h1>
            <p className="text-xs text-muted-foreground leading-relaxed">
              {t("fieldOps.native_biometric_desc")}
            </p>
            <p className="text-[11px] font-mono text-muted-foreground pt-1 truncate">
              {workspaceName} · {actorLabel}
            </p>
          </div>

          {errorMessage && (
            <p className="text-xs text-destructive bg-destructive/10 border border-destructive/30 rounded-md px-3 py-2">
              {errorMessage}
            </p>
          )}

          <div className="space-y-2 pt-1">
            <Button type="button" size="sm" className="w-full" onClick={onUnlock}>
              <Fingerprint className="size-3.5 mr-1.5" />
              {t("fieldOps.native_biometric_unlock")}
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="w-full"
              onClick={onSignOutAndWipe}
            >
              <LogOut className="size-3.5 mr-1.5" />
              {t("fieldOps.native_biometric_switch_account")}
            </Button>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}

export function DeviceRevokedScreen({
  reason,
  onReset,
}: {
  reason: string;
  onReset: () => void;
}) {
  const { t } = useTranslation();

  return (
    <div className="min-h-screen bg-background text-foreground flex items-center justify-center p-4">
      <Card className="w-full max-w-sm border-destructive/40">
        <CardContent className="p-6 text-center space-y-4">
          <div className="size-11 rounded-full border border-destructive/40 bg-destructive/10 mx-auto flex items-center justify-center">
            <ShieldOff className="size-5 text-destructive" />
          </div>
          <div className="space-y-1.5">
            <h1 className="text-base font-semibold text-foreground">
              {t("fieldOps.native_revoked_title")}
            </h1>
            <p className="text-xs text-muted-foreground leading-relaxed">
              {t("fieldOps.native_revoked_desc")}
            </p>
            {reason && (
              <p className="text-[11px] font-mono text-destructive pt-1">
                {t("fieldOps.native_revoked_reason", { reason })}
              </p>
            )}
          </div>
          <Button type="button" size="sm" className="w-full" onClick={onReset}>
            {t("fieldOps.native_revoked_reset")}
          </Button>
        </CardContent>
      </Card>
    </div>
  );
}
