import { Capacitor } from "@capacitor/core";
import { PushNotifications } from "@capacitor/push-notifications";
import { isNativeMobilePlatform } from "./platform";

export interface PushBridgeCallbacks {
  onTokenReceived: (token: string) => void;
  onRemoteWipeRequested: (reason: string) => void;
  onDeepLinkNotification: (params: { tab?: string; taskId?: string; outageId?: string }) => void;
}

/**
 * Checks whether native FCM/APNs client runtime is provisioned in this build.
 * On Android, calling PushNotifications.register() without google-services.json
 * throws an uncaught native IllegalStateException (Default FirebaseApp is not initialized).
 * CI sets VITE_FIREBASE_PUSH_ENABLED=true only when GOOGLE_SERVICES_JSON_BASE64 is provided.
 */
export function isNativePushClientConfigured(): boolean {
  if (!isNativeMobilePlatform()) return false;
  const platform = Capacitor.getPlatform();
  if (platform === "android") {
    return import.meta.env.VITE_FIREBASE_PUSH_ENABLED === "true";
  }
  return platform === "ios";
}

export async function initializeNativePushBridge(
  callbacks: PushBridgeCallbacks
): Promise<() => Promise<void>> {
  if (!isNativePushClientConfigured()) {
    return async () => {};
  }

  try {
    let perm = await PushNotifications.checkPermissions();
    if (perm.receive === "prompt") {
      perm = await PushNotifications.requestPermissions();
    }
    if (perm.receive !== "granted") {
      return async () => {};
    }

    const regHandle = await PushNotifications.addListener("registration", (tok) => {
      if (tok.value && tok.value.trim()) {
        callbacks.onTokenReceived(tok.value.trim());
      }
    });

    const recvHandle = await PushNotifications.addListener(
      "pushNotificationReceived",
      (notification) => {
        const data = (notification.data || {}) as Record<string, string | undefined>;
        if (data.type === "DEVICE_REVOKED_WIPE") {
          callbacks.onRemoteWipeRequested(data.reason || "Revoked remotely by Tenant Administrator");
        }
      }
    );

    const tapHandle = await PushNotifications.addListener(
      "pushNotificationActionPerformed",
      (action) => {
        const data = (action.notification.data || {}) as Record<string, string | undefined>;
        if (data.type === "DEVICE_REVOKED_WIPE") {
          callbacks.onRemoteWipeRequested(data.reason || "Revoked remotely by Tenant Administrator");
          return;
        }
        callbacks.onDeepLinkNotification({
          tab: data.type === "OUTAGE_ALERT" ? "odp-map" : "work-orders",
          taskId: data.taskId,
          outageId: data.outageId,
        });
      }
    );

    await PushNotifications.register();

    return async () => {
      await Promise.allSettled([regHandle.remove(), recvHandle.remove(), tapHandle.remove()]);
    };
  } catch (err) {
    console.warn("[mobile-field] Push bridge setup skipped:", err);
    return async () => {};
  }
}
