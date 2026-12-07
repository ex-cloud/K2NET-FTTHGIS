import * as React from "react";
import {
  EnterpriseCommandCenterShell,
  EnterpriseToolbar,
  type EnterpriseCommandCenterMetaChip,
} from "@k2net/ui";
import { useTranslation } from "@k2net/i18n";
import { KeyRound } from "lucide-react";
import { useSearchParams, useRouter } from "@/lib/navigation-compat";
import {
  useLicenseOverview,
  useAllLicenses,
} from "@/hooks/useOrganizationLicenses";
import { LicenseKpiCards } from "@/components/licenses/LicenseKpiCards";
import { LicenseDataTable } from "@/components/licenses/LicenseDataTable";

export default function LicensesPage() {
  const { t } = useTranslation();
  const searchParams = useSearchParams();
  const router = useRouter();
  const searchInputRef = React.useRef<HTMLInputElement | null>(null);

  const [search, setSearch] = React.useState<string>("");
  const [compactView, setCompactView] = React.useState<boolean>(false);

  const initialFilter = React.useMemo(() => {
    const typeParam = searchParams.get("type");
    if (typeParam?.toUpperCase() === "OFFLINE") return "OFFLINE";
    const statusParam = searchParams.get("status");
    if (statusParam) return statusParam.toUpperCase();
    return "ALL";
  }, [searchParams]);

  const [statusFilter, setStatusFilter] = React.useState<string>(initialFilter);

  React.useEffect(() => {
    setStatusFilter(initialFilter);
  }, [initialFilter]);

  React.useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (
        e.key === "/" &&
        document.activeElement?.tagName !== "INPUT" &&
        document.activeElement?.tagName !== "TEXTAREA"
      ) {
        e.preventDefault();
        searchInputRef.current?.focus();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, []);

  const {
    data: overview,
    isLoading: isOverviewLoading,
    isFetching: isOverviewFetching,
    refetch: refetchOverview,
  } = useLicenseOverview();

  const {
    data: licenses = [],
    isLoading: isLicensesLoading,
    isFetching: isLicensesFetching,
    refetch: refetchLicenses,
  } = useAllLicenses();

  const handleRefresh = () => {
    refetchOverview();
    refetchLicenses();
  };

  const handleFilterChange = (newFilter: string) => {
    setStatusFilter(newFilter);
    if (newFilter === "ALL") {
      router.push("/licensing/licenses");
    } else if (newFilter === "OFFLINE") {
      router.push("/licensing/licenses?type=OFFLINE");
    } else {
      router.push(`/licensing/licenses?status=${newFilter}`);
    }
  };

  const filteredLicenses = React.useMemo(() => {
    const q = search.trim().toLowerCase();
    return licenses.filter((item) => {
      const matchSearch =
        !q ||
        item.licenseKey.toLowerCase().includes(q) ||
        Boolean(item.organizationName?.toLowerCase().includes(q)) ||
        Boolean(item.organizationSlug?.toLowerCase().includes(q)) ||
        item.planName.toLowerCase().includes(q);

      const isOfflineItem =
        item.activationType.toUpperCase().includes("OFFLINE") ||
        Boolean(item.machineFingerprint);

      const matchStatus =
        statusFilter === "ALL" ||
        item.status === statusFilter ||
        (statusFilter === "OFFLINE" && isOfflineItem);

      return matchSearch && matchStatus;
    });
  }, [licenses, search, statusFilter]);

  const totalCount = overview?.totalLicenses ?? licenses.length;
  const activeCount =
    overview?.activeLicenses ??
    licenses.filter((l) => l.status === "ACTIVE").length;
  const graceCount =
    overview?.gracePeriodLicenses ??
    licenses.filter((l) => l.status === "GRACE_PERIOD").length;
  const restrictedCount =
    (overview?.readOnlyLicenses ?? 0) + (overview?.suspendedLicenses ?? 0);

  const metaChips = React.useMemo<EnterpriseCommandCenterMetaChip[]>(
    () => [
      { label: t("license.kpi.active_licenses"), count: activeCount },
      {
        label: t("license.kpi.grace_period"),
        count: graceCount,
        variant: graceCount > 0 ? "destructive" : "muted",
      },
      {
        label: t("license.kpi.read_only"),
        count: restrictedCount,
        variant: restrictedCount > 0 ? "destructive" : "muted",
      },
      { label: t("license.kpi.total_licenses"), count: totalCount },
    ],
    [t, activeCount, graceCount, restrictedCount, totalCount]
  );

  const filterTabs = [
    { id: "ALL", label: t("common.all") },
    { id: "ACTIVE", label: t("license.status.active") },
    { id: "GRACE_PERIOD", label: t("license.status.grace_period") },
    { id: "RESTRICTED_READ_ONLY", label: t("license.status.restricted_read_only") },
    { id: "OFFLINE", label: t("license.table.filter_offline") },
    { id: "REVOKED", label: t("license.status.revoked") },
  ];

  const hasActiveFilters = search.trim() !== "" || statusFilter !== "ALL";

  return (
    <EnterpriseCommandCenterShell
      title={t("license.cmd_center_title")}
      description={t("license.cmd_center_desc")}
      icon={<KeyRound className="h-5 w-5 text-primary" />}
      metaChips={metaChips}
      compactView={compactView}
      kpiGrid={
        <LicenseKpiCards
          overview={overview}
          licenses={licenses}
          loading={isOverviewLoading || isLicensesLoading}
        />
      }
      toolbar={
        <EnterpriseToolbar
          searchValue={search}
          onSearchChange={setSearch}
          searchPlaceholder={t("license.table.search_placeholder")}
          searchShortcutHint="/"
          searchInputRef={searchInputRef}
          clearSearchLabel={t("common.clear_search")}
          filters={
            <div className="flex items-center h-7 gap-0.5 bg-muted/50 p-0.5 rounded-md border border-border/80 overflow-x-auto">
              {filterTabs.map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => handleFilterChange(tab.id)}
                  className={`px-2.5 h-6 text-xs font-medium rounded-sm transition-colors whitespace-nowrap cursor-pointer ${
                    statusFilter === tab.id
                      ? "bg-background text-foreground shadow-xs font-semibold"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          }
          hasActiveFilters={hasActiveFilters}
          onResetFilters={() => {
            setSearch("");
            handleFilterChange("ALL");
          }}
          resetLabel={t("common.reset")}
          compactView={compactView}
          onToggleCompactView={() => setCompactView((prev) => !prev)}
          compactViewLabel={
            compactView ? t("common.show_kpi_strip") : t("common.hide_kpi_strip")
          }
          onRefresh={handleRefresh}
          isRefreshing={isOverviewFetching || isLicensesFetching}
          refreshLabel={t("common.refresh")}
        />
      }
    >
      <LicenseDataTable
        licenses={filteredLicenses}
        loading={isLicensesLoading}
      />
    </EnterpriseCommandCenterShell>
  );
}
