import * as React from "react";
import { Link } from "@tanstack/react-router";
import type { ColumnDef } from "@tanstack/react-table";
import {
  ArrowRight,
  Box,
  Layers,
  Map,
  MapPin,
  Network,
  RotateCcw,
  Users,
} from "lucide-react";
import {
  Badge,
  Button,
  DataTable,
  DataTableColumnHeader,
  cn,
} from "@k2net/ui";
import { useTranslation } from "@k2net/i18n";
import { type Project } from "../../hooks/useProjects";
import { getProjectStatusInfo } from "./project-utils";
import { ProjectActionMenu } from "./ProjectActionMenu";

interface ProjectTableViewProps {
  projects: Project[];
  isLoading: boolean;
  emptyAction?: React.ReactNode;
  emptyDescription?: string;
  onDeleteProject?: (id: string) => void;
  onArchiveProject?: (id: string) => void;
  onUnarchiveProject?: (id: string) => void;
}

export function ProjectTableView({
  projects,
  isLoading,
  emptyAction,
  emptyDescription,
  onDeleteProject,
  onArchiveProject,
  onUnarchiveProject,
}: ProjectTableViewProps) {
  const { t, formatNumber } = useTranslation();

  const columns = React.useMemo<ColumnDef<Project>[]>(
    () => [
      {
        accessorKey: "name",
        header: ({ column }) => (
          <DataTableColumnHeader
            column={column}
            title={t("projects.col_project_region")}
          />
        ),
        cell: ({ row }) => {
          const project = row.original;
          return (
            <div className="flex items-center gap-2.5 min-w-0 max-w-[300px]">
              <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-border/80 bg-muted/40 text-foreground">
                <Box className="size-3.5" />
              </div>
              <div className="min-w-0">
                <Link
                  to="/project/$projectId/overview"
                  params={{ projectId: project.id }}
                  className="text-xs font-semibold text-foreground hover:underline truncate block"
                >
                  {project.name}
                </Link>
                <div className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
                  <span className="font-mono uppercase">{project.code || "—"}</span>
                  <span>·</span>
                  <span className="inline-flex items-center gap-0.5 truncate">
                    <MapPin className="size-3 shrink-0" />
                    {project.region || project.slug || "—"}
                  </span>
                </div>
              </div>
            </div>
          );
        },
      },
      {
        accessorKey: "status",
        header: ({ column }) => (
          <DataTableColumnHeader column={column} title={t("projects.col_status")} />
        ),
        cell: ({ row }) => {
          const info = getProjectStatusInfo(row.original.status, t);
          return (
            <Badge
              variant="outline"
              className={cn(
                "text-[10px] font-mono font-semibold uppercase tracking-wider px-1.5 py-0 h-5",
                info.badgeClass
              )}
            >
              {info.shortLabel}
            </Badge>
          );
        },
      },
      {
        accessorKey: "oltCount",
        header: ({ column }) => (
          <DataTableColumnHeader
            column={column}
            title={t("projects.col_olt_health")}
          />
        ),
        cell: ({ row }) => {
          const project = row.original;
          const isArchived = project.status === "ARCHIVED";
          const label = isArchived
            ? t("projects.archived_badge")
            : `${project.oltCount || 0} OLT ${t("projects.olt_online")}`;
          return (
            <div className="flex items-center gap-2">
              <span
                className={cn(
                  "size-2 rounded-full shrink-0",
                  isArchived ? "bg-muted-foreground/50" : "bg-primary"
                )}
              />
              <span className="font-mono text-xs text-foreground">{label}</span>
            </div>
          );
        },
      },
      {
        accessorKey: "totalSubscribers",
        header: ({ column }) => (
          <DataTableColumnHeader
            column={column}
            title={t("projects.col_network_metrics")}
          />
        ),
        cell: ({ row }) => {
          const project = row.original;
          return (
            <div className="flex flex-wrap items-center gap-3 text-xs font-mono">
              <span
                className="inline-flex items-center gap-1 text-foreground"
                title={t("projects.stats_total_subscribers")}
              >
                <Users className="size-3 text-muted-foreground" />
                {formatNumber(project.totalSubscribers || 0)}
              </span>
              <span
                className="inline-flex items-center gap-1 text-foreground"
                title={t("projects.stats_cable_length")}
              >
                <Network className="size-3 text-muted-foreground" />
                {(project.cableLengthKm || 0).toFixed(1)} km
              </span>
              <span
                className="inline-flex items-center gap-1 text-muted-foreground"
                title={t("gis.odc_odp_devices")}
              >
                <Layers className="size-3" />
                {project.odcCount || 0}/{project.odpCount || 0}
              </span>
            </div>
          );
        },
      },
      {
        id: "actions",
        header: () => (
          <div className="text-right">{t("projects.col_actions")}</div>
        ),
        enableSorting: false,
        cell: ({ row }) => {
          const project = row.original;
          const isArchived = project.status === "ARCHIVED";
          return (
            <div className="flex items-center justify-end gap-1.5">
              {isArchived ? (
                <Button
                  type="button"
                  variant="outline"
                  size="xs"
                  onClick={() => onUnarchiveProject?.(project.id)}
                  className="h-6 px-2 text-[11px] gap-1 font-medium border-border/80 bg-card hover:bg-accent text-primary cursor-pointer"
                >
                  <RotateCcw className="size-3" />
                  <span className="hidden xl:inline">
                    {t("projects.restore_project")}
                  </span>
                </Button>
              ) : (
                <Button
                  asChild
                  variant="outline"
                  size="xs"
                  className="h-6 px-2 text-[11px] gap-1 font-medium border-border/80 bg-card hover:bg-accent text-foreground cursor-pointer"
                >
                  <Link
                    to="/project/$projectId/infrastructure/topology"
                    params={{ projectId: project.id }}
                  >
                    <Map className="size-3" />
                    <span className="hidden xl:inline">
                      {t("projects.open_map_editor")}
                    </span>
                  </Link>
                </Button>
              )}
              <Button
                asChild
                size="xs"
                className="h-6 px-2 text-[11px] gap-1 font-medium cursor-pointer shadow-xs"
              >
                <Link
                  to="/project/$projectId/overview"
                  params={{ projectId: project.id }}
                >
                  <span>{t("projects.open_project")}</span>
                  <ArrowRight className="size-3" />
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
          );
        },
      },
    ],
    [t, formatNumber, onDeleteProject, onArchiveProject, onUnarchiveProject]
  );

  return (
    <DataTable
      columns={columns}
      data={projects}
      isLoading={isLoading}
      density="compact"
      showPagination={projects.length > 15}
      pageSize={15}
      containerClassName="border-0 rounded-none shadow-none bg-transparent"
      emptyState={{
        icon: <Box className="size-6 text-muted-foreground/70" />,
        title: t("gis.no_projects_found"),
        description: emptyDescription,
        action: emptyAction,
      }}
    />
  );
}
