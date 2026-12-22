import * as React from "react";
import { Download, FileText, History, Loader2 } from "lucide-react";
import {
  Badge,
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@k2net/ui";
import { useTranslation } from "@k2net/i18n";
import {
  formatComplianceSize,
  type ComplianceDocumentItem,
} from "./compliance-types";
import { fetchAdminComplianceBlob } from "./useAdminComplianceDocuments";

function PreviewCanvas({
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

export function AdminCompliancePreviewModal({
  slug,
  token,
  doc,
  onClose,
  onDownload,
}: {
  slug: string;
  token?: string;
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
    let objectUrl: string | null = null;
    setBlobUrl(null);
    setMimeType("");

    if (!doc || !doc.objectKey) return undefined;

    setLoading(true);
    fetchAdminComplianceBlob(slug, doc.id, "preview", token, selectedVersion)
      .then(({ blob, contentType }) => {
        if (!active) return;
        setMimeType(contentType);
        objectUrl = URL.createObjectURL(blob);
        setBlobUrl(objectUrl);
      })
      .catch(() => {
        if (active) setBlobUrl(null);
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [doc, selectedVersion, slug, token]);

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
            <PreviewCanvas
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
