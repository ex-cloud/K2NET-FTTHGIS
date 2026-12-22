import {
  AlertTriangle,
  CheckCircle2,
  Download,
  Eye,
  Trash2,
  Upload,
} from "lucide-react";
import {
  ActionTooltip,
  Badge,
  Button,
  DataTableColumnHeader,
  type ColumnDef,
} from "@k2net/ui";
import type { TranslationKey } from "@k2net/i18n";
import {
  formatComplianceSize,
  type ComplianceDocumentItem,
} from "./compliance-types";

type TranslateFn = (key: TranslationKey, params?: Record<string, string | number>) => string;

const STANDARD_CODES = new Set([
  "NIB_NPWP",
  "ISP_LICENSE",
  "MOU_SAAS",
  "BAST_ONBOARDING",
  "SLA_COMMITMENT",
]);

function renderStatusBadge(doc: ComplianceDocumentItem, t: TranslateFn) {
  if (doc.status === "VERIFIED") {
    return (
      <div className="space-y-0.5">
        <Badge variant="outline" className="text-[10px] font-medium border-primary/40 text-primary">
          {t("workspace.kyc_doc_status_verified")}
        </Badge>
        {doc.expiringSoon && (
          <div className="text-[10px] font-mono text-destructive">
            {t("workspace.kyc_doc_status_expiring_soon")}
          </div>
        )}
      </div>
    );
  }
  if (doc.status === "REVISION_REQUIRED" || doc.status === "EXPIRED") {
    return (
      <Badge variant="outline" className="text-[10px] font-medium border-destructive/40 text-destructive">
        {doc.status === "EXPIRED"
          ? t("workspace.kyc_doc_status_expired")
          : t("workspace.kyc_doc_status_revision")}
      </Badge>
    );
  }
  if (doc.status === "PENDING_REVIEW") {
    return (
      <Badge variant="secondary" className="text-[10px] font-medium text-foreground">
        {t("workspace.kyc_doc_status_pending")}
      </Badge>
    );
  }
  return (
    <Badge variant="outline" className="text-[10px] font-medium text-muted-foreground">
      {t("workspace.kyc_doc_status_required")}
    </Badge>
  );
}

function partyLabelKey(party: string): TranslationKey {
  if (party === "PLATFORM") return "workspace.kyc_party_platform";
  if (party === "BOTH") return "workspace.kyc_party_both";
  return "workspace.kyc_party_tenant";
}

