import * as React from "react";
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  CloudUpload,
  Loader2,
  RefreshCw,
  Trash2,
} from "lucide-react";
import { Badge, Button, Card, CardContent } from "@k2net/ui";
import { useTranslation } from "@k2net/i18n";
import type { OutboxMutationRecord } from "../../lib/field-ops";
import type { FieldOpsSessionState } from "./useFieldOpsSession";
import { FieldSurveyCaptureSheet } from "./FieldSurveyCaptureSheet";

interface FieldSyncQueueTabProps {
  session: FieldOpsSessionState;
}

function getStateLabelKey(state: OutboxMutationRecord["syncState"]): string {
  switch (state) {
    case "PENDING":
      return "fieldOps.sync_state_pending";
    case "SYNCING":
      return "fieldOps.sync_state_syncing";
    case "SYNCED":
      return "fieldOps.sync_state_synced";
    case "CONFLICT_PRESERVED":
      return "fieldOps.sync_state_conflict";
    case "FAILED":
      return "fieldOps.sync_state_failed";
  }
}

export function FieldSyncQueueTab({ session }: FieldSyncQueueTabProps) {
  const { t } = useTranslation();
  const [surveyOpen, setSurveyOpen] = React.useState(false);

  const pendingCount = session.storageEstimate?.pendingCount ?? 0;
  const photoCount = session.storageEstimate?.pendingPhotoCount ?? 0;
  const photoKb = Math.round((session.storageEstimate?.pendingPhotoBytes ?? 0) / 1024);
  const syncedRowsCount = React.useMemo(
    () => session.outbox.filter((r) => r.syncState === "SYNCED").length,
    [session.outbox]
  );

  return (
    <div className="space-y-3">
      {/* Action Toolbar — Single Primary CTA Hierarchy */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Button
          type="button"
          size="sm"
          variant={pendingCount > 0 ? "outline" : "default"}
          onClick={() => setSurveyOpen(true)}
          disabled={!session.offlinePack || session.offlinePack.projects.length === 0}
        >
          <Camera className="size-3.5 mr-1.5" />
          {t("fieldOps.survey_btn_new")}
        </Button>

        <Button
          type="button"
          size="sm"
          variant={pendingCount > 0 ? "default" : "outline"}
          disabled={!session.isOnline || session.isSyncing}
          onClick={() => void session.syncNow()}
        >
          {session.isSyncing ? (
            <Loader2 className="size-3.5 mr-1.5 animate-spin" />
          ) : (
            <CloudUpload className="size-3.5 mr-1.5" />
          )}
          {session.isSyncing ? t("fieldOps.btn_syncing") : t("fieldOps.btn_sync_now")}
        </Button>
      </div>

      {/* Telemetry Summary Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
        <Card>
          <CardContent className="p-3">
            <p className="text-[11px] text-muted-foreground">{t("fieldOps.sync_metric_pending")}</p>
            <p className="text-lg font-mono font-semibold text-foreground">{pendingCount}</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-3">
            <p className="text-[11px] text-muted-foreground">{t("fieldOps.sync_metric_photos")}</p>
            <p className="text-lg font-mono font-semibold text-foreground">
              {photoCount} <span className="text-xs text-muted-foreground">({photoKb} KB)</span>
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-3">
            <p className="text-[11px] text-muted-foreground">{t("fieldOps.sync_metric_synced")}</p>
            <p className="text-lg font-mono font-semibold text-foreground">
              {session.syncMeta?.syncedCountTotal ?? 0}
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-3">
            <p className="text-[11px] text-muted-foreground">{t("fieldOps.sync_metric_conflicts")}</p>
            <p className="text-lg font-mono font-semibold text-foreground">
              {session.syncMeta?.conflictCountTotal ?? 0}
            </p>
          </CardContent>
        </Card>
      </div>

      {/* Outbox Mutation History List */}
      <Card>
        <CardContent className="p-3.5 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-semibold text-foreground">{t("fieldOps.sync_queue_title")}</p>
            {syncedRowsCount > 0 && (
              <Button
                type="button"
                size="xs"
                variant="outline"
                onClick={() => void session.clearSyncedOutbox()}
              >
                <Trash2 className="size-3 mr-1" />
                {t("fieldOps.sync_btn_clear_synced", { count: syncedRowsCount })}
              </Button>
            )}
          </div>

          {session.outbox.length === 0 ? (
            <div className="py-8 text-center space-y-1.5">
              <CheckCircle2 className="size-7 mx-auto text-muted-foreground/60" />
              <p className="text-xs text-muted-foreground">{t("fieldOps.sync_empty")}</p>
            </div>
          ) : (
            <div className="divide-y divide-border/60">
              {[...session.outbox].reverse().map((row) => (
                <div key={row.clientMutationId} className="py-2.5 flex items-start justify-between gap-2">
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Badge variant="outline" className="text-[10px] font-mono">
                        {row.payload.actionType}
                      </Badge>
                      <Badge
                        variant={row.syncState === "FAILED" ? "destructive" : "secondary"}
                        className="text-[10px]"
                      >
                        {t(getStateLabelKey(row.syncState))}
                      </Badge>
                      {row.geofenceWarning && (
                        <Badge variant="outline" className="text-[10px] gap-1">
                          <AlertTriangle className="size-3" />
                          {Math.round(row.distanceToTargetMeters ?? 0)}m
                        </Badge>
                      )}
                    </div>
                    <p className="text-xs font-medium text-foreground truncate">
                      {row.summaryLabel || row.payload.notes || row.clientMutationId.slice(0, 8)}
                    </p>
                    <p className="text-[11px] font-mono text-muted-foreground">
                      {new Date(row.createdAt).toLocaleString()}
                      {row.serverMessage ? ` · ${row.serverMessage}` : ""}
                      {row.lastError ? ` · ${row.lastError}` : ""}
                    </p>
                  </div>

                  <div className="flex items-center gap-1 shrink-0">
                    {(row.syncState === "FAILED" || row.syncState === "PENDING") && (
                      <Button
                        type="button"
                        size="xs"
                        variant="outline"
                        disabled={!session.isOnline || session.isSyncing}
                        onClick={() => void session.retryMutation(row)}
                      >
                        <RefreshCw className="size-3 mr-1" />
                        {t("fieldOps.sync_btn_retry")}
                      </Button>
                    )}
                    {row.syncState !== "SYNCING" && (
                      <Button
                        type="button"
                        size="xs"
                        variant="ghost"
                        onClick={() => void session.dismissMutation(row.clientMutationId)}
                        title={t("fieldOps.sync_btn_remove")}
                      >
                        <Trash2 className="size-3" />
                      </Button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      <FieldSurveyCaptureSheet
        open={surveyOpen}
        onOpenChange={setSurveyOpen}
        session={session}
      />
    </div>
  );
}
