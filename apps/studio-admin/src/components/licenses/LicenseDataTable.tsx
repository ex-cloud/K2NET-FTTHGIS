import * as React from "react";
import {
  Table,
  TableHeader,
  TableBody,
  TableRow,
  TableHead,
  TableCell,
  Button,
  toast,
} from "@k2net/ui";
import { useTranslation } from "@k2net/i18n";
import {
  Copy,
  Clock,
  Download,
  Ban,
  Building2,
  Bell,
  Cpu,
  Sliders,
} from "lucide-react";
import type { LicenseItem } from "@/hooks/useOrganizationLicenses";
import { LifecycleStatusBadge } from "@/components/common/LifecycleStatusBadge";
import { formatRemainingDays } from "@/lib/formatters";
import { EditLicenseModal } from "./EditLicenseModal";
import { LicenseRevokeModal } from "./LicenseRevokeModal";
import { OfflineCertExportModal } from "./OfflineCertExportModal";
import { LicenseNotificationLogsModal } from "./LicenseNotificationLogsModal";

interface LicenseDataTableProps {
  licenses: LicenseItem[];
  loading?: boolean;
}

interface LicenseTableRowProps {
  lic: LicenseItem;
  onCopyKey: (key: string) => void;
  onEdit: (lic: LicenseItem) => void;
  onExport: (lic: LicenseItem) => void;
  onNotifications: (lic: LicenseItem) => void;
  onRevoke: (lic: LicenseItem) => void;
}

function LicenseQuotaPills({ lic }: { lic: LicenseItem }) {
  const { t } = useTranslation();
  const isCustom = lic.custom ?? false;

  return (
    <div className="flex flex-wrap items-center gap-1 text-[10px] font-mono">
      {isCustom && (
        <span
          className="px-1 py-0.2 rounded-xs border border-primary/40 bg-primary/10 text-primary text-[9px] font-sans font-medium"
          title={t("license.table.custom_tooltip")}
        >
          {t("license.table.custom_badge")}
        </span>
      )}
      <span className="px-1.5 py-0.5 rounded-xs border border-border/60 bg-muted/20 text-foreground" title={t("license.modal.max_projects")}>
        Proj: {lic.overrideMaxProjects ?? lic.entitlements?.maxProjects ?? "-"}
      </span>
      <span className="px-1.5 py-0.5 rounded-xs border border-border/60 bg-muted/20 text-foreground" title={t("license.modal.max_olts_capacity")}>
        OLT: {lic.overrideMaxOlts ?? lic.entitlements?.maxOlts ?? "-"}
      </span>
      <span className="px-1.5 py-0.5 rounded-xs border border-border/60 bg-muted/20 text-foreground" title={t("license.modal.max_odps")}>
        ODP: {lic.overrideMaxOdps ?? lic.entitlements?.maxOdps ?? "-"}
      </span>
      <span className="px-1.5 py-0.5 rounded-xs border border-border/60 bg-muted/20 text-foreground" title={t("license.modal.max_customers")}>
        Subs: {lic.overrideMaxCustomers ?? lic.entitlements?.maxCustomers ?? "-"}
      </span>
    </div>
  );
}

function LicenseRowActions({
  lic,
  onEdit,
  onExport,
  onNotifications,
  onRevoke,
}: Omit<LicenseTableRowProps, "onCopyKey">) {
  const { t } = useTranslation();
  const isRevoked = lic.status === "REVOKED";

  return (
    <div className="flex items-center justify-end gap-1">
      <Button
        variant="outline"
        size="xs"
        onClick={() => onExport(lic)}
        className="h-6 px-2 text-[11px] font-medium gap-1"
        title={t("license.actions.export_cert")}
      >
        <Download className="size-3" />
        <span>.lic</span>
      </Button>

      <Button
        variant="outline"
        size="xs"
        onClick={() => onEdit(lic)}
        className="h-6 px-1.5 text-[11px] font-medium gap-1 text-muted-foreground hover:text-foreground"
        title={t("license.actions.edit_details")}
      >
        <Sliders className="size-3" />
      </Button>

      <Button
        variant="ghost"
        size="xs"
        onClick={() => onNotifications(lic)}
        className="h-6 px-1.5 text-[11px] text-muted-foreground hover:text-foreground"
        title={t("license.notifications.log_title")}
      >
        <Bell className="size-3" />
      </Button>

      {!isRevoked && (
        <Button
          variant="ghost"
          size="xs"
          onClick={() => onRevoke(lic)}
          className="h-6 px-1.5 text-[11px] text-muted-foreground hover:text-destructive"
          title={t("license.actions.revoke_license")}
        >
          <Ban className="size-3" />
        </Button>
      )}
    </div>
  );
}

