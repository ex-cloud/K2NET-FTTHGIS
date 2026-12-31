import * as React from "react";
import { Loader2 } from "lucide-react";
import {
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
  type CompressedPhotoResult,
} from "../../lib/field-ops";
import type { FieldOpsSessionState, GpsPosition } from "./useFieldOpsSession";
import { FieldGpsStrip, FieldPhotoPicker } from "./FieldSharedControls";

interface FieldSurveyCaptureSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  session: FieldOpsSessionState;
}

export function FieldSurveyCaptureSheet({
  open,
  onOpenChange,
  session,
}: FieldSurveyCaptureSheetProps) {
  const { t } = useTranslation();
  const [projectId, setProjectId] = React.useState("");
  const [category, setCategory] = React.useState("PHOTO_PIN");
  const [title, setTitle] = React.useState("");
  const [notes, setNotes] = React.useState("");
  const [gps, setGps] = React.useState<GpsPosition | null>(session.currentGps);
  const [photo, setPhoto] = React.useState<CompressedPhotoResult | null>(null);
  const [previewUrl, setPreviewUrl] = React.useState<string | null>(null);
  const [isCompressing, setIsCompressing] = React.useState(false);
  const [isSubmitting, setIsSubmitting] = React.useState(false);

  React.useEffect(() => {
    if (!open) return;
    setProjectId(session.selectedProjectId || session.offlinePack?.projects[0]?.id || "");
    setGps(session.currentGps);
  }, [open, session.selectedProjectId, session.offlinePack, session.currentGps]);

  React.useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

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
        label: title.trim() || category,
        applyWatermark: true,
      });
      setPhoto(compressed);
      setPreviewUrl((prev) => {
        if (prev) URL.revokeObjectURL(prev);
        return URL.createObjectURL(compressed.blob);
      });
    } catch {
      toast.error(t("fieldOps.toast_photo_error"));
    } finally {
      setIsCompressing(false);
    }
  };

  const handleSubmit = async () => {
    if (!projectId || !photo) return;
    setIsSubmitting(true);
    try {
      const effectiveGps = gps ?? (await session.captureCurrentGps());
      await session.enqueueMutation({
        mutation: {
          projectId,
          actionType: "SURVEY_PHOTO",
          latitude: effectiveGps?.latitude ?? null,
          longitude: effectiveGps?.longitude ?? null,
          gpsAccuracyMeters: effectiveGps?.accuracyMeters ?? null,
          surveyCategory: category,
          surveyTitle: title.trim() || `Survey ${category}`,
          notes: notes.trim() || null,
        },
        photo: { blob: photo.blob, fileName: photo.fileName, mimeType: photo.mimeType },
        summaryLabel: `Survey Photo: ${title.trim() || category}`,
      });
      setTitle("");
      setNotes("");
      setPhoto(null);
      if (previewUrl) {
        URL.revokeObjectURL(previewUrl);
        setPreviewUrl(null);
      }
      onOpenChange(false);
    } finally {
      setIsSubmitting(false);
    }
  };

  const projects = session.offlinePack?.projects ?? [];

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="text-sm font-semibold">
            {t("fieldOps.survey_sheet_title")}
          </DialogTitle>
          <DialogDescription className="text-xs">
            {t("fieldOps.survey_sheet_desc")}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3 py-1">
          {projects.length > 0 && (
            <div className="space-y-1.5">
              <Label className="text-xs">{t("fieldOps.project_label")}</Label>
              <Select value={projectId} onValueChange={setProjectId}>
                <SelectTrigger className="h-8 text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {projects.map((p) => (
                    <SelectItem key={p.id} value={p.id}>
                      {p.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}

          <div className="space-y-1.5">
            <Label className="text-xs">{t("fieldOps.survey_category_label")}</Label>
            <Select value={category} onValueChange={setCategory}>
              <SelectTrigger className="h-8 text-xs">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="PHOTO_PIN">{t("fieldOps.survey_cat_photo")}</SelectItem>
                <SelectItem value="SURVEY_NOTE">{t("fieldOps.survey_cat_note")}</SelectItem>
                <SelectItem value="OBSTACLE">{t("fieldOps.survey_cat_obstacle")}</SelectItem>
                <SelectItem value="PERMIT">{t("fieldOps.survey_cat_permit")}</SelectItem>
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-1.5">
            <Label className="text-xs">{t("fieldOps.survey_title_label")}</Label>
            <Input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder={t("fieldOps.survey_title_placeholder")}
              className="h-8 text-xs"
            />
          </div>

          <FieldGpsStrip
            gps={gps}
            emptyLabelKey="fieldOps.wo_gps_unavailable"
            isCapturingGps={session.isCapturingGps}
            onCapture={() =>
              void session.captureCurrentGps().then((acquired) => {
                if (acquired) setGps(acquired);
              })
            }
          />

          <FieldPhotoPicker
            altText={title || category}
            labelText=""
            photo={photo}
            photoPreviewUrl={previewUrl}
            isCompressing={isCompressing}
            onPick={(e) => void handlePickPhoto(e)}
          />

          <div className="space-y-1.5">
            <Label className="text-xs">{t("fieldOps.wo_notes_label")}</Label>
            <Textarea
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder={t("fieldOps.wo_notes_placeholder")}
              className="text-xs"
            />
          </div>
        </div>

        <DialogFooter>
          <Button
            type="button"
            size="sm"
            disabled={!projectId || !photo || isSubmitting}
            onClick={() => void handleSubmit()}
          >
            {isSubmitting && <Loader2 className="size-3.5 mr-1 animate-spin" />}
            {t("fieldOps.survey_submit")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
