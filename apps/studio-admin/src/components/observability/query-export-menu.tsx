import { useEffect, useCallback } from "react";
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
} from "@k2net/ui";
import { ChevronDown } from "lucide-react";
import { useTranslation } from "@k2net/i18n";
import { type SlowQuery } from "@/hooks/useDbPerformance";

export function QueryExportMenuDropdown({
  slowQueries,
}: {
  slowQueries: SlowQuery[];
}) {
  const { t } = useTranslation();

  const handleCopyMarkdown = useCallback(() => {
    const headers =
      "| Query | Calls | Total Time | Mean Time | Min Time | Max Time | Rows | Cache Hit Rate | Role |";
    const divider = "|---|---|---|---|---|---|---|---|---|";
    const rows = slowQueries.map(
      (q) =>
        `| \`${q.query.replace(/`/g, "\\`").slice(0, 50)}\` | ${q.calls} | ${(q.totalTimeMs / 1000).toFixed(2)}s | ${q.meanTimeMs.toFixed(1)}ms | ${q.minTimeMs.toFixed(1)}ms | ${q.maxTimeMs.toFixed(1)}ms | ${q.rows} | ${q.cacheHitRate.toFixed(1)}% | ${q.role} |`
    );
    navigator.clipboard.writeText([headers, divider, ...rows].join("\n"));
  }, [slowQueries]);

  const handleCopyJson = useCallback(() => {
    navigator.clipboard.writeText(JSON.stringify(slowQueries, null, 2));
  }, [slowQueries]);

  const handleCopyCsv = useCallback(() => {
    const headers = [
      "Query",
      "Calls",
      "Total Time (ms)",
      "Mean Time (ms)",
      "Min Time (ms)",
      "Max Time (ms)",
      "Rows",
      "Cache Hit Rate (%)",
      "Role",
    ];
    const rows = slowQueries.map((q) => [
      `"${q.query.replace(/"/g, '""')}"`,
      q.calls,
      q.totalTimeMs,
      q.meanTimeMs,
      q.minTimeMs,
      q.maxTimeMs,
      q.rows,
      q.cacheHitRate,
      q.role,
    ]);
    navigator.clipboard.writeText(
      [headers.join(","), ...rows.map((r) => r.join(","))].join("\n")
    );
  }, [slowQueries]);

  const handleDownloadCsv = useCallback(() => {
    const headers = [
      "Query",
      "Calls",
      "Total Time (ms)",
      "Mean Time (ms)",
      "Min Time (ms)",
      "Max Time (ms)",
      "Rows",
      "Cache Hit Rate (%)",
      "Role",
    ];
    const rows = slowQueries.map((q) => [
      `"${q.query.replace(/"/g, '""')}"`,
      q.calls,
      q.totalTimeMs,
      q.meanTimeMs,
      q.minTimeMs,
      q.maxTimeMs,
      q.rows,
      q.cacheHitRate,
      q.role,
    ]);
    const csvContent =
      "data:text/csv;charset=utf-8," +
      [headers.join(","), ...rows.map((e) => e.join(","))].join("\n");
    const link = document.createElement("a");
    link.setAttribute("href", encodeURI(csvContent));
    link.setAttribute(
      "download",
      `database_query_performance_${Date.now()}.csv`
    );
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  }, [slowQueries]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "m") {
        e.preventDefault();
        handleCopyMarkdown();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "j") {
        e.preventDefault();
        handleCopyJson();
      } else if (
        (e.ctrlKey || e.metaKey) &&
        e.key.toLowerCase() === "c" &&
        e.shiftKey
      ) {
        e.preventDefault();
        handleCopyCsv();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "d") {
        e.preventDefault();
        handleDownloadCsv();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [handleCopyMarkdown, handleCopyJson, handleCopyCsv, handleDownloadCsv]);

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          className="inline-flex items-center gap-1.5 px-2.5 text-xs border border-border/80 bg-card hover:bg-muted/40 text-foreground rounded-md font-medium h-7 transition-colors cursor-pointer outline-hidden"
        >
          <span>{t("common.export")}</span>
          <ChevronDown className="size-3 text-muted-foreground" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="end"
        className="bg-popover border border-border shadow-lg rounded-xl p-1.5 min-w-56 z-50"
      >
        <DropdownMenuItem
          onClick={handleCopyMarkdown}
          className="flex items-center justify-between text-xs py-2 px-3 rounded-lg cursor-pointer hover:bg-muted/50 text-foreground"
        >
          <span>Copy as Markdown</span>
          <span className="text-[10px] text-muted-foreground font-mono bg-muted/40 px-1.5 py-0.5 rounded border border-border">
            Ctrl M
          </span>
        </DropdownMenuItem>
        <DropdownMenuItem
          onClick={handleCopyJson}
          className="flex items-center justify-between text-xs py-2 px-3 rounded-lg cursor-pointer hover:bg-muted/50 text-foreground"
        >
          <span>Copy as JSON</span>
          <span className="text-[10px] text-muted-foreground font-mono bg-muted/40 px-1.5 py-0.5 rounded border border-border">
            Ctrl J
          </span>
        </DropdownMenuItem>
        <DropdownMenuItem
          onClick={handleCopyCsv}
          className="flex items-center justify-between text-xs py-2 px-3 rounded-lg cursor-pointer hover:bg-muted/50 text-foreground"
        >
          <span>Copy as CSV</span>
          <span className="text-[10px] text-muted-foreground font-mono bg-muted/40 px-1.5 py-0.5 rounded border border-border">
            Ctrl C
          </span>
        </DropdownMenuItem>
        <DropdownMenuItem
          onClick={handleDownloadCsv}
          className="flex items-center justify-between text-xs py-2 px-3 rounded-lg cursor-pointer hover:bg-muted/50 text-foreground"
        >
          <span>{t("common.download_csv")}</span>
          <span className="text-[10px] text-muted-foreground font-mono bg-muted/40 px-1.5 py-0.5 rounded border border-border">
            Ctrl D
          </span>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
