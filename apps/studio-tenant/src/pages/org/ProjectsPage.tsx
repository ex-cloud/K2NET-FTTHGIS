import * as React from "react";
import { Box, Layers, Network, Plus, Users } from "lucide-react";
import {
  Button,
  EmptyState,
  EnterpriseDataShell,
  EnterpriseKpiGrid,
  EnterpriseToolbar,
  PageHero,
  PageLayout,
  RichKpiCard,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  useViewMode,
} from "@k2net/ui";
import { useNavigate } from "@tanstack/react-router";
import { useTranslation } from "@k2net/i18n";
import { useProjects, type Project } from "../../hooks/useProjects";
import { useTenantSubscription } from "../../hooks/useTenantSubscription";
import { usePermissions } from "../../hooks/use-permissions";
import { ProjectUsageWidget } from "../../components/project/ProjectUsageWidget";
import { ProjectCardGrid } from "../../components/project/ProjectCardGrid";
import { ProjectTableView } from "../../components/project/ProjectTableView";
import { ProjectCreateWizard } from "../../components/project/ProjectCreateWizard";
import { ProjectActionDialogs } from "../../components/project/ProjectActionDialogs";
import { TenantFeatureUpgradeModal } from "../../components/system/TenantFeatureUpgradeModal";

type SortOption = "updatedAt" | "subscribers" | "cableLength" | "name";
type StatusFilter = "ALL" | "ACTIVE" | "ARCHIVED";

