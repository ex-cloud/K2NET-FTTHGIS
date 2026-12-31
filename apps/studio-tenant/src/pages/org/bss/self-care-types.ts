export interface SelfCareConfigItem {
  id?: string | null;
  organizationSlug: string;
  portalBaseUrl: string;
  waWebhookUrl: string;
  portalEnabled: boolean;
  waBotEnabled: boolean;
  allowSelfTicket: boolean;
  allowOutageRadar: boolean;
  allowOnlinePayment: boolean;
  maxOpenTicketsPerCustomer: number;
  sessionTtlHours: number;
  magicLinkTtlHours: number;
  welcomeMessage?: string | null;
  supportHotline?: string | null;
  customPortalBanner?: string | null;
  waBotCommands: string[];
  waCloudConfigured: boolean;
  waPhoneNumberId?: string | null;
  onlinePaymentConfigured: boolean;
  paymentProvider?: string | null;
  hasSelfCareFeature: boolean;
  suppressTicketsDuringActiveOutage: boolean;
  sessionRetentionDays: number;
  botLogRetentionDays: number;
  resolvedTicketArchiveDays: number;
  autoArchiveResolvedTickets: boolean;
  updatedAt?: string | null;
}

export interface SelfCareSummaryItem {
  activeSessionsCount: number;
  botInteractions24h: number;
  botInteractions7d: number;
  openSubscriberTickets: number;
  totalCustomersWithPhone: number;
  portalEnabled: boolean;
  waBotEnabled: boolean;
  waCloudConfigured: boolean;
  onlinePaymentConfigured: boolean;
  hasSelfCareFeature: boolean;
  portalBaseUrl: string;
  organizationSlug: string;
}

export interface SelfCareCustomerOption {
  id: string;
  code: string;
  name: string;
  phone?: string | null;
  status: string;
  projectId?: string | null;
  projectName?: string | null;
}

export interface PortalSessionItem {
  id: string;
  customerId: string;
  customerCode: string;
  customerName: string;
  maskedPhone?: string | null;
  projectId?: string | null;
  projectName?: string | null;
  odpCode?: string | null;
  tokenPrefix: string;
  authMethod: string;
  issuedBy?: string | null;
  clientIp?: string | null;
  status: string;
  expiresAt: string;
  revokedAt?: string | null;
  lastSeenAt?: string | null;
  createdAt: string;
}

export interface IssuedMagicLinkItem {
  session: PortalSessionItem;
  rawToken: string;
  portalMagicUrl: string;
  whatsAppSent: boolean;
}

export interface WaBotLogItem {
  id: string;
  customerId?: string | null;
  customerCode?: string | null;
  customerName?: string | null;
  projectId?: string | null;
  projectName?: string | null;
  odpCode?: string | null;
  waMessageId?: string | null;
  channel: string;
  senderPhoneMasked: string;
  commandKey: string;
  inboundPreview?: string | null;
  replyPreview?: string | null;
  linkedTaskId?: string | null;
  linkedTaskProjectId?: string | null;
  processingMs: number;
  status: string;
  errorMessage?: string | null;
  createdAt: string;
}

export interface PageEnvelope<T> {
  content: T[];
  totalElements: number;
  totalPages: number;
  number: number;
  size: number;
}

// ── Public Customer Portal Types ─────────────────────────────────────────────

export interface PublicPortalInfo {
  organizationSlug: string;
  organizationName: string;
  organizationLogoUrl?: string | null;
  enabled: boolean;
  portalEnabled: boolean;
  allowSelfTicket: boolean;
  allowOutageRadar: boolean;
  allowOnlinePayment: boolean;
  waOtpAvailable: boolean;
  welcomeMessage?: string | null;
  supportHotline?: string | null;
  customPortalBanner?: string | null;
}

export interface PublicOutageItem {
  id: string;
  title: string;
  severity: string;
  status: string;
  rootAssetCode: string;
  rootAssetType: string;
  description?: string | null;
  startedAt: string;
  reportedCustomerCount?: number;
}

export interface PublicMaintenanceItem {
  id: string;
  title: string;
  status: string;
  targetAssetCode: string;
  description?: string | null;
  scheduledStart: string;
  scheduledEnd: string;
}

export interface PublicSubscriberOverview {
  organizationSlug: string;
  organizationName: string;
  organizationLogoUrl?: string | null;
  supportHotline?: string | null;
  customPortalBanner?: string | null;
  allowSelfTicket: boolean;
  allowOutageRadar: boolean;
  allowOnlinePayment: boolean;
  maskedCustomerName: string;
  maskedCustomerCode: string;
  maskedPhone?: string | null;
  odpCode?: string | null;
  subscriptionStatus: string;
  planName?: string | null;
  downloadMbps?: number | null;
  uploadMbps?: number | null;
  monthlyPrice: number;
  currency: string;
  unpaidInvoicesCount: number;
  totalOutstandingAmount: number;
  nextDueDate?: string | null;
  openTicketsCount: number;
  maxOpenTickets: number;
  clusterOutageActive: boolean;
  activeOutages: PublicOutageItem[];
  upcomingMaintenances: PublicMaintenanceItem[];
}

export interface PublicSubscriberInvoice {
  id: string;
  invoiceNumber: string;
  billingPeriod: string;
  planName: string;
  totalAmount: number;
  paidAmount: number;
  remainingAmount: number;
  currency: string;
  issueDate: string;
  dueDate: string;
  paidAt?: string | null;
  status: string;
  publicPayToken: string;
  publicPayUrl: string;
  onlinePaymentEnabled: boolean;
  gatewayProvider?: string | null;
  gatewayCheckoutUrl?: string | null;
}

export interface PublicSubscriberTicket {
  id?: string | null;
  ticketRef: string;
  title: string;
  description?: string | null;
  status: string;
  priority: string;
  createdAt: string;
  resolvedAt?: string | null;
  suppressedByOutage?: boolean;
  linkedOutageId?: string | null;
  linkedOutageTitle?: string | null;
  reportedCustomerCount?: number;
}

export interface PublicActivationReport {
  id: string;
  taskId?: string | null;
  subscriptionId?: string | null;
  contractNumber: string;
  signerName: string;
  signerRelation: string;
  signatureSha256: string;
  pdfAvailable: boolean;
  signedAt: string;
}
