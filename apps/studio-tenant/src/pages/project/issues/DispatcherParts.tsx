import * as React from "react";
import { CheckCircle2, Loader2, MapPin, Navigation, UserPlus } from "lucide-react";
import {
  Badge,
  Button,
  Card,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  EmptyState,
  Label,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@k2net/ui";
import { useTranslation } from "@k2net/i18n";
import {
  computeHaversineMeters,
  type LiveTechnicianLocationDto,
} from "../../../lib/field-ops";

export interface DispatchedTask {
  id: string;
  obsidianRef?: string;
  title: string;
  description?: string;
  type?: string;
  priority?: string;
  status: string;
  scope?: string;
  assigneeId?: string;
  referenceType?: string;
  referenceId?: string;
  latitude?: number | null;
  longitude?: number | null;
  createdAt?: string;
}

export interface OrgMemberOption {
  id: string;
  userId?: string;
  email?: string;
  fullName?: string;
  username?: string;
  roleName?: string;
}

export function DispatcherCardsGrid({
  tasks,
  staffMap,
  canAssign,
  canUpdate,
  isStatusPending,
  onOpenAssign,
  onResolve,
  onViewFieldLogs,
}: {
  tasks: DispatchedTask[];
  staffMap: Map<string, string>;
  canAssign: boolean;
  canUpdate: boolean;
  isStatusPending: boolean;
  onOpenAssign: (task: DispatchedTask) => void;
  onResolve: (taskId: string) => void;
  onViewFieldLogs: (task: DispatchedTask) => void;
}) {
  const { t } = useTranslation();

  if (tasks.length === 0) {
    return (
      <div className="p-8">
        <EmptyState
          icon={<MapPin className="h-6 w-6 text-muted-foreground" />}
          title={t("issues.active_technicians")}
          description={t("issues.dispatcher_subtitle")}
        />
      </div>
    );
  }

  return (
    <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4 p-4">
      {tasks.map((task) => {
        const assigneeLabel = task.assigneeId
          ? staffMap.get(task.assigneeId) || task.assigneeId
          : t("issues.unassigned_label");
        const st = (task.status || "").toUpperCase();
        const isTerminal = st === "RESOLVED" || st === "CLOSED";
        return (
          <Card
            key={task.id}
            className="p-4 border-border/60 bg-card flex flex-col justify-between gap-3 shadow-xs"
          >
            <div className="space-y-2.5">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <h4 className="text-xs font-semibold text-foreground truncate">{task.title}</h4>
                  <span className="text-[10px] font-mono text-muted-foreground">
                    {task.obsidianRef || task.referenceId || task.id.slice(0, 8)}
                  </span>
                </div>
                <Badge variant="secondary" className="text-[10px] font-mono shrink-0">
                  {task.status}
                </Badge>
              </div>

              <div className="flex items-center justify-between text-xs border-t border-border/40 pt-2">
                <span className="text-muted-foreground">{t("issues.assigned_technician")}</span>
                <span className="font-medium text-foreground truncate max-w-[160px]">
                  {assigneeLabel}
                </span>
              </div>
            </div>

            <div className="flex items-center justify-end gap-1.5 border-t border-border/40 pt-2.5">
              <Button size="sm" variant="outline" onClick={() => onViewFieldLogs(task)}>
                <MapPin className="size-3.5 mr-1" />
                {t("fieldOps.noc_logs_btn")}
              </Button>
              {canAssign && !isTerminal && (
                <Button size="sm" variant="outline" onClick={() => onOpenAssign(task)}>
                  <UserPlus className="size-3.5 mr-1" />
                  {t("issues.action_assign")}
                </Button>
              )}
              {canUpdate && !isTerminal && (
                <Button
                  size="sm"
                  variant="outline"
                  disabled={isStatusPending}
                  onClick={() => onResolve(task.id)}
                >
                  <CheckCircle2 className="size-3.5 mr-1" />
                  {t("issues.action_resolve")}
                </Button>
              )}
            </div>
          </Card>
        );
      })}
    </div>
  );
}

function formatCompactMeters(meters: number): string {
  return meters < 1000 ? `${Math.round(meters)} m` : `${(meters / 1000).toFixed(1)} km`;
}

export function AssignTechnicianDialog({
  target,
  staffOptions,
  liveLocations = [],
  selectedTechId,
  onSelectTech,
  isPending,
  onClose,
  onConfirm,
}: {
  target: DispatchedTask | null;
  staffOptions: OrgMemberOption[];
  liveLocations?: LiveTechnicianLocationDto[];
  selectedTechId: string;
  onSelectTech: (id: string) => void;
  isPending: boolean;
  onClose: () => void;
  onConfirm: () => void;
}) {
  const { t } = useTranslation();

  // Smart Nearest-Technician Ranking based on live GPS telemetry + Haversine distance
  const rankedOptions = React.useMemo(() => {
    const locByUserId = new Map<string, LiveTechnicianLocationDto>();
    liveLocations.forEach((loc) => locByUserId.set(loc.technicianUserId, loc));

    const hasTaskCoords =
      typeof target?.latitude === "number" && typeof target?.longitude === "number";

    return staffOptions
      .map((member) => {
        const value = member.userId || member.id;
        const live = locByUserId.get(value);
        const distanceMeters =
          live && hasTaskCoords
            ? computeHaversineMeters(
                target!.latitude!,
                target!.longitude!,
                live.latitude,
                live.longitude
              )
            : null;
        return { member, value, live, distanceMeters };
      })
      .sort((a, b) => {
        if (a.distanceMeters !== null && b.distanceMeters !== null) {
          return a.distanceMeters - b.distanceMeters;
        }
        if (a.live && !b.live) return -1;
        if (!a.live && b.live) return 1;
        return 0;
      });
  }, [liveLocations, staffOptions, target]);

  return (
    <Dialog open={Boolean(target)} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{t("issues.assign_modal_title")}</DialogTitle>
          <DialogDescription>{t("issues.assign_modal_desc")}</DialogDescription>
        </DialogHeader>

        <div className="space-y-3 py-2">
          <div className="rounded-md border border-border/60 bg-muted/20 p-2.5 text-xs">
            <div className="font-medium text-foreground">{target?.title}</div>
            <div className="font-mono text-[10px] text-muted-foreground mt-0.5">
              {target?.obsidianRef || target?.id}
            </div>
          </div>

          {liveLocations.length > 0 && (
            <div className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
              <Navigation className="size-3.5 text-foreground shrink-0" />
              <span>{t("fieldOps.noc_live_assign_nearest")}</span>
            </div>
          )}

          <div className="space-y-1.5">
            <Label className="text-xs">{t("issues.select_technician")}</Label>
            <Select value={selectedTechId} onValueChange={onSelectTech}>
              <SelectTrigger className="h-8 text-xs">
                <SelectValue placeholder={t("issues.select_technician_placeholder")} />
              </SelectTrigger>
              <SelectContent>
                {rankedOptions.map(({ member, value, live, distanceMeters }, index) => {
                  const baseLabel = member.fullName
                    ? `${member.fullName} (${member.email || member.roleName || "Staff"})`
                    : member.email || value;
                  const liveTag =
                    distanceMeters !== null
                      ? ` · ${index === 0 ? t("fieldOps.noc_live_nearest_badge", { dist: formatCompactMeters(distanceMeters) }) : formatCompactMeters(distanceMeters)}`
                      : live
                        ? ` · ${live.dutyStatus}`
                        : "";
                  return (
                    <SelectItem key={value} value={value} className="text-xs">
                      {baseLabel}
                      {liveTag}
                    </SelectItem>
                  );
                })}
              </SelectContent>
            </Select>
          </div>
        </div>

        <DialogFooter>
          <Button size="sm" variant="outline" onClick={onClose} disabled={isPending}>
            {t("common.cancel")}
          </Button>
          <Button size="sm" onClick={onConfirm} disabled={isPending || !selectedTechId}>
            {isPending && <Loader2 className="size-3.5 animate-spin mr-1.5" />}
            {t("issues.action_assign")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
