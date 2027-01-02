import * as React from "react";
import { useTranslation } from "@k2net/i18n";
import { toast } from "sonner";
import {
  AccountPreferencesShell,
  emitAvatarUpdatedEvent,
  useIdleTimeout,
  IdleLockModal,
  TotpSetupModal,
  PasskeyRegisterModal,
  EmailOtpSetupModal,
  type AccountLabels,
  type UserProfileData,
  type PersonalSecuritySummaryData,
  type PasswordPolicyData,
  type DeviceSessionData,
  type WebauthnCredentialData,
  type WebauthnRegisterChallengeData,
  type SocialIdentityData,
  type BackupCodesStatusData,
} from "@k2net/ui";
import {
  useAuth,
  fetchSudoStatus,
  revokeSudoMode,
  requestSudoElevation,
  onSudoStatusChange,
  type SudoStatusResponse,
} from "@k2net/auth/client";
import { apiClient, getApiAuthToken } from "../../lib/api-client";
import { PersonalAccessTokensCard } from "../../components/account/PersonalAccessTokensCard";

function useAccountLabels(): AccountLabels {
  const { t } = useTranslation();
  return React.useMemo(
    () => ({
      title: t("settings.account.title"),
      subtitle: t("settings.account.subtitle"),
      tabGeneral: t("settings.account.tab_general"),
      tabSecurity: t("settings.account.tab_security"),
      tabSessions: t("settings.account.tab_sessions"),
      tabIdentities: t("settings.account.tab_identities"),
      profileTitle: t("settings.account.profile_title"),
      profileDesc: t("settings.account.profile_desc"),
      fullNameLabel: t("settings.account.full_name_label"),
      fullNamePlaceholder: t("settings.account.full_name_placeholder"),
      usernameLabel: t("settings.account.username_label"),
      emailLabel: t("settings.account.email_label"),
      phoneLabel: t("settings.account.phone_label"),
      phonePlaceholder: t("settings.account.phone_placeholder"),
      phoneDesc: t("settings.account.phone_desc"),
      saveProfileBtn: t("settings.account.save_profile_btn"),
      saving: t("settings.account.saving"),
      profileSavedSuccess: t("settings.account.profile_saved_success"),
      profileSaveFailed: t("settings.account.profile_save_failed"),
      avatarLabel: t("settings.account.avatar_label"),
      avatarHint: t("settings.account.avatar_hint"),
      avatarUploadBtn: t("settings.account.avatar_upload_btn"),
      avatarUploading: t("settings.account.avatar_uploading"),
      avatarRemoveBtn: t("settings.account.avatar_remove_btn"),
      avatarUploadedSuccess: t("settings.account.avatar_uploaded_success"),
      avatarRemovedSuccess: t("settings.account.avatar_removed_success"),
      avatarUploadFailed: t("settings.account.avatar_upload_failed"),
      avatarInvalidType: t("settings.account.avatar_invalid_type"),
      passwordTitle: t("settings.account.password_title"),
      passwordDesc: t("settings.account.password_desc"),
      currentPasswordLabel: t("settings.account.current_password_label"),
      currentPasswordPlaceholder: t("settings.account.current_password_placeholder"),
      newPasswordLabel: t("settings.account.new_password_label"),
      newPasswordPlaceholder: t("settings.account.new_password_placeholder"),
      confirmPasswordLabel: t("settings.account.confirm_password_label"),
      confirmPasswordPlaceholder: t("settings.account.confirm_password_placeholder"),
      changePasswordBtn: t("settings.account.change_password_btn"),
      passwordChangedSuccess: t("settings.account.password_changed_success"),
      passwordChangeFailed: t("settings.account.password_change_failed"),
      passwordMismatchError: t("settings.account.password_mismatch_error"),
      passwordPolicyTitle: t("settings.account.password_policy_title"),
      policyMinLength: t("settings.account.policy_min_length"),
      policySymbols: t("settings.account.policy_symbols"),
      policyNumbers: t("settings.account.policy_numbers"),
      policyUppercase: t("settings.account.policy_uppercase"),
      strengthWeak: t("settings.account.strength_weak"),
      strengthMedium: t("settings.account.strength_medium"),
      strengthStrong: t("settings.account.strength_strong"),
      mfaTitle: t("settings.account.mfa_title"),
      mfaDesc: t("settings.account.mfa_desc"),
      mfaStatusActive: t("settings.account.mfa_status_active"),
      mfaStatusInactive: t("settings.account.mfa_status_inactive"),
      mfaLockedPlatform: t("settings.account.mfa_locked_platform"),
      mfaLockedTenant: t("settings.account.mfa_locked_tenant"),
      mfaOptional: t("settings.account.mfa_optional"),
      mfaSetupTotp: t("settings.account.mfa_setup_totp"),
      mfaSetupPasskey: t("settings.account.mfa_setup_passkey"),
      mfaOptInNotice: t("settings.account.mfa_opt_in_notice"),
      mfaReconfigureBtn: t("settings.account.mfa_reconfigure_btn"),
      mfaDisableBtn: t("settings.account.mfa_disable_btn"),
      mfaModalTitle: t("settings.account.mfa_modal_title"),
      mfaModalDesc: t("settings.account.mfa_modal_desc"),
      mfaStepScan: t("settings.account.mfa_step_scan"),
      mfaStepVerify: t("settings.account.mfa_step_verify"),
      mfaManualKeyLabel: t("settings.account.mfa_manual_key_label"),
      mfaCopyKey: t("settings.account.mfa_copy_key"),
      mfaKeyCopied: t("settings.account.mfa_key_copied"),
      mfaCodeLabel: t("settings.account.mfa_code_label"),
      mfaCodePlaceholder: t("settings.account.mfa_code_placeholder"),
      mfaCodeInvalid: t("settings.account.mfa_code_invalid"),
      mfaVerifyBtn: t("settings.account.mfa_verify_btn"),
      mfaVerifying: t("settings.account.mfa_verifying"),
      mfaActivatedSuccess: t("settings.account.mfa_activated_success"),
      mfaDisabledSuccess: t("settings.account.mfa_disabled_success"),
      mfaDisableConfirmTitle: t("settings.account.mfa_disable_confirm_title"),
      mfaDisableConfirmDesc: t("settings.account.mfa_disable_confirm_desc"),
      mfaEmailCardTitle: t("settings.account.mfa_email_card_title"),
      mfaEmailCardDesc: t("settings.account.mfa_email_card_desc"),
      mfaSetupEmail: t("settings.account.mfa_setup_email"),
      mfaDisableEmailBtn: t("settings.account.mfa_disable_email_btn"),
      mfaEmailVerifiedBadge: t("settings.account.mfa_email_verified_badge"),
      mfaEmailUnverifiedBadge: t("settings.account.mfa_email_unverified_badge"),
      mfaEmailUnverifiedHint: t("settings.account.mfa_email_unverified_hint"),
      mfaEmailModalTitle: t("settings.account.mfa_email_modal_title"),
      mfaEmailModalDesc: t("settings.account.mfa_email_modal_desc"),
      mfaEmailSendCodeBtn: t("settings.account.mfa_email_send_code_btn"),
      mfaEmailActivatedSuccess: t("settings.account.mfa_email_activated_success"),
      mfaEmailDisabledSuccess: t("settings.account.mfa_email_disabled_success"),
      mfaEmailDisableConfirmTitle: t("settings.account.mfa_email_disable_confirm_title"),
      mfaEmailDisableConfirmDesc: t("settings.account.mfa_email_disable_confirm_desc"),
      mfaPasskeyNotice: t("settings.account.mfa_passkey_notice"),
      sessionsTitle: t("settings.account.sessions_title"),
      sessionsDesc: t("settings.account.sessions_desc"),
      sessionsColDeviceOs: t("settings.account.sessions_col_device_os"),
      sessionsColBrowser: t("settings.account.sessions_col_browser"),
      sessionsColIp: t("settings.account.sessions_col_ip"),
      sessionsColLastActive: t("settings.account.sessions_col_last_active"),
      sessionsColStatus: t("settings.account.sessions_col_status"),
      sessionsColAction: t("settings.account.sessions_col_action"),
      currentDeviceBadge: t("settings.account.current_device_badge"),
      trustedBadge: t("settings.account.trusted_badge"),
      untrustedBadge: t("settings.account.untrusted_badge"),
      revokeDeviceBtn: t("settings.account.revoke_device_btn"),
      revokeAllSessionsBtn: t("settings.account.revoke_all_sessions_btn"),
      revokeAllConfirmTitle: t("settings.account.revoke_all_confirm_title"),
      revokeAllConfirmDesc: t("settings.account.revoke_all_confirm_desc"),
      revokeAllConfirmBtn: t("settings.account.revoke_all_confirm_btn"),
      deviceRevokedSuccess: t("settings.account.device_revoked_success"),
      deviceRevokeFailed: t("settings.account.device_revoke_failed"),
      allSessionsRevokedSuccess: t("settings.account.all_sessions_revoked_success"),
      noDevicesFound: t("settings.account.no_devices_found"),
      socialTitle: t("settings.account.social_title"),
      socialDesc: t("settings.account.social_desc"),
      connectedBadge: t("settings.account.connected_badge"),
      socialNotLinkedBadge: t("settings.account.social_not_linked_badge"),
      socialBridgeNoticeTitle: t("settings.account.social_bridge_notice_title"),
      socialBridgeNoticeDesc: t("settings.account.social_bridge_notice_desc"),
      socialCorpSsoTitle: t("settings.account.social_corp_sso_title"),
      socialCorpSsoDesc: t("settings.account.social_corp_sso_desc"),
      socialGoogleDesc: t("settings.account.social_google_desc"),
      socialGithubDesc: t("settings.account.social_github_desc"),
      idleLockTitle: t("settings.account.idle_lock_title"),
      idleLockDesc: t("settings.account.idle_lock_desc"),
      unlockSessionBtn: t("settings.account.unlock_session_btn"),
      passkeyModalTitle: t("settings.account.passkey_modal_title"),
      passkeyModalDesc: t("settings.account.passkey_modal_desc"),
      passkeyDeviceNameLabel: t("settings.account.passkey_device_name_label"),
      passkeyDeviceNamePlaceholder: t("settings.account.passkey_device_name_placeholder"),
      passkeyDeviceNameHint: t("settings.account.passkey_device_name_hint"),
      passkeyHowItWorksTitle: t("settings.account.passkey_how_it_works_title"),
      passkeyHowItWorksDesc: t("settings.account.passkey_how_it_works_desc"),
      passkeyRegisterBtn: t("settings.account.passkey_register_btn"),
      passkeyRegistering: t("settings.account.passkey_registering"),
      passkeySuccessTitle: t("settings.account.passkey_success_title"),
      passkeySuccessDesc: t("settings.account.passkey_success_desc"),
      passkeyUnsupported: t("settings.account.passkey_unsupported"),
      passkeyCancelled: t("settings.account.passkey_cancelled"),
      passkeyDeleteConfirmTitle: t("settings.account.passkey_delete_confirm_title"),
      passkeyDeleteConfirmDesc: t("settings.account.passkey_delete_confirm_desc"),
      passkeyDeletedSuccess: t("settings.account.passkey_deleted_success"),
      passkeyDeleteFailed: t("settings.account.passkey_delete_failed"),
      registeredPasskeysTitle: t("settings.account.registered_passkeys_title"),
      removePasskeyBtn: t("settings.account.remove_passkey_btn"),
      passkeyMethodTypeLabel: t("settings.account.passkey_method_type_label"),
      passkeyTypePlatformTitle: t("settings.account.passkey_type_platform_title"),
      passkeyTypePlatformDesc: t("settings.account.passkey_type_platform_desc"),
      passkeyTypeCrossPlatformTitle: t("settings.account.passkey_type_cross_platform_title"),
      passkeyTypeCrossPlatformDesc: t("settings.account.passkey_type_cross_platform_desc"),
      passkeyHowItWorksPlatformDesc: t("settings.account.passkey_how_it_works_platform_desc"),
      passkeyHowItWorksCrossPlatformDesc: t("settings.account.passkey_how_it_works_cross_platform_desc"),
      passkeyPlatformNotSupported: t("settings.account.passkey_platform_not_supported"),
      passkeySingleDeviceWarningTitle: t("settings.account.passkey_single_device_warning_title"),
      passkeySingleDeviceWarningDesc: t("settings.account.passkey_single_device_warning_desc"),
      passkeyAddSecondaryBtn: t("settings.account.passkey_add_secondary_btn"),
      passkeyMultiDeviceActiveBadge: t("settings.account.passkey_multi_device_active_badge"),
      backupCodesTitle: t("settings.account.backup_codes_title"),
      backupCodesDesc: t("settings.account.backup_codes_desc"),
      backupCodesActive: t("settings.account.backup_codes_active"),
      backupCodesInactive: t("settings.account.backup_codes_inactive"),
      backupCodesRemainingBadge: t("settings.account.backup_codes_remaining_badge"),
      backupCodesGenerateBtn: t("settings.account.backup_codes_generate_btn"),
      backupCodesRegenerateBtn: t("settings.account.backup_codes_regenerate_btn"),
      backupCodesViewBtn: t("settings.account.backup_codes_view_btn"),
      backupCodesModalTitle: t("settings.account.backup_codes_modal_title"),
      backupCodesModalDesc: t("settings.account.backup_codes_modal_desc"),
      backupCodesWarning: t("settings.account.backup_codes_warning"),
      backupCodesCopyBtn: t("settings.account.backup_codes_copy_btn"),
      backupCodesCopied: t("settings.account.backup_codes_copied"),
      backupCodesDownloadBtn: t("settings.account.backup_codes_download_btn"),
      backupCodesPrintBtn: t("settings.account.backup_codes_print_btn"),
      backupCodesRegenerateConfirmTitle: t("settings.account.backup_codes_regenerate_confirm_title"),
      backupCodesRegenerateConfirmDesc: t("settings.account.backup_codes_regenerate_confirm_desc"),
      doneBtn: t("settings.account.done_btn"),
      cancelBtn: t("settings.account.cancel_btn"),
      sudoCardTitle: t("settings.account.sudo_card_title"),
      sudoCardDesc: t("settings.account.sudo_card_desc"),
      sudoStatusActive: t("settings.account.sudo_status_active"),
      sudoStatusFreshLogin: t("settings.account.sudo_status_fresh_login"),
      sudoStatusLocked: t("settings.account.sudo_status_locked"),
      sudoStatusBreakGlassNotice: t("settings.account.sudo_status_break_glass_notice"),
      sudoLockBtn: t("settings.account.sudo_lock_btn"),
      sudoLockingBtn: t("settings.account.sudo_locking_btn"),
      sudoVerifyBtn: t("settings.account.sudo_verify_btn"),
    }),
    [t]
  );
}

