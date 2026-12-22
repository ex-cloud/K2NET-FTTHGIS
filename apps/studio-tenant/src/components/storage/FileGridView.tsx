import * as React from "react";
import {
  FileArchive,
  FileCode2,
  FileImage,
  FileSpreadsheet,
  FileText,
} from "lucide-react";
import { Badge, Checkbox } from "@k2net/ui";
import { useTranslation } from "@k2net/i18n";
import { formatBytes, type VaultFileItemResponse } from "./file-manager-types";
import { fetchAuthenticatedFileBlob } from "./useTenantFileManager";
import { FileContextMenu } from "./FileManagerContextMenus";

function GridFileThumb({ item }: { item: VaultFileItemResponse }) {
  const [url, setUrl] = React.useState<string | null>(null);
  const isImage = (item.contentType || "").toLowerCase().startsWith("image/");

  React.useEffect(() => {
    let active = true;
    let objUrl: string | null = null;
    if (!isImage) return undefined;

    fetchAuthenticatedFileBlob("/api/v1/files/preview", item.key)
      .then(({ blob }) => {
        if (!active) return;
        objUrl = URL.createObjectURL(blob);
        setUrl(objUrl);
      })
      .catch(() => {
        if (active) setUrl(null);
      });

    return () => {
      active = false;
      if (objUrl) URL.revokeObjectURL(objUrl);
    };
  }, [isImage, item.key]);

  if (url) {
    return <img src={url} alt={item.displayName} className="w-full h-full object-contain p-1" />;
  }

  const lower = (item.fileName || "").toLowerCase();
  let Icon = FileText;
  if (isImage) Icon = FileImage;
  else if (lower.endsWith(".csv") || lower.endsWith(".xls") || lower.endsWith(".xlsx")) Icon = FileSpreadsheet;
  else if (lower.endsWith(".zip") || lower.endsWith(".kmz")) Icon = FileArchive;
  else if (lower.endsWith(".geojson") || lower.endsWith(".json") || lower.endsWith(".kml") || lower.endsWith(".gpkg")) Icon = FileCode2;

  return (
    <div className="flex flex-col items-center justify-center gap-1 text-muted-foreground">
      <Icon className="size-6 opacity-70" />
      <span className="text-[10px] font-mono uppercase">{item.contentType.split("/")[1] || "file"}</span>
    </div>
  );
}

export function FileGridView({
  items,
  selectedKeys,
  inspectedKey,
  canUpload,
  canDelete,
  onToggleSelect,
  onInspect,
  onPreview,
  onDownload,
  onEdit,
  onMove,
  onDelete,
}: {
  items: VaultFileItemResponse[];
  selectedKeys: Set<string>;
  inspectedKey: string | null;
  canUpload: boolean;
  canDelete: boolean;
  onToggleSelect: (key: string, checked: boolean) => void;
  onInspect: (item: VaultFileItemResponse) => void;
  onPreview: (item: VaultFileItemResponse) => void;
  onDownload: (item: VaultFileItemResponse) => void;
  onEdit: (item: VaultFileItemResponse) => void;
  onMove: (item: VaultFileItemResponse) => void;
  onDelete: (item: VaultFileItemResponse) => void;
}) {
  const { t } = useTranslation();
  const canSelect = canUpload || canDelete;

  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3 p-4">
      {items.map((item) => {
        const isInspected = inspectedKey === item.key;
        const isChecked = selectedKeys.has(item.key);
        return (
          <FileContextMenu
            key={item.key}
            item={item}
            canUpload={canUpload}
            canDelete={canDelete}
            onInspect={onInspect}
            onPreview={onPreview}
            onDownload={onDownload}
            onEdit={onEdit}
            onMove={onMove}
            onDelete={onDelete}
          >
            <div
              onClick={() => onInspect(item)}
              className={`group rounded-lg border p-2.5 space-y-2.5 transition-colors cursor-pointer ${
                isInspected
                  ? "border-primary bg-accent/50"
                  : "border-border bg-card hover:border-foreground/30"
              }`}
            >
            <div className="relative h-28 rounded-md border border-border/60 bg-background flex items-center justify-center overflow-hidden">
              <GridFileThumb item={item} />
              {canSelect && (
                <div
                  className="absolute top-2 left-2 rounded bg-background/85 p-0.5"
                  onClick={(e) => e.stopPropagation()}
                >
                  <Checkbox
                    checked={isChecked}
                    onCheckedChange={(v) => onToggleSelect(item.key, Boolean(v))}
                    aria-label={item.displayName}
                  />
                </div>
              )}
              <div className="absolute bottom-1.5 right-1.5">
                {item.inUse ? (
                  <Badge variant="outline" className="text-[9px] font-mono bg-background/90 border-primary/50 text-primary">
                    {t("workspace.fm_badge_in_use")}
                  </Badge>
                ) : item.orphan ? (
                  <Badge variant="outline" className="text-[9px] font-mono bg-background/90 border-destructive/50 text-destructive">
                    {t("workspace.fm_badge_orphan")}
                  </Badge>
                ) : null}
              </div>
            </div>

            <div className="space-y-0.5 min-w-0">
              <div className="text-xs font-medium text-foreground truncate">{item.displayName}</div>
              <div className="flex items-center justify-between text-[10px] font-mono text-muted-foreground">
                <span className="truncate">{item.projectName || item.folder}</span>
                <span className="shrink-0">{formatBytes(item.sizeBytes)}</span>
              </div>
            </div>
            </div>
          </FileContextMenu>
        );
      })}
    </div>
  );
}
