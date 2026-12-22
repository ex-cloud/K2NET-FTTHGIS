import { AlertTriangle, Loader2, Trash2 } from "lucide-react";
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@k2net/ui";
import { useTranslation } from "@k2net/i18n";
import type { ComplianceDocumentItem } from "./compliance-types";

export function DeleteComplianceSlotModal({
  doc,
  isDeleting,
  onClose,
  onConfirm,
}: {
  doc: ComplianceDocumentItem | null;
  isDeleting: boolean;
  onClose: () => void;
  onConfirm: (doc: ComplianceDocumentItem) => void;
}) {
  const { t } = useTranslation();

  return (
    <Dialog open={Boolean(doc)} onOpenChange={(o) => !o && !isDeleting && onClose()}>
      <DialogContent className="sm:max-w-md border-border bg-card">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-sm font-semibold">
            <AlertTriangle className="size-4 text-destructive shrink-0" />
            {t("workspace.kyc_modal_delete_title")}
          </DialogTitle>
          <DialogDescription className="text-xs">
            {doc
              ? t("workspace.kyc_modal_delete_desc", { code: doc.docCode, title: doc.title })
              : ""}
          </DialogDescription>
        </DialogHeader>

        {doc && (
          <div className="rounded-md border border-border bg-muted/30 p-2.5 text-[11px] text-muted-foreground leading-relaxed">
            {t("workspace.kyc_modal_delete_note")}
          </div>
        )}

        <DialogFooter className="gap-2 pt-2">
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={isDeleting}
            onClick={onClose}
            className="h-7 px-2.5 text-xs font-medium"
          >
            {t("common.cancel")}
          </Button>
          <Button
            type="button"
            size="sm"
            variant="destructive"
            disabled={!doc || isDeleting}
            onClick={() => doc && onConfirm(doc)}
            className="h-7 px-2.5 text-xs font-medium gap-1.5"
          >
            {isDeleting ? <Loader2 className="size-3.5 animate-spin" /> : <Trash2 className="size-3.5" />}
            {t("common.delete")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