export function PreferencesPage() {
  const { t } = useTranslation();
  const labels = useAccountLabels();
  const { user, token, logout } = useAuth();

  const [isLoading, setIsLoading] = React.useState(true);
  const [userProfile, setUserProfile] = React.useState<UserProfileData | undefined>(undefined);
  const [securitySummary, setSecuritySummary] = React.useState<PersonalSecuritySummaryData | undefined>(undefined);
  const [passwordPolicy, setPasswordPolicy] = React.useState<PasswordPolicyData | undefined>(undefined);
  const [devices, setDevices] = React.useState<DeviceSessionData[]>([]);
  const [passkeys, setPasskeys] = React.useState<WebauthnCredentialData[]>([]);
  const [socialIdentities, setSocialIdentities] = React.useState<SocialIdentityData[]>([]);
  const [isPasskeyModalOpen, setIsPasskeyModalOpen] = React.useState(false);
  const [sudoStatus, setSudoStatus] = React.useState<SudoStatusResponse | null>(null);
  const [isLockingSudo, setIsLockingSudo] = React.useState(false);

  const activeToken = getApiAuthToken() || token || null;

  React.useEffect(() => {
    const unsub = onSudoStatusChange((next) => {
      if (next) setSudoStatus(next);
    });
    return unsub;
  }, []);

  // Client-side idle lock hook reading timeout (default 30 min)
  const { isIdle, unlock } = useIdleTimeout({
    timeoutMinutes: 30,
    isEnabled: true,
  });

  const fetchData = React.useCallback(async () => {
    try {
      setIsLoading(true);

      const [secData, devData, polData, passkeysData, socialData, fetchedSudo] = await Promise.all([
        apiClient<PersonalSecuritySummaryData>("/api/v1/me/security").catch(() => null),
        apiClient<DeviceSessionData[]>("/api/v1/me/devices").catch(() => []),
        apiClient<PasswordPolicyData>("/api/v1/users/password-policy").catch(() => null),
        apiClient<WebauthnCredentialData[]>("/api/v1/me/webauthn/credentials").catch(() => []),
        apiClient<SocialIdentityData[]>("/api/v1/users/me/social-identities").catch(() => []),
        fetchSudoStatus(activeToken),
      ]);
      if (fetchedSudo) {
        setSudoStatus(fetchedSudo);
      }

      if (secData) {
        setSecuritySummary(secData);
        setUserProfile((prev) => ({
          id: user?.id || prev?.id,
          username: secData.username || user?.username || prev?.username,
          name: secData.fullName || user?.name || (user as { fullName?: string })?.fullName || prev?.name,
          email: secData.email || user?.email || prev?.email,
          phone: secData.phone || prev?.phone || "",
          avatarUrl: secData.avatarUrl ?? prev?.avatarUrl ?? user?.avatarUrl,
        }));
      }

      if (devData) {
        setDevices(devData);
      }

      if (polData) {
        setPasswordPolicy(polData);
      }

      if (passkeysData) {
        setPasskeys(passkeysData);
      }

      if (socialData) {
        setSocialIdentities(socialData);
      }
    } catch (e) {
      console.warn("Failed to fetch tenant account security data:", e);
    } finally {
      setIsLoading(false);
    }
  }, [user, activeToken]);

  React.useEffect(() => {
    if (user) {
      setUserProfile((prev) => ({
        id: user.id || prev?.id,
        username: user.username || prev?.username,
        name: user.name || (user as { fullName?: string })?.fullName || prev?.name,
        email: user.email || prev?.email,
        phone: (user as { phone?: string })?.phone || prev?.phone || "",
        avatarUrl: user.avatarUrl || prev?.avatarUrl,
      }));
    }
  }, [user, activeToken]);

  React.useEffect(() => {
    fetchData();
  }, [fetchData]);

  const handleSaveProfile = async (data: { name: string; phone: string }) => {
    try {
      await apiClient("/api/v1/users/me/profile", {
        method: "PUT",
        body: JSON.stringify({
          fullName: data.name,
          email: user?.email,
          phone: data.phone,
        }),
      });
      toast.success(labels.profileSavedSuccess || "Profile details updated successfully.");
      fetchData();
    } catch {
      toast.error(labels.profileSaveFailed || "Failed to update profile details.");
    }
  };

  const handleUploadAvatar = async (file: File) => {
    const formData = new FormData();
    formData.append("file", file);
    const res = await apiClient<{ avatarUrl: string }>("/api/v1/users/me/avatar", {
      method: "POST",
      body: formData,
    });
    const nextUrl = res?.avatarUrl || undefined;
    setUserProfile((prev) => (prev ? { ...prev, avatarUrl: nextUrl } : prev));
    emitAvatarUpdatedEvent(nextUrl ?? null);
    toast.success(labels.avatarUploadedSuccess || "Profile photo updated successfully.");
  };

  const handleDeleteAvatar = async () => {
    await apiClient("/api/v1/users/me/avatar", { method: "DELETE" });
    setUserProfile((prev) => (prev ? { ...prev, avatarUrl: undefined } : prev));
    emitAvatarUpdatedEvent(null);
    toast.success(labels.avatarRemovedSuccess || "Profile photo removed.");
  };

  const handleChangePassword = async (data: { currentPassword: string; newPassword: string }) => {
    try {
      await apiClient("/api/v1/users/me/change-password", {
        method: "POST",
        body: JSON.stringify(data),
      });
      toast.success(labels.passwordChangedSuccess || "Password changed successfully.");
    } catch (err: unknown) {
      throw new Error(err instanceof Error ? err.message : labels.passwordChangeFailed || "Failed to change password.");
    }
  };

  const handleRevokeDevice = async (deviceId: number) => {
    try {
      await apiClient(`/api/v1/me/devices/${deviceId}`, {
        method: "DELETE",
      });
      toast.success(labels.deviceRevokedSuccess || "Device revoked successfully.");
      setDevices((prev) => prev.filter((d) => d.id !== deviceId));
    } catch {
      toast.error(labels.deviceRevokeFailed || "Failed to revoke device.");
    }
  };

  const handleRevokeAllSessions = async () => {
    try {
      await apiClient("/api/v1/me/devices/others", {
        method: "DELETE",
      });
      toast.success(labels.allSessionsRevokedSuccess || "All other active sessions have been terminated.");
      fetchData();
    } catch {
      toast.error(labels.deviceRevokeFailed || "Failed to revoke sessions.");
    }
  };

  const [isTotpModalOpen, setIsTotpModalOpen] = React.useState(false);
  const [isEmailOtpModalOpen, setIsEmailOtpModalOpen] = React.useState(false);

  const handleFetchTotpSetup = React.useCallback(async () => {
    return await apiClient<{
      secret: string;
      formattedSecret: string;
      otpauthUri: string;
      accountName: string;
      issuer: string;
    }>("/api/v1/me/mfa/totp/setup", {
      method: "POST",
    });
  }, []);

  const handleVerifyTotp = React.useCallback(async (secret: string, code: string) => {
    try {
      return await apiClient<{ success: boolean; message?: string }>("/api/v1/me/mfa/totp/verify", {
        method: "POST",
        body: JSON.stringify({ secret, code }),
      });
    } catch (err: unknown) {
      return { success: false, message: err instanceof Error ? err.message : "Failed to verify code" };
    }
  }, []);

  const handleDisableTotp = async () => {
    try {
      await apiClient("/api/v1/me/mfa/totp", { method: "DELETE" });
      toast.success(labels.mfaDisabledSuccess || "Two-factor authentication disabled.");
      fetchData();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Failed to disable 2FA");
    }
  };

  const handleSendEmailOtpSetup = React.useCallback(async () => {
    try {
      return await apiClient<{ success: boolean; maskedEmail?: string; message?: string }>(
        "/api/v1/me/mfa/email/setup",
        { method: "POST" }
      );
    } catch (err: unknown) {
      return { success: false, message: err instanceof Error ? err.message : "Failed to send verification code" };
    }
  }, []);

  const handleVerifyEmailOtpSetup = React.useCallback(async (code: string) => {
    try {
      return await apiClient<{ success: boolean; message?: string }>("/api/v1/me/mfa/email/verify", {
        method: "POST",
        body: JSON.stringify({ code }),
      });
    } catch (err: unknown) {
      return { success: false, message: err instanceof Error ? err.message : "Failed to verify code" };
    }
  }, []);

  const handleDisableEmailOtp = async () => {
    try {
      await apiClient("/api/v1/me/mfa/email", { method: "DELETE" });
      toast.success(labels.mfaEmailDisabledSuccess || "Email two-factor authentication disabled.");
      fetchData();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Failed to disable Email 2FA");
    }
  };

  const handleFetchPasskeyChallenge = React.useCallback(async () => {
    return await apiClient<WebauthnRegisterChallengeData>("/api/v1/me/webauthn/register/challenge", {
      method: "POST",
    });
  }, []);

  const handleVerifyPasskey = React.useCallback(
    async (payload: {
      credentialId: string;
      clientDataJSON: string;
      attestationObject: string;
      deviceName: string;
      publicKeySpki: string;
      publicKeyAlgorithm?: number;
    }) => {
      try {
        return await apiClient<{ success: boolean; message?: string }>("/api/v1/me/webauthn/register/verify", {
          method: "POST",
          body: JSON.stringify(payload),
        });
      } catch (err: unknown) {
        return { success: false, message: err instanceof Error ? err.message : "Failed to verify passkey registration" };
      }
    },
    []
  );

  const handleDeletePasskey = async (credentialId: string) => {
    try {
      await apiClient(`/api/v1/me/webauthn/credentials/${encodeURIComponent(credentialId)}`, {
        method: "DELETE",
      });
      toast.success(labels.passkeyDeletedSuccess || "Passkey removed successfully.");
      fetchData();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : labels.passkeyDeleteFailed || "Failed to remove passkey.");
    }
  };

  const handleFetchBackupCodesStatus = React.useCallback(async () => {
    return apiClient<BackupCodesStatusData>("/api/v1/me/mfa/backup-codes");
  }, []);

  const handleGenerateBackupCodes = React.useCallback(async () => {
    return apiClient<{
      success: boolean;
      codes: string[];
      remainingCount?: number;
      totalCount?: number;
      generatedAt?: string;
      message?: string;
    }>("/api/v1/me/mfa/backup-codes/generate", {
      method: "POST",
    });
  }, []);

  const handleLockSudo = React.useCallback(async () => {
    try {
      setIsLockingSudo(true);
      const ok = await revokeSudoMode(activeToken);
      if (ok) {
        toast.success(t("settings.account.sudo_locked_success"));
      }
    } finally {
      setIsLockingSudo(false);
    }
  }, [activeToken, t]);

  const handleElevateSudo = React.useCallback(async () => {
    await requestSudoElevation({ action: "account.sudo.manual" });
  }, []);

  return (
    <>
      <AccountPreferencesShell
        plane="TENANT"
        user={userProfile}
        summary={securitySummary}
        socialIdentities={socialIdentities}
        passkeys={passkeys}
        policy={passwordPolicy}
        devices={devices}
        labels={labels}
        sudoStatus={sudoStatus}
        onLockSudo={handleLockSudo}
        onElevateSudo={handleElevateSudo}
        isLockingSudo={isLockingSudo}
        onSaveProfile={handleSaveProfile}
        onUploadAvatar={handleUploadAvatar}
        onDeleteAvatar={handleDeleteAvatar}
        onChangePassword={handleChangePassword}
        onSetupTotp={() => setIsTotpModalOpen(true)}
        onDisableTotp={handleDisableTotp}
        onSetupPasskey={() => setIsPasskeyModalOpen(true)}
        onDeletePasskey={handleDeletePasskey}
        onFetchBackupCodesStatus={handleFetchBackupCodesStatus}
        onGenerateBackupCodes={handleGenerateBackupCodes}
        onBackupCodesSuccess={() => {
          fetchData();
        }}
        onSetupEmailOtp={() => setIsEmailOtpModalOpen(true)}
        onDisableEmailOtp={handleDisableEmailOtp}
        onRevokeDevice={handleRevokeDevice}
        onRevokeAllSessions={handleRevokeAllSessions}
        personalTokensSlot={<PersonalAccessTokensCard />}
        isLoading={isLoading}
      />
      <TotpSetupModal
        open={isTotpModalOpen}
        onOpenChange={setIsTotpModalOpen}
        labels={labels}
        onFetchSetup={handleFetchTotpSetup}
        onVerify={handleVerifyTotp}
        onSuccess={() => {
          toast.success(labels.mfaActivatedSuccess || "Two-factor authentication activated!");
          setSecuritySummary((prev) =>
            prev ? { ...prev, mfaEnabled: true, totpEnabled: true } : undefined
          );
          fetchData();
        }}
      />
      <PasskeyRegisterModal
        open={isPasskeyModalOpen}
        onOpenChange={setIsPasskeyModalOpen}
        labels={labels}
        onFetchChallenge={handleFetchPasskeyChallenge}
        onVerify={handleVerifyPasskey}
        onSuccess={() => {
          toast.success(labels.passkeySuccessTitle || "Passkey registered successfully!");
          setSecuritySummary((prev) =>
            prev ? { ...prev, mfaEnabled: true, passkeyEnabled: true } : undefined
          );
          fetchData();
        }}
      />
      <EmailOtpSetupModal
        open={isEmailOtpModalOpen}
        onOpenChange={setIsEmailOtpModalOpen}
        labels={labels}
        onSendCode={handleSendEmailOtpSetup}
        onVerify={handleVerifyEmailOtpSetup}
        onSuccess={() => {
          toast.success(labels.mfaEmailActivatedSuccess || "Email two-factor authentication enabled!");
          setSecuritySummary((prev) =>
            prev ? { ...prev, mfaEnabled: true, emailOtpEnabled: true } : undefined
          );
          fetchData();
        }}
      />
      <IdleLockModal
        open={isIdle}
        onUnlock={unlock}
        onLogout={logout}
        labels={labels}
      />
    </>
  );
}

export default PreferencesPage;

