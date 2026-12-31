import * as React from "react";
import { Bluetooth, Gauge, Loader2 } from "lucide-react";
import {
  Badge,
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Input,
  Label,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Textarea,
} from "@k2net/ui";
import { toast } from "sonner";
import { useTranslation } from "@k2net/i18n";
import {
  compressAndWatermarkPhoto,
  computeHaversineMeters,
  getBleOpmBridge,
  getOpticalQualityMeta,
  type CompressedPhotoResult,
  type FieldMeasurementSource,
  type FieldOfflineTaskItem,
} from "../../lib/field-ops";
import type { FieldOpsSessionState, GpsPosition } from "./useFieldOpsSession";
import { FieldGpsStrip, FieldPhotoPicker } from "./FieldSharedControls";

export type WorkOrderActionMode =
  | "CHECK_IN"
  | "OPTICAL_MEASUREMENT"
  | "SURVEY_PHOTO"
  | "STATUS_UPDATE";

interface FieldWorkOrderSheetProps {
  task: FieldOfflineTaskItem | null;
  mode: WorkOrderActionMode;
  geofenceLimitMeters: number;
  session: FieldOpsSessionState;
  onClose: () => void;
}

function OpticalMeasurementField({
  opticalInput,
  measurementSource,
  measurementDeviceName,
  isReadingBle,
  onChangeManual,
  onReadBleOpm,
}: {
  opticalInput: string;
  measurementSource: FieldMeasurementSource;
  measurementDeviceName: string | null;
  isReadingBle: boolean;
  onChangeManual: (val: string) => void;
  onReadBleOpm: () => void;
}) {
  const { t } = useTranslation();
  const parsedDbm = opticalInput.trim() ? Number(opticalInput) : null;
  const opticalMeta = getOpticalQualityMeta(parsedDbm);
  const hasValidDbm = parsedDbm !== null && Number.isFinite(parsedDbm);

  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between gap-2">
        <Label className="text-xs flex items-center gap-1.5">
          <Gauge className="size-3.5 text-muted-foreground" />
          {t("fieldOps.wo_optical_label")}
        </Label>
        {getBleOpmBridge() && (
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={isReadingBle}
            onClick={onReadBleOpm}
          >
            {isReadingBle ? (
              <Loader2 className="size-3.5 mr-1 animate-spin" />
            ) : (
              <Bluetooth className="size-3.5 mr-1" />
            )}
            {isReadingBle ? t("fieldOps.ble_opm_reading") : t("fieldOps.ble_opm_btn_read")}
          </Button>
        )}
      </div>
      <Input
        type="number"
        step="0.1"
        value={opticalInput}
        onChange={(e) => onChangeManual(e.target.value)}
        placeholder={t("fieldOps.wo_optical_placeholder")}
        className="h-8 text-xs font-mono"
      />
      <div className="flex flex-wrap items-center gap-1.5">
        {opticalMeta && (
          <Badge variant={opticalMeta.variant} className="text-[11px]">
            {t(opticalMeta.labelKey)}
          </Badge>
        )}
        {hasValidDbm && (
          <Badge
            variant={measurementSource === "MANUAL" ? "outline" : "secondary"}
            className="text-[10px] font-mono gap-1"
          >
            {measurementSource !== "MANUAL" && <Bluetooth className="size-3" />}
            {measurementSource === "MANUAL"
              ? t("fieldOps.ble_opm_badge_manual")
              : `${t("fieldOps.ble_opm_badge_verified")}${measurementDeviceName ? ` · ${measurementDeviceName}` : ""}`}
          </Badge>
        )}
      </div>
    </div>
  );
}

