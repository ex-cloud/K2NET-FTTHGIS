import type * as React from "react";
import {
  CreditCard,
  HardDrive,
  Key,
  Lock,
  Mail,
  MapPin,
  MessageSquare,
  Webhook,
} from "lucide-react";
import type { useTranslation } from "@k2net/i18n";

export type IntegrationStatus =
  | "ACTIVE"
  | "CONNECTED"
  | "READY"
  | "CONFIGURED"
  | "NOT_CONFIGURED"
  | "REQUIRES_UPGRADE"
  | "REQUIRES_ENTERPRISE";

export interface IntegrationItem {
  id: string;
  title: string;
  category: string;
  description: string;
  status: IntegrationStatus;
  statusGroup: "ACTIVE" | "READY" | "LOCKED";
  statusLabel: string;
  port: string;
  protocol: string;
  icon: React.ElementType;
  route?: string;
  internalService: string;
}

type TranslateFn = ReturnType<typeof useTranslation>["t"];

export function buildIntegrationsList(
  t: TranslateFn,
  opts: {
    isApiAllowed: boolean;
    isSsoAllowed: boolean;
    whatsappActive: boolean;
    emailActive: boolean;
    apiKeysCount: number;
    webhooksCount: number;
    invoicesCount: number;
    storageUsed: number;
    storageMax: number;
  }
): IntegrationItem[] {
  const storagePct = Math.round(
    (opts.storageUsed / Math.max(1, opts.storageMax)) * 100
  );
  return [
    {
      id: "api-keys",
      title: t("nav.developer_api_keys"),
      category: "Developer",
      description: t("settings.developer.integrations_api_desc"),
      status: !opts.isApiAllowed
        ? "REQUIRES_UPGRADE"
        : opts.apiKeysCount > 0
          ? "ACTIVE"
          : "READY",
      statusGroup: !opts.isApiAllowed
        ? "LOCKED"
        : opts.apiKeysCount > 0
          ? "ACTIVE"
          : "READY",
      statusLabel: !opts.isApiAllowed
        ? t("settings.developer.integrations_status_requires_pro")
        : opts.apiKeysCount > 0
          ? t("settings.developer.integrations_status_keys_active", {
              count: opts.apiKeysCount,
            })
          : t("settings.developer.integrations_status_keys_empty"),
      port: "8000 / 9090",
      protocol: "REST / Bearer",
      icon: Key,
      route: "/developer/api-keys",
      internalService: "Kong API Gateway & ftth-backend",
    },
    {
      id: "webhooks",
      title: t("nav.developer_webhooks"),
      category: "Developer",
      description: t("settings.developer.integrations_webhooks_desc"),
      status: opts.webhooksCount > 0 ? "ACTIVE" : "READY",
      statusGroup: opts.webhooksCount > 0 ? "ACTIVE" : "READY",
      statusLabel:
        opts.webhooksCount > 0
          ? t("settings.developer.integrations_status_webhooks_active", {
              count: opts.webhooksCount,
            })
          : t("settings.developer.integrations_status_webhooks_empty"),
      port: "9090",
      protocol: "HTTP/2 Webhook Push",
      icon: Webhook,
      route: "/developer/webhooks",
      internalService: "Spring Boot Webhook Dispatcher",
    },
    {
      id: "whatsapp",
      title: t("gateways.gateway_notification_title"),
      category: "Messaging",
      description: t("gateways.gateway_notification_subtitle"),
      status: opts.whatsappActive ? "ACTIVE" : "NOT_CONFIGURED",
      statusGroup: opts.whatsappActive ? "ACTIVE" : "READY",
      statusLabel: opts.whatsappActive
        ? t("settings.developer.integrations_status_waba_on")
        : t("settings.developer.integrations_status_disabled_pref"),
      port: "5001",
      protocol: "REST (Go Gateway)",
      icon: MessageSquare,
      route: "/billing/license",
      internalService: "notification-gateway (WhatsApp WABA)",
    },
    {
      id: "payment",
      title: t("settings.developer.integrations_payment_title"),
      category: "Billing",
      description: t("settings.developer.integrations_payment_desc"),
      status: opts.invoicesCount > 0 ? "ACTIVE" : "CONNECTED",
      statusGroup: "ACTIVE",
      statusLabel: t("settings.developer.integrations_status_invoices", {
        count: opts.invoicesCount,
      }),
      port: "5002",
      protocol: "REST / Webhook",
      icon: CreditCard,
      route: "/billing/invoices",
      internalService: "payment-gateway & Xendit Engine",
    },
    {
      id: "minio-s3",
      title: t("gateways.gateway_storage_title"),
      category: "Storage",
      description: t("gateways.gateway_storage_subtitle"),
      status: "ACTIVE",
      statusGroup: "ACTIVE",
      statusLabel: `${opts.storageUsed.toFixed(1)} / ${opts.storageMax} GB (${storagePct}%)`,
      port: "5004 / 9005",
      protocol: "AWS S3 Signature v4",
      icon: HardDrive,
      route: "/billing/quotas",
      internalService: "storage-gateway & MinIO Object Storage",
    },
    {
      id: "keycloak-sso",
      title: t("settings.developer.integrations_sso_title"),
      category: "Security",
      description: t("settings.developer.integrations_sso_desc"),
      status: opts.isSsoAllowed ? "ACTIVE" : "REQUIRES_ENTERPRISE",
      statusGroup: opts.isSsoAllowed ? "ACTIVE" : "LOCKED",
      statusLabel: opts.isSsoAllowed
        ? t("settings.developer.integrations_status_sso_active")
        : t("settings.developer.integrations_status_requires_ent"),
      port: "8081 / 80",
      protocol: "OIDC / SAML 2.0",
      icon: Lock,
      route: "/settings/sso",
      internalService: "Keycloak 26 Self-Hosted",
    },
    {
      id: "maps-api",
      title: t("gateways.gateway_map_title"),
      category: "GIS & Maps",
      description: t("gateways.gateway_map_subtitle"),
      status: "CONNECTED",
      statusGroup: "ACTIVE",
      statusLabel: t("settings.developer.integrations_status_geocoding"),
      port: "5003",
      protocol: "REST (Go Gateway)",
      icon: MapPin,
      internalService: "map-gateway (Google / HERE Maps)",
    },
    {
      id: "smtp",
      title: t("settings.smtp_title"),
      category: "Email",
      description: t("settings.smtp_subtitle"),
      status: opts.emailActive ? "ACTIVE" : "CONFIGURED",
      statusGroup: opts.emailActive ? "ACTIVE" : "READY",
      statusLabel: opts.emailActive
        ? t("settings.developer.integrations_status_email_on")
        : t("settings.developer.integrations_status_disabled_pref"),
      port: "587 / TLS",
      protocol: "SMTP TLS",
      icon: Mail,
      route: "/billing/license",
      internalService: "notification-gateway (SMTP Dispatcher)",
    },
  ];
}
