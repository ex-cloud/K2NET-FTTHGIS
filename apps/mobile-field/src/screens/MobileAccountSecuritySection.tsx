import * as React from "react";
import {
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  Laptop,
  Loader2,
  Lock,
  ShieldCheck,
  Smartphone,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";
import { Badge, Button, Card, CardContent, Input } from "@k2net/ui";
import { useTranslation } from "@k2net/i18n";
import { apiClient } from "@tenant-field/lib/api-client";

export interface MobileAccountSecuritySummary {
  username?: string;
  fullName?: string;
  email?: string;
  phone?: string;
  avatarUrl?: string | null;
  mfaEnabled?: boolean;
  totpEnabled?: boolean;
  emailOtpEnabled?: boolean;
  passkeyCount?: number;
}

export interface MobilePasswordPolicy {
  minLength?: number;
  requireUppercase?: boolean;
  requireNumbers?: boolean;
  requireSymbols?: boolean;
}

export interface MobileDeviceSession {
  id: number;
  deviceName?: string;
  deviceType?: string;
  ipAddress?: string;
  lastActiveAt?: string;
  current?: boolean;
}

function MfaAndLockCard({
  securitySummary,
  onLockNow,
}: {
  securitySummary: MobileAccountSecuritySummary | null;
  onLockNow: () => void;
}) {
  const { t } = useTranslation();
  return (
    <Card>
      <CardContent className="p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <ShieldCheck className="size-4 text-foreground shrink-0" />
            <h3 className="text-xs font-semibold text-foreground truncate">
              {t("fieldOps.native_account_mfa_summary_title")}
            </h3>
          </div>
          <Badge
            variant={securitySummary?.mfaEnabled ? "default" : "outline"}
            className="text-[10px] font-mono shrink-0"
          >
            {securitySummary?.mfaEnabled
              ? t("settings.account.mfa_status_active")
              : t("settings.account.mfa_status_inactive")}
          </Badge>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <Badge variant="outline" className="text-[10px] font-mono">
            TOTP: {securitySummary?.totpEnabled ? "ON" : "OFF"}
          </Badge>
          <Badge variant="outline" className="text-[10px] font-mono">
            Email OTP: {securitySummary?.emailOtpEnabled ? "ON" : "OFF"}
          </Badge>
          {(securitySummary?.passkeyCount ?? 0) > 0 && (
            <Badge variant="outline" className="text-[10px] font-mono">
              Passkey: {securitySummary?.passkeyCount}
            </Badge>
          )}
        </div>

        <Button
          type="button"
          size="sm"
          variant="outline"
          className="w-full"
          onClick={onLockNow}
        >
          <Lock className="size-3.5 mr-1.5" />
          {t("fieldOps.native_account_quick_lock")}
        </Button>
      </CardContent>
    </Card>
  );
}

function ChangePasswordCard({
  passwordPolicy,
  isOnline,
}: {
  passwordPolicy: MobilePasswordPolicy | null;
  isOnline: boolean;
}) {
  const { t } = useTranslation();
  const [currentPassword, setCurrentPassword] = React.useState("");
  const [newPassword, setNewPassword] = React.useState("");
  const [confirmPassword, setConfirmPassword] = React.useState("");
  const [showPwd, setShowPwd] = React.useState(false);
  const [isSavingPwd, setIsSavingPwd] = React.useState(false);

  const minLen = passwordPolicy?.minLength ?? 8;
  const canSubmit =
    isOnline &&
    !isSavingPwd &&
    Boolean(currentPassword) &&
    newPassword.length >= minLen &&
    Boolean(confirmPassword);

  const handlePasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canSubmit) return;
    if (newPassword !== confirmPassword) {
      toast.error(t("fieldOps.native_account_password_mismatch"));
      return;
    }
    setIsSavingPwd(true);
    try {
      await apiClient("/api/v1/users/me/change-password", {
        method: "POST",
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      toast.success(t("settings.account.password_changed_success"));
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : t("settings.account.password_change_failed")
      );
    } finally {
      setIsSavingPwd(false);
    }
  };

  return (
    <Card>
      <CardContent className="p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <KeyRound className="size-4 text-foreground shrink-0" />
            <h3 className="text-xs font-semibold text-foreground">
              {t("settings.account.password_title")}
            </h3>
          </div>
          <button
            type="button"
            onClick={() => setShowPwd((v) => !v)}
            className="text-muted-foreground hover:text-foreground cursor-pointer"
            aria-label={showPwd ? "Hide passwords" : "Show passwords"}
          >
            {showPwd ? <EyeOff className="size-3.5" /> : <Eye className="size-3.5" />}
          </button>
        </div>

        <form onSubmit={(e) => void handlePasswordSubmit(e)} className="space-y-2.5">
          <Input
            type={showPwd ? "text" : "password"}
            value={currentPassword}
            onChange={(e) => setCurrentPassword(e.target.value)}
            placeholder={t("settings.account.current_password_placeholder")}
            disabled={!isOnline || isSavingPwd}
            className="h-9 text-xs"
          />
          <Input
            type={showPwd ? "text" : "password"}
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
            placeholder={t("settings.account.new_password_placeholder")}
            disabled={!isOnline || isSavingPwd}
            className="h-9 text-xs"
          />
          <Input
            type={showPwd ? "text" : "password"}
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
            placeholder={t("settings.account.confirm_password_placeholder")}
            disabled={!isOnline || isSavingPwd}
            className="h-9 text-xs"
          />
          <p className="text-[11px] text-muted-foreground flex items-center gap-1.5">
            <CheckCircle2
              className={`size-3 shrink-0 ${
                newPassword.length >= minLen ? "text-foreground" : "text-muted-foreground/50"
              }`}
            />
            <span>{t("settings.account.policy_min_length", { count: minLen })}</span>
          </p>
          <Button type="submit" size="sm" className="w-full" disabled={!canSubmit}>
            {isSavingPwd && <Loader2 className="size-3.5 mr-1.5 animate-spin" />}
            {t("settings.account.change_password_btn")}
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}

function ActiveSessionsCard({
  devices,
  isOnline,
  onSessionsChanged,
}: {
  devices: MobileDeviceSession[];
  isOnline: boolean;
  onSessionsChanged: () => void;
}) {
  const { t } = useTranslation();
  const [revokingId, setRevokingId] = React.useState<number | "others" | null>(null);
  const otherSessions = devices.filter((d) => !d.current);

  const handleRevokeOne = async (id: number) => {
    if (!isOnline) return;
    setRevokingId(id);
    try {
      await apiClient(`/api/v1/me/devices/${id}`, { method: "DELETE" });
      toast.success(t("settings.account.device_revoked_success"));
      onSessionsChanged();
    } catch {
      toast.error(t("settings.account.device_revoke_failed"));
    } finally {
      setRevokingId(null);
    }
  };

  const handleRevokeOthers = async () => {
    if (!isOnline) return;
    setRevokingId("others");
    try {
      await apiClient("/api/v1/me/devices/others", { method: "DELETE" });
      toast.success(t("settings.account.all_sessions_revoked_success"));
      onSessionsChanged();
    } catch {
      toast.error(t("settings.account.device_revoke_failed"));
    } finally {
      setRevokingId(null);
    }
  };

  return (
    <Card>
      <CardContent className="p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-xs font-semibold text-foreground">
            {t("settings.account.tab_sessions")}
          </h3>
          {otherSessions.length > 0 && (
            <Button
              type="button"
              size="xs"
              variant="outline"
              disabled={!isOnline || revokingId !== null}
              onClick={() => void handleRevokeOthers()}
            >
              {revokingId === "others" && <Loader2 className="size-3 mr-1 animate-spin" />}
              {t("fieldOps.native_account_sessions_revoke_others")}
            </Button>
          )}
        </div>

        {devices.length === 0 ? (
          <p className="text-xs text-muted-foreground py-2">
            {t("fieldOps.native_account_sessions_empty")}
          </p>
        ) : (
          <div className="divide-y divide-border rounded-md border border-border">
            {devices.map((dev) => {
              const isMobile = /android|ios|mobile/i.test(dev.deviceType || dev.deviceName || "");
              return (
                <div
                  key={dev.id}
                  className="px-3 py-2.5 flex items-center justify-between gap-2"
                >
                  <div className="flex items-start gap-2 min-w-0">
                    {isMobile ? (
                      <Smartphone className="size-3.5 text-muted-foreground shrink-0 mt-0.5" />
                    ) : (
                      <Laptop className="size-3.5 text-muted-foreground shrink-0 mt-0.5" />
                    )}
                    <div className="min-w-0">
                      <p className="text-xs font-medium text-foreground truncate">
                        {dev.deviceName || "Session"}
                      </p>
                      <p className="text-[10px] font-mono text-muted-foreground truncate">
                        {dev.ipAddress || "—"}
                        {dev.lastActiveAt
                          ? ` · ${new Date(dev.lastActiveAt).toLocaleDateString()}`
                          : ""}
                      </p>
                    </div>
                  </div>
                  {!dev.current && (
                    <Button
                      type="button"
                      size="xs"
                      variant="outline"
                      disabled={!isOnline || revokingId !== null}
                      onClick={() => void handleRevokeOne(dev.id)}
                    >
                      {revokingId === dev.id ? (
                        <Loader2 className="size-3 animate-spin" />
                      ) : (
                        <>
                          <Trash2 className="size-3 mr-1" />
                          {t("fieldOps.native_account_sessions_revoke_one")}
                        </>
                      )}
                    </Button>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </CardContent>
    </Card>
  );
}

export function MobileAccountSecuritySection({
  securitySummary,
  passwordPolicy,
  devices,
  isOnline,
  onLockNow,
  onSessionsChanged,
}: {
  securitySummary: MobileAccountSecuritySummary | null;
  passwordPolicy: MobilePasswordPolicy | null;
  devices: MobileDeviceSession[];
  isOnline: boolean;
  onLockNow: () => void;
  onSessionsChanged: () => void;
}) {
  return (
    <div className="space-y-3">
      <MfaAndLockCard securitySummary={securitySummary} onLockNow={onLockNow} />
      <ChangePasswordCard passwordPolicy={passwordPolicy} isOnline={isOnline} />
      <ActiveSessionsCard
        devices={devices}
        isOnline={isOnline}
        onSessionsChanged={onSessionsChanged}
      />
    </div>
  );
}
