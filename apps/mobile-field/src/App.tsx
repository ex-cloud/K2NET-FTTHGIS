import * as React from "react";
import { App as CapacitorApp } from "@capacitor/app";
import { Loader2, Shield } from "lucide-react";
import { useTranslation } from "@k2net/i18n";
import { setOnDeviceRevokedHandler } from "@tenant-field/lib/api-client";
import {
  bindGlobalMobileAuthBridge,
  collectDevicePostureTelemetry,
  completeWebOidcCallbackIfPresent,
  evaluateDevicePosture,
  fetchFieldClientPolicy,
  getMobileRuntimeConfig,
  initializeNativePushBridge,
  isNativeMobilePlatform,
  loadClientPolicyCache,
  loadOidcSession,
  loadRegisteredDeviceId,
  loadWorkspaceContext,
  parseWorkspaceOnboardingInput,
  performFullLocalSecurityWipe,
  registerFieldDevice,
  saveClientPolicyCache,
  saveRegisteredDeviceId,
  saveWorkspaceContext,
  signInWithCredentials,
  startOidcPkceSignIn,
  subscribeAppPrivacyLifecycle,
  upsertSavedAccountProfile,
  verifyBiometricUnlock,
  type DevicePostureReport,
  type FieldClientPolicyDto,
  type StoredOidcSession,
  type VerifiedWorkspaceContext,
} from "./native";
import { DeviceCheckScreen } from "./screens/DeviceCheckScreen";
import { WorkspaceOnboardingScreen } from "./screens/WorkspaceOnboardingScreen";
import { AuthLoginScreen } from "./screens/AuthLoginScreen";
import { BiometricLockScreen, DeviceRevokedScreen } from "./screens/BiometricLockScreen";
import type { MobileFieldTabKey } from "./screens/MobileFieldShell";

const LazyMobileFieldShell = React.lazy(() =>
  import("./screens/MobileFieldShell").then((m) => ({ default: m.MobileFieldShell }))
);

type AppGateStage =
  | "BOOTSTRAPPING"
  | "GATE_1_DEVICE"
  | "GATE_2_WORKSPACE"
  | "GATE_3_AUTH"
  | "GATE_4_BIOMETRIC_LOCK"
  | "READY"
  | "REVOKED";

function resolveAuthErrorKey(err: unknown): string {
  const code = err instanceof Error ? err.message : "";
  if (code === "INVALID_CREDENTIALS") return "fieldOps.native_auth_invalid_credentials";
  if (code === "MFA_OR_ACTION_REQUIRED") return "fieldOps.native_auth_mfa_use_browser";
  return "fieldOps.native_auth_pkce_error";
}

function parseIncomingMobileDeepLink(
  url: string
): { kind: "onboard"; slug: string } | { kind: "tab"; tab: MobileFieldTabKey } | null {
  const runtime = getMobileRuntimeConfig();
  const lower = url.toLowerCase();
  if (lower.startsWith(`${runtime.deepLinkScheme}://onboard`)) {
    const parsed = parseWorkspaceOnboardingInput(url, runtime.baseDomain, runtime.deepLinkScheme);
    return parsed ? { kind: "onboard", slug: parsed.slug } : null;
  }
  if (lower.startsWith(`${runtime.deepLinkScheme}://field`)) {
    try {
      const tab = new URL(url).searchParams.get("tab");
      if (tab === "odp-map" || tab === "work-orders" || tab === "scanner" || tab === "sync" || tab === "app-info") {
        return { kind: "tab", tab };
      }
    } catch {
      return null;
    }
  }
  return null;
}

function PrivacyBlurOverlay() {
  const { t } = useTranslation();
  return (
    <div className="fixed inset-0 z-50 bg-background/95 backdrop-blur-xl flex flex-col items-center justify-center p-6 text-center space-y-2">
      <Shield className="size-7 text-foreground" />
      <p className="text-sm font-semibold">{t("fieldOps.native_privacy_title")}</p>
      <p className="text-xs text-muted-foreground">{t("fieldOps.native_privacy_desc")}</p>
    </div>
  );
}

