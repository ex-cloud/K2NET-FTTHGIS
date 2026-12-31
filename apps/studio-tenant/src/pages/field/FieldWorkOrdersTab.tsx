import * as React from "react";
import {
  Camera,
  CheckCircle2,
  ClipboardList,
  Clock,
  Gauge,
  MapPin,
  Navigation,
  Package,
  PenTool,
  Search,
} from "lucide-react";
import { Badge, Button, Card, CardContent, Input } from "@k2net/ui";
import { useTranslation } from "@k2net/i18n";
import type { FieldOfflineTaskItem } from "../../lib/field-ops";
import type { FieldOpsSessionState } from "./useFieldOpsSession";
import { FieldWorkOrderSheet, type WorkOrderActionMode } from "./FieldWorkOrderSheet";
import { FieldMaterialUsageSheet } from "./FieldMaterialUsageSheet";
import { FieldSignoffSheet } from "./FieldSignoffSheet";

interface FieldWorkOrdersTabProps {
  session: FieldOpsSessionState;
}

type FilterKey = "all" | "mine" | "urgent" | "sla_critical";

interface SlaBadgeMeta {
  breached: boolean;
  critical: boolean;
  days: number;
  hours: number;
  mins: number;
}

function computeSlaMeta(
  dueDate: string | null,
  status: string,
  nowMs: number
): SlaBadgeMeta | null {
  if (!dueDate || status === "RESOLVED" || status === "CLOSED") return null;
  const dueMs = Date.parse(dueDate);
  if (!Number.isFinite(dueMs)) return null;
  const diffMs = dueMs - nowMs;
  const totalMinutes = Math.max(1, Math.round(Math.abs(diffMs) / 60_000));
  return {
    breached: diffMs < 0,
    critical: diffMs <= 2 * 60 * 60 * 1000,
    days: Math.floor(totalMinutes / 1440),
    hours: Math.floor((totalMinutes % 1440) / 60),
    mins: totalMinutes % 60,
  };
}

