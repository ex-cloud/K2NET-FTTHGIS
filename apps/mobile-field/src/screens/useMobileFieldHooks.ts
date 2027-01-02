import * as React from "react";
import { toast } from "sonner";
import { Geolocation } from "@capacitor/geolocation";
import { Device } from "@capacitor/device";
import { useTranslation } from "@k2net/i18n";
import {
  checkAppVersionUpdate,
  getInstalledPatchVersion,
  loadCachedVersionCheck,
  pingFieldLiveLocation,
  type FieldAppVersionCheckDto,
  type FieldClientPolicyDto,
} from "../native";

export type DutyStatus = "OFF_DUTY" | "ON_DUTY" | "EN_ROUTE" | "ON_SITE";

export function useAppVersionChecker(isOnline: boolean) {
  const { t } = useTranslation();
  const [installedPatch, setInstalledPatch] = React.useState<string>("1.0.0+0");
  const [versionInfo, setVersionInfo] = React.useState<FieldAppVersionCheckDto | null>(null);
  const [isCheckingVersion, setIsCheckingVersion] = React.useState(false);

  const runVersionCheck = React.useCallback(
    async (notifyUser: boolean) => {
      if (!isOnline) {
        if (notifyUser) toast.error(t("fieldOps.native_update_toast_check_failed"));
        return;
      }
      setIsCheckingVersion(true);
      try {
        const res = await checkAppVersionUpdate();
        setVersionInfo(res);
        if (notifyUser) {
          if (res.updateStatus === "UP_TO_DATE") {
            toast.success(t("fieldOps.native_update_toast_up_to_date"));
          } else if (res.updateStatus === "PATCH_AVAILABLE") {
            toast.info(t("fieldOps.native_update_toast_patch_ready", { patch: res.latestPatch }));
          }
        }
      } catch {
        if (notifyUser) toast.error(t("fieldOps.native_update_toast_check_failed"));
      } finally {
        setIsCheckingVersion(false);
      }
    },
    [isOnline, t]
  );

  React.useEffect(() => {
    let active = true;
    void Promise.all([getInstalledPatchVersion(), loadCachedVersionCheck()]).then(
      ([patch, cached]) => {
        if (!active) return;
        setInstalledPatch(patch);
        if (cached) setVersionInfo(cached);
      }
    );
    return () => {
      active = false;
    };
  }, []);

  React.useEffect(() => {
    if (isOnline) {
      void runVersionCheck(false);
    }
  }, [isOnline, runVersionCheck]);

  return {
    installedPatch,
    setInstalledPatch,
    versionInfo,
    isCheckingVersion,
    runVersionCheck,
  };
}

export function useLiveDutyGpsPing({
  dutyStatus,
  projectId,
  deviceId,
  policy,
  isOnline,
}: {
  dutyStatus: DutyStatus;
  projectId: string;
  deviceId: string | null;
  policy: FieldClientPolicyDto | null;
  isOnline: boolean;
}) {
  const { t } = useTranslation();

  React.useEffect(() => {
    if (dutyStatus === "OFF_DUTY" || !projectId || !isOnline) {
      return;
    }

    let cancelled = false;
    let timerId: number | null = null;

    const sendPing = async () => {
      try {
        let batteryPct: number | null = null;
        try {
          const batt = await Device.getBatteryInfo();
          if (typeof batt.batteryLevel === "number") {
            batteryPct = Math.round(batt.batteryLevel * 100);
          }
        } catch {
          // battery info optional
        }

        const pos = await Geolocation.getCurrentPosition({
          enableHighAccuracy: true,
          timeout: 12_000,
        });
        if (cancelled) return;

        await pingFieldLiveLocation({
          projectId,
          deviceId,
          latitude: pos.coords.latitude,
          longitude: pos.coords.longitude,
          accuracyMeters: Number.isFinite(pos.coords.accuracy) ? pos.coords.accuracy : null,
          heading:
            typeof pos.coords.heading === "number" && Number.isFinite(pos.coords.heading)
              ? pos.coords.heading
              : null,
          speedMps:
            typeof pos.coords.speed === "number" && Number.isFinite(pos.coords.speed)
              ? pos.coords.speed
              : null,
          batteryPct,
          dutyStatus,
          mockLocationDetected: false,
          recordedAt: new Date().toISOString(),
        });

        const normalSec = policy?.gpsPingIntervalSeconds ?? 60;
        const lowBattSec = policy?.gpsLowBatteryIntervalSeconds ?? 180;
        const nextDelayMs =
          (batteryPct !== null && batteryPct < 15 ? lowBattSec : normalSec) * 1000;
        if (!cancelled) {
          timerId = window.setTimeout(() => void sendPing(), nextDelayMs);
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err || "");
        if (/MOCK_GPS_BLOCKED/i.test(msg)) {
          toast.error(t("fieldOps.native_duty_mock_blocked"));
        }
        if (!cancelled) {
          const retryMs = (policy?.gpsPingIntervalSeconds ?? 60) * 1000;
          timerId = window.setTimeout(() => void sendPing(), retryMs);
        }
      }
    };

    void sendPing();

    return () => {
      cancelled = true;
      if (timerId !== null) window.clearTimeout(timerId);
    };
  }, [deviceId, dutyStatus, isOnline, policy, projectId, t]);
}
