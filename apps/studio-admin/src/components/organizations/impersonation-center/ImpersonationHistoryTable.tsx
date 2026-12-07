import * as React from "react";
import { FileText, ChevronLeft, ChevronRight, Eye } from "lucide-react";
import {
  Button,
  Badge,
  Table,
  TableHeader,
  TableRow,
  TableHead,
  TableBody,
  TableCell,
  PageHeaderSkeleton,
} from "@k2net/ui";
import type { ImpersonationSessionItem } from "@/hooks/useImpersonationCenter";
import { formatDuration, formatTimestamp } from "./types";
import { useTranslation } from "@k2net/i18n";

interface ImpersonationHistoryTableProps {
  historySessions: ImpersonationSessionItem[];
  totalElements: number;
  totalPages: number;
  page: number;
  setPage: React.Dispatch<React.SetStateAction<number>>;
  loading: boolean;
  onSelectSession: (s: ImpersonationSessionItem) => void;
}

export function getStatusBadge(status: string) {
  switch (status) {
    case "ACTIVE":
      return (
        <Badge
          variant="outline"
          className="border-amber-500/40 bg-amber-500/15 text-amber-500 font-mono text-[10px] gap-1.5 px-2 py-0.5 shadow-2xs font-medium"
        >
          <span className="h-1.5 w-1.5 rounded-full bg-amber-500 animate-ping" />
          <span>ACTIVE</span>
        </Badge>
      );
    case "REVOKED":
      return (
        <Badge
          variant="outline"
          className="border-destructive/40 bg-destructive/10 text-destructive font-mono text-[10px] gap-1 px-2 py-0.5 font-medium"
        >
          <span>REVOKED</span>
        </Badge>
      );
    case "EXPIRED":
      return (
        <Badge
          variant="outline"
          className="border-border bg-muted/50 text-muted-foreground font-mono text-[10px] gap-1 px-2 py-0.5"
        >
          <span>EXPIRED</span>
        </Badge>
      );
    default:
      return (
        <Badge variant="outline" className="font-mono text-[10px]">
          {status}
        </Badge>
      );
  }
}

export function ImpersonationHistoryTable({
  historySessions,
  totalElements,
  totalPages,
  page,
  setPage,
  loading,
  onSelectSession,
}: ImpersonationHistoryTableProps) {
  const { t } = useTranslation();

  return (
    <div className="rounded-xl border border-border bg-card overflow-hidden shadow-2xs">
      <div className="px-5 py-3 border-b border-border/80 bg-muted/15 flex items-center gap-2">
        <FileText className="h-4 w-4 text-muted-foreground" />
        <h2 className="text-sm font-semibold text-foreground">
          {t("organizations.impersonation_history_title", { total: totalElements })}
        </h2>
      </div>

      {loading && historySessions.length === 0 ? (
        <div className="p-6">
          <PageHeaderSkeleton />
        </div>
      ) : historySessions.length === 0 ? (
        <div className="py-16 text-center text-xs text-muted-foreground">
          {t("organizations.impersonation_no_history")}
        </div>
      ) : (
        <Table>
          <TableHeader className="bg-muted/40">
            <TableRow className="border-b border-border text-xs">
              <TableHead className="font-semibold text-muted-foreground">
                {t("organizations.col_started_at")}
              </TableHead>
              <TableHead className="font-semibold text-muted-foreground">
                {t("organizations.col_actor")}
              </TableHead>
              <TableHead className="font-semibold text-muted-foreground">
                {t("organizations.col_target_org")}
              </TableHead>
              <TableHead className="font-semibold text-muted-foreground">
                {t("organizations.col_reason")}
              </TableHead>
              <TableHead className="font-semibold text-muted-foreground">
                {t("organizations.col_duration")}
              </TableHead>
              <TableHead className="font-semibold text-muted-foreground">
                {t("organizations.col_status")}
              </TableHead>
              <TableHead className="font-semibold text-muted-foreground text-right pr-5">
                {t("common.details")}
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {historySessions.map((s) => (
              <TableRow
                key={s.id}
                className="border-b border-border/50 hover:bg-muted/30 text-xs"
              >
                <TableCell className="py-3 font-mono text-[11px] text-muted-foreground">
                  {formatTimestamp(s.startedAt)}
                </TableCell>

                <TableCell className="py-3">
                  <div className="space-y-0.5">
                    <div className="font-medium text-foreground">
                      {s.actorName || s.actorEmail}
                    </div>
                    <div className="text-[10px] font-mono text-muted-foreground">
                      {s.actorEmail}
                    </div>
                  </div>
                </TableCell>

                <TableCell className="py-3">
                  <div className="space-y-0.5">
                    <div className="font-semibold text-foreground">{s.targetOrgName}</div>
                    <div className="text-[10px] font-mono text-muted-foreground">
                      {s.targetOrgSlug}
                    </div>
                  </div>
                </TableCell>

                <TableCell className="py-3 max-w-xs">
                  <div className="space-y-0.5">
                    <p className="line-clamp-1 text-foreground" title={s.reason}>
                      {s.reason}
                    </p>
                    {s.ticketReference && (
                      <span className="text-[10px] font-mono text-primary bg-primary/10 px-1.5 py-0.5 rounded border border-primary/20">
                        {s.ticketReference}
                      </span>
                    )}
                  </div>
                </TableCell>

                <TableCell className="py-3 font-mono text-[11px] text-muted-foreground">
                  {formatDuration(s.durationSeconds)}
                </TableCell>

                <TableCell className="py-3">{getStatusBadge(s.status)}</TableCell>

                <TableCell className="py-3 text-right pr-5">
                  <Button
                    type="button"
                    size="xs"
                    variant="ghost"
                    onClick={() => onSelectSession(s)}
                    className="gap-1 text-muted-foreground hover:text-foreground cursor-pointer"
                  >
                    <Eye className="size-3" />
                    <span>{t("organizations.view_audit_btn")}</span>
                  </Button>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}

      {totalPages > 1 && (
        <div className="p-3 px-5 border-t border-border flex items-center justify-between text-xs text-muted-foreground">
          <div>
            {t("organizations.pagination_info", {
              page: page + 1,
              totalPages,
              totalElements,
            })}
          </div>
          <div className="flex items-center gap-1">
            <Button
              type="button"
              size="xs"
              variant="outline"
              onClick={() => setPage((p) => Math.max(0, p - 1))}
              disabled={page === 0}
              className="px-2 cursor-pointer"
            >
              <ChevronLeft className="size-3" />
            </Button>
            <Button
              type="button"
              size="xs"
              variant="outline"
              onClick={() => setPage((p) => Math.min(totalPages - 1, p + 1))}
              disabled={page >= totalPages - 1}
              className="px-2 cursor-pointer"
            >
              <ChevronRight className="size-3" />
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
