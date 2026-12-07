import * as React from "react";
import {
  EnterpriseCommandCenterShell,
  EnterpriseToolbar,
  useViewMode,
  Button,
  toast,
} from "@k2net/ui";
import { useTranslation } from "@k2net/i18n";
import {
  Boxes,
  Plus,
  FlaskConical,
  Network,
} from "lucide-react";
import { useSearchParams, useRouter } from "@/lib/navigation-compat";
import {
  usePlatformPackages,
  usePackageKpiOverview,
  useCreatePackage,
  useUpdatePackage,
  useTogglePublishPackage,
  useGrantPackage,
  type PlatformPackageItem,
  type PackageCategory,
  type CreatePackagePayload,
  type UpdatePackagePayload,
  type GrantPackagePayload,
} from "@/hooks/usePlatformPackages";
import { PackageKpiCards } from "@/components/packages/PackageKpiCards";
import { PackageCatalogGrid } from "@/components/packages/PackageCatalogGrid";
import { EditPackageModal } from "@/components/packages/EditPackageModal";
import { GrantPackageModal } from "@/components/packages/GrantPackageModal";
import { DependencyMatrixModal } from "@/components/packages/DependencyMatrixModal";

const CATEGORIES: PackageCategory[] = [
  "TELEMETRY",
  "FIELD_OPS",
  "INTEGRATION",
  "CAPACITY_BOOSTER",
  "SECURITY_GOV",
  "SPATIAL_AI",
  "WHITE_LABEL",
  "DISASTER_RECOVERY",
  "COMPLIANCE_ROW",
  "CONTRACTOR_OPS",
  "SALES_EXPANSION",
  "IOT_SENSORS",
];