export function FieldWorkOrderSheet({
  task,
  mode,
  geofenceLimitMeters,
  session,
  onClose,
}: FieldWorkOrderSheetProps) {
  const { t } = useTranslation();
  const [gps, setGps] = React.useState<GpsPosition | null>(session.currentGps);
  const [opticalInput, setOpticalInput] = React.useState("");
  const [measurementSource, setMeasurementSource] = React.useState<FieldMeasurementSource>("MANUAL");
  const [measurementDeviceName, setMeasurementDeviceName] = React.useState<string | null>(null);
  const [isReadingBle, setIsReadingBle] = React.useState(false);
  const [targetStatus, setTargetStatus] = React.useState("IN_PROGRESS");
  const [notes, setNotes] = React.useState("");
  const [photo, setPhoto] = React.useState<CompressedPhotoResult | null>(null);
  const [photoPreviewUrl, setPhotoPreviewUrl] = React.useState<string | null>(null);
  const [isCompressing, setIsCompressing] = React.useState(false);
  const [isSubmitting, setIsSubmitting] = React.useState(false);

  React.useEffect(() => {
    if (!task) return;
    setGps(session.currentGps);
    setOpticalInput("");
    setMeasurementSource("MANUAL");
    setMeasurementDeviceName(null);
    setTargetStatus(task.status === "IN_PROGRESS" ? "RESOLVED" : "IN_PROGRESS");
    setNotes("");
    setPhoto(null);
    setPhotoPreviewUrl((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return null;
    });
  }, [task, mode, session.currentGps]);

  React.useEffect(() => {
    return () => {
      if (photoPreviewUrl) URL.revokeObjectURL(photoPreviewUrl);
    };
  }, [photoPreviewUrl]);

  if (!task) return null;

  const parsedDbm = opticalInput.trim() ? Number(opticalInput) : null;
  const distanceMeters =
    gps && task.latitude !== null && task.longitude !== null
      ? Math.round(computeHaversineMeters(gps.latitude, gps.longitude, task.latitude, task.longitude))
      : null;

  const handlePickPhoto = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setIsCompressing(true);
    try {
      const effectiveGps = gps ?? (await session.captureCurrentGps());
      if (effectiveGps) setGps(effectiveGps);
      const compressed = await compressAndWatermarkPhoto(file, {
        organizationName: session.offlinePack?.organizationName || session.tenantSlug,
        latitude: effectiveGps?.latitude ?? null,
        longitude: effectiveGps?.longitude ?? null,
        accuracyMeters: effectiveGps?.accuracyMeters ?? null,
        workOrderRef: task.id.slice(0, 8).toUpperCase(),
        label: task.title.slice(0, 40),
        applyWatermark: true,
      });
      setPhoto(compressed);
      setPhotoPreviewUrl((prev) => {
        if (prev) URL.revokeObjectURL(prev);
        return URL.createObjectURL(compressed.blob);
      });
    } catch {
      toast.error(t("fieldOps.toast_photo_error"));
    } finally {
      setIsCompressing(false);
    }
  };

  const handleReadBleOpm = async () => {
    const bridge = getBleOpmBridge();
    if (!bridge || !bridge.isAvailable()) {
      toast.info(t("fieldOps.ble_opm_toast_unavailable"));
      return;
    }
    setIsReadingBle(true);
    try {
      const reading = await bridge.readOpticalPower();
      setOpticalInput(reading.opticalRxDbm.toFixed(2));
      setMeasurementSource(reading.measurementSource);
      setMeasurementDeviceName(reading.deviceName);
      toast.success(
        t("fieldOps.ble_opm_toast_read_ok", {
          dbm: reading.opticalRxDbm.toFixed(2),
          device: reading.deviceName,
        })
      );
    } catch {
      toast.error(t("fieldOps.ble_opm_toast_failed"));
    } finally {
      setIsReadingBle(false);
    }
  };

  const handleSubmit = async (overrideAction?: "CHECK_IN" | "CHECK_OUT") => {
    setIsSubmitting(true);
    try {
      const actionType = overrideAction ?? mode;
      const needsGps =
        actionType === "CHECK_IN" || actionType === "CHECK_OUT" || actionType === "SURVEY_PHOTO";
      const effectiveGps = !gps && needsGps ? await session.captureCurrentGps() : gps;
      await session.enqueueMutation({
        mutation: {
          projectId: task.projectId,
          taskId: task.id,
          actionType,
          latitude: effectiveGps?.latitude ?? null,
          longitude: effectiveGps?.longitude ?? null,
          gpsAccuracyMeters: effectiveGps?.accuracyMeters ?? null,
          targetLatitude: task.latitude,
          targetLongitude: task.longitude,
          opticalRxDbm: parsedDbm !== null && Number.isFinite(parsedDbm) ? parsedDbm : null,
          measurementSource:
            parsedDbm !== null && Number.isFinite(parsedDbm) ? measurementSource : null,
          measurementDeviceName:
            parsedDbm !== null && Number.isFinite(parsedDbm) ? measurementDeviceName : null,
          targetStatus: actionType === "STATUS_UPDATE" ? targetStatus : null,
          surveyCategory: actionType === "SURVEY_PHOTO" ? "PHOTO_PIN" : null,
          surveyTitle:
            actionType === "SURVEY_PHOTO"
              ? `WO ${task.id.slice(0, 8).toUpperCase()} — ${task.title}`
              : null,
          notes: notes.trim() || null,
        },
        photo: photo
          ? { blob: photo.blob, fileName: photo.fileName, mimeType: photo.mimeType }
          : null,
        summaryLabel: `${actionType}: ${task.title}`,
      });
      onClose();
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Dialog open={Boolean(task)} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-md max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="text-sm font-semibold">{task.title}</DialogTitle>
          <DialogDescription className="text-xs font-mono">
            WO #{task.id.slice(0, 8).toUpperCase()} · {task.status} · {task.priority}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3 py-1">
          <FieldGpsStrip
            gps={gps}
            distanceMeters={distanceMeters}
            geofenceLimitMeters={geofenceLimitMeters}
            isCapturingGps={session.isCapturingGps}
            onCapture={() =>
              void session.captureCurrentGps().then((acquired) => {
                if (acquired) setGps(acquired);
              })
            }
          />

          {(mode === "OPTICAL_MEASUREMENT" || mode === "STATUS_UPDATE") && (
            <OpticalMeasurementField
              opticalInput={opticalInput}
              measurementSource={measurementSource}
              measurementDeviceName={measurementDeviceName}
              isReadingBle={isReadingBle}
              onChangeManual={(val) => {
                setOpticalInput(val);
                setMeasurementSource("MANUAL");
                setMeasurementDeviceName(null);
              }}
              onReadBleOpm={() => void handleReadBleOpm()}
            />
          )}

          {mode === "STATUS_UPDATE" && (
            <div className="space-y-1.5">
              <Label className="text-xs">{t("fieldOps.wo_status_label")}</Label>
              <Select value={targetStatus} onValueChange={setTargetStatus}>
                <SelectTrigger className="h-8 text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="IN_PROGRESS">{t("fieldOps.wo_status_in_progress")}</SelectItem>
                  <SelectItem value="WAITING_ON_CLIENT">{t("fieldOps.wo_status_waiting")}</SelectItem>
                  <SelectItem value="RESOLVED">{t("fieldOps.wo_status_resolved")}</SelectItem>
                </SelectContent>
              </Select>
            </div>
          )}

          {(mode === "SURVEY_PHOTO" || mode === "STATUS_UPDATE") && (
            <FieldPhotoPicker
              altText={task.title}
              labelText={
                mode === "STATUS_UPDATE"
                  ? t("fieldOps.wo_photo_optional_label")
                  : undefined
              }
              photo={photo}
              photoPreviewUrl={photoPreviewUrl}
              isCompressing={isCompressing}
              onPick={(e) => void handlePickPhoto(e)}
            />
          )}

          <div className="space-y-1.5">
            <Label className="text-xs">{t("fieldOps.wo_notes_label")}</Label>
            <Textarea
              rows={3}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder={t("fieldOps.wo_notes_placeholder")}
              className="text-xs"
            />
          </div>
        </div>

        <DialogFooter className="gap-2 sm:gap-2">
          {mode === "CHECK_IN" ? (
            <>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={isSubmitting}
                onClick={() => void handleSubmit("CHECK_OUT")}
              >
                {t("fieldOps.wo_checkout_btn")}
              </Button>
              <Button
                type="button"
                size="sm"
                disabled={isSubmitting}
                onClick={() => void handleSubmit("CHECK_IN")}
              >
                {isSubmitting && <Loader2 className="size-3.5 mr-1 animate-spin" />}
                {t("fieldOps.wo_checkin_btn")}
              </Button>
            </>
          ) : (
            <Button
              type="button"
              size="sm"
              disabled={isSubmitting || (mode === "SURVEY_PHOTO" && !photo)}
              onClick={() => void handleSubmit()}
            >
              {isSubmitting && <Loader2 className="size-3.5 mr-1 animate-spin" />}
              {t("fieldOps.wo_submit_action")}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
