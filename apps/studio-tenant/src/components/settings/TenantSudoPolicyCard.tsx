import { Label, Switch } from "@k2net/ui";
import { ShieldCheck } from "lucide-react";
import { useTranslation } from "@k2net/i18n";

export interface TenantSecurityPolicyResponse {
  mfaEnforced: boolean;
  sessionIdleMinutes?: number;
  sessionIdleTimeoutMinutes?: number;
  lockedByPlatform?: boolean;
  isLockedByPlatform?: boolean;
  isMfaEnforcedByPlatform?: boolean;
  ipAllowlistCidrs?: string;
  ipPolicyMode?: "ENFORCE" | "MONITOR_ONLY";
  allowedCountries?: string[];
  allowBreakGlassIpBypass?: boolean;
  ipAllowlistPlatformAllowed?: boolean;
  callerIp?: string | null;
  callerCountry?: string | null;
  allowSocialLogin?: boolean;
  googleHostedDomain?: string;
  sudoStrictNoGrace?: boolean;
  sudoRequireCadLock?: boolean;
}

export function TenantSudoPolicyCard({
  sudoStrictNoGrace,
  onChangeStrict,
  sudoRequireCadLock,
  onChangeCadLock,
  disabled,
}: {
  sudoStrictNoGrace: boolean;
  onChangeStrict: (v: boolean) => void;
  sudoRequireCadLock: boolean;
  onChangeCadLock: (v: boolean) => void;
  disabled: boolean;
}) {
  const { t } = useTranslation();
  return (
    <div className="space-y-3 p-3 rounded-lg bg-muted/30 border border-border/40">
      <div className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
        <ShieldCheck className="size-3.5 text-primary" />
        <span>{t("settings.sudo_policy_title")}</span>
      </div>
      <div className="flex items-center justify-between gap-4">
        <div className="space-y-0.5 max-w-lg">
          <Label className="text-xs font-medium">{t("settings.sudo_strict_label")}</Label>
          <p className="text-[11px] text-muted-foreground">{t("settings.sudo_strict_desc")}</p>
        </div>
        <Switch checked={sudoStrictNoGrace} disabled={disabled} onCheckedChange={onChangeStrict} />
      </div>
      <div className="flex items-center justify-between gap-4 pt-2.5 border-t border-border/40">
        <div className="space-y-0.5 max-w-lg">
          <Label className="text-xs font-medium">{t("settings.sudo_cad_lock_label")}</Label>
          <p className="text-[11px] text-muted-foreground">{t("settings.sudo_cad_lock_desc")}</p>
        </div>
        <Switch checked={sudoRequireCadLock} disabled={disabled} onCheckedChange={onChangeCadLock} />
      </div>
      <p className="text-[10px] text-muted-foreground pt-1 border-t border-border/40 leading-relaxed">
        {t("settings.sudo_core_mandatory_note")}
      </p>
    </div>
  );
}
