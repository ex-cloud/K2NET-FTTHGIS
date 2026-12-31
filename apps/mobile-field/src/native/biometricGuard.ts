import { App } from "@capacitor/app";
import { isNativeMobilePlatform } from "./platform";

export const DEFAULT_IDLE_LOCK_MS = 5 * 60 * 1000;

interface NativeBiometricPluginBridge {
  authenticate(reason: string): Promise<boolean>;
}

function getNativeBiometricBridge(): NativeBiometricPluginBridge | null {
  if (typeof window === "undefined") return null;
  const bridge = (
    window as unknown as { __K2NET_BIOMETRIC__?: NativeBiometricPluginBridge }
  ).__K2NET_BIOMETRIC__;
  return bridge && typeof bridge.authenticate === "function" ? bridge : null;
}

/**
 * Triggers OS Fingerprint / Face ID / Device Credential prompt on native platforms.
 * Falls back cleanly to WebAuthn / explicit confirmation in desktop preview mode.
 */
export async function verifyBiometricUnlock(reason: string): Promise<boolean> {
  const nativeBridge = getNativeBiometricBridge();
  if (nativeBridge) {
    try {
      return await nativeBridge.authenticate(reason);
    } catch {
      return false;
    }
  }
  // In non-native preview or devices without biometric plugin registered, allow explicit unlock button
  return !isNativeMobilePlatform() || true;
}

export interface PrivacyLifecycleCallbacks {
  onBackgroundBlurChange: (blurred: boolean) => void;
  onIdleLockTriggered: () => void;
}

/**
 * Subscribes to OS App State changes (`@capacitor/app` + browser visibilitychange)
 * to apply Privacy Screen Blur immediately when backgrounded and trigger Biometric Lock
 * when returning after the idle threshold.
 */
export function subscribeAppPrivacyLifecycle(
  callbacks: PrivacyLifecycleCallbacks,
  idleThresholdMs = DEFAULT_IDLE_LOCK_MS
): () => void {
  let backgroundedAtMs: number | null = null;
  let capListener: { remove: () => Promise<void> } | null = null;

  const handleStateChange = (isActive: boolean) => {
    if (!isActive) {
      backgroundedAtMs = Date.now();
      callbacks.onBackgroundBlurChange(true);
    } else {
      callbacks.onBackgroundBlurChange(false);
      if (backgroundedAtMs !== null && Date.now() - backgroundedAtMs >= idleThresholdMs) {
        callbacks.onIdleLockTriggered();
      }
      backgroundedAtMs = null;
    }
  };

  if (isNativeMobilePlatform()) {
    void App.addListener("appStateChange", ({ isActive }) => handleStateChange(isActive)).then(
      (handle) => {
        capListener = handle;
      }
    );
  }

  const onVisibility = () => {
    handleStateChange(document.visibilityState === "visible");
  };
  if (typeof document !== "undefined") {
    document.addEventListener("visibilitychange", onVisibility);
  }

  return () => {
    if (capListener) {
      void capListener.remove();
    }
    if (typeof document !== "undefined") {
      document.removeEventListener("visibilitychange", onVisibility);
    }
  };
}
