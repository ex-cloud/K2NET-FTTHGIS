export type PlaneType = "SYSTEM" | "TENANT";

export interface UserProfileData {
  id?: string;
  username?: string;
  name?: string;
  email?: string;
  phone?: string;
  avatarUrl?: string;
}

export interface PasswordPolicyData {
  minLength: number;
  requireSymbols: boolean;
  requireNumbers: boolean;
  requireUppercase: boolean;
}

export interface DeviceSessionData {
  id: number;
  deviceFingerprint: string;
  browser: string;
  os: string;
  ipAddress: string;
  verified: boolean;
  lastUsedAt: string;
  createdAt: string;
  isCurrent?: boolean;
}

export interface SocialIdentityData {
  provider: string;
  userId?: string;
  userName?: string;
}

export interface PersonalSecuritySummaryData {
  fullName?: string;
  username?: string;
  email?: string;
  phone?: string;
  avatarUrl?: string | null;
  mfaEnabled: boolean;
  totpEnabled?: boolean;
  passkeyEnabled?: boolean;
  emailOtpEnabled?: boolean;
  emailVerified?: boolean;
  mfaEnforced: boolean;
  mfaEnforcementSource?: string;
  trustedDevicesCount: number;
  activeSessionsCount: number;
  linkedProviders?: string[];
  linkedIdentities?: SocialIdentityData[];
  backupCodesConfigured?: boolean;
  backupCodesRemaining?: number;
  backupCodesTotal?: number;
}

export interface BackupCodeItem {
  id: string;
  codeHint: string;
  isUsed: boolean;
  usedAt?: string | null;
}

export interface BackupCodesStatusData {
  hasBackupCodes: boolean;
  remainingCount: number;
  totalCount: number;
  generatedAt?: string | null;
  codes: BackupCodeItem[];
}

export interface WebauthnCredentialData {
  id: string;
  credentialId: string;
  deviceName: string;
  algorithm: number;
  signCounter: number;
  createdAt: string;
  lastUsedAt: string;
}

