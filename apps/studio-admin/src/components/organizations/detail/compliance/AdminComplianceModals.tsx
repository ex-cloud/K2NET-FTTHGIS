import * as React from "react";
import { AlertTriangle, CheckCircle2, FilePlus2, Loader2, Upload } from "lucide-react";
import {
  Button,
  Checkbox,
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
import { useTranslation } from "@k2net/i18n";
import {
  formatComplianceSize,
  type ComplianceCategory,
  type ComplianceDocumentItem,
  type ComplianceSourceParty,
} from "./compliance-types";

export function RequestDocumentModal({
  open,
  isSubmitting,
  onOpenChange,
  onSubmit,
}: {
  open: boolean;
  isSubmitting: boolean;
  onOpenChange: (open: boolean) => void;
  onSubmit: (payload: {
    docCode: string;
    title: string;
    category: ComplianceCategory;
    mandatory: boolean;
    sourceParty: ComplianceSourceParty;
    requestInstructions?: string;
    dueDate?: string;
  }) => void;
}) {
  const { t } = useTranslation();
  const [docCode, setDocCode] = React.useState("");
  const [title, setTitle] = React.useState("");
  const [category, setCategory] = React.useState<ComplianceCategory>("COMPLIANCE");
  const [sourceParty, setSourceParty] = React.useState<ComplianceSourceParty>("TENANT");
  const [mandatory, setMandatory] = React.useState(true);
  const [dueDate, setDueDate] = React.useState("");
  const [instructions, setInstructions] = React.useState("");

  React.useEffect(() => {
    if (!open) {
      setDocCode("");
      setTitle("");
      setCategory("COMPLIANCE");
      setSourceParty("TENANT");
      setMandatory(true);
      setDueDate("");
      setInstructions("");
    }
  }, [open]);

  return (
    <Dialog open={open} onOpenChange={(o) => !isSubmitting && onOpenChange(o)}>
      <DialogContent className="sm:max-w-lg border-border bg-card">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-sm font-semibold">
            <FilePlus2 className="size-4 text-muted-foreground" />
            {t("workspace.kyc_modal_request_title")}
          </DialogTitle>
          <DialogDescription className="text-xs">
            {t("workspace.kyc_modal_request_desc")}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3 py-1">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1.5 min-w-0">
              <Label className="text-xs">{t("workspace.kyc_field_doc_code")}</Label>
              <Input
                value={docCode}
                onChange={(e) => setDocCode(e.target.value)}
                placeholder={t("workspace.kyc_field_doc_code_placeholder")}
                className="h-8 text-xs font-mono"
              />
            </div>
            <div className="space-y-1.5 min-w-0">
              <Label className="text-xs">{t("workspace.kyc_field_category")}</Label>
              <Select value={category} onValueChange={(v) => setCategory(v as ComplianceCategory)}>
                <SelectTrigger className="h-8 w-full min-w-0 text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="COMPLIANCE" className="text-xs">COMPLIANCE</SelectItem>
                  <SelectItem value="LEGAL" className="text-xs">LEGAL</SelectItem>
                  <SelectItem value="TECHNICAL" className="text-xs">TECHNICAL</SelectItem>
                  <SelectItem value="BILLING" className="text-xs">BILLING</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>

          <div className="space-y-1.5">
            <Label className="text-xs">{t("workspace.kyc_field_title")}</Label>
            <Input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder={t("workspace.kyc_field_title_placeholder")}
              className="h-8 text-xs"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1.5 min-w-0">
              <Label className="text-xs">{t("workspace.kyc_field_source_party")}</Label>
              <Select value={sourceParty} onValueChange={(v) => setSourceParty(v as ComplianceSourceParty)}>
                <SelectTrigger className="h-8 w-full min-w-0 text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="TENANT" className="text-xs">{t("workspace.kyc_party_tenant")}</SelectItem>
                  <SelectItem value="BOTH" className="text-xs">{t("workspace.kyc_party_both")}</SelectItem>
                  <SelectItem value="PLATFORM" className="text-xs">{t("workspace.kyc_party_platform")}</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5 min-w-0">
              <Label className="text-xs">{t("workspace.kyc_field_due_date")}</Label>
              <Input type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} className="h-8 text-xs font-mono" />
            </div>
          </div>

          <div className="space-y-1.5">
            <Label className="text-xs">{t("workspace.kyc_field_instructions")}</Label>
            <Textarea
              value={instructions}
              onChange={(e) => setInstructions(e.target.value)}
              rows={2}
              className="text-xs resize-none"
            />
          </div>

          <label className="flex items-center gap-2 text-xs text-foreground cursor-pointer">
            <Checkbox checked={mandatory} onCheckedChange={(c) => setMandatory(Boolean(c))} />
            <span>{t("workspace.kyc_field_mandatory")}</span>
          </label>
        </div>

        <DialogFooter className="gap-2 pt-2">
          <Button type="button" size="sm" variant="outline" disabled={isSubmitting} onClick={() => onOpenChange(false)} className="h-7 px-2.5 text-xs font-medium">
            {t("common.cancel")}
          </Button>
          <Button
            type="button"
            size="sm"
            disabled={!docCode.trim() || !title.trim() || isSubmitting}
            onClick={() =>
              onSubmit({
                docCode: docCode.trim(),
                title: title.trim(),
                category,
                mandatory,
                sourceParty,
                requestInstructions: instructions.trim() || undefined,
                dueDate: dueDate || undefined,
              })
            }
            className="h-7 px-2.5 text-xs font-medium gap-1.5"
          >
            {isSubmitting && <Loader2 className="size-3.5 animate-spin" />}
            {t("workspace.kyc_btn_request_doc")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function UploadOfficialDocumentModal({
  open,
  targetDoc,
  documents,
  isUploading,
  onOpenChange,
  onSubmit,
}: {
  open: boolean;
  targetDoc: ComplianceDocumentItem | null;
  documents: ComplianceDocumentItem[];
  isUploading: boolean;
  onOpenChange: (open: boolean) => void;
  onSubmit: (payload: {
    documentId?: string;
    docCode?: string;
    title?: string;
    category: ComplianceCategory;
    mandatory?: boolean;
    expiryDate?: string;
    notes?: string;
    file: File;
  }) => void;
}) {
  const { t } = useTranslation();
  const fileRef = React.useRef<HTMLInputElement | null>(null);
  const [selectedSlotId, setSelectedSlotId] = React.useState("new");
  const [docCode, setDocCode] = React.useState("");
  const [title, setTitle] = React.useState("");
  const [category, setCategory] = React.useState<ComplianceCategory>("LEGAL");
  const [expiryDate, setExpiryDate] = React.useState("");
  const [notes, setNotes] = React.useState("");
  const [file, setFile] = React.useState<File | null>(null);

  React.useEffect(() => {
    if (open) {
      if (targetDoc) {
        setSelectedSlotId(targetDoc.id);
        setDocCode(targetDoc.docCode);
        setTitle(targetDoc.title);
        setCategory(targetDoc.category);
        setExpiryDate(targetDoc.expiryDate || "");
      } else {
        setSelectedSlotId("new");
        setDocCode("");
        setTitle("");
        setCategory("LEGAL");
        setExpiryDate("");
      }
      setNotes("");
      setFile(null);
    }
  }, [open, targetDoc]);

  const handleSlotChange = (val: string) => {
    setSelectedSlotId(val);
    const found = documents.find((d) => d.id === val);
    if (found) {
      setDocCode(found.docCode);
      setTitle(found.title);
      setCategory(found.category);
      setExpiryDate(found.expiryDate || "");
    }
  };

  const canSubmit = Boolean(file) && (selectedSlotId !== "new" || (docCode.trim() && title.trim())) && !isUploading;

  return (
    <Dialog open={open} onOpenChange={(o) => !isUploading && onOpenChange(o)}>
      <DialogContent className="sm:max-w-lg border-border bg-card">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-sm font-semibold">
            <Upload className="size-4 text-muted-foreground" />
            {t("workspace.kyc_modal_official_title")}
          </DialogTitle>
          <DialogDescription className="text-xs">
            {t("workspace.kyc_modal_official_desc")}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3 py-1">
          <div className="space-y-1.5 min-w-0">
            <Label className="text-xs">{t("workspace.kyc_field_target_slot")}</Label>
            <Select value={selectedSlotId} onValueChange={handleSlotChange}>
              <SelectTrigger className="h-8 w-full min-w-0 text-xs">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="new" className="text-xs">{t("workspace.kyc_slot_new_custom")}</SelectItem>
                {documents.map((d) => (
                  <SelectItem key={d.id} value={d.id} className="text-xs">
                    {d.docCode} — {d.title}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          {selectedSlotId === "new" && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1.5 min-w-0">
                <Label className="text-xs">{t("workspace.kyc_field_doc_code")}</Label>
                <Input value={docCode} onChange={(e) => setDocCode(e.target.value)} placeholder={t("workspace.kyc_field_doc_code_placeholder")} className="h-8 text-xs font-mono" />
              </div>
              <div className="space-y-1.5 min-w-0">
                <Label className="text-xs">{t("workspace.kyc_field_category")}</Label>
                <Select value={category} onValueChange={(v) => setCategory(v as ComplianceCategory)}>
                  <SelectTrigger className="h-8 w-full min-w-0 text-xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="LEGAL" className="text-xs">LEGAL</SelectItem>
                    <SelectItem value="TECHNICAL" className="text-xs">TECHNICAL</SelectItem>
                    <SelectItem value="COMPLIANCE" className="text-xs">COMPLIANCE</SelectItem>
                    <SelectItem value="BILLING" className="text-xs">BILLING</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5 sm:col-span-2">
                <Label className="text-xs">{t("workspace.kyc_field_title")}</Label>
                <Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder={t("workspace.kyc_field_title_placeholder")} className="h-8 text-xs" />
              </div>
            </div>
          )}

          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            className="w-full rounded-md border border-dashed border-border bg-muted/30 hover:bg-muted/50 px-4 py-4 text-center transition-colors cursor-pointer"
          >
            <input
              ref={fileRef}
              type="file"
              className="hidden"
              accept=".pdf,.png,.jpg,.jpeg,.webp,.kmz,.kml,.doc,.docx,.xls,.xlsx,.zip"
              onChange={(e) => setFile(e.target.files?.[0] ?? null)}
            />
            <Upload className="size-4 mx-auto mb-1 text-muted-foreground" />
            <div className="text-xs font-medium text-foreground">
              {file ? `${file.name} (${formatComplianceSize(file.size)})` : t("workspace.fm_upload_drop_hint")}
            </div>
          </button>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1.5 min-w-0">
              <Label className="text-xs">{t("workspace.kyc_field_expiry_date")}</Label>
              <Input type="date" value={expiryDate} onChange={(e) => setExpiryDate(e.target.value)} className="h-8 text-xs font-mono" />
            </div>
            <div className="space-y-1.5 min-w-0">
              <Label className="text-xs">{t("workspace.kyc_field_notes")}</Label>
              <Input value={notes} onChange={(e) => setNotes(e.target.value)} className="h-8 text-xs" />
            </div>
          </div>
        </div>

        <DialogFooter className="gap-2 pt-2">
          <Button type="button" size="sm" variant="outline" disabled={isUploading} onClick={() => onOpenChange(false)} className="h-7 px-2.5 text-xs font-medium">
            {t("common.cancel")}
          </Button>
          <Button
            type="button"
            size="sm"
            disabled={!canSubmit}
            onClick={() =>
              file &&
              onSubmit({
                documentId: selectedSlotId !== "new" ? selectedSlotId : undefined,
                docCode: selectedSlotId === "new" ? docCode.trim() : undefined,
                title: title.trim() || undefined,
                category,
                expiryDate: expiryDate || undefined,
                notes: notes.trim() || undefined,
                file,
              })
            }
            className="h-7 px-2.5 text-xs font-medium gap-1.5"
          >
            {isUploading && <Loader2 className="size-3.5 animate-spin" />}
            {t("workspace.kyc_btn_upload_official")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function VerifyDocumentModal({
  doc,
  isSubmitting,
  onClose,
  onConfirm,
}: {
  doc: ComplianceDocumentItem | null;
  isSubmitting: boolean;
  onClose: () => void;
  onConfirm: (payload: { documentId: string; expiryDate?: string; notes?: string }) => void;
}) {
  const { t } = useTranslation();
  const [expiryDate, setExpiryDate] = React.useState("");
  const [notes, setNotes] = React.useState("");

  React.useEffect(() => {
    if (doc) {
      setExpiryDate(doc.expiryDate || "");
      setNotes("");
    }
  }, [doc]);

  return (
    <Dialog open={Boolean(doc)} onOpenChange={(o) => !o && !isSubmitting && onClose()}>
      <DialogContent className="sm:max-w-md border-border bg-card">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-sm font-semibold">
            <CheckCircle2 className="size-4 text-primary" />
            {t("workspace.kyc_modal_verify_title")}
          </DialogTitle>
          <DialogDescription className="text-xs">
            {t("workspace.kyc_modal_verify_desc")}
          </DialogDescription>
        </DialogHeader>

        {doc && (
          <div className="space-y-3 py-1">
            <div className="rounded-md border border-border bg-muted/30 p-2.5 text-xs space-y-0.5">
              <div className="font-medium text-foreground">{doc.title}</div>
              <div className="font-mono text-[11px] text-muted-foreground">
                v{doc.currentVersion} · {doc.fileName}
              </div>
              {doc.sha256Checksum && (
                <div className="font-mono text-[10px] text-muted-foreground truncate">
                  SHA-256: {doc.sha256Checksum}
                </div>
              )}
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs">{t("workspace.kyc_field_expiry_date")}</Label>
              <Input type="date" value={expiryDate} onChange={(e) => setExpiryDate(e.target.value)} className="h-8 text-xs font-mono" />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs">{t("workspace.kyc_field_notes")}</Label>
              <Textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={2} className="text-xs resize-none" />
            </div>
          </div>
        )}

        <DialogFooter className="gap-2 pt-2">
          <Button type="button" size="sm" variant="outline" disabled={isSubmitting} onClick={onClose} className="h-7 px-2.5 text-xs font-medium">
            {t("common.cancel")}
          </Button>
          <Button
            type="button"
            size="sm"
            disabled={!doc || isSubmitting}
            onClick={() =>
              doc &&
              onConfirm({
                documentId: doc.id,
                expiryDate: expiryDate || undefined,
                notes: notes.trim() || undefined,
              })
            }
            className="h-7 px-2.5 text-xs font-medium gap-1.5"
          >
            {isSubmitting && <Loader2 className="size-3.5 animate-spin" />}
            {t("workspace.kyc_btn_verify")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function RequestRevisionModal({
  doc,
  isSubmitting,
  onClose,
  onConfirm,
}: {
  doc: ComplianceDocumentItem | null;
  isSubmitting: boolean;
  onClose: () => void;
  onConfirm: (payload: { documentId: string; reason: string; dueDate?: string }) => void;
}) {
  const { t } = useTranslation();
  const [reason, setReason] = React.useState("");
  const [dueDate, setDueDate] = React.useState("");

  React.useEffect(() => {
    if (doc) {
      setReason("");
      setDueDate(doc.dueDate || "");
    }
  }, [doc]);

  return (
    <Dialog open={Boolean(doc)} onOpenChange={(o) => !o && !isSubmitting && onClose()}>
      <DialogContent className="sm:max-w-md border-border bg-card">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-sm font-semibold">
            <AlertTriangle className="size-4 text-destructive" />
            {t("workspace.kyc_modal_revision_title")}
          </DialogTitle>
          <DialogDescription className="text-xs">
            {t("workspace.kyc_modal_revision_desc")}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3 py-1">
          <div className="space-y-1.5">
            <Label className="text-xs">{t("workspace.kyc_field_revision_reason")}</Label>
            <Textarea
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder={t("workspace.kyc_field_revision_placeholder")}
              rows={3}
              className="text-xs resize-none"
            />
          </div>
          <div className="space-y-1.5">
            <Label className="text-xs">{t("workspace.kyc_field_due_date")}</Label>
            <Input type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} className="h-8 text-xs font-mono" />
          </div>
        </div>

        <DialogFooter className="gap-2 pt-2">
          <Button type="button" size="sm" variant="outline" disabled={isSubmitting} onClick={onClose} className="h-7 px-2.5 text-xs font-medium">
            {t("common.cancel")}
          </Button>
          <Button
            type="button"
            size="sm"
            variant="destructive"
            disabled={!doc || !reason.trim() || isSubmitting}
            onClick={() =>
              doc &&
              onConfirm({
                documentId: doc.id,
                reason: reason.trim(),
                dueDate: dueDate || undefined,
              })
            }
            className="h-7 px-2.5 text-xs font-medium gap-1.5"
          >
            {isSubmitting && <Loader2 className="size-3.5 animate-spin" />}
            {t("workspace.kyc_btn_request_revision")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
