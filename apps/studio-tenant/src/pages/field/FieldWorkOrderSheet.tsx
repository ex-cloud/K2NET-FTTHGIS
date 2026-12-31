import * as React from "react";
import {
  Camera,
  CheckCircle2,
  Gauge,
  Loader2,
  MapPin,
  AlertTriangle,
} from "lucide-react";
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
  type CompressedPhotoResult,
  type FieldOfflineTaskItem,
} from "../../lib/field-ops";
import type { FieldOpsSessionState, GpsPosition } from "./useFieldOpsSession";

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

function getOpticalBadgeKey(dbm: number | null): string | null {
  if (dbm === null || !Number.isFinite(dbm)) return null;
  if (dbm < -25) return "fieldOps.wo_optical_critical";
  if (dbm < -22) return "fieldOps.wo_optical_warning";
  return "fieldOps.wo_optical_optimal";
}

function WorkOrderGpsStrip({
  gps,
  distanceMeters,
  geofenceLimitMeters,
  isCapturingGps,
  onCapture,
}: {
  gps: GpsPosition | null;
  distanceMeters: number | null;
  geofenceLimitMeters: number;
  isCapturingGps: boolean;
  onCapture: () => void;
}) {
  const { t } = useTranslation();
  const isGeofenceWarn = distanceMeters !== null && distanceMeters > geofenceLimitMeters;

  return (
    <div className="rounded-lg border border-border bg-muted/30 p-3 space-y-2">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-xs font-medium">
          <MapPin className="size-3.5 text-muted-foreground" />
          {gps ? (
            <span className="font-mono text-[11px]">
              {t("fieldOps.wo_gps_acquired", {
                lat: gps.latitude.toFixed(5),
                lng: gps.longitude.toFixed(5),
                acc: Math.round(gps.accuracyMeters ?? 0),
              })}
            </span>
          ) : (
            <span className="text-muted-foreground">{t("fieldOps.wo_action_checkin")}</span>
          )}
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={onCapture}
          disabled={isCapturingGps}
        >
          {isCapturingGps ? (
            <Loader2 className="size-3.5 mr-1 animate-spin" />
          ) : (
            <MapPin className="size-3.5 mr-1" />
          )}
          {isCapturingGps ? t("fieldOps.wo_gps_capturing") : t("fieldOps.map_locate_me")}
        </Button>
      </div>
      {distanceMeters !== null && (
        <div className="flex items-start gap-1.5 text-xs">
          {isGeofenceWarn ? (
            <AlertTriangle className="size-3.5 mt-0.5 shrink-0 text-destructive" />
          ) : (
            <CheckCircle2 className="size-3.5 mt-0.5 shrink-0 text-foreground" />
          )}
          <span className="text-muted-foreground">
            {isGeofenceWarn
              ? t("fieldOps.wo_geofence_warn", {
                  distance: distanceMeters,
                  limit: Math.round(geofenceLimitMeters),
                })
              : t("fieldOps.wo_geofence_ok", { distance: distanceMeters })}
          </span>
        </div>
      )}
    </div>
  );
}

function WorkOrderPhotoField({
  taskTitle,
  labelText,
  photo,
  photoPreviewUrl,
  isCompressing,
  onPick,
}: {
  taskTitle: string;
  labelText?: string;
  photo: CompressedPhotoResult | null;
  photoPreviewUrl: string | null;
  isCompressing: boolean;
  onPick: (e: React.ChangeEvent<HTMLInputElement>) => void;
}) {
  const { t } = useTranslation();
  return (
    <div className="space-y-2">
      <Label className="text-xs">{labelText ?? t("fieldOps.survey_photo_pick")}</Label>
      <label className="flex items-center justify-center gap-2 rounded-lg border border-dashed border-border bg-muted/20 px-4 py-4 text-xs font-medium cursor-pointer hover:bg-muted/40 transition-colors min-h-11">
        {isCompressing ? <Loader2 className="size-4 animate-spin" /> : <Camera className="size-4" />}
        <span>
          {isCompressing ? t("fieldOps.survey_photo_compressing") : t("fieldOps.survey_photo_pick")}
        </span>
        <input
          type="file"
          accept="image/*"
          capture="environment"
          className="hidden"
          onChange={onPick}
        />
      </label>
      {photo && photoPreviewUrl && (
        <div className="space-y-1.5">
          <img
            src={photoPreviewUrl}
            alt={taskTitle}
            className="w-full max-h-48 object-cover rounded-md border border-border"
          />
          <p className="text-[11px] font-mono text-muted-foreground">
            {t("fieldOps.survey_photo_ready", {
              size: Math.round(photo.sizeBytes / 1024),
              width: photo.width,
              height: photo.height,
            })}
          </p>
        </div>
      )}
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
  const opticalStatusKey = getOpticalBadgeKey(parsedDbm);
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

        <div className="space-y-4 py-1">
          <WorkOrderGpsStrip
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
            <div className="space-y-1.5">
              <Label className="text-xs flex items-center gap-1.5">
                <Gauge className="size-3.5 text-muted-foreground" />
                {t("fieldOps.wo_optical_label")}
              </Label>
              <Input
                type="number"
                step="0.1"
                value={opticalInput}
                onChange={(e) => setOpticalInput(e.target.value)}
                placeholder={t("fieldOps.wo_optical_placeholder")}
                className="font-mono"
              />
              {opticalStatusKey && (
                <Badge variant="outline" className="text-[11px]">
                  {t(opticalStatusKey)}
                </Badge>
              )}
            </div>
          )}

          {mode === "STATUS_UPDATE" && (
            <div className="space-y-1.5">
              <Label className="text-xs">{t("fieldOps.wo_status_label")}</Label>
              <Select value={targetStatus} onValueChange={setTargetStatus}>
                <SelectTrigger>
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
            <WorkOrderPhotoField
              taskTitle={task.title}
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
