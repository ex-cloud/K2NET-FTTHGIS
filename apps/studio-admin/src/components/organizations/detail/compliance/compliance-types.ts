export type ComplianceCategory = "LEGAL" | "TECHNICAL" | "COMPLIANCE" | "BILLING";
export type ComplianceSourceParty = "TENANT" | "PLATFORM" | "BOTH";
export type ComplianceDocStatus =
  | "REQUIRED"
  | "PENDING_REVIEW"
  | "REVISION_REQUIRED"
  | "VERIFIED"
  | "EXPIRED";

export interface ComplianceDocumentVersion {
  id: string;
  versionNumber: number;
  objectKey: string;
  fileName: string;
  contentType: string;
  sizeBytes: number;
  sha256Checksum: string;
  uploadedBy: string | null;
  uploadedByParty: string;
  uploadedAt: string;
  decision: string;
  decisionNotes: string | null;
  decidedBy: string | null;
  decidedAt: string | null;
}

export interface ComplianceDocumentItem {
  id: string;
  lockVersion: number;
  docCode: string;
  title: string;
  category: ComplianceCategory;
  mandatory: boolean;
  sourceParty: ComplianceSourceParty;
  status: ComplianceDocStatus;
  expiringSoon: boolean;
  currentVersion: number;
  objectKey: string | null;
  fileName: string | null;
  contentType: string | null;
  sizeBytes: number;
  sha256Checksum: string | null;
  requestInstructions: string | null;
  reviewerNotes: string | null;
  dueDate: string | null;
  expiryDate: string | null;
  uploadedBy: string | null;
  uploadedAt: string | null;
  verifiedBy: string | null;
  verifiedAt: string | null;
  previewable: boolean;
  vaultFolder: string;
  versions: ComplianceDocumentVersion[];
}

export interface OrganizationComplianceSummary {
  organizationId: string;
  organizationSlug: string;
  organizationName: string;
  kycStatus: "UNVERIFIED" | "PENDING_REVIEW" | "ACTION_REQUIRED" | "KYC_VERIFIED";
  kycVerifiedAt: string | null;
  totalMandatory: number;
  verifiedMandatory: number;
  pendingReviewCount: number;
  revisionRequiredCount: number;
  expiredCount: number;
  expiringSoonCount: number;
  completionPercentage: number;
  documents: ComplianceDocumentItem[];
}

export function formatComplianceSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "—";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}
