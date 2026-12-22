import * as React from "react";
import {
  CheckCircle2,
  Eye,
  FileCheck,
  FilePlus2,
  RefreshCw,
  Search,
  ShieldCheck,
  Upload,
} from "lucide-react";
import {
  Badge,
  Button,
  Card,
  DataTable,
  DonutProgressCard,
  type DonutProgressSegment,
  Input,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@k2net/ui";
import { useTranslation, type TranslationKey } from "@k2net/i18n";
import type { EnrichedOrganization } from "../types";
import type { ComplianceDocumentItem, OrganizationComplianceSummary } from "./compliance/compliance-types";
import { useAdminComplianceDocuments } from "./compliance/useAdminComplianceDocuments";
import { buildAdminComplianceColumns } from "./compliance/admin-compliance-columns";
import {
  RequestDocumentModal,
  RequestRevisionModal,
  UploadOfficialDocumentModal,
  VerifyDocumentModal,
} from "./compliance/AdminComplianceModals";
import { AdminCompliancePreviewModal } from "./compliance/AdminCompliancePreviewModal";
import { DeleteComplianceSlotModal } from "./compliance/DeleteComplianceSlotModal";

interface OrgDocumentsTabProps {
  organization: EnrichedOrganization;
}

function kycStatusBadgeKey(status?: string): TranslationKey {
  if (status === "KYC_VERIFIED") return "workspace.kyc_status_verified";
  if (status === "PENDING_REVIEW") return "workspace.kyc_status_pending";
  if (status === "ACTION_REQUIRED") return "workspace.kyc_status_action_required";
  return "workspace.kyc_status_unverified";
}

function ContractSummaryCard({
  title,
  doc,
  onPreview,
}: {
  title: string;
  doc?: ComplianceDocumentItem;
  onPreview: (doc: ComplianceDocumentItem) => void;
}) {
  const { t } = useTranslation();
  const isVerified = doc?.status === "VERIFIED";
  return (
    <Card className="p-4 justify-between gap-2.5 bg-card border-border h-full">
      <div className="space-y-2.5">
        <div className="flex items-center justify-between gap-2 pb-2 border-groove-b">
          <div className="size-7 rounded-md bg-muted border border-border flex items-center justify-center text-foreground">
            {isVerified ? <CheckCircle2 className="size-3.5 text-primary" /> : <FileCheck className="size-3.5 text-muted-foreground" />}
          </div>
          <Badge
            variant={isVerified ? "outline" : "secondary"}
            className={`text-[10px] font-mono ${isVerified ? "border-primary/40 text-primary" : ""}`}
          >
            {doc?.status || "REQUIRED"}
          </Badge>
        </div>
        <div>
          <div className="text-xs font-semibold text-foreground truncate">{title}</div>
          <div className="text-[11px] font-mono text-muted-foreground truncate mt-0.5">
            {doc?.fileName || t("workspace.kyc_no_file_yet")}
          </div>
        </div>
      </div>
      <div className="pt-2 border-groove-t flex items-center justify-between text-[11px]">
        <span className="font-mono text-muted-foreground">
          {doc?.expiryDate ? `Exp: ${doc.expiryDate}` : t("workspace.kyc_card_no_expiry")}
        </span>
        {doc?.objectKey && (
          <Button type="button" size="xs" variant="ghost" onClick={() => onPreview(doc)} className="gap-1">
            <Eye className="size-3" />
            {t("workspace.fm_btn_preview")}
          </Button>
        )}
      </div>
    </Card>
  );
}

function buildKycDonutSegments(
  summary: OrganizationComplianceSummary | undefined,
  t: (key: TranslationKey) => string
): { pct: number; verified: number; total: number; segments: DonutProgressSegment[] } {
  const verified = summary?.verifiedMandatory ?? 0;
  const total = summary?.totalMandatory ?? 0;
  const pending = summary?.pendingReviewCount ?? 0;
  const action = (summary?.revisionRequiredCount ?? 0) + (summary?.expiredCount ?? 0);
  const required = Math.max(0, total - verified - pending - action);
  const pct = summary?.completionPercentage ?? 0;

  return {
    pct,
    verified,
    total,
    segments: [
      { id: "verified", label: t("workspace.kyc_doc_status_verified"), shortLabel: "VERIFIED", count: verified, tone: "primary" },
      { id: "pending", label: t("workspace.kyc_doc_status_pending"), shortLabel: "PENDING", count: pending, tone: "neutral" },
      { id: "action", label: t("workspace.kyc_kpi_action"), shortLabel: "ACTION", count: action, tone: "destructive" },
      { id: "required", label: t("workspace.kyc_doc_status_required"), shortLabel: "REQUIRED", count: required, tone: "muted" },
    ],
  };
}

export function OrgDocumentsTab({ organization: org }: OrgDocumentsTabProps) {
  const { t } = useTranslation();
  const slug = org.slug || "";

  const [searchQuery, setSearchQuery] = React.useState("");
  const [statusFilter, setStatusFilter] = React.useState("ALL");
  const [categoryFilter, setCategoryFilter] = React.useState("ALL");

  const [requestOpen, setRequestOpen] = React.useState(false);
  const [officialOpen, setOfficialOpen] = React.useState(false);
  const [officialTarget, setOfficialTarget] = React.useState<ComplianceDocumentItem | null>(null);
  const [verifyTarget, setVerifyTarget] = React.useState<ComplianceDocumentItem | null>(null);
  const [revisionTarget, setRevisionTarget] = React.useState<ComplianceDocumentItem | null>(null);
  const [previewTarget, setPreviewTarget] = React.useState<ComplianceDocumentItem | null>(null);
  const [deleteTarget, setDeleteTarget] = React.useState<ComplianceDocumentItem | null>(null);

  const {
    token,
    summary,
    isLoading,
    isFetching,
    refetch,
    requestDocumentMutation,
    uploadOfficialMutation,
    verifyMutation,
    requestRevisionMutation,
    deleteSlotMutation,
    downloadDocument,
  } = useAdminComplianceDocuments(slug);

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

  const mouDoc = documents.find((d) => d.docCode === "MOU_SAAS");
  const bastDoc = documents.find((d) => d.docCode === "BAST_ONBOARDING");
  const slaDoc = documents.find((d) => d.docCode === "SLA_COMMITMENT");
  const donut = React.useMemo(() => buildKycDonutSegments(summary, t), [summary, t]);

  const columns = React.useMemo(
    () =>
      buildAdminComplianceColumns({
        t,
        onPreviewHistory: setPreviewTarget,
        onDownload: (doc) => void downloadDocument(doc),
        onVerify: setVerifyTarget,
        onRequestRevision: setRevisionTarget,
        onUploadOfficial: (doc) => {
          setOfficialTarget(doc);
          setOfficialOpen(true);
        },
        onDelete: setDeleteTarget,
      }),
    [downloadDocument, t]
  );

  return (
    <div className="space-y-5">
      {/* 1. Live B2B Compliance & KYC Status Header */}
      <Card className="p-4 bg-card border-border space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="size-9 rounded-md border border-border bg-muted/50 flex items-center justify-center shrink-0">
              <ShieldCheck className="size-4 text-foreground" />
            </div>
            <div className="min-w-0 space-y-0.5">
              <div className="flex items-center gap-2 flex-wrap">
                <h3 className="text-sm font-semibold text-foreground">
                  {t("organizations.doc_kyc_header_title")}
                </h3>
                <Badge
                  variant={summary?.kycStatus === "KYC_VERIFIED" ? "outline" : "secondary"}
                  className={`text-[10px] font-mono ${
                    summary?.kycStatus === "KYC_VERIFIED"
                      ? "border-primary/40 text-primary"
                      : summary?.kycStatus === "ACTION_REQUIRED"
                        ? "border-destructive/40 text-destructive"
                        : ""
                  }`}
                >
                  {t(kycStatusBadgeKey(summary?.kycStatus))}
                </Badge>
              </div>
              <p className="text-xs text-muted-foreground">
                {t("workspace.kyc_kpi_mandatory_sub", {
                  verified: summary?.verifiedMandatory ?? 0,
                  total: summary?.totalMandatory ?? 0,
                })}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 flex-wrap">
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => setRequestOpen(true)}
              className="h-7 px-2.5 text-xs font-medium gap-1.5"
            >
              <FilePlus2 className="size-3.5" />
              {t("workspace.kyc_btn_request_doc")}
            </Button>
            <Button
              type="button"
              size="sm"
              onClick={() => {
                setOfficialTarget(null);
                setOfficialOpen(true);
              }}
              className="h-7 px-2.5 text-xs font-medium gap-1.5"
            >
              <Upload className="size-3.5" />
              {t("workspace.kyc_btn_upload_official")}
            </Button>
          </div>
        </div>
      </Card>

      {/* 2. Dynamic Key Contract Cards + Shared @k2net/ui Interactive KYC Donut Chart */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <ContractSummaryCard title={t("workspace.kyc_card_mou_title")} doc={mouDoc} onPreview={setPreviewTarget} />
        <ContractSummaryCard title={t("workspace.kyc_card_bast_title")} doc={bastDoc} onPreview={setPreviewTarget} />
        <ContractSummaryCard title={t("workspace.kyc_card_sla_title")} doc={slaDoc} onPreview={setPreviewTarget} />
        <DonutProgressCard
          glowingEffect
          title={t("workspace.kyc_kpi_mandatory")}
          centerValue={`${donut.pct}%`}
          centerLabel={`${donut.verified}/${donut.total}`}
          segments={donut.segments}
        />
      </div>

      {/* 3. Filter Toolbar + Universal Enterprise DataTable */}
      <Card className="border-border bg-card overflow-hidden">
        <div className="p-3 border-b border-border flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5 flex-1 min-w-[200px]">
            <div className="relative flex-1 max-w-xs min-w-[180px]">
              <Search className="size-3.5 text-muted-foreground absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <Input
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={t("workspace.kyc_search_placeholder")}
                className="h-7 pl-8 text-xs"
              />
            </div>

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

          <Button type="button" size="sm" variant="outline" onClick={refetch} className="h-7 w-7 p-0" aria-label={t("common.refresh")}>
            <RefreshCw className={`size-3.5 ${isFetching ? "animate-spin" : ""}`} />
          </Button>
        </div>

        <DataTable
          columns={columns}
          data={filteredDocs}
          isLoading={isLoading}
          density="compact"
          emptyState={{
            icon: <FileCheck className="size-5 text-muted-foreground/60" />,
            title: t("workspace.kyc_empty_title"),
            description: t("workspace.kyc_empty_desc"),
          }}
          containerClassName="border-0 rounded-none shadow-none bg-transparent"
        />
      </Card>

      {/* 4. Modals */}
      <RequestDocumentModal
        open={requestOpen}
        isSubmitting={requestDocumentMutation.isPending}
        onOpenChange={setRequestOpen}
        onSubmit={(payload) =>
          requestDocumentMutation.mutate(payload, { onSuccess: () => setRequestOpen(false) })
        }
      />

      <UploadOfficialDocumentModal
        open={officialOpen}
        targetDoc={officialTarget}
        documents={documents}
        isUploading={uploadOfficialMutation.isPending}
        onOpenChange={setOfficialOpen}
        onSubmit={(payload) =>
          uploadOfficialMutation.mutate(payload, { onSuccess: () => setOfficialOpen(false) })
        }
      />

      <VerifyDocumentModal
        doc={verifyTarget}
        isSubmitting={verifyMutation.isPending}
        onClose={() => setVerifyTarget(null)}
        onConfirm={(payload) =>
          verifyMutation.mutate(payload, { onSuccess: () => setVerifyTarget(null) })
        }
      />

      <RequestRevisionModal
        doc={revisionTarget}
        isSubmitting={requestRevisionMutation.isPending}
        onClose={() => setRevisionTarget(null)}
        onConfirm={(payload) =>
          requestRevisionMutation.mutate(payload, { onSuccess: () => setRevisionTarget(null) })
        }
      />

      <AdminCompliancePreviewModal
        slug={slug}
        token={token}
        doc={previewTarget}
        onClose={() => setPreviewTarget(null)}
        onDownload={(doc, ver) => void downloadDocument(doc, ver)}
      />

      <DeleteComplianceSlotModal
        doc={deleteTarget}
        isDeleting={deleteSlotMutation.isPending}
        onClose={() => setDeleteTarget(null)}
        onConfirm={(doc) =>
          deleteSlotMutation.mutate(doc.id, { onSuccess: () => setDeleteTarget(null) })
        }
      />
    </div>
  );
}
