import { useState, useMemo } from "react";
import { Trash2 } from "lucide-react";
import {
  Button,
  EnterpriseCommandCenterShell,
  EnterpriseToolbar,
} from "@k2net/ui";
import { useTranslation } from "@k2net/i18n";
import { useTrashCan, type TrashItem } from "@/hooks/useTrashCan";
import { PermissionGuard } from "@/hooks/use-permissions";
import { TrashKpiCards } from "@/components/system/trash/trash-kpi-cards";
import { TrashTable } from "@/components/system/trash/trash-table";
import { TrashDialogs } from "@/components/system/trash/trash-dialogs";

export default function TrashCanPage() {
  const { t } = useTranslation();
  const [selectedCategory, setSelectedCategory] = useState<string>("all");
  const [searchQuery, setSearchQuery] = useState<string>("");
  const [compactView, setCompactView] = useState<boolean>(false);
  const [activeItemToDelete, setActiveItemToDelete] =
    useState<TrashItem | null>(null);
  const [activeItemToRestore, setActiveItemToRestore] =
    useState<TrashItem | null>(null);
  const [showEmptyConfirm, setShowEmptyConfirm] = useState<boolean>(false);
  const [isProcessing, setIsProcessing] = useState<boolean>(false);

  const {
    items,
    stats,
    loading,
    refresh,
    restoreItem,
    permanentDelete,
    emptyTrash,
  } = useTrashCan(selectedCategory, searchQuery);

  const categoryTabs = useMemo(
    () => [
      { id: "all", label: t("common.trash_tab_all"), count: stats.total },
      {
        id: "organizations",
        label: t("common.trash_tab_organizations"),
        count: stats.organizations,
      },
      {
        id: "projects",
        label: t("common.trash_tab_projects"),
        count: stats.projects,
      },
      { id: "tasks", label: t("common.trash_tab_tasks"), count: stats.tasks },
      {
        id: "assets",
        label: t("common.trash_tab_assets"),
        count: stats.networkAssets,
      },
      {
        id: "documents",
        label: t("common.trash_tab_documents"),
        count: stats.documents,
      },
    ],
    [stats, t]
  );

  const handleConfirmRestore = async () => {
    if (!activeItemToRestore) return;
    setIsProcessing(true);
    await restoreItem(
      activeItemToRestore.type,
      activeItemToRestore.id,
      activeItemToRestore.name
    );
    setIsProcessing(false);
    setActiveItemToRestore(null);
  };

  const handleConfirmPermanentDelete = async () => {
    if (!activeItemToDelete) return;
    setIsProcessing(true);
    await permanentDelete(
      activeItemToDelete.type,
      activeItemToDelete.id,
      activeItemToDelete.name
    );
    setIsProcessing(false);
    setActiveItemToDelete(null);
  };

  const handleConfirmEmptyTrash = async () => {
    setIsProcessing(true);
    await emptyTrash(selectedCategory);
    setIsProcessing(false);
    setShowEmptyConfirm(false);
  };

  const hasActiveFilters = Boolean(
    searchQuery.trim() || selectedCategory !== "all"
  );

  return (
    <>
      <EnterpriseCommandCenterShell
        icon={<Trash2 className="h-5 w-5 text-destructive" />}
        title={t("common.trash_title")}
        description={t("common.trash_subtitle")}
        compactView={compactView}
        metaChips={[
          { label: t("common.trash_kpi_total"), count: stats.total },
          {
            label: t("common.trash_tab_organizations"),
            count: stats.organizations,
          },
          {
            label: t("common.trash_tab_documents"),
            count: stats.documents,
            variant: "muted",
          },
        ]}
        kpiGrid={<TrashKpiCards stats={stats} loading={loading} />}
        toolbar={
          <div className="flex flex-col gap-2.5 w-full">
            <EnterpriseToolbar
              searchValue={searchQuery}
              onSearchChange={setSearchQuery}
              searchPlaceholder={t("common.trash_search_placeholder")}
              clearSearchLabel={t("common.clear_search")}
              hasActiveFilters={hasActiveFilters}
              onResetFilters={() => {
                setSearchQuery("");
                setSelectedCategory("all");
              }}
              resetLabel={t("common.reset")}
              compactView={compactView}
              onToggleCompactView={() => setCompactView((v) => !v)}
              compactViewLabel={
                compactView
                  ? t("common.show_kpi_strip")
                  : t("common.hide_kpi_strip")
              }
              onRefresh={refresh}
              isRefreshing={loading}
              refreshLabel={t("common.refresh")}
              primaryAction={
                stats.total > 0 ? (
                  <PermissionGuard permission="system.trash.manage">
                    <Button
                      variant="destructive"
                      size="sm"
                      onClick={() => setShowEmptyConfirm(true)}
                      className="h-7 px-2.5 text-xs font-medium gap-1.5 cursor-pointer"
                    >
                      <Trash2 className="size-3.5" />
                      {t("common.trash_empty_action")}
                    </Button>
                  </PermissionGuard>
                ) : undefined
              }
            />

            <div className="flex items-center gap-1 overflow-x-auto">
              <div className="inline-flex items-center rounded-md border border-border/80 bg-card p-0.5 shrink-0">
                {categoryTabs.map((tab) => {
                  const isActive = selectedCategory === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setSelectedCategory(tab.id)}
                      className={`px-2.5 py-1 text-xs font-medium rounded-sm transition-colors whitespace-nowrap flex items-center gap-1.5 cursor-pointer ${
                        isActive
                          ? "bg-foreground text-background shadow-2xs font-semibold"
                          : "text-muted-foreground hover:text-foreground"
                      }`}
                    >
                      <span>{tab.label}</span>
                      <span
                        className={`px-1.5 py-0.2 rounded-full text-[10px] font-mono ${
                          isActive
                            ? "bg-background/20 text-background"
                            : "bg-muted text-muted-foreground"
                        }`}
                      >
                        {tab.count}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        }
      >
        <TrashTable
          items={items}
          loading={loading}
          onRestoreClick={(item) => setActiveItemToRestore(item)}
          onDeleteClick={(item) => setActiveItemToDelete(item)}
        />
      </EnterpriseCommandCenterShell>

      <TrashDialogs
        activeItemToRestore={activeItemToRestore}
        onCloseRestore={() => setActiveItemToRestore(null)}
        onConfirmRestore={handleConfirmRestore}
        activeItemToDelete={activeItemToDelete}
        onCloseDelete={() => setActiveItemToDelete(null)}
        onConfirmDelete={handleConfirmPermanentDelete}
        showEmptyConfirm={showEmptyConfirm}
        onCloseEmptyConfirm={() => setShowEmptyConfirm(false)}
        onConfirmEmptyTrash={handleConfirmEmptyTrash}
        isProcessing={isProcessing}
        totalStats={stats.total}
      />
    </>
  );
}