function LicenseRow({
  lic,
  onCopyKey,
  onEdit,
  onExport,
  onNotifications,
  onRevoke,
}: LicenseTableRowProps) {
  const { t } = useTranslation();
  const isOffline =
    lic.activationType.toUpperCase().includes("OFFLINE") || Boolean(lic.machineFingerprint);

  return (
    <TableRow className="border-border/60 hover:bg-muted/15 transition-colors">
      {/* License Key & Hardware Fingerprint Badge */}
      <TableCell className="py-2 text-xs font-mono font-medium">
        <div className="flex items-center gap-1.5">
          <span className="text-foreground">{lic.maskedLicenseKey}</span>
          <Button
            variant="ghost"
            size="icon-xs"
            onClick={() => onCopyKey(lic.licenseKey)}
            className="size-5 text-muted-foreground hover:text-foreground"
            title={t("license.actions.copy_key")}
          >
            <Copy className="size-3" />
          </Button>
          {Boolean(lic.machineFingerprint) && (
            <span
              className="inline-flex items-center gap-1 px-1.5 py-0.2 rounded-xs border border-primary/30 bg-primary/10 text-primary text-[10px] font-mono cursor-help"
              title={`${t("license.table.airgap_chip_title")}: ${lic.machineFingerprint}`}
            >
              <Cpu className="size-2.5" />
              <span>HW</span>
            </span>
          )}
        </div>
      </TableCell>

      {/* Organization */}
      <TableCell className="py-2 text-xs">
        <div className="flex items-center gap-1.5">
          <Building2 className="size-3.5 text-muted-foreground shrink-0" />
          <div>
            <div className="font-medium text-foreground leading-tight">
              {lic.organizationName || "—"}
            </div>
            <div className="text-[10px] text-muted-foreground font-mono">
              {lic.organizationSlug}
            </div>
          </div>
        </div>
      </TableCell>

      {/* Plan Tier & Mode */}
      <TableCell className="py-2 text-xs">
        <div className="flex items-center gap-1.5">
          <span className="font-semibold text-foreground text-[11px]">
            {lic.planName}
          </span>
          <span
            className={`text-[10px] px-1 py-0.2 rounded-xs border ${
              isOffline
                ? "border-primary/40 bg-primary/5 text-primary font-medium"
                : "border-border/70 text-muted-foreground"
            }`}
          >
            {lic.activationType}
          </span>
        </div>
      </TableCell>

      {/* Status Badge */}
      <TableCell className="py-2 text-xs">
        <LifecycleStatusBadge status={lic.status} />
      </TableCell>

      {/* Days Remaining / Validity */}
      <TableCell className="py-2 text-xs">
        {lic.status === "REVOKED" ? (
          <div className="space-y-0.5">
            <span className="inline-flex items-center gap-1 text-[11px] text-destructive font-medium">
              <Ban className="size-3" />
              <span>{t("license.table.revoked_badge")}</span>
            </span>
            <div className="text-[10px] text-muted-foreground font-mono">
              {lic.validUntil ? lic.validUntil.substring(0, 10) : "—"}
            </div>
          </div>
        ) : (
          <div>
            {(() => {
              const remainingInfo = formatRemainingDays(lic.daysRemaining, t);
              return (
                <div className="flex items-center gap-1 text-[11px] font-medium">
                  <Clock className="size-3 text-muted-foreground" />
                  <span
                    className={
                      remainingInfo.isExpired
                        ? "text-destructive font-semibold"
                        : remainingInfo.isWarning
                        ? "text-amber-500 font-medium"
                        : "text-foreground"
                    }
                  >
                    {remainingInfo.text}
                  </span>
                </div>
              );
            })()}
            <div className="text-[10px] text-muted-foreground font-mono">
              {lic.validUntil ? lic.validUntil.substring(0, 10) : "—"}
            </div>
          </div>
        )}
      </TableCell>

      {/* Quota Entitlements Pills */}
      <TableCell className="py-2 text-xs">
        <LicenseQuotaPills lic={lic} />
      </TableCell>

      {/* Row Actions (Compact Density: size="xs") */}
      <TableCell className="py-2 text-xs text-right pr-4">
        <LicenseRowActions
          lic={lic}
          onEdit={onEdit}
          onExport={onExport}
          onNotifications={onNotifications}
          onRevoke={onRevoke}
        />
      </TableCell>
    </TableRow>
  );
}