export default function PackagesPage() {
  const { t } = useTranslation();
  const searchParams = useSearchParams();
  const router = useRouter();

  const urlCategory = searchParams.get("category") || "";
  const urlStatus = searchParams.get("status") || "";
  const urlLifecycle = searchParams.get("lifecycle") || "";
  const urlAction = searchParams.get("action") || "";
  const urlView = searchParams.get("view") || "";

  const [searchQuery, setSearchQuery] = React.useState("");
  const [compactView, setCompactView] = React.useState(false);

  const [viewMode, setViewMode] = useViewMode({
    storageKey: "k2net_view_catalog_packages",
    defaultMode: "card",
    allowedModes: ["card", "table"] as const,
  });

  // Modals state
  const [editModalOpen, setEditModalOpen] = React.useState(false);
  const [packageToEdit, setPackageToEdit] =
    React.useState<PlatformPackageItem | null>(null);
  const [grantModalOpen, setGrantModalOpen] = React.useState(
    urlAction === "grant"
  );
  const [matrixModalOpen, setMatrixModalOpen] = React.useState(
    urlView === "rules"
  );
  const [selectedForGrant, setSelectedForGrant] =
    React.useState<PlatformPackageItem | null>(null);

  React.useEffect(() => {
    if (urlAction === "grant") {
      setGrantModalOpen(true);
    }
    if (urlView === "rules") {
      setMatrixModalOpen(true);
    }
  }, [urlAction, urlView]);

  // Queries
  const {
    data: packages = [],
    isLoading: isPackagesLoading,
    isFetching: isPackagesFetching,
    refetch: refetchPackages,
  } = usePlatformPackages();

  const {
    data: overview,
    isLoading: isOverviewLoading,
    refetch: refetchOverview,
  } = usePackageKpiOverview();

  // Mutations
  const createPackageMutation = useCreatePackage();
  const updatePackageMutation = useUpdatePackage();
  const togglePublishMutation = useTogglePublishPackage();
  const grantPackageMutation = useGrantPackage();

  const handleRefresh = () => {
    refetchPackages();
    refetchOverview();
  };

  const handleCreateNew = () => {
    setPackageToEdit(null);
    setEditModalOpen(true);
  };

  const handleEdit = (pkg: PlatformPackageItem) => {
    setPackageToEdit(pkg);
    setEditModalOpen(true);
  };

  const handleGrant = (pkg: PlatformPackageItem) => {
    setSelectedForGrant(pkg);
    setGrantModalOpen(true);
  };

  const handleTogglePublish = async (code: string, published: boolean) => {
    try {
      await togglePublishMutation.mutateAsync({ code, published });
      toast.success(
        published
          ? t("packages.toast_published", { code })
          : t("packages.toast_unpublished", { code })
      );
    } catch (err: unknown) {
      const msg =
        err instanceof Error ? err.message : t("packages.toast_publish_failed");
      toast.error(msg);
    }
  };

  const handleSavePackage = async (payload: CreatePackagePayload) => {
    try {
      await createPackageMutation.mutateAsync(payload);
      toast.success(
        t("packages.toast_create_success", { code: payload.packageCode })
      );
    } catch (err: unknown) {
      const msg =
        err instanceof Error ? err.message : t("packages.toast_create_failed");
      toast.error(msg);
      throw err;
    }
  };

  const handleUpdatePackage = async (
    code: string,
    payload: UpdatePackagePayload
  ) => {
    try {
      await updatePackageMutation.mutateAsync({ code, payload });
      toast.success(t("packages.toast_update_success", { code }));
    } catch (err: unknown) {
      const msg =
        err instanceof Error ? err.message : t("packages.toast_update_failed");
      toast.error(msg);
      throw err;
    }
  };

  const handleGrantPackage = async (payload: GrantPackagePayload) => {
    try {
      await grantPackageMutation.mutateAsync(payload);
      toast.success(t("packages.grant_modal.success_toast"));
    } catch (err: unknown) {
      const msg =
        err instanceof Error ? err.message : t("packages.toast_grant_failed");
      toast.error(msg);
      throw err;
    }
  };

  const updateQueryParam = (key: string, value: string) => {
    const params = new URLSearchParams(searchParams.toString());
    if (value) {
      params.set(key, value);
    } else {
      params.delete(key);
    }
    const qs = params.toString() ? `?${params.toString()}` : "";
    router.push(`/catalog/packages${qs}`);
  };

  const resetAllFilters = () => {
    setSearchQuery("");
    router.push("/catalog/packages");
  };

  const hasActiveFilters = Boolean(
    searchQuery.trim() || urlCategory || urlStatus || urlLifecycle
  );

  const lifecycleTabs = React.useMemo(
    () => [
      { id: "", label: t("packages.tab_all_catalog"), count: packages.length },
      {
        id: "PUBLISHED",
        label: t("packages.tab_marketplace_ready"),
        count: packages.filter((p) => p.lifecycleStatus === "PUBLISHED").length,
      },
      {
        id: "DRAFT",
        label: t("packages.tab_under_development"),
        count: packages.filter((p) => p.lifecycleStatus === "DRAFT").length,
      },
      {
        id: "CORE_BUNDLED",
        label: t("packages.tab_core_bundled"),
        count: packages.filter((p) => p.lifecycleStatus === "CORE_BUNDLED")
          .length,
      },
    ],
    [packages, t]
  );

  const filteredPackages = React.useMemo(() => {
    return packages.filter((pkg) => {
      if (urlLifecycle && pkg.lifecycleStatus !== urlLifecycle) return false;
      if (urlCategory && pkg.category !== urlCategory) return false;
      if (urlStatus === "PUBLISHED" && !pkg.published) return false;
      if (urlStatus === "DRAFT" && pkg.published) return false;

      if (searchQuery.trim()) {
        const query = searchQuery.toLowerCase();
        const matchesCode = pkg.packageCode.toLowerCase().includes(query);
        const matchesName = pkg.packageName.toLowerCase().includes(query);
        const matchesDesc = (pkg.description || "")
          .toLowerCase()
          .includes(query);
        return matchesCode || matchesName || matchesDesc;
      }
      return true;
    });
  }, [packages, urlLifecycle, urlCategory, urlStatus, searchQuery]);

  const publishedCount =
    overview?.publishedPackages ?? packages.filter((p) => p.published).length;

  return (
    <>
      <EnterpriseCommandCenterShell
        icon={<Boxes className="h-5 w-5" />}
        title={t("packages.cmd_center_title")}
        description={t("packages.cmd_center_desc")}
        compactView={compactView}
        metaChips={[
          { label: t("packages.kpi.total_packages"), count: packages.length },
          { label: t("packages.status.PUBLISHED"), count: publishedCount },
          {
            label: t("packages.kpi.active_subscriptions"),
            count: overview?.activeSubscriptions ?? 0,
            variant: "muted",
          },
        ]}
        kpiGrid={
          <PackageKpiCards
            overview={overview}
            packages={packages}
            loading={isPackagesLoading || isOverviewLoading}
          />
        }
        toolbar={
          <div className="flex flex-col gap-2.5 w-full">
            <EnterpriseToolbar
              searchValue={searchQuery}
              onSearchChange={setSearchQuery}
              searchPlaceholder={t("packages.filter_search_placeholder")}
              clearSearchLabel={t("common.clear_search")}
              hasActiveFilters={hasActiveFilters}
              onResetFilters={resetAllFilters}
              resetLabel={t("common.reset")}
              compactView={compactView}
              onToggleCompactView={() => setCompactView((v) => !v)}
              compactViewLabel={
                compactView
                  ? t("common.show_kpi_strip")
                  : t("common.hide_kpi_strip")
              }
              viewMode={viewMode}
              onViewModeChange={setViewMode}
              viewModes={["card", "table"] as const}
              viewModeLabels={{
                card: t("common.view_mode_card"),
                table: t("common.view_mode_table"),
              }}
              onRefresh={handleRefresh}
              isRefreshing={isPackagesFetching}
              refreshLabel={t("packages.btn_refresh")}
              filters={
                <>
                  <select
                    value={urlCategory}
                    onChange={(e) => updateQueryParam("category", e.target.value)}
                    className="h-7 rounded-md border border-border/80 bg-card px-2.5 text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-primary font-medium cursor-pointer"
                  >
                    <option value="">{t("packages.filter_all_categories")}</option>
                    {CATEGORIES.map((cat) => (
                      <option key={cat} value={cat}>
                        {t(`packages.category.${cat}`)}
                      </option>
                    ))}
                  </select>

                  <select
                    value={urlStatus}
                    onChange={(e) => updateQueryParam("status", e.target.value)}
                    className="h-7 rounded-md border border-border/80 bg-card px-2.5 text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-primary font-medium cursor-pointer"
                  >
                    <option value="">{t("packages.filter_all_statuses")}</option>
                    <option value="PUBLISHED">
                      {t("packages.status.PUBLISHED")}
                    </option>
                    <option value="DRAFT">{t("packages.status.DRAFT")}</option>
                  </select>
                </>
              }
              secondaryActions={
                <>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => setMatrixModalOpen(true)}
                    className="h-7 px-2.5 text-xs font-medium gap-1.5 cursor-pointer"
                  >
                    <Network className="size-3.5" />
                    <span className="hidden xl:inline">
                      {t("packages.btn_matrix")}
                    </span>
                  </Button>

                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      setSelectedForGrant(null);
                      setGrantModalOpen(true);
                    }}
                    className="h-7 px-2.5 text-xs font-medium gap-1.5 cursor-pointer"
                  >
                    <FlaskConical className="size-3.5" />
                    <span className="hidden xl:inline">
                      {t("packages.btn_grant_package")}
                    </span>
                  </Button>
                </>
              }
              primaryAction={
                <Button
                  size="sm"
                  onClick={handleCreateNew}
                  className="h-7 px-2.5 text-xs font-medium gap-1.5 cursor-pointer"
                >
                  <Plus className="size-3.5" />
                  {t("packages.btn_create_package")}
                </Button>
              }
            />

            {/* 5-Layer DoD Lifecycle Filter Pills */}
            <div className="flex items-center gap-1 overflow-x-auto">
              <div className="inline-flex items-center rounded-md border border-border/80 bg-card p-0.5 shrink-0">
                {lifecycleTabs.map((tab) => {
                  const isActive = (urlLifecycle || "") === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => updateQueryParam("lifecycle", tab.id)}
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
        <PackageCatalogGrid
          packages={filteredPackages}
          loading={isPackagesLoading}
          viewMode={viewMode}
          onEditPackage={handleEdit}
          onTogglePublish={handleTogglePublish}
          onGrantPackage={handleGrant}
        />
      </EnterpriseCommandCenterShell>

      <EditPackageModal
        open={editModalOpen}
        onOpenChange={setEditModalOpen}
        packageToEdit={packageToEdit}
        existingPackages={packages}
        onSave={handleSavePackage}
        onUpdate={handleUpdatePackage}
      />

      <GrantPackageModal
        open={grantModalOpen}
        onOpenChange={(open) => {
          setGrantModalOpen(open);
          if (!open && urlAction === "grant") {
            const params = new URLSearchParams(searchParams.toString());
            params.delete("action");
            const qs = params.toString() ? `?${params.toString()}` : "";
            router.push(`/catalog/packages${qs}`);
          }
        }}
        initialPackage={selectedForGrant}
        packages={packages}
        onGrant={handleGrantPackage}
      />

      <DependencyMatrixModal
        open={matrixModalOpen}
        onOpenChange={(open) => {
          setMatrixModalOpen(open);
          if (!open && urlView === "rules") {
            const params = new URLSearchParams(searchParams.toString());
            params.delete("view");
            const qs = params.toString() ? `?${params.toString()}` : "";
            router.push(`/catalog/packages${qs}`);
          }
        }}
        packages={packages}
      />
    </>
  );
}
