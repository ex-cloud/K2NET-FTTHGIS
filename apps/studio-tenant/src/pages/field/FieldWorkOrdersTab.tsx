import * as React from "react";
import {
  Camera,
  CheckCircle2,
  ClipboardList,
  Gauge,
  MapPin,
  Navigation,
  Search,
} from "lucide-react";
import { Badge, Button, Card, CardContent, Input } from "@k2net/ui";
import { useTranslation } from "@k2net/i18n";
import type { FieldOfflineTaskItem } from "../../lib/field-ops";
import type { FieldOpsSessionState } from "./useFieldOpsSession";
import { FieldWorkOrderSheet, type WorkOrderActionMode } from "./FieldWorkOrderSheet";

interface FieldWorkOrdersTabProps {
  session: FieldOpsSessionState;
}

type FilterKey = "all" | "mine" | "urgent";

export function FieldWorkOrdersTab({ session }: FieldWorkOrdersTabProps) {
  const { t } = useTranslation();
  const [search, setSearch] = React.useState("");
  const [filter, setFilter] = React.useState<FilterKey>("all");
  const [activeTask, setActiveTask] = React.useState<FieldOfflineTaskItem | null>(null);
  const [actionMode, setActionMode] = React.useState<WorkOrderActionMode>("CHECK_IN");

  const projectNameById = React.useMemo(() => {
    const map = new Map<string, string>();
    session.offlinePack?.projects.forEach((p) => map.set(p.id, p.name));
    return map;
  }, [session.offlinePack]);

  const filteredTasks = React.useMemo(() => {
    const list = session.offlinePack?.tasks ?? [];
    const q = search.trim().toLowerCase();
    return list.filter((item) => {
      if (session.selectedProjectId && item.projectId !== session.selectedProjectId) {
        return false;
      }
      if (filter === "mine" && session.actorId && item.assigneeId !== session.actorId) {
        return false;
      }
      if (filter === "urgent" && item.priority !== "URGENT" && item.priority !== "HIGH") {
        return false;
      }
      if (!q) return true;
      return (
        item.title.toLowerCase().includes(q) ||
        item.id.toLowerCase().includes(q) ||
        (item.description ?? "").toLowerCase().includes(q)
      );
    });
  }, [session.offlinePack, session.selectedProjectId, session.actorId, filter, search]);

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
        <div className="flex items-center gap-1.5">
          {(
            [
              ["all", "fieldOps.wo_filter_all"],
              ["mine", "fieldOps.wo_filter_mine"],
              ["urgent", "fieldOps.wo_filter_urgent"],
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
              <Card key={task.id} className="border-border/80">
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
                        {pendingForTask > 0 && (
                          <Badge variant="outline" className="text-[10px]">
                            {t("fieldOps.pending_badge", { count: pendingForTask })}
                          </Badge>
                        )}
                      </div>
                      <h3 className="text-sm font-semibold text-foreground leading-snug">
                        {task.title}
                      </h3>
                      <p className="text-[11px] text-muted-foreground">
                        {projectNameById.get(task.projectId) ?? task.projectId.slice(0, 8)}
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
                    <p className="text-xs text-muted-foreground line-clamp-2">
                      {task.description}
                    </p>
                  )}

                  {/* Mobile-Friendly Action Row */}
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 pt-1 border-t border-border/60">
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="min-h-9 justify-center"
                      onClick={() => openAction(task, "CHECK_IN")}
                    >
                      <MapPin className="size-3.5 mr-1.5" />
                      {t("fieldOps.wo_action_checkin")}
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="min-h-9 justify-center"
                      onClick={() => openAction(task, "OPTICAL_MEASUREMENT")}
                    >
                      <Gauge className="size-3.5 mr-1.5" />
                      {t("fieldOps.wo_action_optical")}
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="min-h-9 justify-center"
                      onClick={() => openAction(task, "SURVEY_PHOTO")}
                    >
                      <Camera className="size-3.5 mr-1.5" />
                      {t("fieldOps.wo_action_photo")}
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="default"
                      className="min-h-9 justify-center"
                      onClick={() => openAction(task, "STATUS_UPDATE")}
                    >
                      <CheckCircle2 className="size-3.5 mr-1.5" />
                      {t("fieldOps.wo_action_update")}
                    </Button>
                  </div>
                </CardContent>
              </Card>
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
    </div>
  );
}
