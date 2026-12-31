import * as React from "react";
import { AlertTriangle, Camera, CheckCircle2, Loader2, MapPin } from "lucide-react";
import { Button, Label } from "@k2net/ui";
import { useTranslation } from "@k2net/i18n";
import type { CompressedPhotoResult } from "../../lib/field-ops";
import type { GpsPosition } from "./useFieldOpsSession";

export function FieldGpsStrip({
  gps,
  distanceMeters = null,
  geofenceLimitMeters = 250,
  emptyLabelKey = "fieldOps.wo_action_checkin",
  isCapturingGps,
  onCapture,
}: {
  gps: GpsPosition | null;
  distanceMeters?: number | null;
  geofenceLimitMeters?: number;
  emptyLabelKey?: "fieldOps.wo_action_checkin" | "fieldOps.wo_gps_unavailable";
  isCapturingGps: boolean;
  onCapture: () => void;
}) {
  const { t } = useTranslation();
  const isGeofenceWarn = distanceMeters !== null && distanceMeters > geofenceLimitMeters;

  return (
    <div className="rounded-md border border-border bg-muted/30 px-3 py-2.5 space-y-2">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-xs min-w-0">
          <MapPin className="size-3.5 text-muted-foreground shrink-0" />
          {gps ? (
            <span className="font-mono text-[11px] truncate text-foreground">
              {t("fieldOps.wo_gps_acquired", {
                lat: gps.latitude.toFixed(5),
                lng: gps.longitude.toFixed(5),
                acc: Math.round(gps.accuracyMeters ?? 0),
              })}
            </span>
          ) : (
            <span className="text-muted-foreground truncate">{t(emptyLabelKey)}</span>
          )}
        </div>
        <Button
          type="button"
          variant="outline"
          size="xs"
          onClick={onCapture}
          disabled={isCapturingGps}
          className="shrink-0"
        >
          {isCapturingGps ? (
            <Loader2 className="size-3 mr-1 animate-spin" />
          ) : (
            <MapPin className="size-3 mr-1" />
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

export function FieldPhotoPicker({
  altText,
  labelText,
  photo,
  photoPreviewUrl,
  isCompressing,
  onPick,
}: {
  altText: string;
  labelText?: string;
  photo: CompressedPhotoResult | null;
  photoPreviewUrl: string | null;
  isCompressing: boolean;
  onPick: (e: React.ChangeEvent<HTMLInputElement>) => void;
}) {
  const { t } = useTranslation();

  return (
    <div className="space-y-1.5">
      {labelText !== "" && (
        <Label className="text-xs">{labelText ?? t("fieldOps.survey_photo_pick")}</Label>
      )}
      <label className="flex items-center justify-center gap-2 rounded-md border border-dashed border-border bg-muted/20 px-3 py-3 text-xs font-medium cursor-pointer hover:bg-muted/40 transition-colors">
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
            alt={altText}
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