export function buildAdminComplianceColumns({
  t,
  onPreviewHistory,
  onDownload,
  onVerify,
  onRequestRevision,
  onUploadOfficial,
  onDelete,
}: {
  t: TranslateFn;
  onPreviewHistory: (doc: ComplianceDocumentItem) => void;
  onDownload: (doc: ComplianceDocumentItem) => void;
  onVerify: (doc: ComplianceDocumentItem) => void;
  onRequestRevision: (doc: ComplianceDocumentItem) => void;
  onUploadOfficial: (doc: ComplianceDocumentItem) => void;
  onDelete: (doc: ComplianceDocumentItem) => void;
}): ColumnDef<ComplianceDocumentItem>[] {
  return [
    {
      accessorKey: "title",
      header: ({ column }) => (
        <DataTableColumnHeader column={column} title={t("workspace.kyc_col_document")} />
      ),
      cell: ({ row }) => {
        const doc = row.original;
        return (
          <div className="space-y-0.5 max-w-[320px]">
            <div className="flex items-center gap-1.5">
              <span className="text-xs font-medium text-foreground truncate">{doc.title}</span>
              <Badge variant="secondary" className="text-[9px] font-mono shrink-0 px-1 py-0">
                {doc.mandatory ? t("workspace.kyc_badge_mandatory") : t("workspace.kyc_badge_optional")}
              </Badge>
            </div>
            <div className="text-[10px] font-mono text-muted-foreground truncate">
              {doc.docCode}
              {doc.fileName ? ` · ${doc.fileName}` : ` · ${t("workspace.kyc_no_file_yet")}`}
            </div>
            {doc.reviewerNotes && (
              <div className="text-[11px] text-destructive truncate">
                {t("workspace.kyc_reviewer_note_label")}: {doc.reviewerNotes}
              </div>
            )}
          </div>
        );
      },
    },
    {
      accessorKey: "category",
      header: ({ column }) => (
        <DataTableColumnHeader column={column} title={t("workspace.kyc_col_category")} />
      ),
      cell: ({ row }) => (
        <div className="space-y-0.5">
          <Badge variant="outline" className="text-[10px] font-medium">
            {row.original.category}
          </Badge>
          <div className="text-[10px] text-muted-foreground">
            {t(partyLabelKey(row.original.sourceParty))}
          </div>
        </div>
      ),
    },
    {
      accessorKey: "currentVersion",
      header: ({ column }) => (
        <DataTableColumnHeader column={column} title={t("workspace.kyc_col_version")} />
      ),
      cell: ({ row }) => {
        const doc = row.original;
        return (
          <div className="space-y-0.5 font-mono text-xs">
            <div>{doc.currentVersion > 0 ? `v${doc.currentVersion}` : "—"}</div>
            <div className="text-[10px] text-muted-foreground">
              {doc.sizeBytes > 0 ? formatComplianceSize(doc.sizeBytes) : "—"}
              {doc.sha256Checksum ? ` · ${doc.sha256Checksum.slice(0, 8)}` : ""}
            </div>
          </div>
        );
      },
    },
    {
      accessorKey: "status",
      header: ({ column }) => (
        <DataTableColumnHeader column={column} title={t("workspace.kyc_col_status")} />
      ),
      cell: ({ row }) => renderStatusBadge(row.original, t),
    },
    {
      accessorKey: "expiryDate",
      header: ({ column }) => (
        <DataTableColumnHeader column={column} title={t("workspace.kyc_col_dates")} />
      ),
      cell: ({ row }) => {
        const doc = row.original;
        return (
          <div className="space-y-0.5 font-mono text-[11px]">
            <div>{doc.expiryDate ? `Exp: ${doc.expiryDate}` : doc.dueDate ? `Due: ${doc.dueDate}` : "—"}</div>
            {doc.verifiedBy && (
              <div className="text-[10px] text-muted-foreground truncate max-w-[140px]">
                {doc.verifiedBy}
              </div>
            )}
          </div>
        );
      },
    },
    {
      id: "actions",
      header: () => <div className="text-right text-xs">{t("workspace.kyc_col_actions")}</div>,
      cell: ({ row }) => {
        const doc = row.original;
        const hasFile = Boolean(doc.objectKey);
        const canDelete = !(STANDARD_CODES.has(doc.docCode) && doc.mandatory);
        return (
          <div className="flex items-center justify-end gap-1">
            {hasFile && (
              <ActionTooltip label={t("workspace.kyc_btn_history")} enableGlobalShortcut={false}>
                <Button type="button" size="xs" variant="ghost" onClick={() => onPreviewHistory(doc)}>
                  <Eye className="size-3" />
                </Button>
              </ActionTooltip>
            )}
            {hasFile && (
              <ActionTooltip label={t("workspace.fm_btn_download")} enableGlobalShortcut={false}>
                <Button type="button" size="xs" variant="ghost" onClick={() => onDownload(doc)}>
                  <Download className="size-3" />
                </Button>
              </ActionTooltip>
            )}
            <ActionTooltip label={t("workspace.kyc_btn_upload_official")} enableGlobalShortcut={false}>
              <Button type="button" size="xs" variant="ghost" onClick={() => onUploadOfficial(doc)}>
                <Upload className="size-3" />
              </Button>
            </ActionTooltip>
            {hasFile && doc.status !== "VERIFIED" && (
              <ActionTooltip label={t("workspace.kyc_btn_verify")} enableGlobalShortcut={false}>
                <Button
                  type="button"
                  size="xs"
                  variant="ghost"
                  onClick={() => onVerify(doc)}
                  className="text-primary hover:text-primary"
                >
                  <CheckCircle2 className="size-3" />
                </Button>
              </ActionTooltip>
            )}
            <ActionTooltip label={t("workspace.kyc_btn_request_revision")} enableGlobalShortcut={false}>
              <Button type="button" size="xs" variant="ghost" onClick={() => onRequestRevision(doc)}>
                <AlertTriangle className="size-3" />
              </Button>
            </ActionTooltip>
            {canDelete && (
              <ActionTooltip label={t("common.delete")} enableGlobalShortcut={false}>
                <Button
                  type="button"
                  size="xs"
                  variant="ghost"
                  onClick={() => onDelete(doc)}
                  className="text-destructive hover:text-destructive"
                >
                  <Trash2 className="size-3" />
                </Button>
              </ActionTooltip>
            )}
          </div>
        );
      },
    },
  ];
}
