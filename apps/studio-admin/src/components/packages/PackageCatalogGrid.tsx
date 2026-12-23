import * as React from "react";
import type { ColumnDef } from "@tanstack/react-table";
import {
  Card,
  Button,
  DataTable,
  DataTableColumnHeader,
  ActionTooltip,
} from "@k2net/ui";
import { useTranslation } from "@k2net/i18n";
import {
  Edit,
  Eye,
  EyeOff,
  FlaskConical,
  Layers,
  ShieldAlert,
  Zap,
  Info,
} from "lucide-react";
import type { PlatformPackageItem } from "@/hooks/usePlatformPackages";
import { PackageDetailModal } from "./PackageDetailModal";

export interface PackageCatalogGridProps {
  packages: PlatformPackageItem[];
  loading?: boolean;
  viewMode?: "card" | "table";
  onEditPackage: (pkg: PlatformPackageItem) => void;
  onTogglePublish: (code: string, published: boolean) => void;
  onGrantPackage: (pkg: PlatformPackageItem) => void;
}

function LifecycleBadge({
  status,
  published,
  t,
}: {
  status?: string;
  published: boolean;
  t: ReturnType<typeof useTranslation>["t"];
}) {
  const displayStatus = status || (published ? "PUBLISHED" : "DRAFT");
  const colorClass =
    status === "PUBLISHED"
      ? "bg-foreground/10 text-foreground border-foreground/20"
      : status === "CORE_BUNDLED"
      ? "bg-cyan-500/10 text-cyan-600 dark:text-cyan-400 border-cyan-500/20"
      : "bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/20";

  return (
    <span
      className={`shrink-0 px-2 py-0.5 rounded text-[10px] font-bold font-mono uppercase border ${colorClass}`}
    >
      {t(`packages.lifecycle.${displayStatus}`)}
    </span>
  );
}

interface PackageCardItemProps {
  pkg: PlatformPackageItem;
  onEditPackage: (pkg: PlatformPackageItem) => void;
  onTogglePublish: (idOrCode: string, publish: boolean) => void;
  onGrantPackage: (pkg: PlatformPackageItem) => void;
  onSelectForDetail: (pkg: PlatformPackageItem) => void;
  formatPrice: (price: number, billingType: string) => string;
  t: ReturnType<typeof useTranslation>["t"];
}

function PackageActionToolbar({
  pkg,
  onEditPackage,
  onTogglePublish,
  onSelectForDetail,
  onGrantPackage,
  t,
}: Omit<PackageCardItemProps, "formatPrice">) {
  return (
    <div className="pt-2 border-t border-border flex items-center justify-between gap-1.5">
      <div className="flex items-center gap-1">
        <Button
          size="sm"
          variant="outline"
          onClick={() => onEditPackage(pkg)}
          className="h-7 px-2 text-xs font-medium gap-1 rounded-md cursor-pointer"
        >
          <Edit className="size-3.5" />
          {t("packages.btn_edit")}
        </Button>

        <Button
          size="sm"
          variant="ghost"
          onClick={() => onTogglePublish(pkg.id || pkg.packageCode, !pkg.published)}
          className="h-7 px-2 text-xs font-medium gap-1 rounded-md text-muted-foreground hover:text-foreground cursor-pointer"
        >
          {pkg.published ? (
            <>
              <EyeOff className="size-3.5" />
              {t("packages.btn_unpublish")}
            </>
          ) : (
            <>
              <Eye className="size-3.5" />
              {t("packages.btn_publish")}
            </>
          )}
        </Button>

        <ActionTooltip label={t("packages.btn_view_details")}>
          <Button
            size="sm"
            variant="outline"
            onClick={() => onSelectForDetail(pkg)}
            className="h-7 w-7 p-0 rounded-md text-muted-foreground hover:text-foreground border-border/60 hover:bg-muted/50 cursor-pointer"
          >
            <Info className="size-3.5" />
          </Button>
        </ActionTooltip>
      </div>

      <Button
        size="sm"
        variant="secondary"
        onClick={() => onGrantPackage(pkg)}
        className="h-7 px-2 text-xs font-medium gap-1 rounded-md bg-secondary text-secondary-foreground cursor-pointer"
      >
        <FlaskConical className="size-3.5" />
        POC
      </Button>
    </div>
  );
}

