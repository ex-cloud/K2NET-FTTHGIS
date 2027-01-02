import * as React from "react";
import { toast } from "sonner";
import { Geolocation, type Position } from "@capacitor/geolocation";
import { Device } from "@capacitor/device";
import { useTranslation } from "@k2net/i18n";
import {
  checkAppVersionUpdate,
  getInstalledPatchVersion,
  isNativeMobilePlatform,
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

async function ensureLocationPermissionGranted(): Promise<boolean> {
  if (!isNativeMobilePlatform()) return true;
  try {
    let perm = await Geolocation.checkPermissions();
    const granted = (p: { location?: string; coarseLocation?: string }) =>
      p.location === "granted" || p.coarseLocation === "granted";
    if (granted(perm)) return true;
    perm = await Geolocation.requestPermissions({ permissions: ["location", "coarseLocation"] });
    return granted(perm);
  } catch {
    return false;
  }
}

async function acquireBestPosition(): Promise<Position> {
  try {
    return await Geolocation.getCurrentPosition({
      enableHighAccuracy: true,
      timeout: 10_000,
      maximumAge: 15_000,
    });
  } catch {
    // Indoor fallback: fused Wi-Fi/cell location when direct GPS satellite fix times out
    return Geolocation.getCurrentPosition({
      enableHighAccuracy: false,
      timeout: 10_000,
      maximumAge: 30_000,
    });
  }
}

async function readOptionalBatteryPct(): Promise<number | null> {
  try {
    const batt = await Device.getBatteryInfo();
    if (typeof batt.batteryLevel === "number") {
      return Math.round(batt.batteryLevel * 100);
    }
  } catch {
    // battery info optional
  }
  return null;
}

function buildLiveLocationPayload({
  projectId,
  deviceId,
  dutyStatus,
  batteryPct,
  pos,
}: {
  projectId: string;
  deviceId: string | null;
  dutyStatus: Exclude<DutyStatus, "OFF_DUTY">;
  batteryPct: number | null;
  pos: Position;
}) {
  const { latitude, longitude, accuracy, heading, speed } = pos.coords;
  return {
    projectId,
    deviceId,
    latitude,
    longitude,
    accuracyMeters: Number.isFinite(accuracy) ? accuracy : null,
    heading: typeof heading === "number" && Number.isFinite(heading) ? heading : null,
    speedMps: typeof speed === "number" && Number.isFinite(speed) ? speed : null,
    batteryPct,
    dutyStatus,
    mockLocationDetected: false,
    recordedAt: new Date().toISOString(),
  };
}

function computeNextPingDelayMs(
  policy: FieldClientPolicyDto | null,
  batteryPct: number | null
): number {
  const normalSec = policy?.gpsPingIntervalSeconds ?? 60;
  const lowBattSec = policy?.gpsLowBatteryIntervalSeconds ?? 180;
  return (batteryPct !== null && batteryPct < 15 ? lowBattSec : normalSec) * 1000;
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
    let announcedSuccess = false;
    let announcedError = false;

    const scheduleNext = (delayMs: number) => {
      if (!cancelled) {
        timerId = window.setTimeout(() => void sendPing(), delayMs);
      }
    };

    const sendPing = async () => {
      try {
        const hasPerm = await ensureLocationPermissionGranted();
        if (cancelled) return;
        if (!hasPerm) {
          if (!announcedError) {
            announcedError = true;
            toast.error(t("fieldOps.native_duty_permission_denied"));
          }
          return;
        }

        const [batteryPct, pos] = await Promise.all([
          readOptionalBatteryPct(),
          acquireBestPosition(),
        ]);
        if (cancelled) return;

        await pingFieldLiveLocation(
          buildLiveLocationPayload({ projectId, deviceId, dutyStatus, batteryPct, pos })
        );

        if (!announcedSuccess && !cancelled) {
          announcedSuccess = true;
          announcedError = false;
          toast.success(t("fieldOps.native_duty_ping_sent"));
        }
        scheduleNext(computeNextPingDelayMs(policy, batteryPct));
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err || "");
        if (/MOCK_GPS_BLOCKED/i.test(msg)) {
          toast.error(t("fieldOps.native_duty_mock_blocked"));
        } else if (!announcedError && !cancelled) {
          announcedError = true;
          toast.error(t("fieldOps.native_duty_gps_unavailable"));
        }
        scheduleNext((policy?.gpsPingIntervalSeconds ?? 60) * 1000);
      }
    };

    void sendPing();

    return () => {
      cancelled = true;
      if (timerId !== null) window.clearTimeout(timerId);
    };
  }, [deviceId, dutyStatus, isOnline, policy, projectId, t]);
}
