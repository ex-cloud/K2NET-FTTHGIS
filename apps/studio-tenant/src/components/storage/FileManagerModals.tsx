import * as React from "react";
import {
  AlertTriangle,
  Download,
  FileText,
  Loader2,
  Upload,
} from "lucide-react";
import {
  Badge,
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
  CANONICAL_UPLOAD_FOLDERS,
  formatBytes,
  type ProjectOption,
  type UpdateFileMetadataRequest,
  type VaultFileItemResponse,
} from "./file-manager-types";
import { fetchAuthenticatedFileBlob } from "./useTenantFileManager";

export function FileUploadModal({
  open,
  onOpenChange,
  projects,
  availableFolders = [],
  defaultFolder,
  initialFile = null,
  isUploading,
  onSubmit,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  projects: ProjectOption[];
  availableFolders?: string[];
  defaultFolder?: string;
  initialFile?: File | null;
  isUploading: boolean;
  onSubmit: (payload: {
    file: File;
    folder: string;
    projectId: string;
    displayName: string;
    description: string;
    tags: string;
  }) => void;
}) {
  const { t } = useTranslation();
  const fileInputRef = React.useRef<HTMLInputElement | null>(null);
  const [selectedFile, setSelectedFile] = React.useState<File | null>(null);
  const [folder, setFolder] = React.useState(defaultFolder || "documents/technical");
  const [projectId, setProjectId] = React.useState("none");
  const [displayName, setDisplayName] = React.useState("");
  const [description, setDescription] = React.useState("");
  const [tags, setTags] = React.useState("");

  const folderOptions = React.useMemo(() => {
    const canonicalMap = new Map(CANONICAL_UPLOAD_FOLDERS.map((c) => [c.value, t(c.labelKey)]));
    const list: Array<{ value: string; label: string }> = CANONICAL_UPLOAD_FOLDERS.map((c) => ({
      value: c.value,
      label: t(c.labelKey),
    }));
    for (const extra of availableFolders) {
      if (extra && !canonicalMap.has(extra)) {
        canonicalMap.set(extra, extra);
        list.push({ value: extra, label: extra });
      }
    }
    if (defaultFolder && defaultFolder !== "all" && !canonicalMap.has(defaultFolder)) {
      list.push({ value: defaultFolder, label: defaultFolder });
    }
    return list;
  }, [availableFolders, defaultFolder, t]);

  React.useEffect(() => {
    if (open) {
      setFolder(defaultFolder && defaultFolder !== "all" ? defaultFolder : "documents/technical");
      if (initialFile) {
        setSelectedFile(initialFile);
        setDisplayName(initialFile.name);
      }
    } else {
      setSelectedFile(null);
      setFolder("documents/technical");
      setProjectId("none");
      setDisplayName("");
      setDescription("");
      setTags("");
    }
  }, [defaultFolder, initialFile, open]);

  const handleChooseFile = (file: File | null) => {
    setSelectedFile(file);
    if (file && !displayName.trim()) {
      setDisplayName(file.name);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !isUploading && onOpenChange(o)}>
      <DialogContent className="sm:max-w-lg border-border bg-card">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-sm font-semibold">
            <Upload className="size-4 text-muted-foreground" />
            {t("workspace.fm_upload_title")}
          </DialogTitle>
          <DialogDescription className="text-xs">
            {t("workspace.fm_upload_desc")}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3 py-1">
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault();
              const dropped = e.dataTransfer.files?.[0] ?? null;
              handleChooseFile(dropped);
            }}
            className="w-full rounded-md border border-dashed border-border bg-muted/30 hover:bg-muted/50 px-4 py-5 text-center transition-colors"
          >
            <input
              ref={fileInputRef}
              type="file"
              className="hidden"
              accept=".pdf,.doc,.docx,.xls,.xlsx,.csv,.txt,.md,.png,.jpg,.jpeg,.webp,.gif,.kml,.kmz,.geojson,.json,.gpkg,.zip"
              onChange={(e) => handleChooseFile(e.target.files?.[0] ?? null)}
            />
            <Upload className="size-5 mx-auto mb-1.5 text-muted-foreground" />
            <div className="text-xs font-medium text-foreground">
              {selectedFile
                ? `${selectedFile.name} (${formatBytes(selectedFile.size)})`
                : t("workspace.fm_upload_drop_hint")}
            </div>
            <div className="text-[11px] text-muted-foreground mt-1">
              {t("workspace.fm_upload_limits_hint")}
            </div>
          </button>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1.5 min-w-0">
              <Label className="text-xs">{t("workspace.fm_upload_field_folder")}</Label>
              <Select value={folder} onValueChange={setFolder}>
                <SelectTrigger className="h-8 w-full min-w-0 text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {folderOptions.map((opt) => (
                    <SelectItem key={opt.value} value={opt.value} className="text-xs">
                      {opt.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1.5 min-w-0">
              <Label className="text-xs">{t("workspace.fm_upload_field_project")}</Label>
              <Select value={projectId} onValueChange={setProjectId}>
                <SelectTrigger className="h-8 w-full min-w-0 text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="none" className="text-xs">
                    {t("workspace.fm_upload_no_project")}
                  </SelectItem>
                  {projects.map((p) => (
                    <SelectItem key={p.id} value={p.id} className="text-xs">
                      {p.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          <div className="space-y-1.5">
            <Label className="text-xs">{t("workspace.fm_upload_field_name")}</Label>
            <Input
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              className="h-8 text-xs"
            />
          </div>

          <div className="space-y-1.5">
            <Label className="text-xs">{t("workspace.fm_upload_field_tags")}</Label>
            <Input
              value={tags}
              onChange={(e) => setTags(e.target.value)}
              placeholder={t("workspace.fm_upload_tags_placeholder")}
              className="h-8 text-xs"
            />
          </div>

          <div className="space-y-1.5">
            <Label className="text-xs">{t("workspace.fm_upload_field_desc")}</Label>
            <Textarea
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              rows={2}
              className="text-xs resize-none"
            />
          </div>
        </div>

        <DialogFooter className="gap-2 pt-2">
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={isUploading}
            onClick={() => onOpenChange(false)}
            className="h-7 px-2.5 text-xs font-medium"
          >
            {t("common.cancel")}
          </Button>
          <Button
            type="button"
            size="sm"
            disabled={!selectedFile || isUploading}
            onClick={() =>
              selectedFile &&
              onSubmit({
                file: selectedFile,
                folder,
                projectId,
                displayName,
                description,
                tags,
              })
            }
            className="h-7 px-2.5 text-xs font-medium gap-1.5"
          >
            {isUploading ? <Loader2 className="size-3.5 animate-spin" /> : <Upload className="size-3.5" />}
            {isUploading ? t("workspace.fm_upload_btn_uploading") : t("workspace.fm_upload_btn_submit")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function FileEditMetadataModal({
  file,
  projects,
  isSaving,
  onClose,
  onSave,
}: {
  file: VaultFileItemResponse | null;
  projects: ProjectOption[];
  isSaving: boolean;
  onClose: () => void;
  onSave: (payload: UpdateFileMetadataRequest) => void;
}) {
  const { t } = useTranslation();
  const [displayName, setDisplayName] = React.useState("");
  const [description, setDescription] = React.useState("");
  const [tags, setTags] = React.useState("");
  const [projectId, setProjectId] = React.useState("none");

  React.useEffect(() => {
    if (file) {
      setDisplayName(file.displayName || file.fileName);
      setDescription(file.description || "");
      setTags((file.tags || []).join(", "));
      setProjectId(file.projectId || "none");
    }
  }, [file]);

  return (
    <Dialog open={Boolean(file)} onOpenChange={(o) => !o && !isSaving && onClose()}>
      <DialogContent className="sm:max-w-md border-border bg-card">
        <DialogHeader>
          <DialogTitle className="text-sm font-semibold">{t("workspace.fm_edit_title")}</DialogTitle>
          <DialogDescription className="text-xs">{t("workspace.fm_edit_desc")}</DialogDescription>
        </DialogHeader>

        <div className="space-y-3 py-1">
          <div className="space-y-1.5">
            <Label className="text-xs">{t("workspace.fm_upload_field_name")}</Label>
            <Input value={displayName} onChange={(e) => setDisplayName(e.target.value)} className="h-8 text-xs" />
          </div>
          <div className="space-y-1.5 min-w-0">
            <Label className="text-xs">{t("workspace.fm_upload_field_project")}</Label>
            <Select value={projectId} onValueChange={setProjectId}>
              <SelectTrigger className="h-8 w-full min-w-0 text-xs">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="none" className="text-xs">
                  {t("workspace.fm_upload_no_project")}
                </SelectItem>
                {projects.map((p) => (
                  <SelectItem key={p.id} value={p.id} className="text-xs">
                    {p.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label className="text-xs">{t("workspace.fm_upload_field_tags")}</Label>
            <Input
              value={tags}
              onChange={(e) => setTags(e.target.value)}
              placeholder={t("workspace.fm_upload_tags_placeholder")}
              className="h-8 text-xs"
            />
          </div>
          <div className="space-y-1.5">
            <Label className="text-xs">{t("workspace.fm_upload_field_desc")}</Label>
            <Textarea
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              rows={3}
              className="text-xs resize-none"
            />
          </div>
        </div>

        <DialogFooter className="gap-2 pt-2">
          <Button type="button" size="sm" variant="outline" disabled={isSaving} onClick={onClose} className="h-7 px-2.5 text-xs font-medium">
            {t("common.cancel")}
          </Button>
          <Button
            type="button"
            size="sm"
            disabled={!file || !displayName.trim() || isSaving}
            onClick={() =>
              file &&
              onSave({
                key: file.key,
                displayName: displayName.trim(),
                description: description.trim() || null,
                tags: tags
                  .split(",")
                  .map((s) => s.trim())
                  .filter(Boolean),
                projectId: projectId === "none" ? null : projectId,
              })
            }
            className="h-7 px-2.5 text-xs font-medium gap-1.5"
          >
            {isSaving && <Loader2 className="size-3.5 animate-spin" />}
            {t("workspace.fm_edit_btn_save")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function FilePreviewModal({
  file,
  onClose,
  onDownload,
}: {
  file: VaultFileItemResponse | null;
  onClose: () => void;
  onDownload: (item: VaultFileItemResponse) => void;
}) {
  const { t } = useTranslation();
  const [blobUrl, setBlobUrl] = React.useState<string | null>(null);
  const [textContent, setTextContent] = React.useState<string | null>(null);
  const [mimeType, setMimeType] = React.useState("");
  const [loading, setLoading] = React.useState(false);

  React.useEffect(() => {
    let active = true;
    let createdUrl: string | null = null;
    setBlobUrl(null);
    setTextContent(null);
    setMimeType("");

    if (!file || !file.previewable) {
      return undefined;
    }

    setLoading(true);
    fetchAuthenticatedFileBlob("/api/v1/files/preview", file.key)
      .then(async ({ blob, contentType }) => {
        if (!active) return;
        setMimeType(contentType);
        if (contentType.startsWith("text/") || contentType.includes("json")) {
          const text = await blob.text();
          if (active) setTextContent(text.slice(0, 60_000));
        } else {
          createdUrl = URL.createObjectURL(blob);
          setBlobUrl(createdUrl);
        }
      })
      .catch(() => {
        if (active) setBlobUrl(null);
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
      if (createdUrl) URL.revokeObjectURL(createdUrl);
    };
  }, [file]);

  const isImage = mimeType.startsWith("image/") || (file?.contentType || "").startsWith("image/");
  const isPdf = mimeType.includes("pdf") || (file?.contentType || "").includes("pdf");

  return (
    <Dialog open={Boolean(file)} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-3xl border-border bg-card">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-sm font-semibold truncate">
            <FileText className="size-4 text-muted-foreground shrink-0" />
            <span className="truncate">{file?.displayName || t("workspace.fm_preview_title")}</span>
          </DialogTitle>
          <DialogDescription className="text-xs font-mono truncate">
            {file?.key}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3">
          <div className="rounded-md border border-border bg-muted/30 min-h-[280px] max-h-[460px] flex items-center justify-center overflow-auto p-3">
            {loading ? (
              <Loader2 className="size-5 animate-spin text-muted-foreground" />
            ) : textContent !== null ? (
              <pre className="w-full text-[11px] font-mono text-foreground whitespace-pre-wrap break-all">
                {textContent}
              </pre>
            ) : blobUrl && isImage ? (
              <img
                src={blobUrl}
                alt={file?.displayName || "Preview"}
                className="max-h-[430px] max-w-full object-contain rounded"
              />
            ) : blobUrl && isPdf ? (
              <iframe
                src={blobUrl}
                title={file?.displayName || "PDF Preview"}
                className="w-full h-[430px] rounded border-0 bg-background"
              />
            ) : (
              <div className="text-center max-w-sm space-y-2 py-8">
                <FileText className="size-8 mx-auto text-muted-foreground/60" />
                <p className="text-xs text-muted-foreground">{t("workspace.fm_preview_unavailable")}</p>
              </div>
            )}
          </div>

          {file && (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs rounded-md border border-border/60 bg-muted/20 p-3">
              <div>
                <div className="text-[10px] text-muted-foreground">{t("workspace.fm_preview_meta_size")}</div>
                <div className="font-mono font-medium">{formatBytes(file.sizeBytes)}</div>
              </div>
              <div>
                <div className="text-[10px] text-muted-foreground">{t("workspace.fm_preview_meta_type")}</div>
                <div className="font-mono truncate">{file.contentType}</div>
              </div>
              <div>
                <div className="text-[10px] text-muted-foreground">{t("workspace.fm_preview_meta_sha256")}</div>
                <div className="font-mono truncate">{file.sha256Checksum ? `${file.sha256Checksum.slice(0, 14)}…` : "—"}</div>
              </div>
              <div>
                <div className="text-[10px] text-muted-foreground">{t("workspace.fm_preview_meta_ref")}</div>
                <div className="truncate">
                  {file.inUse ? (
                    <Badge variant="outline" className="text-[10px] font-mono">{file.referencedBy}</Badge>
                  ) : (
                    "—"
                  )}
                </div>
              </div>
            </div>
          )}
        </div>

        <DialogFooter className="gap-2 pt-2">
          <Button type="button" size="sm" variant="outline" onClick={onClose} className="h-7 px-2.5 text-xs font-medium">
            {t("common.close")}
          </Button>
          {file && (
            <Button type="button" size="sm" onClick={() => onDownload(file)} className="h-7 px-2.5 text-xs font-medium gap-1.5">
              <Download className="size-3.5" />
              {t("workspace.fm_btn_download")}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function FileDeleteConfirmDialog({
  singleTarget,
  bulkTargets,
  isDeleting,
  onClose,
  onConfirmSingle,
  onConfirmBulk,
}: {
  singleTarget: VaultFileItemResponse | null;
  bulkTargets: VaultFileItemResponse[];
  isDeleting: boolean;
  onClose: () => void;
  onConfirmSingle: (key: string, force: boolean) => void;
  onConfirmBulk: (keys: string[], force: boolean) => void;
}) {
  const { t } = useTranslation();
  const [forceChecked, setForceChecked] = React.useState(false);

  const isBulk = !singleTarget && bulkTargets.length > 0;
  const open = Boolean(singleTarget) || bulkTargets.length > 0;

  React.useEffect(() => {
    if (!open) setForceChecked(false);
  }, [open]);

  const inUseCount = isBulk ? bulkTargets.filter((f) => f.inUse).length : singleTarget?.inUse ? 1 : 0;
  const totalBytes = isBulk
    ? bulkTargets.reduce((sum, f) => sum + f.sizeBytes, 0)
    : singleTarget?.sizeBytes ?? 0;

  const canConfirm = !isDeleting && (isBulk || !singleTarget?.inUse || forceChecked);

  return (
    <Dialog open={open} onOpenChange={(o) => !o && !isDeleting && onClose()}>
      <DialogContent className="sm:max-w-md border-border bg-card">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-sm font-semibold">
            <AlertTriangle className="size-4 text-destructive" />
            {isBulk ? t("workspace.fm_bulk_delete_title") : t("workspace.fm_delete_title")}
          </DialogTitle>
          <DialogDescription className="text-xs">
            {isBulk
              ? t("workspace.fm_bulk_delete_desc", { count: bulkTargets.length, size: formatBytes(totalBytes) })
              : t("workspace.fm_delete_desc", {
                  name: singleTarget?.displayName || singleTarget?.fileName || "",
                  size: formatBytes(totalBytes),
                })}
          </DialogDescription>
        </DialogHeader>

        {inUseCount > 0 && (
          <div className="rounded-md border border-destructive/40 bg-destructive/10 p-3 space-y-2.5">
            <p className="text-xs text-destructive leading-relaxed">
              {isBulk
                ? t("workspace.fm_bulk_delete_in_use_note", { count: inUseCount })
                : t("workspace.fm_delete_in_use_warn", { ref: singleTarget?.referencedBy || "" })}
            </p>
            <label className="flex items-start gap-2 cursor-pointer text-xs text-foreground">
              <Checkbox
                checked={forceChecked}
                onCheckedChange={(checked) => setForceChecked(Boolean(checked))}
                className="mt-0.5"
              />
              <span>{t("workspace.fm_delete_force_label")}</span>
            </label>
          </div>
        )}

        <DialogFooter className="gap-2 pt-2">
          <Button type="button" size="sm" variant="outline" disabled={isDeleting} onClick={onClose} className="h-7 px-2.5 text-xs font-medium">
            {t("common.cancel")}
          </Button>
          <Button
            type="button"
            size="sm"
            variant="destructive"
            disabled={!canConfirm}
            onClick={() => {
              if (singleTarget) {
                onConfirmSingle(singleTarget.key, forceChecked);
              } else if (isBulk) {
                onConfirmBulk(
                  bulkTargets.map((f) => f.key),
                  forceChecked
                );
              }
            }}
            className="h-7 px-2.5 text-xs font-medium gap-1.5"
          >
            {isDeleting && <Loader2 className="size-3.5 animate-spin" />}
            {t("common.delete")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
