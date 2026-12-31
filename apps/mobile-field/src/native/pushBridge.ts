import { PushNotifications } from "@capacitor/push-notifications";
import { isNativeMobilePlatform } from "./platform";

export interface PushBridgeCallbacks {
  onTokenReceived: (token: string) => void;
  onRemoteWipeRequested: (reason: string) => void;
  onDeepLinkNotification: (params: { tab?: string; taskId?: string; outageId?: string }) => void;
}

export async function initializeNativePushBridge(
  callbacks: PushBridgeCallbacks
): Promise<() => Promise<void>> {
  if (!isNativeMobilePlatform()) {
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