export function ProjectsPage() {
  const { t, formatNumber } = useTranslation();
  const navigate = useNavigate();
  const { canAccess } = usePermissions();
  const hasCreatePermission = canAccess("projects.create");
  const hasArchivePermission = canAccess("projects.archive");
  const hasDeletePermission = canAccess("projects.delete");

  const {
    projects,
    isLoading,
    refetch,
    deleteProject,
    archiveProject,
    unarchiveProject,
  } = useProjects();

  const {
    canCreateProject,
    canArchiveProject,
    usedProjects,
    maxProjects,
    archivedProjects,
    maxArchivedProjects,
    tier,
    isTrialExpired,
    status,
  } = useTenantSubscription();

  const [createModalOpen, setCreateModalOpen] = React.useState(false);
  const [upgradeModalOpen, setUpgradeModalOpen] = React.useState(false);
  const [upgradeModalType, setUpgradeModalType] = React.useState<
    "active_quota" | "archive_quota" | "trial"
  >("active_quota");

  const [restoreConfirmProject, setRestoreConfirmProject] = React.useState<Project | null>(null);
  const [archiveConfirmProject, setArchiveConfirmProject] = React.useState<Project | null>(null);
  const [deleteConfirmProject, setDeleteConfirmProject] = React.useState<Project | null>(null);
  const [isProcessingAction, setIsProcessingAction] = React.useState(false);

  const [searchQuery, setSearchQuery] = React.useState("");
  const [statusFilter, setStatusFilter] = React.useState<StatusFilter>("ALL");
  const [sortBy, setSortBy] = React.useState<SortOption>("updatedAt");
  const [compactView, setCompactView] = React.useState(false);

  const [viewMode, setViewMode] = useViewMode({
    storageKey: "k2net:tenant:projects:view",
    defaultMode: "grid",
    allowedModes: ["grid", "list", "table"] as const,
  });

  const stats = React.useMemo(() => {
    let active = 0;
    let archived = 0;
    let subscribers = 0;
    let cableKm = 0;
    let odc = 0;
    let odp = 0;
    for (const p of projects) {
      if (p.status === "ARCHIVED") archived += 1;
      else active += 1;
      subscribers += p.totalSubscribers || 0;
      cableKm += p.cableLengthKm || 0;
      odc += p.odcCount || 0;
      odp += p.odpCount || 0;
    }
    return { active, archived, subscribers, cableKm, odc, odp };
  }, [projects]);

  const filteredAndSortedProjects = React.useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const filtered = projects.filter((p) => {
      const matchQuery =
        !q ||
        (p.name || "").toLowerCase().includes(q) ||
        (p.code || "").toLowerCase().includes(q) ||
        (p.region || "").toLowerCase().includes(q) ||
        (p.description || "").toLowerCase().includes(q);
      const matchStatus =
        statusFilter === "ALL" ||
        (statusFilter === "ACTIVE" && p.status !== "ARCHIVED") ||
        (statusFilter === "ARCHIVED" && p.status === "ARCHIVED");
      return matchQuery && matchStatus;
    });

    return filtered.sort((a: Project, b: Project) => {
      if (sortBy === "subscribers") return (b.totalSubscribers || 0) - (a.totalSubscribers || 0);
      if (sortBy === "cableLength") return (b.cableLengthKm || 0) - (a.cableLengthKm || 0);
      if (sortBy === "name") return (a.name || "").localeCompare(b.name || "");
      return (
        new Date(b.updatedAt || b.createdAt || 0).getTime() -
        new Date(a.updatedAt || a.createdAt || 0).getTime()
      );
    });
  }, [projects, searchQuery, statusFilter, sortBy]);

  const hasActiveFilters =
    Boolean(searchQuery.trim()) || statusFilter !== "ALL" || sortBy !== "updatedAt";

  const handleOpenCreateProject = () => {
    if (isTrialExpired || status === "TRIAL_EXPIRED") {
      setUpgradeModalType("trial");
      setUpgradeModalOpen(true);
      return;
    }
    if (!canCreateProject) {
      setUpgradeModalType("active_quota");
      setUpgradeModalOpen(true);
      return;
    }
    setCreateModalOpen(true);
  };

  const handleRequestRestore = (id: string) => {
    const target = projects.find((p) => p.id === id);
    if (!target) return;
    if (!canCreateProject) {
      setUpgradeModalType("active_quota");
      setUpgradeModalOpen(true);
      return;
    }
    setRestoreConfirmProject(target);
  };

  const handleConfirmRestore = async () => {
    if (!restoreConfirmProject) return;
    setIsProcessingAction(true);
    try {
      await unarchiveProject(restoreConfirmProject.id);
      setRestoreConfirmProject(null);
    } catch (err: unknown) {
      setRestoreConfirmProject(null);
      const isQuotaError =
        (err && typeof err === "object" && "status" in err && (err as { status: number }).status === 409) ||
        !canCreateProject;
      if (isQuotaError) {
        setUpgradeModalType("active_quota");
        setUpgradeModalOpen(true);
      }
    } finally {
      setIsProcessingAction(false);
    }
  };

  const handleRequestArchive = (id: string) => {
    const target = projects.find((p) => p.id === id);
    if (!target) return;
    if (!canArchiveProject) {
      setUpgradeModalType("archive_quota");
      setUpgradeModalOpen(true);
      return;
    }
    setArchiveConfirmProject(target);
  };

  const handleConfirmArchive = async () => {
    if (!archiveConfirmProject) return;
    setIsProcessingAction(true);
    try {
      await archiveProject(archiveConfirmProject.id);
      setArchiveConfirmProject(null);
    } catch {
      setArchiveConfirmProject(null);
    } finally {
      setIsProcessingAction(false);
    }
  };

  const handleRequestDelete = (id: string) => {
    const target = projects.find((p) => p.id === id);
    if (target) setDeleteConfirmProject(target);
  };

  const handleConfirmDelete = async () => {
    if (!deleteConfirmProject) return;
    setIsProcessingAction(true);
    try {
      await deleteProject(deleteConfirmProject.id);
      setDeleteConfirmProject(null);
    } finally {
      setIsProcessingAction(false);
    }
  };

  const createActionButton = hasCreatePermission ? (
    <Button
      size="sm"
      onClick={handleOpenCreateProject}
      className="h-7 px-2.5 text-xs font-medium gap-1.5 shadow-xs cursor-pointer"
    >
      <Plus className="size-3.5" />
      <span>{t("gis.create_project")}</span>
    </Button>
  ) : undefined;

  return (
    <PageLayout variant="workspace" spaceY="space-y-5">
      <PageHero
        bordered={false}
        className="pb-0"
        title={t("projects.project_list_label")}
        icon={Box}
        subtitle={t("projects.overview_subtitle")}
        meta={
          <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground font-medium">
            <span>
              <strong className="font-mono text-foreground">{stats.active}</strong>{" "}
              {t("projects.tab_active")}
            </span>
            <span className="text-muted-foreground/40">/</span>
            <span>
              <strong className="font-mono text-foreground">{stats.archived}</strong>{" "}
              {t("projects.tab_archived")}
            </span>
            <span className="text-muted-foreground/40">/</span>
            <span>
              <strong className="font-mono text-foreground">
                {usedProjects}/{maxProjects}
              </strong>{" "}
              {t("projects.project_capacity")}
            </span>
          </div>
        }
      />

      {/* Responsive 2-Column Layout: Left = KPI + EnterpriseDataShell, Right = Compact Quota Usage Widget */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        <div className="lg:col-span-8 xl:col-span-9 space-y-4 min-w-0">
          {!compactView && (
            <EnterpriseKpiGrid columns={4}>
              <RichKpiCard
                title={t("projects.active_project")}
                icon={<Box className="size-3.5" />}
                value={isLoading ? "..." : stats.active}
                subValue={`${usedProjects}/${maxProjects}`}
                description={`${tier.toUpperCase()} · ${stats.archived} ${t("projects.tab_archived")}`}
              />
              <RichKpiCard
                title={t("projects.stats_total_subscribers")}
                icon={<Users className="size-3.5" />}
                value={isLoading ? "..." : formatNumber(stats.subscribers)}
                description={t("projects.unit_subscribers")}
              />
              <RichKpiCard
                title={t("projects.stats_cable_length")}
                icon={<Network className="size-3.5" />}
                value={isLoading ? "..." : `${stats.cableKm.toFixed(1)} km`}
                description={t("projects.unit_km_cable")}
              />
              <RichKpiCard
                title={t("gis.odc_odp_devices")}
                icon={<Layers className="size-3.5" />}
                value={isLoading ? "..." : `${stats.odc} / ${stats.odp}`}
                description={`${t("projects.stats_odc_count")} / ${t("projects.stats_odp_count")}`}
              />
            </EnterpriseKpiGrid>
          )}

          <EnterpriseDataShell
            className="flex-none"
            toolbar={
              <EnterpriseToolbar
                searchValue={searchQuery}
                onSearchChange={setSearchQuery}
                searchPlaceholder={t("gis.search_projects")}
                clearSearchLabel={t("common.clear_search")}
                hasActiveFilters={hasActiveFilters}
                onResetFilters={() => {
                  setSearchQuery("");
                  setStatusFilter("ALL");
                  setSortBy("updatedAt");
                }}
                resetLabel={t("common.reset")}
                compactView={compactView}
                onToggleCompactView={() => setCompactView((v) => !v)}
                compactViewLabel={
                  compactView ? t("common.show_kpi_strip") : t("common.hide_kpi_strip")
                }
                viewMode={viewMode}
                onViewModeChange={setViewMode}
                viewModes={["grid", "list", "table"] as const}
                onRefresh={() => void refetch()}
                isRefreshing={isLoading}
                refreshLabel={t("gis.refresh_projects")}
                filters={
                  <>
                    <Select
                      value={statusFilter}
                      onValueChange={(val) => setStatusFilter(val as StatusFilter)}
                    >
                      <SelectTrigger className="h-7 text-xs w-[130px] bg-card border-border/80">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent className="bg-popover border-border text-foreground text-xs">
                        <SelectItem value="ALL">
                          {t("projects.tab_all")} ({projects.length})
                        </SelectItem>
                        <SelectItem value="ACTIVE">
                          {t("projects.tab_active")} ({stats.active})
                        </SelectItem>
                        <SelectItem value="ARCHIVED">
                          {t("projects.tab_archived")} ({stats.archived})
                        </SelectItem>
                      </SelectContent>
                    </Select>

                    <Select value={sortBy} onValueChange={(val) => setSortBy(val as SortOption)}>
                      <SelectTrigger className="h-7 text-xs w-[155px] bg-card border-border/80">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent className="bg-popover border-border text-foreground text-xs">
                        <SelectItem value="updatedAt">{t("projects.sort_last_modified")}</SelectItem>
                        <SelectItem value="subscribers">{t("projects.sort_subscribers")}</SelectItem>
                        <SelectItem value="cableLength">{t("projects.sort_cable_length")}</SelectItem>
                        <SelectItem value="name">{t("projects.sort_name")}</SelectItem>
                      </SelectContent>
                    </Select>
                  </>
                }
                primaryAction={createActionButton}
              />
            }
          >
            {viewMode === "table" ? (
              <ProjectTableView
                projects={filteredAndSortedProjects}
                isLoading={isLoading}
                emptyDescription={
                  searchQuery ? t("gis.no_projects_search_desc") : t("gis.no_projects_empty_desc")
                }
                emptyAction={createActionButton}
                onDeleteProject={hasDeletePermission ? handleRequestDelete : undefined}
                onArchiveProject={hasArchivePermission ? handleRequestArchive : undefined}
                onUnarchiveProject={hasArchivePermission ? handleRequestRestore : undefined}
              />
            ) : isLoading ? (
              <div className="flex h-48 w-full items-center justify-center">
                <div className="flex flex-col items-center gap-2">
                  <div className="h-7 w-7 animate-spin rounded-full border-2 border-primary border-t-transparent" />
                  <span className="text-xs font-mono text-muted-foreground">
                    {t("gis.loading_projects")}
                  </span>
                </div>
              </div>
            ) : filteredAndSortedProjects.length > 0 ? (
              <div className="p-4">
                <ProjectCardGrid
                  projects={filteredAndSortedProjects}
                  viewMode={viewMode}
                  onDeleteProject={hasDeletePermission ? handleRequestDelete : undefined}
                  onArchiveProject={hasArchivePermission ? handleRequestArchive : undefined}
                  onUnarchiveProject={hasArchivePermission ? handleRequestRestore : undefined}
                />
              </div>
            ) : (
              <div className="p-6">
                <EmptyState
                  icon={<Box className="size-6 text-muted-foreground/80" />}
                  title={t("gis.no_projects_found")}
                  description={
                    searchQuery ? t("gis.no_projects_search_desc") : t("gis.no_projects_empty_desc")
                  }
                  action={createActionButton}
                />
              </div>
            )}
          </EnterpriseDataShell>
        </div>

        {/* Right Column: Compact Plan Quota Usage Widget (separate from project list/table) */}
        <div className="lg:col-span-4 xl:col-span-3 min-w-0">
          <ProjectUsageWidget projects={projects} />
        </div>
      </div>

      <ProjectCreateWizard open={createModalOpen} onOpenChange={setCreateModalOpen} />

      <ProjectActionDialogs
        restoreProject={restoreConfirmProject}
        archiveProject={archiveConfirmProject}
        deleteProject={deleteConfirmProject}
        isProcessing={isProcessingAction}
        onCloseRestore={() => setRestoreConfirmProject(null)}
        onCloseArchive={() => setArchiveConfirmProject(null)}
        onCloseDelete={() => setDeleteConfirmProject(null)}
        onConfirmRestore={handleConfirmRestore}
        onConfirmArchive={handleConfirmArchive}
        onConfirmDelete={handleConfirmDelete}
      />

      <TenantFeatureUpgradeModal
        open={upgradeModalOpen}
        onOpenChange={setUpgradeModalOpen}
        featureName={
          upgradeModalType === "trial"
            ? t("projects.trial_expired")
            : upgradeModalType === "archive_quota"
            ? t("projects.archived_projects_usage")
            : t("projects.project_capacity")
        }
        featureDescription={
          upgradeModalType === "trial"
            ? t("projects.trial_expired_desc")
            : upgradeModalType === "archive_quota"
            ? t("projects.archive_quota_exceeded_desc", {
                used: archivedProjects,
                max: maxArchivedProjects,
                tier: tier.toUpperCase(),
              })
            : t("projects.quota_exceeded_desc", {
                used: usedProjects,
                max: maxProjects,
                tier: tier.toUpperCase(),
              })
        }
        onUpgradeClick={() => navigate({ to: "/billing" })}
      />
    </PageLayout>
  );
}