function WorkOrderCardItem({
  task,
  projectName,
  pendingCount,
  slaMeta,
  onOpenAction,
  onOpenBom,
  onOpenSignoff,
}: {
  task: FieldOfflineTaskItem;
  projectName: string;
  pendingCount: number;
  slaMeta: SlaBadgeMeta | null;
  onOpenAction: (task: FieldOfflineTaskItem, mode: WorkOrderActionMode) => void;
  onOpenBom: (task: FieldOfflineTaskItem) => void;
  onOpenSignoff: (task: FieldOfflineTaskItem) => void;
}) {
  const { t } = useTranslation();

  const formattedSlaDuration = React.useMemo(() => {
    if (!slaMeta) return "";
    if (slaMeta.days > 0) {
      return t("fieldOps.wo_duration_dh", { days: slaMeta.days, hours: slaMeta.hours });
    }
    if (slaMeta.hours > 0) {
      return t("fieldOps.wo_duration_hm", { hours: slaMeta.hours, mins: slaMeta.mins });
    }
    return t("fieldOps.wo_duration_m", { mins: slaMeta.mins });
  }, [slaMeta, t]);

  return (
    <Card className={slaMeta?.breached ? "border-destructive/50" : "border-border/80"}>
      <CardContent className="p-3.5 space-y-3">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] font-mono text-muted-foreground">
                #{task.id.slice(0, 8).toUpperCase()}
              </span>
              <Badge variant="outline" className="text-[10px]">
                {task.priority}
              </Badge>
              <Badge variant="secondary" className="text-[10px]">
                {task.status}
              </Badge>
              {slaMeta && (
                <Badge
                  variant={slaMeta.breached || slaMeta.critical ? "destructive" : "outline"}
                  className="text-[10px] font-mono gap-1"
                >
                  <Clock className="size-2.5" />
                  {slaMeta.breached
                    ? t("fieldOps.wo_sla_breached", { elapsed: formattedSlaDuration })
                    : t("fieldOps.wo_sla_remaining", { remaining: formattedSlaDuration })}
                </Badge>
              )}
              {pendingCount > 0 && (
                <Badge variant="outline" className="text-[10px]">
                  {t("fieldOps.pending_badge", { count: pendingCount })}
                </Badge>
              )}
            </div>
            <h3 className="text-sm font-semibold text-foreground leading-snug">
              {task.title}
            </h3>
            <p className="text-[11px] text-muted-foreground">
              {projectName}
              {task.ticketSource ? ` · ${task.ticketSource}` : ""}
            </p>
          </div>
          {task.latitude !== null && task.longitude !== null && (
            <Button
              type="button"
              size="xs"
              variant="outline"
              className="shrink-0"
              onClick={() =>
                window.open(
                  `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(`${task.latitude},${task.longitude}`)}`,
                  "_blank",
                  "noopener,noreferrer"
                )
              }
            >
              <Navigation className="size-3 mr-1" />
              {t("fieldOps.wo_nav_maps")}
            </Button>
          )}
        </div>

        {task.description && (
          <p className="text-xs text-muted-foreground line-clamp-2">{task.description}</p>
        )}

        {/* Mobile-Friendly Action Grid (6 Actions: 4 Core + Material BoM + e-Sign BAA) */}
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5 pt-1 border-t border-border/60">
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="min-h-9 justify-center"
            onClick={() => onOpenAction(task, "CHECK_IN")}
          >
            <MapPin className="size-3.5 mr-1.5" />
            {t("fieldOps.wo_action_checkin")}
          </Button>
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="min-h-9 justify-center"
            onClick={() => onOpenAction(task, "OPTICAL_MEASUREMENT")}
          >
            <Gauge className="size-3.5 mr-1.5" />
            {t("fieldOps.wo_action_optical")}
          </Button>
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="min-h-9 justify-center"
            onClick={() => onOpenAction(task, "SURVEY_PHOTO")}
          >
            <Camera className="size-3.5 mr-1.5" />
            {t("fieldOps.wo_action_photo")}
          </Button>
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="min-h-9 justify-center"
            onClick={() => onOpenBom(task)}
          >
            <Package className="size-3.5 mr-1.5" />
            {t("fieldOps.wo_action_bom")}
          </Button>
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="min-h-9 justify-center"
            onClick={() => onOpenSignoff(task)}
          >
            <PenTool className="size-3.5 mr-1.5" />
            {t("fieldOps.wo_action_esign")}
          </Button>
          <Button
            type="button"
            size="sm"
            variant="default"
            className="min-h-9 justify-center"
            onClick={() => onOpenAction(task, "STATUS_UPDATE")}
          >
            <CheckCircle2 className="size-3.5 mr-1.5" />
            {t("fieldOps.wo_action_update")}
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}

