import { Link } from "@tanstack/react-router";
import {
  Box,
  Users,
  Layers,
  Network,
  ArrowRight,
  Server,
  Map,
  MapPin,
  RotateCcw,
} from "lucide-react";
import {
  Card,
  Button,
  Badge,
  cn,
} from "@k2net/ui";
import { type Project } from "../../hooks/useProjects";
import { useTranslation } from "@k2net/i18n";
import { getProjectStatusInfo } from "./project-utils";
import { ProjectActionMenu } from "./ProjectActionMenu";

export interface ProjectCardGridProps {
  projects: Project[];
  viewMode?: "grid" | "list";
  onDeleteProject?: (id: string) => void;
  onArchiveProject?: (id: string) => void;
  onUnarchiveProject?: (id: string) => void;
}

function ProjectCardItem({
  project,
  onDeleteProject,
  onArchiveProject,
  onUnarchiveProject,
}: {
  project: Project;
  onDeleteProject?: (id: string) => void;
  onArchiveProject?: (id: string) => void;
  onUnarchiveProject?: (id: string) => void;
}) {
  const { t, formatNumber } = useTranslation();
  const statusInfo = getProjectStatusInfo(project.status, t);
  const isArchived = project.status === "ARCHIVED";
  const oltCount = project.oltCount ?? 0;
  const popCount = project.popCount ?? 0;
  const oltHealthLabel = isArchived
    ? t("projects.archived_badge")
    : `${popCount} POP · ${oltCount} OLT`;

  return (
    <Card
      glowingEffect={!isArchived}
      className={cn(
        "group relative flex flex-col justify-between p-4 sm:p-4.5 border-border/60 bg-card transition-all duration-200",
        isArchived && "opacity-75 bg-muted/20 border-dashed border-border/80"
      )}
    >
      <div className="space-y-2.5">
        {/* Header Row */}
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <Link
              to="/project/$projectId/overview"
              params={{ projectId: project.id }}
              className="focus:outline-none focus-visible:ring-1 focus-visible:ring-primary rounded-lg shrink-0"
            >
              <div
                className={cn(
                  "flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border transition-colors cursor-pointer",
                  isArchived
                    ? "bg-muted/30 border-border/60 text-muted-foreground"
                    : "bg-muted/50 border-border/80 text-foreground/80 hover:bg-muted hover:text-foreground"
                )}
              >
                <Box className="size-4.5" />
              </div>
            </Link>
            <div className="min-w-0">
              <Link
                to="/project/$projectId/overview"
                params={{ projectId: project.id }}
                className="focus:outline-none focus-visible:ring-1 focus-visible:ring-primary rounded truncate block"
              >
                <h3
                  className={cn(
                    "text-xs sm:text-sm font-bold truncate transition-colors cursor-pointer",
                    isArchived
                      ? "text-muted-foreground hover:text-foreground"
                      : "text-foreground hover:text-primary"
                  )}
                >
                  {project.name}
                </h3>
              </Link>
              <div className="flex items-center gap-1.5 mt-0.5 flex-wrap">
                <span className="text-[10px] font-mono font-semibold px-1.5 py-0.2 rounded bg-muted/60 text-muted-foreground border border-border/60">
                  {project.code}
                </span>
                <span className="text-[11px] text-muted-foreground flex items-center gap-1 font-medium truncate max-w-[140px]">
                  <MapPin className="size-3 text-muted-foreground/70 shrink-0" />
                  <span className="truncate">{project.region || (project.slug ? `${project.slug} Region` : "Coverage Area")}</span>
                </span>
              </div>
            </div>
          </div>

          {/* Right Status Badge + Action Menu */}
          <div className="flex items-center gap-1 shrink-0">
            <Badge
              variant="outline"
              className={cn(
                "text-[9px] font-mono font-semibold uppercase tracking-wider px-1.5 py-0.2",
                statusInfo.badgeClass
              )}
            >
              {statusInfo.shortLabel}
            </Badge>
            <ProjectActionMenu
              project={project}
              onDeleteProject={onDeleteProject}
              onArchiveProject={onArchiveProject}
              onUnarchiveProject={onUnarchiveProject}
            />
          </div>
        </div>

        {/* Description */}
        <p className="text-[11px] text-muted-foreground line-clamp-2 min-h-[30px] leading-relaxed">
          {project.description || (isArchived ? t("projects.archived_read_only_hint") : "FTTH network infrastructure operational deployment area.")}
        </p>

        {/* Asset Metrics Grid */}
        <div className="grid grid-cols-2 gap-1.5 pt-2.5 border-groove-t">
          <div
            className="flex items-center gap-1.5 p-1.5 rounded-md bg-muted/30 border border-border/40 min-w-0"
            title={t("projects.stats_total_subscribers")}
          >
            <Users className="size-3.5 text-muted-foreground shrink-0" />
            <div className="text-[11px] truncate">
              <span className="font-mono font-bold text-foreground">
                {formatNumber(project.totalSubscribers || 0)}
              </span>{" "}
              <span className="text-muted-foreground text-[10px]">{t("projects.unit_subscribers")}</span>
            </div>
          </div>

          <div
            className="flex items-center gap-1.5 p-1.5 rounded-md bg-muted/30 border border-border/40 min-w-0"
            title={t("projects.stats_cable_length")}
          >
            <Network className="size-3.5 text-sky-400 shrink-0" />
            <div className="text-[11px] truncate">
              <span className="font-mono font-bold text-foreground">
                {(project.cableLengthKm || 0).toFixed(1)}
              </span>{" "}
              <span className="text-muted-foreground text-[10px]">{t("projects.unit_km_cable")}</span>
            </div>
          </div>

          <div
            className="flex items-center gap-1.5 p-1.5 rounded-md bg-muted/30 border border-border/40 min-w-0"
            title={t("gis.odc_odp_devices")}
          >
            <Layers className="size-3.5 text-amber-400 shrink-0" />
            <div className="text-[11px] truncate">
              <span className="font-mono font-bold text-foreground">
                {project.odcCount || 0}
              </span>{" "}
              <span className="text-muted-foreground text-[10px]">ODC</span> /{" "}
              <span className="font-mono font-bold text-foreground">
                {project.odpCount || 0}
              </span>{" "}
              <span className="text-muted-foreground text-[10px]">ODP</span>
            </div>
          </div>

          <div
            className="flex items-center gap-1.5 p-1.5 rounded-md bg-muted/30 border border-border/40 min-w-0"
            title={t("projects.col_olt_health")}
          >
            <Server className="size-3.5 text-muted-foreground shrink-0" />
            <div className="text-[11px] flex items-center gap-1.5 truncate">
              <span
                className={cn(
                  "size-2 rounded-full shrink-0",
                  isArchived ? "bg-muted-foreground/60" : "bg-primary"
                )}
              />
              <span className="font-mono font-bold text-foreground truncate">
                {oltHealthLabel}
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* Card Footer Actions */}
      <div className="flex items-center justify-between gap-1.5 pt-2.5 mt-2.5 border-groove-t">
        {isArchived ? (
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => onUnarchiveProject?.(project.id)}
            className="h-7 px-2.5 text-xs gap-1.5 font-medium border-border/80 bg-card hover:bg-accent text-primary cursor-pointer"
          >
            <RotateCcw className="size-3.5" />
            <span>{t("projects.restore_project")}</span>
          </Button>
        ) : (
          <Button
            asChild
            variant="outline"
            size="sm"
            className="h-7 px-2 text-xs gap-1 font-medium border-border/80 bg-card hover:bg-accent text-foreground cursor-pointer"
          >
            <Link
              to="/project/$projectId/infrastructure/topology"
              params={{ projectId: project.id }}
            >
              <Map className="size-3" />
              <span>{t("projects.open_map_editor")}</span>
            </Link>
          </Button>
        )}

        <Button
          asChild
          size="sm"
          className="h-7 px-2 text-xs gap-1 font-medium cursor-pointer shadow-xs"
        >
          <Link to="/project/$projectId/overview" params={{ projectId: project.id }}>
            <span>{t("projects.open_project")}</span>
            <ArrowRight className="size-3" />
          </Link>
        </Button>
      </div>
    </Card>
  );
}