export function LicenseDataTable({ licenses, loading }: LicenseDataTableProps) {
  const { t } = useTranslation();

  // Operational Modals State
  const [editModalOpen, setEditModalOpen] = React.useState<boolean>(false);
  const [revokeModalOpen, setRevokeModalOpen] = React.useState<boolean>(false);
  const [exportModalOpen, setExportModalOpen] = React.useState<boolean>(false);
  const [notificationsModalOpen, setNotificationsModalOpen] = React.useState<boolean>(false);
  const [selectedLicense, setSelectedLicense] = React.useState<LicenseItem | null>(null);

  const handleCopyKey = (key: string) => {
    navigator.clipboard.writeText(key).then(() => {
      toast.success(t("license.actions.copied"));
    });
  };

  const handleOpenEdit = (item: LicenseItem) => {
    setSelectedLicense(item);
    setEditModalOpen(true);
  };

  const handleOpenRevoke = (item: LicenseItem) => {
    setSelectedLicense(item);
    setRevokeModalOpen(true);
  };

  const handleOpenExport = (item: LicenseItem) => {
    setSelectedLicense(item);
    setExportModalOpen(true);
  };

  const handleOpenNotifications = (item: LicenseItem) => {
    setSelectedLicense(item);
    setNotificationsModalOpen(true);
  };

  return (
    <div className="flex flex-col h-full">
      {/* Dense Table */}
      <div className="flex-1 overflow-x-auto">
        <Table>
          <TableHeader>
            <TableRow className="border-border/80 bg-muted/25 hover:bg-muted/25 sticky top-0">
              <TableHead className="text-[11px] font-semibold text-foreground h-8 pl-4">
                {t("license.table.license_key")}
              </TableHead>
              <TableHead className="text-[11px] font-semibold text-foreground h-8">
                {t("license.table.tenant_org")}
              </TableHead>
              <TableHead className="text-[11px] font-semibold text-foreground h-8">
                {t("license.table.plan_tier")}
              </TableHead>
              <TableHead className="text-[11px] font-semibold text-foreground h-8">
                {t("license.table.status")}
              </TableHead>
              <TableHead className="text-[11px] font-semibold text-foreground h-8">
                {t("license.table.days_remaining")}
              </TableHead>
              <TableHead className="text-[11px] font-semibold text-foreground h-8">
                {t("license.table.entitlements")}
              </TableHead>
              <TableHead className="text-[11px] font-semibold text-foreground h-8 text-right pr-4">
                {t("license.table.actions")}
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {loading ? (
              <TableRow>
                <TableCell colSpan={7} className="h-32 text-center text-xs text-muted-foreground">
                  {t("common.loading")}
                </TableCell>
              </TableRow>
            ) : licenses.length === 0 ? (
              <TableRow>
                <TableCell colSpan={7} className="h-32 text-center text-xs text-muted-foreground">
                  <div className="flex flex-col items-center justify-center gap-1">
                    <p className="font-medium text-foreground">{t("license.table.empty_title")}</p>
                    <p className="text-[11px] text-muted-foreground">{t("license.table.empty_desc")}</p>
                  </div>
                </TableCell>
              </TableRow>
            ) : (
              licenses.map((lic) => (
                <LicenseRow
                  key={lic.id}
                  lic={lic}
                  onCopyKey={handleCopyKey}
                  onEdit={handleOpenEdit}
                  onExport={handleOpenExport}
                  onNotifications={handleOpenNotifications}
                  onRevoke={handleOpenRevoke}
                />
              ))
            )}
          </TableBody>
        </Table>
      </div>

      {/* Operational Modals */}
      <EditLicenseModal
        license={selectedLicense}
        open={editModalOpen}
        onOpenChange={setEditModalOpen}
      />
      <LicenseRevokeModal
        license={selectedLicense}
        open={revokeModalOpen}
        onOpenChange={setRevokeModalOpen}
      />
      <OfflineCertExportModal
        license={selectedLicense}
        open={exportModalOpen}
        onOpenChange={setExportModalOpen}
      />
      <LicenseNotificationLogsModal
        license={selectedLicense}
        open={notificationsModalOpen}
        onOpenChange={setNotificationsModalOpen}
      />
    </div>
  );
}
