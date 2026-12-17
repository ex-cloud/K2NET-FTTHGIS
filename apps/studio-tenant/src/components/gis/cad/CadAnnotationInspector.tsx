import * as React from "react";
import {
  Button,
  Input,
  Label,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Textarea,
} from "@k2net/ui";
import { Camera, Loader2, Trash2 } from "lucide-react";
import { useTranslation } from "@k2net/i18n";
import { toast } from "sonner";
import { getApiAuthToken } from "../../../lib/api-client";
import type { CadAnnotationCategory, CadDraftAnnotation } from "./cad-types";

const CATEGORIES: CadAnnotationCategory[] = ["SURVEY_NOTE", "OBSTACLE", "PERMIT", "PHOTO_PIN"];

export function CadAnnotationInspector({
  projectId,
  item,
  onUpdate,
}: {
  projectId: string;
  item: CadDraftAnnotation;
  onUpdate: (patch: Partial<CadDraftAnnotation>) => void;
}) {
  const { t } = useTranslation();
  const [uploading, setUploading] = React.useState(false);
  const [blobUrl, setBlobUrl] = React.useState<string | null>(null);
  const fileInputRef = React.useRef<HTMLInputElement>(null);

  React.useEffect(() => {
    if (!item.photoObjectKey) {
      setBlobUrl(null);
      return;
    }
    let active = true;
    let objectUrl: string | null = null;
    const token = getApiAuthToken();
    void fetch(`/api/v1/network/cad/annotations/photo?key=${encodeURIComponent(item.photoObjectKey)}`, {
      credentials: "include",
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    })
      .then((res) => (res.ok ? res.blob() : null))
      .then((blob) => {
        if (!active || !blob) return;
        objectUrl = URL.createObjectURL(blob);
        setBlobUrl(objectUrl);
      })
      .catch(() => {});
    return () => {
      active = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [item.photoObjectKey]);

  const handleUpload = async (file: File) => {
    if (file.size > 10 * 1024 * 1024) {
      toast.error(t("gis.cad_ann_photo_too_large"));
      return;
    }
    setUploading(true);
    try {
      const fd = new FormData();
      fd.append("projectId", projectId);
      fd.append("file", file);
      const token = getApiAuthToken();
      const res = await fetch("/api/v1/network/cad/annotations/photo", {
        method: "POST",
        credentials: "include",
        headers: token ? { Authorization: `Bearer ${token}` } : {},
        body: fd,
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = (await res.json()) as { photoObjectKey?: string };
      if (data.photoObjectKey) {
        onUpdate({ photoObjectKey: data.photoObjectKey, category: "PHOTO_PIN" });
        toast.success(t("gis.cad_ann_photo_uploaded"));
      }
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : t("common.error"));
    } finally {
      setUploading(false);
    }
  };

  return (
    <div className="space-y-2.5">
      <div className="space-y-1">
        <Label className="text-[11px]">{t("gis.cad_ann_category")}</Label>
        <Select value={item.category} onValueChange={(v) => onUpdate({ category: v as CadAnnotationCategory })}>
          <SelectTrigger className="h-7 text-xs font-mono"><SelectValue /></SelectTrigger>
          <SelectContent>
            {CATEGORIES.map((c) => <SelectItem key={c} value={c} className="text-xs font-mono">{c}</SelectItem>)}
          </SelectContent>
        </Select>
      </div>
      <div className="space-y-1">
        <Label className="text-[11px]">{t("gis.cad_ann_title")}</Label>
        <Input value={item.title} onChange={(e) => onUpdate({ title: e.target.value })} className="h-7 text-xs" />
      </div>
      <div className="space-y-1">
        <Label className="text-[11px]">{t("gis.cad_ann_body")}</Label>
        <Textarea value={item.body || ""} onChange={(e) => onUpdate({ body: e.target.value })} rows={3} className="text-xs" />
      </div>
      <div className="space-y-1.5 pt-1 border-t border-border/60">
        <input
          ref={fileInputRef}
          type="file"
          accept="image/jpeg,image/png,image/webp"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) void handleUpload(f);
            e.target.value = "";
          }}
        />
        <div className="flex items-center gap-1.5">
          <Button type="button" size="xs" variant="outline" disabled={uploading} onClick={() => fileInputRef.current?.click()} className="h-6 px-2 text-[11px] font-medium gap-1">
            {uploading ? <Loader2 className="size-3 animate-spin" /> : <Camera className="size-3" />}
            {t("gis.cad_ann_upload_photo")}
          </Button>
          {item.photoObjectKey && (
            <Button type="button" size="xs" variant="ghost" onClick={() => onUpdate({ photoObjectKey: undefined })} className="h-6 px-1.5 text-destructive">
              <Trash2 className="size-3" />
            </Button>
          )}
        </div>
        {blobUrl && (
          <img src={blobUrl} alt={item.title} className="w-full max-h-36 object-cover rounded border border-border" />
        )}
      </div>
    </div>
  );
}
