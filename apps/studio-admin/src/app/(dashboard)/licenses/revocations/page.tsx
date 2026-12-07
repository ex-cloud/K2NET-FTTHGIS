import * as React from "react";
import type { ColumnDef } from "@tanstack/react-table";
import {
  Badge,
  Button,
  DataTable,
  DataTableColumnHeader,
  EnterpriseCommandCenterShell,
  EnterpriseKpiGrid,
  EnterpriseToolbar,
  RichKpiCard,
  Skeleton,
  toast,
  type EnterpriseCommandCenterMetaChip,
} from "@k2net/ui";
import { useTranslation } from "@k2net/i18n";
import {
  AlertOctagon,
  Ban,
  Building2,
  CheckCircle2,
  Copy,
  RotateCcw,
  ShieldAlert,
  Sliders,
} from "lucide-react";
import {
  useAllLicenses,
  type LicenseItem,
} from "@/hooks/useOrganizationLicenses";
import { LicenseRevokeModal } from "@/components/licenses/LicenseRevokeModal";
import { LicenseReinstateModal } from "@/components/licenses/LicenseReinstateModal";
import { EditLicenseModal } from "@/components/licenses/EditLicenseModal";

export default function LicenseRevocationsPage() {
  const { t } = useTranslation();
  const { data: licenses = [], isLoading, isFetching, refetch } = useAllLicenses();

  const [search, setSearch] = React.useState<string>("");
  const [compactView, setCompactView] = React.useState<boolean>(false);
  const [revokeModalOpen, setRevokeModalOpen] = React.useState<boolean>(false);
  const [reinstateModalOpen, setReinstateModalOpen] = React.useState<boolean>(false);
  const [editModalOpen, setEditModalOpen] = React.useState<boolean>(false);
  const [selectedLicense, setSelectedLicense] = React.useState<LicenseItem | null>(null);

  const revokedLicenses = React.useMemo(
    () =>
      licenses.filter(
        (lic) => lic.status === "REVOKED" || lic.status === "SUSPENDED"
      ),
    [licenses]
  );

  const totalRevoked = licenses.filter((l) => l.status === "REVOKED").length;
  const totalSuspended = licenses.filter((l) => l.status === "SUSPENDED").length;
  const totalActive = licenses.filter((l) => l.status === "ACTIVE").length;
  const totalAll = licenses.length;
  const activePct = totalAll > 0 ? Math.round((totalActive / totalAll) * 100) : 0;

  const filteredLicenses = React.useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return revokedLicenses;
    return revokedLicenses.filter(
      (item) =>
        item.licenseKey.toLowerCase().includes(q) ||
        Boolean(item.organizationName?.toLowerCase().includes(q)) ||
        Boolean(item.organizationSlug?.toLowerCase().includes(q)) ||
        item.planName.toLowerCase().includes(q) ||
        Boolean(item.notes?.toLowerCase().includes(q))
    );
  }, [revokedLicenses, search]);

  const handleCopyKey = React.useCallback(
    (key: string) => {
      navigator.clipboard.writeText(key).then(() => {
        toast.success(t("license.actions.copied"));
      });
    },
    [t]
  );

  const handleOpenEdit = React.useCallback((item: LicenseItem) => {
    setSelectedLicense(item);
    setEditModalOpen(true);
  }, []);

  const handleOpenReinstate = React.useCallback((item: LicenseItem) => {
    setSelectedLicense(item);
    setReinstateModalOpen(true);
  }, []);

  const handleTriggerKillSwitch = () => {
    const firstActive = licenses.find((l) => l.status === "ACTIVE") || null;
    setSelectedLicense(firstActive);
    setRevokeModalOpen(true);
  };

  const metaChips = React.useMemo<EnterpriseCommandCenterMetaChip[]>(
    () => [
      {
        label: t("license.revocations.total_revoked"),
        count: totalRevoked,
        variant: totalRevoked > 0 ? "destructive" : "muted",
      },
      {
        label: t("license.revocations.total_suspended"),
        count: totalSuspended,
        variant: totalSuspended > 0 ? "destructive" : "muted",
      },
      {
        label: t("license.revocations.active_compliant"),
        count: totalActive,
      },
    ],
    [t, totalRevoked, totalSuspended, totalActive]
  );

  const columns = React.useMemo<ColumnDef<LicenseItem>[]>(
    () => [
      {
        accessorKey: "maskedLicenseKey",
        header: ({ column }) => (
          <DataTableColumnHeader column={column} title={t("license.table.license_key")} />
        ),
        cell: ({ row }) => {
          const lic = row.original;
          return (
            <div className="flex items-center gap-1.5 font-mono text-xs font-medium">
              <span className="text-foreground line-through opacity-80">
                {lic.maskedLicenseKey}
              </span>
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                onClick={(e) => {
                  e.stopPropagation();
                  handleCopyKey(lic.licenseKey);
                }}
                className="size-5 text-muted-foreground hover:text-foreground"
                title={t("license.actions.copy_key")}
              >
                <Copy className="size-3" />
              </Button>
            </div>
          );
        },
      },
      {
        accessorKey: "organizationName",
        header: ({ column }) => (
          <DataTableColumnHeader column={column} title={t("license.table.tenant_org")} />
        ),
        cell: ({ row }) => (
          <div className="flex items-center gap-1.5 text-xs">
            <Building2 className="size-3.5 text-muted-foreground shrink-0" />
            <span className="font-medium text-foreground">
              {row.original.organizationName || "—"}
            </span>
          </div>
        ),
      },
      {
        accessorKey: "planName",
        header: ({ column }) => (
          <DataTableColumnHeader column={column} title={t("license.table.plan_tier")} />
        ),
        cell: ({ row }) => (
          <Badge variant="outline" className="text-[10px] font-mono">
            {row.original.planName}
          </Badge>
        ),
      },
      {
        accessorKey: "status",
        header: ({ column }) => (
          <DataTableColumnHeader column={column} title={t("license.table.status")} />
        ),
        cell: ({ row }) => {
          const lic = row.original;
          return (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-xs border border-border bg-muted/30 text-muted-foreground text-[10px] font-mono font-medium">
              <span className="size-1.5 rounded-full bg-muted-foreground" />
              {lic.status === "REVOKED"
                ? t("license.status.revoked")
                : t("license.status.suspended")}
            </span>
          );
        },
      },
      {
        accessorKey: "notes",
        header: t("license.revocations.revocation_reason"),
        cell: ({ row }) => (
          <span className="text-xs font-mono text-muted-foreground italic truncate block max-w-[260px]">
            {row.original.notes || "—"}
          </span>
        ),
      },
      {
        id: "actions",
        header: () => <div className="text-right">{t("license.table.actions")}</div>,
        cell: ({ row }) => {
          const lic = row.original;
          return (
            <div className="flex items-center justify-end gap-1.5">
              <Button
                type="button"
                variant="outline"
                size="xs"
                onClick={(e) => {
                  e.stopPropagation();
                  handleOpenReinstate(lic);
                }}
                className="h-6 px-2 text-[11px] font-medium gap-1 text-primary hover:text-primary hover:bg-primary/10 border-primary/30"
                title={t("license.actions.reinstate_license")}
              >
                <RotateCcw className="size-3" />
                <span>{t("license.actions.reinstate_license")}</span>
              </Button>
              <Button
                type="button"
                variant="outline"
                size="xs"
                onClick={(e) => {
                  e.stopPropagation();
                  handleOpenEdit(lic);
                }}
                className="h-6 px-1.5 text-[11px] font-medium gap-1 text-muted-foreground hover:text-foreground"
                title={t("license.actions.edit_details")}
              >
                <Sliders className="size-3" />
              </Button>
            </div>
          );
        },
      },
    ],
    [t, handleCopyKey, handleOpenReinstate, handleOpenEdit]
  );

  return (
    <>
      <EnterpriseCommandCenterShell
        title={t("license.revocations.title")}
        description={t("license.revocations.desc")}
        icon={<Ban className="h-5 w-5 text-primary" />}
        metaChips={metaChips}
        compactView={compactView}
        kpiGrid={
          <EnterpriseKpiGrid columns={3}>
            <RichKpiCard
              title={t("license.revocations.total_revoked")}
              value={isLoading ? <Skeleton className="h-7 w-12" /> : totalRevoked}
              description={t("license.revocations.kpi_revoked_desc")}
              icon={<AlertOctagon className="h-3.5 w-3.5 text-destructive" />}
            />
            <RichKpiCard
              title={t("license.revocations.total_suspended")}
              value={isLoading ? <Skeleton className="h-7 w-12" /> : totalSuspended}
              description={t("license.revocations.kpi_suspended_desc")}
              icon={<Ban className="h-3.5 w-3.5" />}
            />
            <RichKpiCard
              title={t("license.revocations.active_compliant")}
              value={isLoading ? <Skeleton className="h-7 w-12" /> : totalActive}
              subValue={isLoading ? undefined : `${activePct}%`}
              description={t("license.revocations.kpi_active_desc")}
              icon={<CheckCircle2 className="h-3.5 w-3.5 text-primary" />}
            />
          </EnterpriseKpiGrid>
        }
        toolbar={
          <EnterpriseToolbar
            searchValue={search}
            onSearchChange={setSearch}
            searchPlaceholder={t("license.table.search_placeholder")}
            clearSearchLabel={t("common.clear_search")}
            hasActiveFilters={search.trim() !== ""}
            onResetFilters={() => setSearch("")}
            resetLabel={t("common.reset")}
            compactView={compactView}
            onToggleCompactView={() => setCompactView((prev) => !prev)}
            compactViewLabel={
              compactView ? t("common.show_kpi_strip") : t("common.hide_kpi_strip")
            }
            onRefresh={() => refetch()}
            isRefreshing={isFetching}
            refreshLabel={t("common.refresh")}
            primaryAction={
              <Button
                type="button"
                variant="destructive"
                size="sm"
                onClick={handleTriggerKillSwitch}
                className="gap-1.5 text-xs font-medium"
              >
                <ShieldAlert className="size-3.5" />
                <span>{t("license.revocations.trigger_killswitch")}</span>
              </Button>
            }
          />
        }
      >
        <DataTable
          columns={columns}
          data={filteredLicenses}
          isLoading={isLoading}
          density="compact"
          showPagination
          pageSize={10}
          containerClassName="border-0 rounded-none shadow-none bg-transparent"
          emptyState={{
            icon: <Ban className="size-8 text-muted-foreground/50" />,
            title: t("license.revocations.empty_title"),
            description: t("license.revocations.empty_desc"),
          }}
        />
      </EnterpriseCommandCenterShell>

      {/* Operational Modals */}
      <LicenseRevokeModal
        license={selectedLicense}
        open={revokeModalOpen}
        onOpenChange={setRevokeModalOpen}
        onSuccess={() => refetch()}
      />
      <LicenseReinstateModal
        license={selectedLicense}
        open={reinstateModalOpen}
        onOpenChange={setReinstateModalOpen}
        onSuccess={() => refetch()}
      />
      <EditLicenseModal
        license={selectedLicense}
        open={editModalOpen}
        onOpenChange={setEditModalOpen}
      />
    </>
  );
}