function ProjectTableRowItem({
  project,
  onDeleteProject,
  onArchiveProject,
  onUnarchiveProject,
}: {
  project: Project;
  onDeleteProject?: (id: string) => void;
  onArchiveProject?: (id: string) => void;
  onUnarchiveProject?: (id: string) => void;
}) {
  const { t, formatNumber } = useTranslation();
  const statusInfo = getProjectStatusInfo(project.status, t);
  const isArchived = project.status === "ARCHIVED";
  const oltCount = project.oltCount ?? 0;
  const popCount = project.popCount ?? 0;
  const oltHealthLabel = isArchived
    ? t("projects.archived_badge")
    : `${popCount} POP · ${oltCount} OLT`;

  return (
    <Card
      className={cn(
        "p-3.5 border-border/80 bg-card transition-colors flex flex-col lg:flex-row lg:items-center justify-between gap-3",
        isArchived ? "opacity-75 bg-muted/10 border-dashed" : "hover:border-border"
      )}
    >
      <div className="flex items-center gap-3 min-w-0 flex-1">
        <Link
          to="/project/$projectId/overview"
          params={{ projectId: project.id }}
          className="focus:outline-none focus-visible:ring-1 focus-visible:ring-primary rounded-lg shrink-0"
        >
          <div
            className={cn(
              "flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border transition-colors cursor-pointer",
              isArchived
                ? "bg-muted/30 border-border/60 text-muted-foreground"
                : "bg-muted/50 border-border/80 text-foreground hover:bg-muted"
            )}
          >
            <Box className="size-4" />
          </div>
        </Link>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <Link
              to="/project/$projectId/overview"
              params={{ projectId: project.id }}
              className="text-xs font-semibold text-foreground hover:underline truncate"
            >
              {project.name}
            </Link>
            <Badge
              variant="outline"
              className={cn(
                "text-[10px] font-mono font-semibold uppercase tracking-wider px-1.5 py-0 h-4.5",
                statusInfo.badgeClass
              )}
            >
              {statusInfo.shortLabel}
            </Badge>
          </div>
          <div className="flex flex-wrap items-center gap-2 mt-1 text-[11px] text-muted-foreground">
            <span className="font-mono font-semibold px-1.5 py-0 rounded bg-muted/60 border border-border/60">
              {project.code}
            </span>
            <span className="inline-flex items-center gap-1 truncate">
              <MapPin className="size-3 shrink-0" />
              {project.region || project.slug || "—"}
            </span>
            <span className="inline-flex items-center gap-1.5 font-mono text-foreground">
              <span
                className={cn(
                  "size-1.5 rounded-full",
                  isArchived ? "bg-muted-foreground/60" : "bg-primary"
                )}
              />
              {oltHealthLabel}
            </span>
          </div>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between lg:justify-end gap-4 shrink-0">
        <div className="flex items-center gap-3 text-xs font-mono">
          <span className="inline-flex items-center gap-1 text-foreground" title={t("projects.stats_total_subscribers")}>
            <Users className="size-3.5 text-muted-foreground" />
            {formatNumber(project.totalSubscribers || 0)}
          </span>
          <span className="inline-flex items-center gap-1 text-foreground" title={t("projects.stats_cable_length")}>
            <Network className="size-3.5 text-muted-foreground" />
            {(project.cableLengthKm || 0).toFixed(1)} km
          </span>
          <span className="inline-flex items-center gap-1 text-muted-foreground" title={t("gis.odc_odp_devices")}>
            <Layers className="size-3.5" />
            {project.odcCount || 0}/{project.odpCount || 0}
          </span>
        </div>

        <div className="flex items-center gap-1.5">
          {isArchived ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => onUnarchiveProject?.(project.id)}
              className="h-7 px-2.5 text-xs gap-1 font-medium border-border/80 bg-card hover:bg-accent text-primary cursor-pointer"
            >
              <RotateCcw className="size-3.5" />
              <span>{t("projects.restore_project")}</span>
            </Button>
          ) : (
            <Button
              asChild
              variant="outline"
              size="sm"
              className="h-7 px-2.5 text-xs gap-1 font-medium border-border/80 bg-card hover:bg-accent text-foreground cursor-pointer"
            >
              <Link
                to="/project/$projectId/infrastructure/topology"
                params={{ projectId: project.id }}
              >
                <Map className="size-3.5" />
                <span className="hidden sm:inline">{t("projects.open_map_editor")}</span>
              </Link>
            </Button>
          )}

          <Button
            asChild
            size="sm"
            className="h-7 px-2.5 text-xs gap-1 font-medium cursor-pointer shadow-xs"
          >
            <Link to="/project/$projectId/overview" params={{ projectId: project.id }}>
              <span>{t("projects.open_project")}</span>
              <ArrowRight className="size-3.5" />
            </Link>
          </Button>

          <ProjectActionMenu
            project={project}
            onDeleteProject={onDeleteProject}
            onArchiveProject={onArchiveProject}
            onUnarchiveProject={onUnarchiveProject}
            compact
          />
        </div>
      </div>
    </Card>
  );
}

export function ProjectCardGrid({
  projects,
  viewMode = "grid",
  onDeleteProject,
  onArchiveProject,
  onUnarchiveProject,
}: ProjectCardGridProps) {
  if (viewMode === "list") {
    return (
      <div className="flex flex-col gap-2.5">
        {projects.map((project) => (
          <ProjectTableRowItem
            key={project.id}
            project={project}
            onDeleteProject={onDeleteProject}
            onArchiveProject={onArchiveProject}
            onUnarchiveProject={onUnarchiveProject}
          />
        ))}
      </div>
    );
  }

  return (
    <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3.5">
      {projects.map((project) => (
        <ProjectCardItem
          key={project.id}
          project={project}
          onDeleteProject={onDeleteProject}
          onArchiveProject={onArchiveProject}
          onUnarchiveProject={onUnarchiveProject}
        />
      ))}
    </div>
  );
}
