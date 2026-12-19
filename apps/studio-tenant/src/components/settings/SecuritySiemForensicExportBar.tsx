import * as React from "react";
import { Copy, Download, FileCheck2, Loader2 } from "lucide-react";
import {
  Badge,
  Button,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@k2net/ui";
import { useTranslation } from "@k2net/i18n";
import { toast } from "sonner";
import { getApiAuthToken, getImpersonationSessionId } from "../../lib/api-client";

type ForensicFormat = "JSONL" | "CEF" | "SYSLOG_RFC5424" | "CSV";

interface LastExportReceipt {
  filename: string;
  sha256: string;
  count: number;
  format: string;
}

function parseDispositionFilename(headerValue: string | null, fallback: string): string {
  if (!headerValue) return fallback;
  const match = /filename="?([^";]+)"?/i.exec(headerValue);
  return match?.[1] || fallback;
}

export function SecuritySiemForensicExportBar({ slug }: { slug?: string }) {
  const { t } = useTranslation();
  const [format, setFormat] = React.useState<ForensicFormat>("JSONL");
  const [days, setDays] = React.useState("30");
  const [isExporting, setIsExporting] = React.useState(false);
  const [receipt, setReceipt] = React.useState<LastExportReceipt | null>(null);

  const handleExport = async () => {
    if (!slug || isExporting) return;
    setIsExporting(true);
    try {
      const headers: Record<string, string> = {
        "X-Tenant-Slug": slug,
      };
      const token = getApiAuthToken();
      if (token) headers["Authorization"] = `Bearer ${token}`;
      const impId = getImpersonationSessionId();
      if (impId) headers["X-Impersonation-Session-Id"] = impId;

      const url = `/api/v1/organizations/${encodeURIComponent(slug)}/security/siem/export?format=${encodeURIComponent(format)}&days=${encodeURIComponent(days)}&limit=5000`;
      const res = await fetch(url, { method: "GET", headers });
      if (!res.ok) {
        const errText = await res.text().catch(() => `HTTP ${res.status}`);
        throw new Error(errText || `HTTP ${res.status}`);
      }

      const blob = await res.blob();
      const sha256 = res.headers.get("X-Forensic-SHA256") || "";
      const recordCount = Number(res.headers.get("X-Forensic-Record-Count") || "0");
      const filename = parseDispositionFilename(
        res.headers.get("Content-Disposition"),
        `k2net-forensic-${slug}.${format.toLowerCase()}`
      );

      const objectUrl = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = objectUrl;
      link.download = filename;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(objectUrl);

      setReceipt({ filename, sha256, count: recordCount, format });
      toast.success(
        t("settings.siem.forensic_export_success", {
          count: recordCount,
          format,
          sha: sha256 ? `${sha256.slice(0, 16)}…` : "-",
        })
      );
    } catch (err: unknown) {
      toast.error(
        t("settings.siem.forensic_export_failed", {
          error: err instanceof Error ? err.message : String(err),
        })
      );
    } finally {
      setIsExporting(false);
    }
  };

  const handleCopySha = () => {
    if (!receipt?.sha256 || typeof navigator === "undefined" || !navigator.clipboard) return;
    navigator.clipboard.writeText(receipt.sha256);
    toast.success(t("settings.siem.forensic_sha_copied"));
  };

  return (
    <div className="rounded-lg border border-border/50 bg-muted/20 p-3.5 space-y-2.5">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="space-y-0.5">
          <div className="flex items-center gap-2">
            <FileCheck2 className="size-3.5 text-primary shrink-0" />
            <span className="text-xs font-semibold text-foreground">
              {t("settings.siem.forensic_title")}
            </span>
          </div>
          <p className="text-[11px] text-muted-foreground">
            {t("settings.siem.forensic_desc")}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <Select value={format} onValueChange={(v) => setFormat(v as ForensicFormat)}>
            <SelectTrigger aria-label={t("settings.siem.forensic_format_label")} className="h-7 w-[140px] text-xs font-mono">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="JSONL">JSONL (NDJSON)</SelectItem>
              <SelectItem value="CEF">CEF (ArcSight)</SelectItem>
              <SelectItem value="SYSLOG_RFC5424">Syslog RFC-5424</SelectItem>
              <SelectItem value="CSV">CSV (Audit Sheet)</SelectItem>
            </SelectContent>
          </Select>

          <Select value={days} onValueChange={setDays}>
            <SelectTrigger aria-label={t("settings.siem.forensic_days_label")} className="h-7 w-[125px] text-xs">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="7">{t("settings.siem.forensic_days_7")}</SelectItem>
              <SelectItem value="30">{t("settings.siem.forensic_days_30")}</SelectItem>
              <SelectItem value="90">{t("settings.siem.forensic_days_90")}</SelectItem>
            </SelectContent>
          </Select>

          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={handleExport}
            disabled={!slug || isExporting}
            className="gap-1.5"
          >
            {isExporting ? (
              <Loader2 className="size-3.5 animate-spin" />
            ) : (
              <Download className="size-3.5" />
            )}
            {isExporting
              ? t("settings.siem.forensic_exporting_btn")
              : t("settings.siem.forensic_export_btn")}
          </Button>
        </div>
      </div>

      {receipt?.sha256 && (
        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-border/40 text-[11px]">
          <div className="flex items-center gap-2 min-w-0">
            <Badge variant="outline" className="text-[10px] font-mono shrink-0">
              {t("settings.siem.forensic_sha_label")}
            </Badge>
            <code className="font-mono text-muted-foreground truncate">
              {receipt.sha256}
            </code>
          </div>
          <Button
            type="button"
            size="xs"
            variant="outline"
            onClick={handleCopySha}
            className="gap-1 shrink-0"
          >
            <Copy className="size-3" />
            {t("settings.siem.forensic_copy_sha_btn")}
          </Button>
        </div>
      )}
    </div>
  );
}
