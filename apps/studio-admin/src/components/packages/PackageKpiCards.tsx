import * as React from "react";
import { EnterpriseKpiGrid, RichKpiCard } from "@k2net/ui";
import { useTranslation } from "@k2net/i18n";
import {
  Boxes,
  CheckCircle,
  FolderKanban,
  TrendingUp,
} from "lucide-react";
import type {
  PackageKpiOverview,
  PlatformPackageItem,
} from "@/hooks/usePlatformPackages";

export interface PackageKpiCardsProps {
  overview?: PackageKpiOverview;
  packages?: PlatformPackageItem[];
  loading?: boolean;
}

function formatIdr(val?: number): string {
  if (typeof val !== "number" || isNaN(val) || val <= 0) return "Rp 0";
  return new Intl.NumberFormat("id-ID", {
    style: "currency",
    currency: "IDR",
    maximumFractionDigits: 0,
  }).format(val);
}

export function PackageKpiCards({
  overview,
  packages = [],
  loading = false,
}: PackageKpiCardsProps) {
  const { t } = useTranslation();

  const totalPackages = overview?.totalPackages ?? packages.length;
  const publishedPackages =
    overview?.publishedPackages ?? packages.filter((p) => p.published).length;
  const draftPackages =
    overview?.draftPackages ?? packages.filter((p) => !p.published).length;
  const activeSubs = overview?.activeSubscriptions ?? 0;
  const estimatedMrr = overview?.estimatedMonthlyAddonRevenue ?? 0;

  const publishedPct =
    totalPackages > 0 ? Math.round((publishedPackages / totalPackages) * 100) : 0;

  return (
    <EnterpriseKpiGrid columns={4}>
      <RichKpiCard
        title={t("packages.kpi.total_packages")}
        icon={<Boxes className="size-3.5" />}
        value={loading ? "..." : totalPackages}
        subValue={`12 ${t("packages.kpi.categories_count")}`}
        description={`${publishedPackages} ${t("packages.status.PUBLISHED").toLowerCase()} · ${draftPackages} ${t("packages.status.DRAFT").toLowerCase()}`}
      />

      <RichKpiCard
        title={t("packages.kpi.published_packages")}
        icon={<CheckCircle className="size-3.5" />}
        value={loading ? "..." : publishedPackages}
        subValue={`${publishedPct}%`}
        description={t("packages.status.PUBLISHED")}
      />

      <RichKpiCard
        title={t("packages.kpi.active_subscriptions")}
        icon={<FolderKanban className="size-3.5" />}
        value={loading ? "..." : activeSubs}
        subValue={t("packages.sub_status.ACTIVE")}
        description={t("packages.kpi.tenants_engaged")}
      />

      <RichKpiCard
        title={t("packages.kpi.estimated_mrr")}
        icon={<TrendingUp className="size-3.5" />}
        value={loading ? "..." : formatIdr(estimatedMrr)}
        description={t("packages.card.per_month")}
      />
    </EnterpriseKpiGrid>
  );
}