function PackageQuotaDeltaStrip({
  pkg,
  label,
}: {
  pkg: PlatformPackageItem;
  label: string;
}) {
  const chips: string[] = [];
  if (pkg.quotaDeltaOlt && pkg.quotaDeltaOlt > 0) chips.push(`+${pkg.quotaDeltaOlt} OLT`);
  if (pkg.quotaDeltaOdp && pkg.quotaDeltaOdp > 0) chips.push(`+${pkg.quotaDeltaOdp} ODP`);
  if (pkg.quotaDeltaStorageGb && pkg.quotaDeltaStorageGb > 0) chips.push(`+${pkg.quotaDeltaStorageGb} GB`);
  if (pkg.quotaDeltaCustomers && pkg.quotaDeltaCustomers > 0) chips.push(`+${pkg.quotaDeltaCustomers.toLocaleString()} SUB`);
  if (pkg.quotaDeltaPops && pkg.quotaDeltaPops > 0) chips.push(`+${pkg.quotaDeltaPops} POP`);
  if (pkg.quotaDeltaRadiusNas && pkg.quotaDeltaRadiusNas > 0) chips.push(`+${pkg.quotaDeltaRadiusNas} NAS`);

  if (chips.length === 0) return null;

  return (
    <div className="flex flex-wrap items-center gap-1.5 p-1.5 rounded bg-muted/30 border border-border/80 text-[11px] font-mono">
      <Zap className="h-3 w-3 text-primary shrink-0" />
      <span className="text-muted-foreground">{label}:</span>
      {chips.map((chip) => (
        <span key={chip} className="text-foreground font-semibold">
          {chip}
        </span>
      ))}
    </div>
  );
}

function PackageCardItem({
  pkg,
  onEditPackage,
  onTogglePublish,
  onGrantPackage,
  onSelectForDetail,
  formatPrice,
  t,
}: PackageCardItemProps) {
  return (
    <Card
      glowingEffect
      className="p-4 flex flex-col justify-between gap-3 bg-card border-border hover:border-primary/40 transition-colors shadow-2xs"
    >
      <div className="flex items-start justify-between gap-2">
        <div className="flex flex-col gap-1 min-w-0">
          <span className="inline-block px-2 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider bg-primary/10 text-primary border border-primary/20 w-fit">
            {t(`packages.category.${pkg.category}`)}
          </span>
          <h3 className="text-sm font-bold text-foreground truncate mt-0.5">
            {pkg.packageName}
          </h3>
          <code className="text-[11px] font-mono text-muted-foreground">
            {pkg.packageCode}
          </code>
        </div>

        <LifecycleBadge
          status={pkg.lifecycleStatus}
          published={pkg.published}
          t={t}
        />
      </div>

      <p className="text-xs text-muted-foreground line-clamp-2 min-h-[32px] leading-relaxed">
        {pkg.description || "—"}
      </p>

      <div className="pt-2 border-t border-border/60 flex items-center justify-between">
        <div className="flex flex-col">
          <span className="text-[10px] uppercase font-mono text-muted-foreground">
            {t(`packages.billing_type.${pkg.billingType}`)}
          </span>
          <span className="text-sm font-bold font-mono text-foreground">
            {formatPrice(pkg.priceIdr, pkg.billingType)}
          </span>
        </div>

        {pkg.minimumTier && (
          <div className="flex flex-col items-end">
            <span className="text-[10px] uppercase font-mono text-muted-foreground">
              {t("packages.card.min_tier")}
            </span>
            <span className="text-xs font-mono font-semibold text-primary uppercase">
              {pkg.minimumTier}
            </span>
          </div>
        )}
      </div>

      {pkg.includedInTiers && pkg.includedInTiers.length > 0 && (
        <div className="flex flex-wrap items-center gap-1 text-[10px] font-mono">
          <span className="uppercase text-muted-foreground">{t("packages.card.included_in")}:</span>
          {pkg.includedInTiers.map((tier) => (
            <span key={tier} className="px-1.5 py-0.5 rounded bg-foreground/10 text-foreground border border-foreground/15 uppercase font-medium">
              {tier}
            </span>
          ))}
        </div>
      )}

      <PackageQuotaDeltaStrip pkg={pkg} label={t("packages.card.quota_boost")} />

      {Boolean(
        (pkg.prerequisiteCodes && pkg.prerequisiteCodes.length > 0) ||
          (pkg.conflictCodes && pkg.conflictCodes.length > 0)
      ) && (
        <div className="flex flex-wrap items-center gap-1.5 text-[10px]">
          {Boolean(pkg.prerequisiteCodes && pkg.prerequisiteCodes.length > 0) && (
            <span className="px-1.5 py-0.5 rounded bg-muted/60 text-foreground/80 border border-border font-mono">
              {t("packages.card.prereq_badge")}: {pkg.prerequisiteCodes?.join(", ")}
            </span>
          )}
          {Boolean(pkg.conflictCodes && pkg.conflictCodes.length > 0) && (
            <span className="px-1.5 py-0.5 rounded bg-destructive/10 text-destructive border border-destructive/20 font-mono flex items-center gap-1">
              <ShieldAlert className="h-2.5 w-2.5" />
              {t("packages.card.conflict_badge")}: {pkg.conflictCodes?.join(", ")}
            </span>
          )}
        </div>
      )}

      <PackageActionToolbar
        pkg={pkg}
        onEditPackage={onEditPackage}
        onTogglePublish={onTogglePublish}
        onSelectForDetail={onSelectForDetail}
        onGrantPackage={onGrantPackage}
        t={t}
      />
    </Card>
  );
}

