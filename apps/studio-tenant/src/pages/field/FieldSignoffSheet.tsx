import * as React from "react";
import { Loader2, PenTool } from "lucide-react";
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
import type { FieldOfflineTaskItem } from "../../lib/field-ops";
import type { FieldOpsSessionState } from "./useFieldOpsSession";
import { FieldSignaturePad, type FieldSignaturePadHandle } from "./FieldSignaturePad";

interface FieldSignoffSheetProps {
  task: FieldOfflineTaskItem | null;
  session: FieldOpsSessionState;
  onClose: () => void;
}

export function FieldSignoffSheet({ task, session, onClose }: FieldSignoffSheetProps) {
  const { t } = useTranslation();
  const padRef = React.useRef<FieldSignaturePadHandle | null>(null);
  const [signerName, setSignerName] = React.useState("");
  const [signerRelation, setSignerRelation] = React.useState("SUBSCRIBER");
  const [subscriptionId, setSubscriptionId] = React.useState("__none__");
  const [notes, setNotes] = React.useState("");
  const [hasStroke, setHasStroke] = React.useState(false);
  const [isSubmitting, setIsSubmitting] = React.useState(false);

  const projectSubs = React.useMemo(() => {
    const list = session.offlinePack?.subscriptions ?? [];
    if (!task) return list;
    return list.filter((s) => !s.projectId || s.projectId === task.projectId);
  }, [session.offlinePack, task]);

  React.useEffect(() => {
    if (!task) return;
    setSignerName("");
    setSignerRelation("SUBSCRIBER");
    setSubscriptionId("__none__");
    setNotes("");
    setHasStroke(false);
    padRef.current?.clear();
  }, [task]);

  if (!task) return null;

  const handleSubmit = async () => {
    const cleanName = signerName.trim();
    if (!cleanName || !hasStroke || !padRef.current) return;
    setIsSubmitting(true);
    try {
      const pngBlob = await padRef.current.exportPngBlob();
      if (!pngBlob) {
        toast.error(t("fieldOps.esign_canvas_required"));
        return;
      }
      const gps = session.currentGps ?? (await session.captureCurrentGps());
      await session.enqueueMutation({
        mutation: {
          projectId: task.projectId,
          taskId: task.id,
          actionType: "CUSTOMER_SIGNOFF",
          signerName: cleanName,
          signerRelation,
          subscriptionId: subscriptionId !== "__none__" ? subscriptionId : null,
          latitude: gps?.latitude ?? null,
          longitude: gps?.longitude ?? null,
          gpsAccuracyMeters: gps?.accuracyMeters ?? null,
          notes: notes.trim() || null,
        },
        photo: {
          blob: pngBlob,
          fileName: `esign-${task.id.slice(0, 8)}.png`,
          mimeType: "image/png",
        },
        summaryLabel: t("fieldOps.esign_summary_label", {
          signer: cleanName,
          wo: task.id.slice(0, 8).toUpperCase(),
        }),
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
          <DialogTitle className="text-sm font-semibold flex items-center gap-1.5">
            <PenTool className="size-4 text-muted-foreground" />
            {t("fieldOps.esign_sheet_title")}
          </DialogTitle>
          <DialogDescription className="text-xs">
            WO #{task.id.slice(0, 8).toUpperCase()} — {t("fieldOps.esign_sheet_desc")}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3 py-1">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <div className="space-y-1.5">
              <Label className="text-xs">{t("fieldOps.esign_signer_name_label")}</Label>
              <Input
                value={signerName}
                onChange={(e) => setSignerName(e.target.value)}
                placeholder={t("fieldOps.esign_signer_name_placeholder")}
                className="h-8 text-xs"
              />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs">{t("fieldOps.esign_relation_label")}</Label>
              <Select value={signerRelation} onValueChange={setSignerRelation}>
                <SelectTrigger className="h-8 text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="SUBSCRIBER">{t("fieldOps.esign_rel_subscriber")}</SelectItem>
                  <SelectItem value="FAMILY">{t("fieldOps.esign_rel_family")}</SelectItem>
                  <SelectItem value="BUILDING_PIC">{t("fieldOps.esign_rel_pic")}</SelectItem>
                  <SelectItem value="OTHER">{t("fieldOps.esign_rel_other")}</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>

          {projectSubs.length > 0 && (
            <div className="space-y-1.5">
              <Label className="text-xs">{t("fieldOps.esign_link_sub_label")}</Label>
              <Select
                value={subscriptionId}
                onValueChange={(val) => {
                  setSubscriptionId(val);
                  if (!signerName.trim() && val !== "__none__") {
                    const matched = projectSubs.find((s) => s.id === val);
                    if (matched) setSignerName(matched.customerName);
                  }
                }}
              >
                <SelectTrigger className="h-8 text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="__none__">{t("fieldOps.esign_link_sub_none")}</SelectItem>
                  {projectSubs.map((sub) => (
                    <SelectItem key={sub.id} value={sub.id}>
                      {sub.customerName} — {sub.contractNumber}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}

          <div className="space-y-1.5">
            <Label className="text-xs">{t("fieldOps.esign_canvas_label")}</Label>
            <FieldSignaturePad ref={padRef} onHasStrokeChange={setHasStroke} />
          </div>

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
            disabled={!signerName.trim() || !hasStroke || isSubmitting}
            onClick={() => void handleSubmit()}
          >
            {isSubmitting && <Loader2 className="size-3.5 mr-1.5 animate-spin" />}
            {t("fieldOps.esign_submit_btn")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