export function App() {
  const { t } = useTranslation();

  const [stage, setStage] = React.useState<AppGateStage>("BOOTSTRAPPING");
  const [postureReport, setPostureReport] = React.useState<DevicePostureReport | null>(null);
  const [isCheckingDevice, setIsCheckingDevice] = React.useState(false);
  const [workspace, setWorkspace] = React.useState<VerifiedWorkspaceContext | null>(null);
  const [clientPolicy, setClientPolicy] = React.useState<FieldClientPolicyDto | null>(null);
  const [oidcSession, setOidcSession] = React.useState<StoredOidcSession | null>(null);
  const [deviceId, setDeviceId] = React.useState<string | null>(null);
  const [pushToken, setPushToken] = React.useState<string | null>(null);
  const [isAuthenticating, setIsAuthenticating] = React.useState(false);
  const [isRegisteringDevice, setIsRegisteringDevice] = React.useState(false);
  const [authError, setAuthError] = React.useState<string | null>(null);
  const [biometricError, setBiometricError] = React.useState<string | null>(null);
  const [revokeReason, setRevokeReason] = React.useState<string>("");
  const [privacyBlurred, setPrivacyBlurred] = React.useState(false);
  const [activeDeepLinkTab, setActiveDeepLinkTab] = React.useState<MobileFieldTabKey>("work-orders");
  const [deepLinkOnboardingSlug, setDeepLinkOnboardingSlug] = React.useState<string>("");

  const handleEmergencyRemoteWipe = React.useCallback(async (reason: string) => {
    await performFullLocalSecurityWipe({ preserveWorkspace: false, wipeSavedProfiles: true });
    setOidcSession(null);
    setDeviceId(null);
    setWorkspace(null);
    setClientPolicy(null);
    setRevokeReason(reason);
    setStage("REVOKED");
  }, []);

  const runDevicePostureAudit = React.useCallback(
    async (policyOverride?: FieldClientPolicyDto | null): Promise<DevicePostureReport> => {
      setIsCheckingDevice(true);
      try {
        const telemetry = await collectDevicePostureTelemetry();
        const report = evaluateDevicePosture(telemetry, policyOverride ?? clientPolicy);
        setPostureReport(report);
        return report;
      } finally {
        setIsCheckingDevice(false);
      }
    },
    [clientPolicy]
  );

  const finalizePostLoginRegistration = React.useCallback(
    async (
      ws: VerifiedWorkspaceContext,
      session: StoredOidcSession,
      tokenOverride?: string | null
    ) => {
      setIsRegisteringDevice(true);
      setAuthError(null);
      try {
        bindGlobalMobileAuthBridge(ws, session.accessToken);

        let effectivePolicy = await loadClientPolicyCache();
        if (navigator.onLine !== false) {
          try {
            effectivePolicy = await fetchFieldClientPolicy();
            await saveClientPolicyCache(effectivePolicy);
          } catch {
            // keep cached policy if endpoint temporarily unreachable
          }
        }
        setClientPolicy(effectivePolicy);

        const report = await runDevicePostureAudit(effectivePolicy);
        if (report.overall === "BLOCK") {
          await performFullLocalSecurityWipe({ preserveWorkspace: true });
          setAuthError(
            t("fieldOps.native_workspace_policy_blocked", {
              tenant: ws.organizationName,
              reason: report.blockedReasons[0] || "Security policy violation",
            })
          );
          setStage("GATE_3_AUTH");
          return;
        }

        const tel = report.telemetry;
        const registered = await registerFieldDevice({
          platform: tel.platform,
          deviceFingerprint: tel.deviceFingerprint,
          deviceName: tel.deviceName,
          osVersion: tel.osVersion,
          osApiLevelOrMajor: tel.osApiLevelOrMajor,
          appVersion: tel.appVersion,
          pushToken: tokenOverride ?? pushToken,
          screenLockEnabled: tel.screenLockEnabled,
          biometricAvailable: tel.biometricAvailable,
          rootedOrJailbroken: tel.rootedOrJailbroken,
          emulatorDetected: tel.emulatorDetected,
          mockLocationAppDetected: tel.mockLocationAppDetected,
          freeStorageMb: tel.freeStorageMb,
          attestationProvider: tel.attestationProvider,
        });

        await saveRegisteredDeviceId(registered.id);
        setDeviceId(registered.id);
        setOidcSession(session);
        setStage("READY");
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err || "");
        if (/DEVICE_REVOKED/i.test(msg)) {
          await handleEmergencyRemoteWipe(msg);
          return;
        }
        await performFullLocalSecurityWipe({ preserveWorkspace: true });
        setAuthError(t("fieldOps.native_auth_device_rejected", { reason: msg }));
        setStage("GATE_3_AUTH");
      } finally {
        setIsRegisteringDevice(false);
      }
    },
    [handleEmergencyRemoteWipe, pushToken, runDevicePostureAudit, t]
  );

  // Wire global API revocation interceptor + push bridge + privacy blur lifecycle
  React.useEffect(() => {
    setOnDeviceRevokedHandler((reason) => {
      void handleEmergencyRemoteWipe(reason);
    });

    const unsubPrivacy = subscribeAppPrivacyLifecycle({
      onBackgroundBlurChange: setPrivacyBlurred,
      onIdleLockTriggered: () => {
        setStage((prev) => (prev === "READY" ? "GATE_4_BIOMETRIC_LOCK" : prev));
      },
    });

    const handleDeepLinkUrl = (url: string) => {
      const parsed = parseIncomingMobileDeepLink(url);
      if (!parsed) return;
      if (parsed.kind === "onboard") {
        setDeepLinkOnboardingSlug(parsed.slug);
        setStage((prev) => (prev === "READY" ? prev : "GATE_2_WORKSPACE"));
      } else {
        setActiveDeepLinkTab(parsed.tab);
      }
    };

    let cleanupDeepLink: (() => Promise<void>) | null = null;
    if (isNativeMobilePlatform()) {
      void CapacitorApp.getLaunchUrl().then((launch) => {
        if (launch?.url) handleDeepLinkUrl(launch.url);
      });
      void CapacitorApp.addListener("appUrlOpen", (event) => {
        if (event.url) handleDeepLinkUrl(event.url);
      }).then((handle) => {
        cleanupDeepLink = () => handle.remove();
      });
    }

    return () => {
      setOnDeviceRevokedHandler(null);
      unsubPrivacy();
      if (cleanupDeepLink) void cleanupDeepLink();
    };
  }, [handleEmergencyRemoteWipe]);

  // Request & register native push notifications ONLY after authenticated READY stage
  // (and guarded inside pushBridge when Firebase google-services.json is not bundled).
  React.useEffect(() => {
    if (stage !== "READY") return;
    let cleanupPush: (() => Promise<void>) | null = null;
    let active = true;

    void initializeNativePushBridge({
      onTokenReceived: (tok) => {
        if (active) setPushToken(tok);
      },
      onRemoteWipeRequested: (reason) => void handleEmergencyRemoteWipe(reason),
      onDeepLinkNotification: ({ tab }) => {
        if (tab === "odp-map" || tab === "work-orders" || tab === "scanner" || tab === "sync") {
          setActiveDeepLinkTab(tab);
        }
      },
    }).then((fn) => {
      if (active) {
        cleanupPush = fn;
      } else {
        void fn();
      }
    });

    return () => {
      active = false;
      if (cleanupPush) void cleanupPush();
    };
  }, [handleEmergencyRemoteWipe, stage]);

  // Native Android hardware back / swipe-back handler during Pre-Auth Wizard gates
  React.useEffect(() => {
    if (!isNativeMobilePlatform() || stage === "READY") return;
    let cleanup: (() => Promise<void>) | null = null;
    void CapacitorApp.addListener("backButton", () => {
      if (stage === "GATE_3_AUTH") {
        setStage("GATE_2_WORKSPACE");
        return;
      }
      if (stage === "GATE_2_WORKSPACE") {
        setStage("GATE_1_DEVICE");
        return;
      }
      void CapacitorApp.exitApp();
    }).then((handle) => {
      cleanup = () => handle.remove();
    });
    return () => {
      if (cleanup) void cleanup();
    };
  }, [stage]);

  // Bootstrap saved workspace/session or start at Gate 1
  React.useEffect(() => {
    let active = true;
    void (async () => {
      const [savedWs, savedPolicy, savedSession, savedDevId] = await Promise.all([
        loadWorkspaceContext(),
        loadClientPolicyCache(),
        loadOidcSession(),
        loadRegisteredDeviceId(),
      ]);

      if (!active) return;
      if (savedWs) setWorkspace(savedWs);
      if (savedPolicy) setClientPolicy(savedPolicy);
      if (savedDevId) setDeviceId(savedDevId);

      // Handle browser OIDC PKCE callback return
      if (savedWs) {
        try {
          const callbackSession = await completeWebOidcCallbackIfPresent();
          if (callbackSession && active) {
            setOidcSession(callbackSession);
            await finalizePostLoginRegistration(savedWs, callbackSession);
            return;
          }
        } catch {
          if (active) setAuthError(t("fieldOps.native_auth_pkce_error"));
        }
      }

      const report = await runDevicePostureAudit(savedPolicy);
      if (!active) return;
      if (report.overall === "BLOCK") {
        setStage("GATE_1_DEVICE");
        return;
      }

      if (savedWs && savedSession) {
        bindGlobalMobileAuthBridge(savedWs, savedSession.accessToken);
        setOidcSession(savedSession);
        setStage(savedPolicy?.requireBiometricUnlock ? "GATE_4_BIOMETRIC_LOCK" : "READY");
        return;
      }

      if (savedWs) {
        setStage("GATE_3_AUTH");
        return;
      }
      setStage("GATE_1_DEVICE");
    })();

    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleWorkspaceVerified = React.useCallback(async (ws: VerifiedWorkspaceContext) => {
    await saveWorkspaceContext(ws);
    setWorkspace(ws);
    setAuthError(null);
    setStage("GATE_3_AUTH");
  }, []);

  const handlePasswordSignIn = React.useCallback(
    async (username: string, password: string, saveProfile: boolean) => {
      if (!workspace) return;
      setIsAuthenticating(true);
      setAuthError(null);
      try {
        const session = await signInWithCredentials(workspace, username, password);
        if (saveProfile) {
          await upsertSavedAccountProfile({
            workspaceSlug: workspace.slug,
            email: session.actorLabel || username,
            displayName: session.actorLabel || username,
          });
        }
        await finalizePostLoginRegistration(workspace, session);
      } catch (err) {
        setAuthError(t(resolveAuthErrorKey(err)));
      } finally {
        setIsAuthenticating(false);
      }
    },
    [finalizePostLoginRegistration, t, workspace]
  );

  const handleStartSignIn = React.useCallback(async () => {
    if (!workspace) return;
    setIsAuthenticating(true);
    setAuthError(null);
    try {
      const session = await startOidcPkceSignIn(workspace);
      if (session) {
        await upsertSavedAccountProfile({
          workspaceSlug: workspace.slug,
          email: session.actorLabel,
          displayName: session.actorLabel,
        });
        await finalizePostLoginRegistration(workspace, session);
      }
    } catch {
      setAuthError(t("fieldOps.native_auth_pkce_error"));
    } finally {
      setIsAuthenticating(false);
    }
  }, [finalizePostLoginRegistration, t, workspace]);

  const handleBiometricUnlock = React.useCallback(async () => {
    setBiometricError(null);
    const ok = await verifyBiometricUnlock(t("fieldOps.native_biometric_desc"));
    if (ok) {
      setStage("READY");
    } else {
      setBiometricError(t("fieldOps.native_biometric_failed"));
    }
  }, [t]);

  const handleSignOutAndWipe = React.useCallback(async () => {
    await performFullLocalSecurityWipe({ preserveWorkspace: true });
    setOidcSession(null);
    setDeviceId(null);
    setAuthError(null);
    setStage(workspace ? "GATE_3_AUTH" : "GATE_1_DEVICE");
  }, [workspace]);

  const handleChangeWorkspace = React.useCallback(async () => {
    await performFullLocalSecurityWipe({ preserveWorkspace: false });
    setWorkspace(null);
    setOidcSession(null);
    setDeviceId(null);
    setClientPolicy(null);
    setAuthError(null);
    setStage("GATE_2_WORKSPACE");
  }, []);

  return (
    <>
      {stage === "BOOTSTRAPPING" && (
        <div className="min-h-screen bg-background text-foreground flex items-center justify-center">
          <Loader2 className="size-5 animate-spin text-muted-foreground" />
        </div>
      )}

      {stage === "GATE_1_DEVICE" && (
        <DeviceCheckScreen
          report={postureReport}
          isChecking={isCheckingDevice}
          onRecheck={() => void runDevicePostureAudit()}
          onContinue={() => setStage("GATE_2_WORKSPACE")}
        />
      )}

      {stage === "GATE_2_WORKSPACE" && (
        <WorkspaceOnboardingScreen
          initialValue={deepLinkOnboardingSlug || workspace?.slug || ""}
          onWorkspaceVerified={(ws) => void handleWorkspaceVerified(ws)}
          onBackToDeviceCheck={() => setStage("GATE_1_DEVICE")}
        />
      )}

      {stage === "GATE_3_AUTH" && workspace && (
        <AuthLoginScreen
          workspace={workspace}
          isAuthenticating={isAuthenticating}
          isRegisteringDevice={isRegisteringDevice}
          errorMessage={authError}
          onWorkspaceContextRefreshed={(fresh) => {
            void saveWorkspaceContext(fresh);
            setWorkspace(fresh);
          }}
          onPasswordSignIn={(u, p, save) => void handlePasswordSignIn(u, p, save)}
          onSignIn={() => void handleStartSignIn()}
          onChangeWorkspace={() => void handleChangeWorkspace()}
        />
      )}

      {stage === "GATE_4_BIOMETRIC_LOCK" && workspace && oidcSession && (
        <BiometricLockScreen
          actorLabel={oidcSession.actorLabel}
          workspaceName={workspace.organizationName}
          errorMessage={biometricError}
          onUnlock={() => void handleBiometricUnlock()}
          onSignOutAndWipe={() => void handleSignOutAndWipe()}
        />
      )}

      {stage === "REVOKED" && (
        <DeviceRevokedScreen
          reason={revokeReason}
          onReset={() => {
            setRevokeReason("");
            void runDevicePostureAudit(null);
            setStage("GATE_1_DEVICE");
          }}
        />
      )}

      {stage === "READY" && workspace && oidcSession && (
        <React.Suspense
          fallback={
            <div className="min-h-[100dvh] bg-background text-foreground flex items-center justify-center">
              <Loader2 className="size-5 animate-spin text-muted-foreground" />
            </div>
          }
        >
          <LazyMobileFieldShell
            workspace={workspace}
            oidcSession={oidcSession}
            deviceId={deviceId}
            clientPolicy={clientPolicy}
            initialTab={activeDeepLinkTab}
            onLockNow={() => setStage("GATE_4_BIOMETRIC_LOCK")}
            onSwitchWorkspace={() => void handleChangeWorkspace()}
            onSignOutAndWipe={() => void handleSignOutAndWipe()}
            onReauthRequired={() => setStage("GATE_3_AUTH")}
          />
        </React.Suspense>
      )}

      {privacyBlurred && stage === "READY" && <PrivacyBlurOverlay />}
    </>
  );
}
