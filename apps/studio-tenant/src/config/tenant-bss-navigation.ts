import { BarChart3, Receipt, SearchCheck, SlidersHorizontal, UserCheck, Users, Wallet, Wifi } from "lucide-react";
import type { SecondarySidebarConfig } from "./tenant-sidebar-navigation";

export const TENANT_BSS_SIDEBAR_CONFIG: SecondarySidebarConfig = {
  headerTitle: "Subscribers & BSS",
  translationKey: "nav.tenant_subscribers_bss",
  headerSubtitle: "Global broadband catalog, contracts, customer billing & PSB leads",
  icon: Users,
  sections: [
    {
      title: "Subscribers & Sales",
      translationKey: "nav.bss_sec_commercial",
      items: [
        {
          id: "global-subscribers",
          title: "Global Subscribers",
          translationKey: "nav.bss_global_subscribers",
          href: "/subscribers",
          icon: UserCheck,
          description: "All ISP broadband contracts across POP projects",
          shortcut: "S then G",
          requiredPermission: ["subscribers.billing.view", "billing.view", "network.view"],
        },
        {
          id: "sales-leads",
          title: "Sales PSB Leads",
          translationKey: "nav.bss_sales_leads",
          href: "/subscribers/leads",
          icon: SearchCheck,
          description: "Homepass feasibility leads & PSB dispatch queue",
          shortcut: "S then L",
          requiredPermission: ["sales.feasibility.check", "network.view", "inventory.view"],
        },
      ],
    },
    {
      title: "Broadband Catalog",
      translationKey: "nav.bss_sec_catalog",
      items: [
        {
          id: "service-plans",
          title: "Broadband Service Plans",
          translationKey: "nav.bss_service_plans",
          href: "/customer-billing/plans",
          icon: Wifi,
          description: "Speed tiers, monthly pricing, FUP & RADIUS profiles",
          shortcut: "S then P",
          requiredPermission: ["subscribers.billing.view", "billing.view", "network.view"],
        },
      ],
    },
    {
      title: "Customer Billing",
      translationKey: "nav.bss_sec_billing",
      items: [
        {
          id: "customer-invoices",
          title: "Customer Invoices",
          translationKey: "nav.bss_customer_invoices",
          href: "/customer-billing/invoices",
          icon: Receipt,
          description: "Monthly billing cycles, WA magic links & overdue auto-isolation",
          shortcut: "S then I",
          requiredPermission: ["subscribers.billing.view", "billing.view"],
        },
        {
          id: "customer-payments",
          title: "Payment Ledger",
          translationKey: "nav.bss_payment_ledger",
          href: "/customer-billing/payments",
          icon: Wallet,
          description: "Settled cash, bank transfer & BYO PG receipts",
          shortcut: "S then Y",
          requiredPermission: ["subscribers.billing.view", "billing.view"],
        },
        {
          id: "customer-billing-settings",
          title: "Payment Gateway & Policies",
          translationKey: "nav.bss_billing_settings",
          href: "/customer-billing/settings",
          icon: SlidersHorizontal,
          description: "BYO Xendit/Midtrans/Tripay/Duitku, VAT & WhatsApp billing",
          shortcut: "S then C",
          requiredPermission: ["subscribers.billing.view", "billing.view"],
        },
      ],
    },
    {
      title: "Executive Intelligence",
      translationKey: "nav.bss_sec_intelligence",
      items: [
        {
          id: "executive-analytics",
          title: "Executive ISP Analytics",
          translationKey: "nav.bss_executive_analytics",
          href: "/analytics/executive",
          icon: BarChart3,
          description: "MRR, ARPU, collection ratio, churn, take-up rate & gross margin",
          shortcut: "S then E",
          requiredPermission: ["analytics.view", "report.view", "subscribers.billing.view"],
        },
      ],
    },
  ],
};