export interface AccountLabels {
  title?: string;
  subtitle?: string;
  tabGeneral?: string;
  tabSecurity?: string;
  tabSessions?: string;
  tabIdentities?: string;
  profileTitle?: string;
  profileDesc?: string;
  fullNameLabel?: string;
  fullNamePlaceholder?: string;
  usernameLabel?: string;
  emailLabel?: string;
  phoneLabel?: string;
  phonePlaceholder?: string;
  phoneDesc?: string;
  saveProfileBtn?: string;
  saving?: string;
  profileSavedSuccess?: string;
  profileSaveFailed?: string;
  avatarLabel?: string;
  avatarHint?: string;
  avatarUploadBtn?: string;
  avatarUploading?: string;
  avatarRemoveBtn?: string;
  avatarUploadedSuccess?: string;
  avatarRemovedSuccess?: string;
  avatarUploadFailed?: string;
  avatarInvalidType?: string;
  passwordTitle?: string;
  passwordDesc?: string;
  currentPasswordLabel?: string;
  currentPasswordPlaceholder?: string;
  newPasswordLabel?: string;
  newPasswordPlaceholder?: string;
  confirmPasswordLabel?: string;
  confirmPasswordPlaceholder?: string;
  changePasswordBtn?: string;
  passwordChangedSuccess?: string;
  passwordChangeFailed?: string;
  passwordMismatchError?: string;
  passwordPolicyTitle?: string;
  policyMinLength?: string;
  policySymbols?: string;
  policyNumbers?: string;
  policyUppercase?: string;
  strengthWeak?: string;
  strengthMedium?: string;
  strengthStrong?: string;
  mfaTitle?: string;
  mfaDesc?: string;
  mfaStatusActive?: string;
  mfaStatusInactive?: string;
  mfaLockedPlatform?: string;
  mfaLockedTenant?: string;
  mfaOptional?: string;
  mfaSetupTotp?: string;
  mfaSetupPasskey?: string;
  mfaOptInNotice?: string;
  mfaDisableBtn?: string;
  mfaReconfigureBtn?: string;
  mfaModalTitle?: string;
  mfaModalDesc?: string;
  mfaStepScan?: string;
  mfaStepVerify?: string;
  mfaManualKeyLabel?: string;
  mfaCopyKey?: string;
  mfaKeyCopied?: string;
  mfaCodeLabel?: string;
  mfaCodePlaceholder?: string;
  mfaCodeInvalid?: string;
  mfaVerifyBtn?: string;
  mfaVerifying?: string;
  mfaActivatedSuccess?: string;
  mfaDisabledSuccess?: string;
  mfaDisableConfirmTitle?: string;
  mfaDisableConfirmDesc?: string;
  mfaEmailCardTitle?: string;
  mfaEmailCardDesc?: string;
  mfaSetupEmail?: string;
  mfaDisableEmailBtn?: string;
  mfaEmailVerifiedBadge?: string;
  mfaEmailUnverifiedBadge?: string;
  mfaEmailUnverifiedHint?: string;
  mfaEmailModalTitle?: string;
  mfaEmailModalDesc?: string;
  mfaEmailSendCodeBtn?: string;
  mfaEmailActivatedSuccess?: string;
  mfaEmailDisabledSuccess?: string;
  mfaEmailDisableConfirmTitle?: string;
  mfaEmailDisableConfirmDesc?: string;
  mfaPasskeyNotice?: string;
  sessionsTitle?: string;
  sessionsDesc?: string;
  sessionsColDeviceOs?: string;
  sessionsColBrowser?: string;
  sessionsColIp?: string;
  sessionsColLastActive?: string;
  sessionsColStatus?: string;
  sessionsColAction?: string;
  currentDeviceBadge?: string;
  trustedBadge?: string;
  untrustedBadge?: string;
  revokeDeviceBtn?: string;
  revokeAllSessionsBtn?: string;
  revokeAllConfirmTitle?: string;
  revokeAllConfirmDesc?: string;
  revokeAllConfirmBtn?: string;
  deviceRevokedSuccess?: string;
  deviceRevokeFailed?: string;
  allSessionsRevokedSuccess?: string;
  noDevicesFound?: string;
  socialTitle?: string;
  socialDesc?: string;
  connectBtn?: string;
  disconnectBtn?: string;
  connectedBadge?: string;
  socialNotLinkedBadge?: string;
  socialBridgeNoticeTitle?: string;
  socialBridgeNoticeDesc?: string;
  socialCorpSsoTitle?: string;
  socialCorpSsoDesc?: string;
  socialGoogleDesc?: string;
  socialGithubDesc?: string;
  disconnectSuccess?: string;
  disconnectFailed?: string;
  idleLockTitle?: string;
  idleLockDesc?: string;
  unlockSessionBtn?: string;
  passkeyModalTitle?: string;
  passkeyModalDesc?: string;
  passkeyDeviceNameLabel?: string;
  passkeyDeviceNamePlaceholder?: string;
  passkeyDeviceNameHint?: string;
  passkeyHowItWorksTitle?: string;
  passkeyHowItWorksDesc?: string;
  passkeyRegisterBtn?: string;
  passkeyRegistering?: string;
  passkeySuccessTitle?: string;
  passkeySuccessDesc?: string;
  passkeyUnsupported?: string;
  passkeyCancelled?: string;
  passkeyDeleteConfirmTitle?: string;
  passkeyDeleteConfirmDesc?: string;
  passkeyDeletedSuccess?: string;
  passkeyDeleteFailed?: string;
  registeredPasskeysTitle?: string;
  noPasskeysRegistered?: string;
  removePasskeyBtn?: string;
  passkeyMethodTypeLabel?: string;
  passkeyTypePlatformTitle?: string;
  passkeyTypePlatformDesc?: string;
  passkeyTypeCrossPlatformTitle?: string;
  passkeyTypeCrossPlatformDesc?: string;
  passkeyHowItWorksPlatformDesc?: string;
  passkeyHowItWorksCrossPlatformDesc?: string;
  passkeyPlatformNotSupported?: string;
  // Multi-Device Passkey Advisory (ADR-0022)
  passkeySingleDeviceWarningTitle?: string;
  passkeySingleDeviceWarningDesc?: string;
  passkeyAddSecondaryBtn?: string;
  passkeyMultiDeviceActiveBadge?: string;
  // Emergency Offline Backup Codes (ADR-0022)
  backupCodesTitle?: string;
  backupCodesDesc?: string;
  backupCodesActive?: string;
  backupCodesInactive?: string;
  backupCodesRemainingBadge?: string;
  backupCodesGenerateBtn?: string;
  backupCodesRegenerateBtn?: string;
  backupCodesViewBtn?: string;
  backupCodesModalTitle?: string;
  backupCodesModalDesc?: string;
  backupCodesWarning?: string;
  backupCodesCopyBtn?: string;
  backupCodesCopied?: string;
  backupCodesDownloadBtn?: string;
  backupCodesPrintBtn?: string;
  backupCodesRegenerateConfirmTitle?: string;
  backupCodesRegenerateConfirmDesc?: string;
  doneBtn?: string;
  cancelBtn?: string;
  sudoCardTitle?: string;
  sudoCardDesc?: string;
  sudoStatusActive?: string;
  sudoStatusFreshLogin?: string;
  sudoStatusLocked?: string;
  sudoStatusBreakGlassNotice?: string;
  sudoLockBtn?: string;
  sudoLockingBtn?: string;
  sudoVerifyBtn?: string;
}

export interface SudoStatusViewData {
  elevated: boolean;
  sudoActive: boolean;
  freshLoginActive: boolean;
  isBreakGlass: boolean;
  source: string;
  remainingSeconds: number;
}