export function PackageCatalogGrid({
  packages,
  loading = false,
  viewMode = "card",
  onEditPackage,
  onTogglePublish,
  onGrantPackage,
}: PackageCatalogGridProps) {
  const { t } = useTranslation();
  const [detailModalOpen, setDetailModalOpen] = React.useState(false);
  const [selectedForDetail, setSelectedForDetail] =
    React.useState<PlatformPackageItem | null>(null);

  const formatPrice = React.useCallback(
    (price: number, billingType: string): string => {
      const safePrice = Number.isFinite(price) ? price : 0;
      if (safePrice === 0) return t("packages.card.price_free");
      const formatted = new Intl.NumberFormat("id-ID", {
        style: "currency",
        currency: "IDR",
        maximumFractionDigits: 0,
      }).format(safePrice);

      if (billingType === "ONE_TIME")
        return t("packages.card.price_one_time", { price: formatted });
      if (billingType === "ANNUAL_RECURRING")
        return t("packages.card.price_per_year", { price: formatted });
      return t("packages.card.price_per_month", { price: formatted });
    },
    [t]
  );

  const handleOpenDetail = React.useCallback((pkg: PlatformPackageItem) => {
    setSelectedForDetail(pkg);
    setDetailModalOpen(true);
  }, []);

  const columns = React.useMemo<ColumnDef<PlatformPackageItem>[]>(
    () => [
      {
        accessorKey: "packageName",
        header: ({ column }) => (
          <DataTableColumnHeader
            column={column}
            title={t("packages.table.col_package")}
          />
        ),
        cell: ({ row }) => {
          const pkg = row.original;
          return (
            <div className="min-w-[200px] max-w-[300px]">
              <div className="text-xs font-semibold text-foreground truncate">
                {pkg.packageName}
              </div>
              <div className="text-[11px] font-mono text-muted-foreground truncate">
                {pkg.packageCode}
              </div>
            </div>
          );
        },
      },
      {
        accessorKey: "category",
        header: ({ column }) => (
          <DataTableColumnHeader
            column={column}
            title={t("packages.table.col_category")}
          />
        ),
        cell: ({ row }) => (
          <span className="inline-block px-2 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider bg-muted/60 text-foreground/85 border border-border">
            {t(`packages.category.${row.original.category}`)}
          </span>
        ),
      },
      {
        accessorKey: "lifecycleStatus",
        header: ({ column }) => (
          <DataTableColumnHeader
            column={column}
            title={t("packages.table.col_lifecycle")}
          />
        ),
        cell: ({ row }) => (
          <LifecycleBadge
            status={row.original.lifecycleStatus}
            published={row.original.published}
            t={t}
          />
        ),
      },
      {
        accessorKey: "priceIdr",
        header: ({ column }) => (
          <DataTableColumnHeader
            column={column}
            title={t("packages.table.col_price")}
          />
        ),
        cell: ({ row }) => {
          const pkg = row.original;
          return (
            <div className="flex flex-col">
              <span className="text-xs font-mono font-semibold text-foreground">
                {formatPrice(pkg.priceIdr, pkg.billingType)}
              </span>
              <span className="text-[10px] font-mono text-muted-foreground uppercase">
                {t(`packages.billing_type.${pkg.billingType}`)}
              </span>
            </div>
          );
        },
      },
      {
        id: "tierQuota",
        header: () => <span>{t("packages.table.col_tier_quota")}</span>,
        cell: ({ row }) => {
          const pkg = row.original;
          const hasOlt = Boolean(pkg.quotaDeltaOlt && pkg.quotaDeltaOlt > 0);
          const hasOdp = Boolean(pkg.quotaDeltaOdp && pkg.quotaDeltaOdp > 0);
          return (
            <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-mono">
              {pkg.minimumTier && (
                <span className="px-1.5 py-0.5 rounded bg-primary/10 text-primary border border-primary/20 font-semibold uppercase text-[10px]">
                  {pkg.minimumTier}
                </span>
              )}
              {pkg.includedInTiers && pkg.includedInTiers.length > 0 && (
                <span className="px-1.5 py-0.5 rounded bg-foreground/10 text-foreground border border-foreground/15 uppercase text-[10px]">
                  {t("packages.card.included_in")}: {pkg.includedInTiers.join(", ")}
                </span>
              )}
              {hasOlt && (
                <span className="text-foreground">+{pkg.quotaDeltaOlt} OLT</span>
              )}
              {hasOdp && (
                <span className="text-foreground">+{pkg.quotaDeltaOdp} ODP</span>
              )}
              {!pkg.minimumTier && !hasOlt && !hasOdp && (
                <span className="text-muted-foreground">—</span>
              )}
            </div>
          );
        },
      },
      {
        id: "actions",
        header: () => (
          <div className="text-right">{t("packages.table.col_actions")}</div>
        ),
        cell: ({ row }) => {
          const pkg = row.original;
          return (
            <div className="flex items-center justify-end gap-1">
              <ActionTooltip label={t("packages.btn_view_details")}>
                <Button
                  size="xs"
                  variant="ghost"
                  onClick={() => handleOpenDetail(pkg)}
                  className="h-6 px-1.5 text-muted-foreground hover:text-foreground cursor-pointer"
                >
                  <Info className="size-3" />
                </Button>
              </ActionTooltip>
              <Button
                size="xs"
                variant="outline"
                onClick={() => onEditPackage(pkg)}
                className="h-6 px-2 text-[11px] gap-1 cursor-pointer"
              >
                <Edit className="size-3" />
                {t("packages.btn_edit")}
              </Button>
              <Button
                size="xs"
                variant="ghost"
                onClick={() =>
                  onTogglePublish(pkg.id || pkg.packageCode, !pkg.published)
                }
                className="h-6 px-2 text-[11px] gap-1 text-muted-foreground hover:text-foreground cursor-pointer"
              >
                {pkg.published ? (
                  <>
                    <EyeOff className="size-3" />
                    {t("packages.btn_unpublish")}
                  </>
                ) : (
                  <>
                    <Eye className="size-3" />
                    {t("packages.btn_publish")}
                  </>
                )}
              </Button>
              <Button
                size="xs"
                variant="secondary"
                onClick={() => onGrantPackage(pkg)}
                className="h-6 px-2 text-[11px] gap-1 cursor-pointer"
              >
                <FlaskConical className="size-3" />
                POC
              </Button>
            </div>
          );
        },
      },
    ],
    [t, formatPrice, handleOpenDetail, onEditPackage, onTogglePublish, onGrantPackage]
  );

  return (
    <>
      {viewMode === "table" ? (
        <DataTable
          columns={columns}
          data={packages}
          isLoading={loading}
          density="compact"
          showPagination
          pageSize={12}
          containerClassName="border-0 rounded-none shadow-none bg-transparent"
          emptyState={{
            icon: <Layers className="size-8 text-muted-foreground/50" />,
            title: t("packages.table.empty_title"),
            description: t("packages.table.empty_desc"),
          }}
        />
      ) : loading ? (
        <div className="p-4 md:p-6 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {[1, 2, 3, 4, 5, 6].map((idx) => (
            <Card
              key={idx}
              className="p-5 h-48 animate-pulse bg-muted/20 border-border"
            />
          ))}
        </div>
      ) : packages.length === 0 ? (
        <div className="p-12 text-center flex flex-col items-center justify-center gap-2">
          <Layers className="h-8 w-8 text-muted-foreground/50 mb-1" />
          <p className="text-sm font-semibold text-foreground">
            {t("packages.table.empty_title")}
          </p>
          <p className="text-xs text-muted-foreground max-w-md">
            {t("packages.table.empty_desc")}
          </p>
        </div>
      ) : (
        <div className="p-4 md:p-6 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {packages.map((pkg) => (
            <PackageCardItem
              key={pkg.id || pkg.packageCode}
              pkg={pkg}
              onEditPackage={onEditPackage}
              onTogglePublish={onTogglePublish}
              onGrantPackage={onGrantPackage}
              onSelectForDetail={handleOpenDetail}
              formatPrice={formatPrice}
              t={t}
            />
          ))}
        </div>
      )}

      <PackageDetailModal
        open={detailModalOpen}
        onOpenChange={setDetailModalOpen}
        packageItem={selectedForDetail}
        onEdit={onEditPackage}
      />
    </>
  );
}
