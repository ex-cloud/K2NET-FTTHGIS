import * as React from "react";
import { Link } from "@tanstack/react-router";
import {
  AlertTriangle,
  Clock,
  ExternalLink,
  FileCheck2,
  ShieldCheck,
} from "lucide-react";
import {
  Button,
  DataTable,
  DonutProgressCard,
  EnterpriseCommandCenterShell,
  EnterpriseKpiGrid,
  EnterpriseToolbar,
  RichKpiCard,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@k2net/ui";
import { useTranslation, type TranslationKey } from "@k2net/i18n";
import { usePermissions } from "../../hooks/use-permissions";
import type { ComplianceDocumentItem } from "../../components/compliance/compliance-types";
import { useTenantCompliance } from "../../components/compliance/useTenantCompliance";
import { buildTenantComplianceColumns } from "../../components/compliance/tenant-compliance-columns";
import {
  TenantCompliancePreviewModal,
  TenantComplianceUploadModal,
} from "../../components/compliance/TenantComplianceModals";

function kycStatusLabelKey(status?: string): TranslationKey {
  if (status === "KYC_VERIFIED") return "workspace.kyc_status_verified";
  if (status === "PENDING_REVIEW") return "workspace.kyc_status_pending";
  if (status === "ACTION_REQUIRED") return "workspace.kyc_status_action_required";
  return "workspace.kyc_status_unverified";
}

function ComplianceKpiSection({
  summary,
}: {
  summary?: ReturnType<typeof useTenantCompliance>["summary"];
}) {
  const { t } = useTranslation();
  const verified = summary?.verifiedMandatory ?? 0;
  const total = summary?.totalMandatory ?? 0;
  const pct = Math.max(0, Math.min(100, summary?.completionPercentage ?? 0));
  const pending = summary?.pendingReviewCount ?? 0;
  const revision = summary?.revisionRequiredCount ?? 0;
  const expired = summary?.expiredCount ?? 0;

  return (
    <EnterpriseKpiGrid columns={4}>
      <RichKpiCard
        title={t("workspace.kyc_kpi_status")}
        value={t(kycStatusLabelKey(summary?.kycStatus))}
        description={t("workspace.kyc_kpi_mandatory_sub", { verified, total })}
        icon={<ShieldCheck className="size-4" />}
        className="p-4"
        sparkline={
          <div className="pt-2 border-groove-t flex items-center justify-between text-[11px] font-mono text-muted-foreground">
            <span className="truncate">{t("workspace.kyc_kpi_mandatory")}</span>
            <span className="font-semibold text-foreground tabular-nums">{pct}%</span>
          </div>
        }
      />
      <RichKpiCard
        title={t("workspace.kyc_kpi_pending")}
        value={String(pending)}
        description={t("workspace.kyc_kpi_pending_sub")}
        icon={<Clock className="size-4" />}
        className="p-4"
        sparkline={
          <div className="pt-2 border-groove-t flex items-center justify-between text-[11px] font-mono text-muted-foreground">
            <span className="truncate">{t("workspace.kyc_doc_status_verified")}</span>
            <span className="font-semibold text-foreground tabular-nums">
              {verified}/{total}
            </span>
          </div>
        }
      />
      <RichKpiCard
        title={t("workspace.kyc_kpi_action")}
        value={String(revision + expired)}
        description={t("workspace.kyc_kpi_action_sub", { revision, expired })}
        icon={<AlertTriangle className="size-4" />}
        className="p-4"
        sparkline={
          <div className="pt-2 border-groove-t flex items-center justify-between text-[11px] font-mono text-muted-foreground">
            <span className="truncate">{t("workspace.kyc_doc_status_required")}</span>
            <span className="font-semibold text-foreground tabular-nums">
              {Math.max(0, total - verified - pending - (revision + expired))}
            </span>
          </div>
        }
      />
      <DonutProgressCard
        glowingEffect
        title={t("workspace.kyc_kpi_mandatory")}
        centerValue={`${pct}%`}
        centerLabel={`${verified}/${total}`}
        segments={[
          {
            id: "verified",
            label: t("workspace.kyc_doc_status_verified"),
            shortLabel: "VERIFIED",
            count: verified,
            tone: "primary",
          },
          {
            id: "pending",
            label: t("workspace.kyc_doc_status_pending"),
            shortLabel: "PENDING",
            count: pending,
            tone: "neutral",
          },
          {
            id: "action",
            label: t("workspace.kyc_kpi_action"),
            shortLabel: "ACTION",
            count: revision + expired,
            tone: "destructive",
          },
          {
            id: "required",
            label: t("workspace.kyc_doc_status_required"),
            shortLabel: "REQUIRED",
            count: Math.max(0, total - verified - pending - (revision + expired)),
            tone: "muted",
          },
        ]}
      />
    </EnterpriseKpiGrid>
  );
}

export function ComplianceDocumentsPage() {
  const { t } = useTranslation();
  const { canAccess } = usePermissions();
  const canUpload = canAccess("org.compliance.upload");

  const [searchQuery, setSearchQuery] = React.useState("");
  const [statusFilter, setStatusFilter] = React.useState("ALL");
  const [categoryFilter, setCategoryFilter] = React.useState("ALL");
  const [compactView, setCompactView] = React.useState(false);

  const [uploadTarget, setUploadTarget] = React.useState<ComplianceDocumentItem | null>(null);
  const [previewTarget, setPreviewTarget] = React.useState<ComplianceDocumentItem | null>(null);

  const {
    summary,
    isLoading,
    isFetching,
    refetch,
    uploadMutation,
    downloadDocument,
  } = useTenantCompliance(true);

  const documents = React.useMemo(() => summary?.documents ?? [], [summary]);

  const filteredDocs = React.useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return documents.filter((d) => {
      if (statusFilter !== "ALL" && d.status !== statusFilter) return false;
      if (categoryFilter !== "ALL" && d.category !== categoryFilter) return false;
      if (!q) return true;
      return (
        d.title.toLowerCase().includes(q) ||
        d.docCode.toLowerCase().includes(q) ||
        (d.fileName || "").toLowerCase().includes(q)
      );
    });
  }, [categoryFilter, documents, searchQuery, statusFilter]);

  const columns = React.useMemo(
    () =>
      buildTenantComplianceColumns({
        t,
        canUpload,
        onUpload: setUploadTarget,
        onPreviewHistory: setPreviewTarget,
        onDownload: (doc) => void downloadDocument(doc),
      }),
    [canUpload, downloadDocument, t]
  );

  return (
    <>
      <EnterpriseCommandCenterShell
        icon={<FileCheck2 className="size-5" />}
        title={t("workspace.kyc_title")}
        description={t("workspace.kyc_subtitle")}
        compactView={compactView}
        metaChips={[
          {
            label: t(kycStatusLabelKey(summary?.kycStatus)),
            count: `${summary?.completionPercentage ?? 0}%`,
          },
          {
            label: t("workspace.kyc_kpi_pending"),
            count: summary?.pendingReviewCount ?? 0,
            variant: "muted",
          },
        ]}
        kpiGrid={<ComplianceKpiSection summary={summary} />}
        toolbar={
          <EnterpriseToolbar
            searchValue={searchQuery}
            onSearchChange={setSearchQuery}
            searchPlaceholder={t("workspace.kyc_search_placeholder")}
            compactView={compactView}
            onToggleCompactView={() => setCompactView((v) => !v)}
            onRefresh={refetch}
            isRefreshing={isFetching}
            filters={
              <div className="flex flex-wrap items-center gap-1.5">
                <Select value={statusFilter} onValueChange={setStatusFilter}>
                  <SelectTrigger className="h-7 w-40 text-xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="ALL" className="text-xs">{t("workspace.kyc_filter_all_status")}</SelectItem>
                    <SelectItem value="REQUIRED" className="text-xs">{t("workspace.kyc_doc_status_required")}</SelectItem>
                    <SelectItem value="PENDING_REVIEW" className="text-xs">{t("workspace.kyc_doc_status_pending")}</SelectItem>
                    <SelectItem value="REVISION_REQUIRED" className="text-xs">{t("workspace.kyc_doc_status_revision")}</SelectItem>
                    <SelectItem value="VERIFIED" className="text-xs">{t("workspace.kyc_doc_status_verified")}</SelectItem>
                    <SelectItem value="EXPIRED" className="text-xs">{t("workspace.kyc_doc_status_expired")}</SelectItem>
                  </SelectContent>
                </Select>

                <Select value={categoryFilter} onValueChange={setCategoryFilter}>
                  <SelectTrigger className="h-7 w-36 text-xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="ALL" className="text-xs">{t("workspace.kyc_filter_all_categories")}</SelectItem>
                    <SelectItem value="COMPLIANCE" className="text-xs">COMPLIANCE</SelectItem>
                    <SelectItem value="LEGAL" className="text-xs">LEGAL</SelectItem>
                    <SelectItem value="TECHNICAL" className="text-xs">TECHNICAL</SelectItem>
                    <SelectItem value="BILLING" className="text-xs">BILLING</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            }
            primaryAction={
              <Button asChild size="sm" variant="outline" className="h-7 px-2.5 text-xs font-medium gap-1.5">
                <Link to="/files" search={{ category: "COMPLIANCE" }}>
                  {t("workspace.kyc_btn_open_vault")}
                  <ExternalLink className="size-3.5" />
                </Link>
              </Button>
            }
          />
        }
      >
        <DataTable
          columns={columns}
          data={filteredDocs}
          isLoading={isLoading}
          density="compact"
          emptyState={{
            icon: <FileCheck2 className="size-5 text-muted-foreground/60" />,
            title: t("workspace.kyc_empty_title"),
            description: t("workspace.kyc_empty_desc"),
          }}
          containerClassName="border-0 rounded-none shadow-none bg-transparent"
        />
      </EnterpriseCommandCenterShell>

      <TenantComplianceUploadModal
        doc={uploadTarget}
        isUploading={uploadMutation.isPending}
        onClose={() => setUploadTarget(null)}
        onSubmit={(payload) =>
          uploadMutation.mutate(payload, { onSuccess: () => setUploadTarget(null) })
        }
      />

      <TenantCompliancePreviewModal
        doc={previewTarget}
        onClose={() => setPreviewTarget(null)}
        onDownload={(doc, ver) => void downloadDocument(doc, ver)}
      />
    </>
  );
}
