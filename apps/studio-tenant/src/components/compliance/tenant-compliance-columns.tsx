import { Download, Eye, Upload } from "lucide-react";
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

export function buildTenantComplianceColumns({
  t,
  canUpload,
  onUpload,
  onPreviewHistory,
  onDownload,
}: {
  t: TranslateFn;
  canUpload: boolean;
  onUpload: (doc: ComplianceDocumentItem) => void;
  onPreviewHistory: (doc: ComplianceDocumentItem) => void;
  onDownload: (doc: ComplianceDocumentItem) => void;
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
          <div className="space-y-0.5 max-w-[340px]">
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
              <div className="text-[11px] text-destructive leading-snug">
                {t("workspace.kyc_reviewer_note_label")}: {doc.reviewerNotes}
              </div>
            )}
            {!doc.reviewerNotes && doc.requestInstructions && (
              <div className="text-[11px] text-muted-foreground truncate">
                {doc.requestInstructions}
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
            {doc.verifiedAt && (
              <div className="text-[10px] text-muted-foreground">
                {new Date(doc.verifiedAt).toLocaleDateString()}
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
        const allowTenantUpload =
          canUpload &&
          doc.sourceParty !== "PLATFORM" &&
          (doc.status !== "VERIFIED" || doc.expiringSoon);

        return (
          <div className="flex items-center justify-end gap-1">
            {allowTenantUpload && (
              <Button
                type="button"
                size="xs"
                variant={doc.status === "REVISION_REQUIRED" || doc.status === "EXPIRED" ? "default" : "outline"}
                onClick={() => onUpload(doc)}
                className="gap-1"
              >
                <Upload className="size-3" />
                {doc.currentVersion > 0 ? t("workspace.kyc_btn_reupload") : t("workspace.kyc_btn_upload")}
              </Button>
            )}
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
          </div>
        );
      },
    },
  ];
}
