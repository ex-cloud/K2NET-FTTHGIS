import * as React from "react";
import { AlertTriangle, Download, FileText, History, Loader2, Upload } from "lucide-react";
import {
  Badge,
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Label,
  Textarea,
} from "@k2net/ui";
import { useTranslation } from "@k2net/i18n";
import {
  formatComplianceSize,
  type ComplianceDocumentItem,
} from "./compliance-types";
import { fetchTenantComplianceBlob } from "./useTenantCompliance";

export function TenantComplianceUploadModal({
  doc,
  isUploading,
  onClose,
  onSubmit,
}: {
  doc: ComplianceDocumentItem | null;
  isUploading: boolean;
  onClose: () => void;
  onSubmit: (payload: { documentId: string; file: File; notes?: string }) => void;
}) {
  const { t } = useTranslation();
  const fileRef = React.useRef<HTMLInputElement | null>(null);
  const [file, setFile] = React.useState<File | null>(null);
  const [notes, setNotes] = React.useState("");

  React.useEffect(() => {
    if (!doc) {
      setFile(null);
      setNotes("");
    }
  }, [doc]);

  return (
    <Dialog open={Boolean(doc)} onOpenChange={(o) => !o && !isUploading && onClose()}>
      <DialogContent className="sm:max-w-lg border-border bg-card">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-sm font-semibold">
            <Upload className="size-4 text-muted-foreground" />
            {doc?.title || t("workspace.kyc_modal_tenant_upload_title")}
          </DialogTitle>
          <DialogDescription className="text-xs">
            {t("workspace.kyc_modal_tenant_upload_desc")}
          </DialogDescription>
        </DialogHeader>

        {doc && (
          <div className="space-y-3 py-1">
            {doc.reviewerNotes && (
              <div className="rounded-md border border-destructive/40 bg-destructive/10 p-3 flex items-start gap-2 text-xs text-destructive">
                <AlertTriangle className="size-4 shrink-0 mt-0.5" />
                <div>
                  <div className="font-semibold">{t("workspace.kyc_reviewer_note_label")}</div>
                  <div>{doc.reviewerNotes}</div>
                </div>
              </div>
            )}

            {doc.requestInstructions && !doc.reviewerNotes && (
              <div className="rounded-md border border-border bg-muted/30 p-2.5 text-xs text-muted-foreground">
                {doc.requestInstructions}
              </div>
            )}

            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                setFile(e.dataTransfer.files?.[0] ?? null);
              }}
              className="w-full rounded-md border border-dashed border-border bg-muted/30 hover:bg-muted/50 px-4 py-5 text-center transition-colors cursor-pointer"
            >
              <input
                ref={fileRef}
                type="file"
                className="hidden"
                accept=".pdf,.png,.jpg,.jpeg,.webp,.kmz,.kml,.doc,.docx,.xls,.xlsx,.zip"
                onChange={(e) => setFile(e.target.files?.[0] ?? null)}
              />
              <Upload className="size-5 mx-auto mb-1.5 text-muted-foreground" />
              <div className="text-xs font-medium text-foreground">
                {file ? `${file.name} (${formatComplianceSize(file.size)})` : t("workspace.fm_upload_drop_hint")}
              </div>
              <div className="text-[11px] text-muted-foreground mt-1">
                {t("workspace.fm_upload_limits_hint")}
              </div>
            </button>

            <div className="space-y-1.5">
              <Label className="text-xs">{t("workspace.kyc_field_notes")}</Label>
              <Textarea
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                rows={2}
                className="text-xs resize-none"
              />
            </div>
          </div>
        )}

        <DialogFooter className="gap-2 pt-2">
          <Button type="button" size="sm" variant="outline" disabled={isUploading} onClick={onClose} className="h-7 px-2.5 text-xs font-medium">
            {t("common.cancel")}
          </Button>
          <Button
            type="button"
            size="sm"
            disabled={!doc || !file || isUploading}
            onClick={() =>
              doc &&
              file &&
              onSubmit({
                documentId: doc.id,
                file,
                notes: notes.trim() || undefined,
              })
            }
            className="h-7 px-2.5 text-xs font-medium gap-1.5"
          >
            {isUploading ? <Loader2 className="size-3.5 animate-spin" /> : <Upload className="size-3.5" />}
            {isUploading ? t("workspace.fm_upload_btn_uploading") : t("workspace.kyc_btn_upload")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function TenantPreviewCanvas({
  loading,
  blobUrl,
  isImage,
  isPdf,
  title,
  unavailableLabel,
}: {
  loading: boolean;
  blobUrl: string | null;
  isImage: boolean;
  isPdf: boolean;
  title: string;
  unavailableLabel: string;
}) {
  if (loading) return <Loader2 className="size-5 animate-spin text-muted-foreground" />;
  if (blobUrl && isImage) {
    return <img src={blobUrl} alt={title} className="max-h-[450px] max-w-full object-contain rounded" />;
  }
  if (blobUrl && isPdf) {
    return <iframe src={blobUrl} title={title} className="w-full h-[450px] rounded border-0 bg-background" />;
  }
  return (
    <div className="text-center max-w-xs space-y-2 py-8">
      <FileText className="size-8 mx-auto text-muted-foreground/50" />
      <p className="text-xs text-muted-foreground">{unavailableLabel}</p>
    </div>
  );
}

export function TenantCompliancePreviewModal({
  doc,
  onClose,
  onDownload,
}: {
  doc: ComplianceDocumentItem | null;
  onClose: () => void;
  onDownload: (doc: ComplianceDocumentItem, version?: number) => void;
}) {
  const { t } = useTranslation();
  const [selectedVersion, setSelectedVersion] = React.useState<number | undefined>(undefined);
  const [blobUrl, setBlobUrl] = React.useState<string | null>(null);
  const [mimeType, setMimeType] = React.useState("");
  const [loading, setLoading] = React.useState(false);

  React.useEffect(() => {
    setSelectedVersion(doc?.currentVersion && doc.currentVersion > 0 ? doc.currentVersion : undefined);
  }, [doc]);

  React.useEffect(() => {
    let active = true;
    let objUrl: string | null = null;
    setBlobUrl(null);
    setMimeType("");

    if (!doc || !doc.objectKey) return undefined;

    setLoading(true);
    fetchTenantComplianceBlob(doc.id, "preview", selectedVersion)
      .then(({ blob, contentType }) => {
        if (!active) return;
        setMimeType(contentType);
        objUrl = URL.createObjectURL(blob);
        setBlobUrl(objUrl);
      })
      .catch(() => {
        if (active) setBlobUrl(null);
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
      if (objUrl) URL.revokeObjectURL(objUrl);
    };
  }, [doc, selectedVersion]);

  const ct = mimeType || doc?.contentType || "";
  const isImage = ct.startsWith("image/");
  const isPdf = ct.includes("pdf");

  return (
    <Dialog open={Boolean(doc)} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-4xl border-border bg-card">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-sm font-semibold">
            <FileText className="size-4 text-muted-foreground shrink-0" />
            <span className="truncate">{doc?.title || t("workspace.kyc_modal_history_title")}</span>
          </DialogTitle>
          <DialogDescription className="text-xs font-mono truncate">
            {doc?.docCode} · {doc?.objectKey || t("workspace.kyc_no_file_yet")}
          </DialogDescription>
        </DialogHeader>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          <div className="lg:col-span-2 rounded-md border border-border bg-muted/30 min-h-[340px] max-h-[480px] flex items-center justify-center overflow-auto p-2">
            <TenantPreviewCanvas
              loading={loading}
              blobUrl={blobUrl}
              isImage={isImage}
              isPdf={isPdf}
              title={doc?.title || "Preview"}
              unavailableLabel={t("workspace.fm_preview_unavailable")}
            />
          </div>

          <div className="space-y-2.5 max-h-[480px] overflow-y-auto pr-1">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
              <History className="size-3.5 text-muted-foreground" />
              <span>{t("workspace.kyc_version_history_heading")}</span>
            </div>

            {doc?.versions && doc.versions.length > 0 ? (
              <div className="space-y-2">
                {doc.versions.map((ver) => {
                  const isActive = selectedVersion === ver.versionNumber;
                  return (
                    <div
                      key={ver.id}
                      onClick={() => setSelectedVersion(ver.versionNumber)}
                      className={`rounded-md border p-2.5 space-y-1.5 cursor-pointer transition-colors ${
                        isActive ? "border-primary bg-accent/50" : "border-border bg-background hover:bg-muted/30"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono text-xs font-semibold">v{ver.versionNumber}</span>
                        <Badge variant="outline" className="text-[10px] font-mono">
                          {ver.decision}
                        </Badge>
                      </div>
                      <div className="text-[11px] text-foreground truncate">{ver.fileName}</div>
                      <div className="text-[10px] font-mono text-muted-foreground">
                        {formatComplianceSize(ver.sizeBytes)} · {ver.sha256Checksum.slice(0, 12)}…
                      </div>
                      <div className="text-[10px] text-muted-foreground">
                        {ver.uploadedBy || ver.uploadedByParty} · {new Date(ver.uploadedAt).toLocaleDateString()}
                      </div>
                      {ver.decisionNotes && (
                        <div className="text-[11px] text-muted-foreground border-t border-border/60 pt-1">
                          {ver.decisionNotes}
                        </div>
                      )}
                      <Button
                        type="button"
                        size="xs"
                        variant="outline"
                        onClick={(e) => {
                          e.stopPropagation();
                          if (doc) onDownload(doc, ver.versionNumber);
                        }}
                        className="w-full gap-1 mt-1"
                      >
                        <Download className="size-3" />
                        v{ver.versionNumber}
                      </Button>
                    </div>
                  );
                })}
              </div>
            ) : (
              <p className="text-xs text-muted-foreground">{t("workspace.kyc_no_file_yet")}</p>
            )}
          </div>
        </div>

        <DialogFooter className="gap-2 pt-2">
          <Button type="button" size="sm" variant="outline" onClick={onClose} className="h-7 px-2.5 text-xs font-medium">
            {t("common.close")}
          </Button>
          {doc && doc.objectKey && (
            <Button
              type="button"
              size="sm"
              onClick={() => onDownload(doc, selectedVersion)}
              className="h-7 px-2.5 text-xs font-medium gap-1.5"
            >
              <Download className="size-3.5" />
              {t("workspace.fm_btn_download")}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