export function FieldWorkOrdersTab({ session }: FieldWorkOrdersTabProps) {
  const { t } = useTranslation();
  const [search, setSearch] = React.useState("");
  const [filter, setFilter] = React.useState<FilterKey>("all");
  const [nowMs, setNowMs] = React.useState<number>(() => Date.now());
  const [activeTask, setActiveTask] = React.useState<FieldOfflineTaskItem | null>(null);
  const [actionMode, setActionMode] = React.useState<WorkOrderActionMode>("CHECK_IN");
  const [bomTask, setBomTask] = React.useState<FieldOfflineTaskItem | null>(null);
  const [signoffTask, setSignoffTask] = React.useState<FieldOfflineTaskItem | null>(null);

  // Offline SLA countdown ticker (updates every 60s without any network calls)
  React.useEffect(() => {
    const timer = window.setInterval(() => setNowMs(Date.now()), 60_000);
    return () => window.clearInterval(timer);
  }, []);

  const projectNameById = React.useMemo(() => {
    const map = new Map<string, string>();
    session.offlinePack?.projects.forEach((p) => map.set(p.id, p.name));
    return map;
  }, [session.offlinePack]);

  const filteredTasks = React.useMemo(() => {
    const list = session.offlinePack?.tasks ?? [];
    const q = search.trim().toLowerCase();
    const matched = list.filter((item) => {
      if (session.selectedProjectId && item.projectId !== session.selectedProjectId) {
        return false;
      }
      if (filter === "mine" && session.actorId && item.assigneeId !== session.actorId) {
        return false;
      }
      if (filter === "urgent" && item.priority !== "URGENT" && item.priority !== "HIGH") {
        return false;
      }
      if (filter === "sla_critical") {
        const sla = computeSlaMeta(item.dueDate, item.status, nowMs);
        if (!sla || (!sla.breached && !sla.critical)) return false;
      }
      if (!q) return true;
      return (
        item.title.toLowerCase().includes(q) ||
        item.id.toLowerCase().includes(q) ||
        (item.description ?? "").toLowerCase().includes(q)
      );
    });

    if (filter === "sla_critical") {
      return [...matched].sort((a, b) => Date.parse(a.dueDate ?? "") - Date.parse(b.dueDate ?? ""));
    }
    return matched;
  }, [session.offlinePack, session.selectedProjectId, session.actorId, filter, search, nowMs]);

  const openAction = (task: FieldOfflineTaskItem, mode: WorkOrderActionMode) => {
    setActiveTask(task);
    setActionMode(mode);
  };

  return (
    <div className="space-y-3">
      {/* Search + Quick Filter Strip */}
      <div className="flex flex-col sm:flex-row gap-2">
        <div className="relative flex-1">
          <Search className="size-3.5 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={t("fieldOps.wo_search_placeholder")}
            className="pl-8 h-9 text-xs"
          />
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              ["all", "fieldOps.wo_filter_all"],
              ["mine", "fieldOps.wo_filter_mine"],
              ["urgent", "fieldOps.wo_filter_urgent"],
              ["sla_critical", "fieldOps.wo_filter_sla_critical"],
            ] as const
          ).map(([key, labelKey]) => (
            <Button
              key={key}
              type="button"
              size="sm"
              variant={filter === key ? "default" : "outline"}
              onClick={() => setFilter(key)}
            >
              {t(labelKey)}
            </Button>
          ))}
        </div>
      </div>

      {/* Work Order Cards */}
      {filteredTasks.length === 0 ? (
        <Card>
          <CardContent className="py-10 text-center space-y-2">
            <ClipboardList className="size-8 mx-auto text-muted-foreground/60" />
            <p className="text-sm font-medium text-foreground">{t("fieldOps.wo_empty_title")}</p>
            <p className="text-xs text-muted-foreground max-w-sm mx-auto">
              {t("fieldOps.wo_empty_desc")}
            </p>
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-2.5">
          {filteredTasks.map((task) => {
            const pendingForTask = session.outbox.filter(
              (m) => m.payload.taskId === task.id && m.syncState === "PENDING"
            ).length;
            return (
              <WorkOrderCardItem
                key={task.id}
                task={task}
                projectName={projectNameById.get(task.projectId) ?? task.projectId.slice(0, 8)}
                pendingCount={pendingForTask}
                slaMeta={computeSlaMeta(task.dueDate, task.status, nowMs)}
                onOpenAction={openAction}
                onOpenBom={setBomTask}
                onOpenSignoff={setSignoffTask}
              />
            );
          })}
        </div>
      )}

      <FieldWorkOrderSheet
        task={activeTask}
        mode={actionMode}
        geofenceLimitMeters={session.offlinePack?.geofenceWarningMeters ?? 250}
        session={session}
        onClose={() => setActiveTask(null)}
      />
      <FieldMaterialUsageSheet
        task={bomTask}
        session={session}
        onClose={() => setBomTask(null)}
      />
      <FieldSignoffSheet
        task={signoffTask}
        session={session}
        onClose={() => setSignoffTask(null)}
      />
    </div>
  );
}
