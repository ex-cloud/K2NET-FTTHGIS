import * as React from "react";
import {
  PageHero,
  Button,
  Input,
  PageLayout,
  DataTable,
  DataTableColumnHeader,
  type ColumnDef,
} from "@k2net/ui";
import { useTranslation } from "@k2net/i18n";
import {
  FolderKanban,
  Search,
  RefreshCcw,
  ArrowLeft,
  Calendar,
  CheckCircle2,
  Clock,
  AlertTriangle,
  XCircle,
} from "lucide-react";
import { Link } from "@/lib/navigation-compat";
import {
  useAllPackageSubscriptions,
  type TenantPackageSubscriptionItem,
} from "@/hooks/usePlatformPackages";

function formatDate(isoStr?: string): string {
  if (!isoStr) return "—";
  try {
    return new Date(isoStr).toLocaleDateString("id-ID", {
      day: "2-digit",
      month: "short",
      year: "numeric",
    });
  } catch {
    return isoStr;
  }
}

export default function PackageSubscriptionsPage() {
  const { t } = useTranslation();
  const [searchQuery, setSearchQuery] = React.useState("");
  const [statusFilter, setStatusFilter] = React.useState<string>("");

  const {
    data: subscriptions = [],
    isLoading,
    refetch,
  } = useAllPackageSubscriptions();

  const filteredSubs = React.useMemo(() => {
    return subscriptions.filter((sub) => {
      if (statusFilter && sub.status !== statusFilter) return false;
      if (searchQuery.trim()) {
        const query = searchQuery.toLowerCase();
        const matchesOrg =
          (sub.organizationName || "").toLowerCase().includes(query) ||
          (sub.organizationSlug || "").toLowerCase().includes(query);
        const matchesPkg =
          (sub.packageName || "").toLowerCase().includes(query) ||
          sub.packageCode.toLowerCase().includes(query);
        return matchesOrg || matchesPkg;
      }
      return true;
    });
  }, [subscriptions, statusFilter, searchQuery]);

  const columns = React.useMemo<ColumnDef<TenantPackageSubscriptionItem, unknown>[]>(
    () => [
      {
        accessorKey: "organizationName",
        header: ({ column }) => (
          <DataTableColumnHeader
            column={column}
            title={t("packages.subscriptions.col_tenant")}
          />
        ),
        cell: ({ row }) => {
          const sub = row.original;
          return (
            <div className="flex flex-col">
              <span className="font-semibold text-foreground">
                {sub.organizationName || sub.organizationSlug || "—"}
              </span>
              <span className="text-[10px] text-muted-foreground font-mono">
                {sub.organizationSlug || sub.organizationId}
              </span>
            </div>
          );
        },
      },
      {
        accessorKey: "packageCode",
        header: ({ column }) => (
          <DataTableColumnHeader
            column={column}
            title={t("packages.subscriptions.col_package")}
          />
        ),
        cell: ({ row }) => {
          const sub = row.original;
          return (
            <div className="flex flex-col">
              <span className="font-semibold text-foreground">
                {sub.packageName || sub.packageCode}
              </span>
              <code className="text-[10px] text-muted-foreground font-mono">
                {sub.packageCode}
              </code>
            </div>
          );
        },
      },
      {
        accessorKey: "status",
        header: ({ column }) => (
          <DataTableColumnHeader
            column={column}
            title={t("packages.subscriptions.col_status")}
          />
        ),
        cell: ({ row }) => {
          const status = row.original.status || "ACTIVE";
          let badgeClass = "bg-muted/20 text-muted-foreground border-border";
          let StatusIcon = Clock;

          if (status === "ACTIVE") {
            badgeClass = "bg-foreground/10 text-foreground border-foreground/20";
            StatusIcon = CheckCircle2;
          } else if (status === "GRACE_PERIOD") {
            badgeClass = "bg-amber-500/10 text-amber-500 border-amber-500/20";
            StatusIcon = AlertTriangle;
          } else if (status === "EXPIRED" || status === "REVOKED") {
            badgeClass = "bg-rose-500/10 text-rose-500 border-rose-500/20";
            StatusIcon = XCircle;
          }

          return (
            <span
              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-bold font-mono uppercase border ${badgeClass}`}
            >
              <StatusIcon className="h-3 w-3" />
              {t(`packages.sub_status.${status}`)}
            </span>
          );
        },
      },
      {
        accessorKey: "billingType",
        header: ({ column }) => (
          <DataTableColumnHeader
            column={column}
            title={t("packages.subscriptions.col_billing")}
          />
        ),
        cell: ({ row }) => (
          <span className="font-mono text-[11px] text-muted-foreground">
            {t(`packages.billing_type.${row.original.billingType || "MONTHLY_RECURRING"}`)}
          </span>
        ),
      },
      {
        accessorKey: "activatedAt",
        header: ({ column }) => (
          <DataTableColumnHeader
            column={column}
            title={t("packages.subscriptions.col_activated")}
          />
        ),
        cell: ({ row }) => (
          <div className="flex items-center gap-1.5 font-mono text-[11px] text-foreground">
            <Calendar className="h-3 w-3 text-muted-foreground" />
            {formatDate(row.original.activatedAt)}
          </div>
        ),
      },
      {
        accessorKey: "expiresAt",
        header: ({ column }) => (
          <DataTableColumnHeader
            column={column}
            title={t("packages.subscriptions.col_expires")}
          />
        ),
        cell: ({ row }) => (
          <span className="font-mono text-[11px] text-muted-foreground">
            {formatDate(row.original.expiresAt)}
          </span>
        ),
      },
      {
        accessorKey: "autoRenew",
        header: ({ column }) => (
          <DataTableColumnHeader
            column={column}
            title={t("packages.subscriptions.col_auto_renew")}
          />
        ),
        cell: ({ row }) => (
          <span className="font-mono text-[11px]">
            {row.original.autoRenew ? (
              <span className="text-foreground font-semibold">
                {t("packages.subscriptions.auto_renew_active")}
              </span>
            ) : (
              <span className="text-muted-foreground">
                {t("packages.subscriptions.auto_renew_inactive")}
              </span>
            )}
          </span>
        ),
      },
    ],
    [t]
  );

  return (
    <PageLayout variant="workspace" spaceY="space-y-6">
      {/* Header */}
      <PageHero
        bordered={false}
        className="pb-0"
        eyebrow={t("packages.hero_eyebrow")}
        title={t("packages.subscriptions.title")}
        icon={FolderKanban}
        subtitle={t("packages.subscriptions.subtitle")}
        actions={
          <div className="flex items-center gap-2">
            <Link to="/packages">
              <Button
                variant="outline"
                size="sm"
                className="h-7 px-2.5 text-xs font-medium gap-1.5 rounded-md"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                {t("packages.subscriptions.btn_back_to_catalog")}
              </Button>
            </Link>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => refetch()}
              className="h-7 px-2 text-xs font-medium gap-1 rounded-md text-muted-foreground hover:text-foreground"
            >
              <RefreshCcw className="h-3.5 w-3.5" />
              {t("packages.btn_refresh")}
            </Button>
          </div>
        }
      />

      {/* Toolbar: Search & Filter */}
      <div className="flex flex-col md:flex-row items-stretch md:items-center justify-between gap-3 w-full">
        <div className="relative flex-1 max-w-md">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground pointer-events-none" />
          <Input
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={t("packages.subscriptions.search_placeholder")}
            className="pl-8 h-8 text-xs bg-muted/20 border-border"
          />
        </div>

        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="h-8 rounded-md border border-border bg-card px-2.5 text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-primary font-medium"
        >
          <option value="">{t("packages.filter_all_statuses")}</option>
          <option value="ACTIVE">{t("packages.sub_status.ACTIVE")}</option>
          <option value="GRACE_PERIOD">{t("packages.sub_status.GRACE_PERIOD")}</option>
          <option value="EXPIRED">{t("packages.sub_status.EXPIRED")}</option>
          <option value="REVOKED">{t("packages.sub_status.REVOKED")}</option>
        </select>
      </div>

      {/* Subscriptions Data Table */}
      <div className="w-full">
        <DataTable
          columns={columns}
          data={filteredSubs}
          isLoading={isLoading}
          skeletonRowCount={6}
          density="compact"
          stickyHeader
          showPagination
          pageSize={10}
          emptyState={{
            icon: <FolderKanban className="size-6 opacity-40" />,
            title: t("packages.subscriptions.empty_text"),
          }}
        />
      </div>
    </PageLayout>
  );
}
