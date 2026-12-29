/* eslint-disable max-lines */
import { createRootRoute, createRoute, createRouter, Navigate, Outlet, useParams } from "@tanstack/react-router";
import { ProtectedRoute } from "@k2net/auth/client";
import { TenantOrgLayout } from "./components/layout/TenantOrgLayout";
import { TenantProjectLayout } from "./components/layout/TenantProjectLayout";
import {
  AppShellSkeleton,
  AuthLoginSkeleton,
  DashboardPageSkeleton,
  ForbiddenError,
  NotFoundError,
  ServerError,
  SessionExpiredError,
  type AuthSkeletonVariant,
} from "@k2net/ui";
import * as React from "react";
import { useTranslation } from "@k2net/i18n";
import {
  ProjectsPageWrapper,
  TeamPageWrapper,
  IntegrationsPageWrapper,
  UsagePageWrapper,
  FileManagerPageWrapper,
  CompliancePageWrapper,
  AiKnowledgePageWrapper,
  FieldOpsPageWrapper,
  BillingPageWrapper,
  OrgSettingsPageWrapper,
  GisPageWrapper,
  InventoryPageWrapper,
  CorePageWrapper,
  SubscribersPageWrapper,
  IssuesPageWrapper,
  ProjectSettingsPageWrapper,
  AuditLogsPageWrapper,
  ProjectAuditLogsPageWrapper,
} from "./components/page-guards";

// ----------------------------------------------------------------
// Resilient dynamic import wrapper (handles post-deployment chunk 404s)
// ----------------------------------------------------------------
function lazyWithRetry(
  componentImport: () => Promise<{ default: React.ComponentType }>
) {
  return React.lazy(async () => {
    const pageHasAlreadyBeenForceRefreshed =
      typeof window !== "undefined"
        ? window.sessionStorage.getItem("k2net_tenant_chunk_force_refreshed") === "true"
        : false;

    try {
      const component = await componentImport();
      if (typeof window !== "undefined") {
        window.sessionStorage.setItem("k2net_tenant_chunk_force_refreshed", "false");
      }
      return component;
    } catch (error: unknown) {
      const err = error as Error | null | undefined;
      const message = err?.message || "";
      const isChunkError =
        message.includes("dynamically imported module") ||
        message.includes("Loading chunk") ||
        message.includes("Failed to fetch dynamically imported module") ||
        message.includes("error loading dynamically imported module") ||
        err?.name === "ChunkLoadError" ||
        err?.name === "TypeError";

      if (isChunkError && !pageHasAlreadyBeenForceRefreshed && typeof window !== "undefined") {
        window.sessionStorage.setItem("k2net_tenant_chunk_force_refreshed", "true");
        window.location.reload();
        return new Promise<{ default: React.ComponentType }>(() => {});
      }

      throw error;
    }
  });
}

// ----------------------------------------------------------------
// Lazy-loaded page imports (code splitting per route with auto-retry)
// ----------------------------------------------------------------

// Auth
const LoginPage = lazyWithRetry(() =>
  import("./pages/auth/LoginPage").then((m) => ({ default: m.LoginPage }))
);
const ResetPasswordPage = lazyWithRetry(() =>
  import("./pages/auth/ResetPasswordPage").then((m) => ({ default: m.ResetPasswordPage }))
);
const ActivatePage = lazyWithRetry(() =>
  import("./pages/auth/ActivatePage").then((m) => ({ default: m.ActivatePage }))
);
const InviteAcceptPage = lazyWithRetry(() =>
  import("./pages/auth/InviteAcceptPage").then((m) => ({ default: m.InviteAcceptPage }))
);

// Layer 1: Org Scope Pages
const ProjectsPage = lazyWithRetry(() =>
  import("./pages/org/ProjectsPage").then((m) => ({ default: m.ProjectsPage }))
);
const TeamPage = lazyWithRetry(() =>
  import("./pages/org/TeamPage").then((m) => ({ default: m.TeamPage }))
);
const IntegrationsPage = lazyWithRetry(() =>
  import("./pages/org/IntegrationsPage").then((m) => ({ default: m.IntegrationsPage }))
);
const ApiKeysPage = lazyWithRetry(() =>
  import("./pages/developer/ApiKeysPage").then((m) => ({ default: m.ApiKeysPage }))
);
const WebhooksPage = lazyWithRetry(() =>
  import("./pages/developer/WebhooksPage").then((m) => ({ default: m.WebhooksPage }))
);
const UsagePage = lazyWithRetry(() =>
  import("./pages/org/UsagePage").then((m) => ({ default: m.UsagePage }))
);
const FileManagerPage = lazyWithRetry(() =>
  import("./pages/org/FileManagerPage").then((m) => ({ default: m.FileManagerPage }))
);
const ComplianceDocumentsPage = lazyWithRetry(() =>
  import("./pages/org/ComplianceDocumentsPage").then((m) => ({ default: m.ComplianceDocumentsPage }))
);
const FieldOpsPage = lazyWithRetry(() =>
  import("./pages/field/FieldOpsPage").then((m) => ({ default: m.FieldOpsPage }))
);
const AiKnowledgeHubPage = lazyWithRetry(() =>
  import("./pages/org/AiKnowledgeHubPage").then((m) => ({ default: m.AiKnowledgeHubPage }))
);
const LicenseOverviewPage = lazyWithRetry(() =>
  import("./pages/org/billing/LicenseOverviewPage").then((m) => ({ default: m.LicenseOverviewPage }))
);
const QuotaUsagePage = lazyWithRetry(() =>
  import("./pages/org/billing/QuotaUsagePage").then((m) => ({ default: m.QuotaUsagePage }))
);
const SubscriptionPlansPage = lazyWithRetry(() =>
  import("./pages/org/billing/SubscriptionPlansPage").then((m) => ({ default: m.SubscriptionPlansPage }))
);
const InvoicesHistoryPage = lazyWithRetry(() =>
  import("./pages/org/billing/InvoicesHistoryPage").then((m) => ({ default: m.InvoicesHistoryPage }))
);
const PackageMarketplacePage = lazyWithRetry(() =>
  import("./pages/org/billing/PackageMarketplacePage").then((m) => ({ default: m.PackageMarketplacePage }))
);
const OrgSettingsPage = lazyWithRetry(() =>
  import("./pages/org/OrgSettingsPage").then((m) => ({ default: m.OrgSettingsPage }))
);
const OrgAuditLogsPage = lazyWithRetry(() =>
  import("./pages/org/OrgAuditLogsPage").then((m) => ({ default: m.OrgAuditLogsPage }))
);
const AccountPreferencesPage = lazyWithRetry(() =>
  import("./pages/account/PreferencesPage").then((m) => ({ default: m.PreferencesPage }))
);
const GlobalSubscribersPage = lazyWithRetry(() =>
  import("./pages/org/bss/GlobalSubscribersPage").then((m) => ({ default: m.GlobalSubscribersPage }))
);
const SalesLeadsPage = lazyWithRetry(() =>
  import("./pages/org/bss/SalesLeadsPage").then((m) => ({ default: m.SalesLeadsPage }))
);
const IspServicePlansPage = lazyWithRetry(() =>
  import("./pages/org/bss/IspServicePlansPage").then((m) => ({ default: m.IspServicePlansPage }))
);
const CustomerInvoicesPage = lazyWithRetry(() =>
  import("./pages/org/bss/CustomerInvoicesPage").then((m) => ({ default: m.CustomerInvoicesPage }))
);
const CustomerPaymentsPage = lazyWithRetry(() =>
  import("./pages/org/bss/CustomerPaymentsPage").then((m) => ({ default: m.CustomerPaymentsPage }))
);
const CustomerBillingSettingsPage = lazyWithRetry(() =>
  import("./pages/org/bss/CustomerBillingSettingsPage").then((m) => ({ default: m.CustomerBillingSettingsPage }))
);
const RadiusNasPage = lazyWithRetry(() =>
  import("./pages/org/network/RadiusNasPage").then((m) => ({ default: m.RadiusNasPage }))
);
const RadiusSessionsPage = lazyWithRetry(() =>
  import("./pages/org/network/RadiusSessionsPage").then((m) => ({ default: m.RadiusSessionsPage }))
);
const IpamPoolsPage = lazyWithRetry(() =>
  import("./pages/org/network/IpamPoolsPage").then((m) => ({ default: m.IpamPoolsPage }))
);
const VlanRegistryPage = lazyWithRetry(() =>
  import("./pages/org/network/VlanRegistryPage").then((m) => ({ default: m.VlanRegistryPage }))
);
const OntProvisioningPage = lazyWithRetry(() =>
  import("./pages/project/subscribers/OntProvisioningPage").then((m) => ({ default: m.OntProvisioningPage }))
);
const WarehouseInventoryPage = lazyWithRetry(() =>
  import("./pages/org/warehouse/WarehouseInventoryPage").then((m) => ({ default: m.WarehouseInventoryPage }))
);
const WarehouseOntSerialsPage = lazyWithRetry(() =>
  import("./pages/org/warehouse/WarehouseOntSerialsPage").then((m) => ({ default: m.WarehouseOntSerialsPage }))
);
const WarehouseMovementsPage = lazyWithRetry(() =>
  import("./pages/org/warehouse/WarehouseMovementsPage").then((m) => ({ default: m.WarehouseMovementsPage }))
);
const UpstreamBgpPage = lazyWithRetry(() =>
  import("./pages/org/network/UpstreamBgpPage").then((m) => ({ default: m.UpstreamBgpPage }))
);
const Tr069AcsPage = lazyWithRetry(() =>
  import("./pages/org/network/Tr069AcsPage").then((m) => ({ default: m.Tr069AcsPage }))
);
const WholesaleFiberPage = lazyWithRetry(() =>
  import("./pages/org/network/WholesaleFiberPage").then((m) => ({ default: m.WholesaleFiberPage }))
);
const EdgeAgentsPage = lazyWithRetry(() =>
  import("./pages/org/network/EdgeAgentsPage").then((m) => ({ default: m.EdgeAgentsPage }))
);
const ExecutiveIspAnalyticsPage = lazyWithRetry(() =>
  import("./pages/org/bss/ExecutiveIspAnalyticsPage").then((m) => ({ default: m.ExecutiveIspAnalyticsPage }))
);
const IotTelemetryPage = lazyWithRetry(() =>
  import("./pages/project/gis/IotTelemetryPage").then((m) => ({ default: m.IotTelemetryPage }))
);
const PublicInvoicePayPage = lazyWithRetry(() =>
  import("./pages/public/PublicInvoicePayPage").then((m) => ({ default: m.PublicInvoicePayPage }))
);
const SubscriberSelfCarePage = lazyWithRetry(() =>
  import("./pages/org/bss/SubscriberSelfCarePage").then((m) => ({ default: m.SubscriberSelfCarePage }))
);
const PublicSelfCarePortalPage = lazyWithRetry(() =>
  import("./pages/public/PublicSelfCarePortalPage").then((m) => ({ default: m.PublicSelfCarePortalPage }))
);

// Layer 2: Project Scope Pages
const ProjectOverviewPage = lazyWithRetry(() =>
  import("./pages/project/ProjectOverviewPage").then((m) => ({ default: m.ProjectOverviewPage }))
);
// GIS
const TopologyPage = lazyWithRetry(() =>
  import("./pages/project/gis/TopologyPage").then((m) => ({ default: m.TopologyPage }))
);
const HeatmapPage = lazyWithRetry(() =>
  import("./pages/project/gis/HeatmapPage").then((m) => ({ default: m.HeatmapPage }))
);
const CadWorkspacesPage = lazyWithRetry(() =>
  import("./pages/project/gis/CadWorkspacesPage").then((m) => ({ default: m.CadWorkspacesPage }))
);
const CanvasBuilderPage = lazyWithRetry(() =>
  import("./pages/project/gis/CanvasBuilderPage").then((m) => ({ default: m.CanvasBuilderPage }))
);
const SplicingOtdrPage = lazyWithRetry(() =>
  import("./pages/project/gis/SplicingOtdrPage").then((m) => ({ default: m.SplicingOtdrPage }))
);
const PublicCoveragePage = lazyWithRetry(() =>
  import("./pages/public/PublicCoveragePage").then((m) => ({ default: m.PublicCoveragePage }))
);
// Inventory
const PolesListPage = lazyWithRetry(() =>
  import("./pages/project/inventory/PolesListPage").then((m) => ({ default: m.PolesListPage }))
);
const ClosuresListPage = lazyWithRetry(() =>
  import("./pages/project/inventory/ClosuresListPage").then((m) => ({ default: m.ClosuresListPage }))
);
const HomepassesListPage = lazyWithRetry(() =>
  import("./pages/project/inventory/HomepassesListPage").then((m) => ({ default: m.HomepassesListPage }))
);
const CoverageZonesPage = lazyWithRetry(() =>
  import("./pages/project/inventory/CoverageZonesPage").then((m) => ({ default: m.CoverageZonesPage }))
);
const OdcListPage = lazyWithRetry(() =>
  import("./pages/project/inventory/OdcListPage").then((m) => ({ default: m.OdcListPage }))
);
const OdpListPage = lazyWithRetry(() =>
  import("./pages/project/inventory/OdpListPage").then((m) => ({ default: m.OdpListPage }))
);
const CableListPage = lazyWithRetry(() =>
  import("./pages/project/inventory/CableListPage").then((m) => ({ default: m.CableListPage }))
);
const CustomerDatabasePage = lazyWithRetry(() =>
  import("./pages/project/inventory/CustomerDatabasePage").then((m) => ({ default: m.CustomerDatabasePage }))
);
const BoqGeneratorPage = lazyWithRetry(() =>
  import("./pages/project/inventory/BoqGeneratorPage").then((m) => ({ default: m.BoqGeneratorPage }))
);
// Core
const PopListPage = lazyWithRetry(() =>
  import("./pages/project/core/PopListPage").then((m) => ({ default: m.PopListPage }))
);
const OltListPage = lazyWithRetry(() =>
  import("./pages/project/core/OltListPage").then((m) => ({ default: m.OltListPage }))
);
const RoutersListPage = lazyWithRetry(() =>
  import("./pages/project/core/RoutersListPage").then((m) => ({ default: m.RoutersListPage }))
);
const ServersListPage = lazyWithRetry(() =>
  import("./pages/project/core/ServersListPage").then((m) => ({ default: m.ServersListPage }))
);
// Project Access Roles
const UserRolesPage = lazyWithRetry(() =>
  import("./pages/project/users/UserRolesPage").then((m) => ({ default: m.UserRolesPage }))
);
// Issues
const TroubleTicketsPage = lazyWithRetry(() =>
  import("./pages/project/issues/TroubleTicketsPage").then((m) => ({ default: m.TroubleTicketsPage }))
);
const DispatcherPage = lazyWithRetry(() =>
  import("./pages/project/issues/DispatcherPage").then((m) => ({ default: m.DispatcherPage }))
);
const OutageRadarSlaPage = lazyWithRetry(() =>
  import("./pages/project/issues/OutageRadarSlaPage").then((m) => ({ default: m.OutageRadarSlaPage }))
);
// Project Settings
const ProjectGeneralSettings = lazyWithRetry(() =>
  import("./pages/project/settings/ProjectGeneralSettings").then((m) => ({ default: m.ProjectGeneralSettings }))
);
const ProjectMembersPage = lazyWithRetry(() =>
  import("./pages/project/settings/ProjectMembersPage").then((m) => ({ default: m.ProjectMembersPage }))
);
const GisDataImportPage = lazyWithRetry(() =>
  import("./pages/project/settings/GisDataImportPage").then((m) => ({ default: m.GisDataImportPage }))
);
const QgisSyncSettingsPage = lazyWithRetry(() =>
  import("./pages/project/settings/QgisSyncSettingsPage").then((m) => ({ default: m.QgisSyncSettingsPage }))
);
const ProjectAuditLogsPage = lazyWithRetry(() =>
  import("./pages/project/ProjectAuditLogsPage").then((m) => ({ default: m.ProjectAuditLogsPage }))
);

// ----------------------------------------------------------------
// Suspense fallback & Error Handlers
// ----------------------------------------------------------------
function PageFallback() {
  return <DashboardPageSkeleton />;
}

function AuthPageFallback({ variant = "login" }: { variant?: AuthSkeletonVariant }) {
  return <AuthLoginSkeleton variant={variant} />;
}

function NotFoundFallback() {
  return <NotFoundError statusCode={404} backUrl="/projects" />;
}

function RouterErrorComponent({ error, reset }: { error: unknown; reset?: () => void }) {
  const { t } = useTranslation();
  const message = error instanceof Error ? error.message : String(error);
  const isChunkError =
    message.includes("dynamically imported module") ||
    message.includes("Loading chunk") ||
    message.includes("Failed to fetch dynamically imported module") ||
    message.includes("error loading dynamically imported module");

  if (isChunkError && typeof window !== "undefined") {
    const reloaded = sessionStorage.getItem("k2net_tenant_chunk_force_refreshed");
    if (reloaded !== "true") {
      sessionStorage.setItem("k2net_tenant_chunk_force_refreshed", "true");
      window.location.reload();
      return null;
    }
  }

  return (
    <ServerError
      statusCode={isChunkError ? 502 : 500}
      error={error instanceof Error ? error : new Error(message)}
      title={isChunkError ? t("common.app_update_available") : t("common.system_issue")}
      description={isChunkError ? t("common.app_update_desc") : t("common.system_issue_desc")}
      retryLabel={t("common.reload_page")}
      onRetry={() => {
        sessionStorage.removeItem("k2net_tenant_chunk_force_refreshed");
        if (reset && !isChunkError) {
          reset();
        } else {
          window.location.reload();
        }
      }}
    />
  );
}

function Lazy({ children }: { children: React.ReactNode }) {
  return <React.Suspense fallback={<PageFallback />}>{children}</React.Suspense>;
}

function AuthLazy({
  children,
  variant = "login",
}: {
  children: React.ReactNode;
  variant?: AuthSkeletonVariant;
}) {
  return <React.Suspense fallback={<AuthPageFallback variant={variant} />}>{children}</React.Suspense>;
}

// ----------------------------------------------------------------
// Route Trees Definition
// ----------------------------------------------------------------
const rootRoute = createRootRoute({
  component: () => <Outlet />,
  notFoundComponent: () => <NotFoundFallback />,
  errorComponent: RouterErrorComponent,
});

const loginRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/login",
  component: () => (
    <AuthLazy variant="login">
      <LoginPage />
    </AuthLazy>
  ),
  errorComponent: RouterErrorComponent,
});

const resetPasswordRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/reset-password",
  component: () => (
    <AuthLazy variant="reset-password">
      <ResetPasswordPage />
    </AuthLazy>
  ),
  errorComponent: RouterErrorComponent,
});

const activateRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/activate",
  component: () => (
    <AuthLazy variant="activate">
      <ActivatePage />
    </AuthLazy>
  ),
  errorComponent: RouterErrorComponent,
});

const inviteAcceptRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/invite/accept",
  component: () => (
    <AuthLazy variant="invite">
      <InviteAcceptPage />
    </AuthLazy>
  ),
  errorComponent: RouterErrorComponent,
});

const publicCoverageRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/coverage-check/$orgSlug",
  component: () => (
    <Lazy>
      <PublicCoveragePage />
    </Lazy>
  ),
  errorComponent: RouterErrorComponent,
});

const publicInvoicePayRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/pay/$token",
  component: () => (
    <Lazy>
      <PublicInvoicePayPage />
    </Lazy>
  ),
  errorComponent: RouterErrorComponent,
});

const publicSelfCarePortalRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/portal/$orgSlug",
  component: () => (
    <Lazy>
      <PublicSelfCarePortalPage />
    </Lazy>
  ),
  errorComponent: RouterErrorComponent,
});

// ================================================================
// MOBILE-FIRST PWA ROUTE: /field (Offline-First Field Ops — ADR-0046)
// ================================================================
const fieldOpsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/field",
  component: () => (
    <ProtectedRoute
      fallback={<AppShellSkeleton />}
      unauthorizedFallback={<ForbiddenError statusCode={403} backUrl="/projects" />}
      sessionExpiredFallback={<SessionExpiredError statusCode={419} loginUrl="/login" />}
    >
      <FieldOpsPageWrapper>
        <Lazy>
          <FieldOpsPage />
        </Lazy>
      </FieldOpsPageWrapper>
    </ProtectedRoute>
  ),
  errorComponent: RouterErrorComponent,
});

// ================================================================
// LAYER 1: ORGANIZATION SCOPE ROUTES (TenantOrgLayout)
// ================================================================
const orgAuthenticatedRoute = createRoute({
  getParentRoute: () => rootRoute,
  id: "tenant-org-authenticated",
  component: () => (
    <ProtectedRoute
      fallback={<AppShellSkeleton />}
      unauthorizedFallback={<ForbiddenError statusCode={403} backUrl="/projects" />}
      sessionExpiredFallback={<SessionExpiredError statusCode={419} loginUrl="/login" />}
    >
      <TenantOrgLayout />
    </ProtectedRoute>
  ),
  errorComponent: RouterErrorComponent,
});

const rootIndexRoute = createRoute({
  getParentRoute: () => orgAuthenticatedRoute,
  path: "/",
  component: () => <Navigate to="/projects" />,
});

const projectsRoute = createRoute({
  getParentRoute: () => orgAuthenticatedRoute,
  path: "/projects",
  component: () => (
    <ProjectsPageWrapper>
      <Lazy>
        <ProjectsPage />
      </Lazy>
    </ProjectsPageWrapper>
  ),
});

const teamRoute = createRoute({
  getParentRoute: () => orgAuthenticatedRoute,
  path: "/team",
  component: () => <Navigate to="/team/members" />,
});

const teamMembersRoute = createRoute({
  getParentRoute: () => orgAuthenticatedRoute,
  path: "/team/members",
  component: () => (
    <TeamPageWrapper>
      <Lazy>
        <TeamPage />
      </Lazy>
    </TeamPageWrapper>
  ),
});

const teamRolesRoute = createRoute({
  getParentRoute: () => orgAuthenticatedRoute,
  path: "/team/roles",
  component: () => (
    <TeamPageWrapper>
      <Lazy>
        <TeamPage />
      </Lazy>
    </TeamPageWrapper>
  ),
});

const teamActivityRoute = createRoute({
  getParentRoute: () => orgAuthenticatedRoute,
  path: "/team/activity",
  component: () => (
    <TeamPageWrapper>
      <Lazy>
        <TeamPage />
      </Lazy>
    </TeamPageWrapper>
  ),
});

const orgSubscribersRoute = createRoute({
  getParentRoute: () => orgAuthenticatedRoute,
  path: "/subscribers",
  component: () => (
    <Lazy>
      <GlobalSubscribersPage />
    </Lazy>
  ),
});

const orgSalesLeadsRoute = createRoute({
  getParentRoute: () => orgAuthenticatedRoute,
  path: "/subscribers/leads",
  component: () => (
    <Lazy>
      <SalesLeadsPage />
    </Lazy>
  ),
});

const orgSubscriberSelfCareRoute = createRoute({
  getParentRoute: () => orgAuthenticatedRoute,
  path: "/subscribers/self-care",
  component: () => (
    <Lazy>
      <SubscriberSelfCarePage />
    </Lazy>
  ),
});

const orgCustomerBillingRedirectRoute = createRoute({
  getParentRoute: () => orgAuthenticatedRoute,
  path: "/customer-billing",
  component: () => <Navigate to="/customer-billing/plans" />,
});

const orgServicePlansRoute = createRoute({
  getParentRoute: () => orgAuthenticatedRoute,
  path: "/customer-billing/plans",
  component: () => (
    <Lazy>
      <IspServicePlansPage />
    </Lazy>
  ),
});

const orgCustomerInvoicesRoute = createRoute({
  getParentRoute: () => orgAuthenticatedRoute,
  path: "/customer-billing/invoices",
  component: () => (
    <Lazy>
      <CustomerInvoicesPage />
    </Lazy>
  ),
});

const orgCustomerPaymentsRoute = createRoute({
  getParentRoute: () => orgAuthenticatedRoute,
  path: "/customer-billing/payments",
  component: () => (
    <Lazy>
      <CustomerPaymentsPage />
    </Lazy>
  ),
});

const orgCustomerBillingSettingsRoute = createRoute({
  getParentRoute: () => orgAuthenticatedRoute,
  path: "/customer-billing/settings",
  component: () => (
    <Lazy>
      <CustomerBillingSettingsPage />
    </Lazy>
  ),
});

const orgRadiusFallbackRoute = createRoute({
  getParentRoute: () => orgAuthenticatedRoute,
  path: "/radius",
  component: () => <Navigate to="/radius/nas" />,
});

const orgRadiusNasRoute = createRoute({
  getParentRoute: () => orgAuthenticatedRoute,
  path: "/radius/nas",
  component: () => (
    <Lazy>
      <RadiusNasPage />
    </Lazy>
  ),
});

const orgRadiusSessionsRoute = createRoute({
  getParentRoute: () => orgAuthenticatedRoute,
  path: "/radius/sessions",
  component: () => (
    <Lazy>
      <RadiusSessionsPage />
    </Lazy>
  ),
});

const orgNetworkFallbackRoute = createRoute({
  getParentRoute: () => orgAuthenticatedRoute,
  path: "/network",
  component: () => <Navigate to="/network/ipam" />,
});

const orgNetworkIpamRoute = createRoute({
  getParentRoute: () => orgAuthenticatedRoute,
  path: "/network/ipam",
  component: () => (
    <Lazy>
      <IpamPoolsPage />
    </Lazy>
  ),
});

const orgNetworkVlansRoute = createRoute({
  getParentRoute: () => orgAuthenticatedRoute,
  path: "/network/vlans",
  component: () => (
    <Lazy>
      <VlanRegistryPage />
    </Lazy>
  ),
});

const orgNetworkUpstreamRoute = createRoute({
  getParentRoute: () => orgAuthenticatedRoute,
  path: "/network/upstream",
  component: () => (
    <Lazy>
      <UpstreamBgpPage />
    </Lazy>
  ),
});

const orgNetworkTr069Route = createRoute({
  getParentRoute: () => orgAuthenticatedRoute,
  path: "/network/tr069",
  component: () => (
    <Lazy>
      <Tr069AcsPage />
    </Lazy>
  ),
});

const orgNetworkWholesaleFiberRoute = createRoute({
  getParentRoute: () => orgAuthenticatedRoute,
  path: "/network/wholesale-fiber",
  component: () => (
    <Lazy>
      <WholesaleFiberPage />
    </Lazy>
  ),
});

const orgNetworkEdgeAgentsRoute = createRoute({
  getParentRoute: () => orgAuthenticatedRoute,
  path: "/network/edge-agents",
  component: () => (
    <Lazy>
      <EdgeAgentsPage />
    </Lazy>
  ),
});

const orgExecutiveAnalyticsRoute = createRoute({
  getParentRoute: () => orgAuthenticatedRoute,
  path: "/analytics/executive",
  component: () => (
    <Lazy>
      <ExecutiveIspAnalyticsPage />
    </Lazy>
  ),
});

const orgWarehouseFallbackRoute = createRoute({
  getParentRoute: () => orgAuthenticatedRoute,
  path: "/warehouse",
  component: () => <Navigate to="/warehouse/inventory" />,
});

const orgWarehouseInventoryRoute = createRoute({
  getParentRoute: () => orgAuthenticatedRoute,
  path: "/warehouse/inventory",
  component: () => (
    <Lazy>
      <WarehouseInventoryPage />
    </Lazy>
  ),
});

const orgWarehouseOntSerialsRoute = createRoute({
  getParentRoute: () => orgAuthenticatedRoute,
  path: "/warehouse/ont-serials",
  component: () => (
    <Lazy>
      <WarehouseOntSerialsPage />
    </Lazy>
  ),
});

const orgWarehouseMovementsRoute = createRoute({
  getParentRoute: () => orgAuthenticatedRoute,
  path: "/warehouse/movements",
  component: () => (
    <Lazy>
      <WarehouseMovementsPage />
    </Lazy>
  ),
});

const integrationsRoute = createRoute({
  getParentRoute: () => orgAuthenticatedRoute,
  path: "/integrations",
  component: () => (
    <IntegrationsPageWrapper>
      <Lazy>
        <IntegrationsPage />
      </Lazy>
    </IntegrationsPageWrapper>
  ),
});

const developerRoute = createRoute({
  getParentRoute: () => orgAuthenticatedRoute,
  path: "/developer",
  component: () => <Navigate to="/developer/api-keys" />,
});

const developerApiKeysRoute = createRoute({
  getParentRoute: () => orgAuthenticatedRoute,
  path: "/developer/api-keys",
  component: () => (
    <IntegrationsPageWrapper>
      <Lazy>
        <ApiKeysPage />
      </Lazy>
    </IntegrationsPageWrapper>
  ),
});

const developerWebhooksRoute = createRoute({
  getParentRoute: () => orgAuthenticatedRoute,
  path: "/developer/webhooks",
  component: () => (
    <IntegrationsPageWrapper>
      <Lazy>
        <WebhooksPage />
      </Lazy>
    </IntegrationsPageWrapper>
  ),
});

const usageRoute = createRoute({
  getParentRoute: () => orgAuthenticatedRoute,
  path: "/usage",
  component: () => (
    <UsagePageWrapper>
      <Lazy>
        <UsagePage />
      </Lazy>
    </UsagePageWrapper>
  ),
});

const filesRoute = createRoute({
  getParentRoute: () => orgAuthenticatedRoute,
  path: "/files",
  component: () => (
    <FileManagerPageWrapper>
      <Lazy>
        <FileManagerPage />
      </Lazy>
    </FileManagerPageWrapper>
  ),
});

const usageFilesLegacyRedirectRoute = createRoute({
  getParentRoute: () => orgAuthenticatedRoute,
  path: "/usage/files",
  component: () => <Navigate to="/files" />,
});

const billingRoute = createRoute({
  getParentRoute: () => orgAuthenticatedRoute,
  path: "/billing",
  component: () => <Navigate to="/billing/license" />,
});

const billingLicenseRoute = createRoute({
  getParentRoute: () => orgAuthenticatedRoute,
  path: "/billing/license",
  component: () => (
    <BillingPageWrapper>
      <Lazy>
        <LicenseOverviewPage />
      </Lazy>
    </BillingPageWrapper>
  ),
});

const billingQuotasRoute = createRoute({
  getParentRoute: () => orgAuthenticatedRoute,
  path: "/billing/quotas",
  component: () => (
    <BillingPageWrapper>
      <Lazy>
        <QuotaUsagePage />
      </Lazy>
    </BillingPageWrapper>
  ),
});

const billingPlansRoute = createRoute({
  getParentRoute: () => orgAuthenticatedRoute,
  path: "/billing/plans",
  component: () => (
    <BillingPageWrapper>
      <Lazy>
        <SubscriptionPlansPage />
      </Lazy>
    </BillingPageWrapper>
  ),
});

const billingInvoicesRoute = createRoute({
  getParentRoute: () => orgAuthenticatedRoute,
  path: "/billing/invoices",
  component: () => (
    <BillingPageWrapper>
      <Lazy>
        <InvoicesHistoryPage />
      </Lazy>
    </BillingPageWrapper>
  ),
});

const billingMarketplaceRoute = createRoute({
  getParentRoute: () => orgAuthenticatedRoute,
  path: "/billing/marketplace",
  component: () => (
    <BillingPageWrapper>
      <Lazy>
        <PackageMarketplacePage />
      </Lazy>
    </BillingPageWrapper>
  ),
});

const settingsGeneralRoute = createRoute({
  getParentRoute: () => orgAuthenticatedRoute,
  path: "/settings/general",
  component: () => (
    <OrgSettingsPageWrapper>
      <Lazy>
        <OrgSettingsPage />
      </Lazy>
    </OrgSettingsPageWrapper>
  ),
});

const settingsComplianceRoute = createRoute({
  getParentRoute: () => orgAuthenticatedRoute,
  path: "/settings/compliance",
  component: () => (
    <CompliancePageWrapper>
      <Lazy>
        <ComplianceDocumentsPage />
      </Lazy>
    </CompliancePageWrapper>
  ),
});

const settingsAiKnowledgeRoute = createRoute({
  getParentRoute: () => orgAuthenticatedRoute,
  path: "/settings/ai-knowledge",
  component: () => (
    <AiKnowledgePageWrapper>
      <Lazy>
        <AiKnowledgeHubPage />
      </Lazy>
    </AiKnowledgePageWrapper>
  ),
});

const settingsBrandingRoute = createRoute({
  getParentRoute: () => orgAuthenticatedRoute,
  path: "/settings/branding",
  component: () => <Navigate to="/settings/general" />,
});

const settingsSecurityRoute = createRoute({
  getParentRoute: () => orgAuthenticatedRoute,
  path: "/settings/security",
  component: () => (
    <OrgSettingsPageWrapper>
      <Lazy>
        <OrgSettingsPage />
      </Lazy>
    </OrgSettingsPageWrapper>
  ),
});

const settingsSsoRoute = createRoute({
  getParentRoute: () => orgAuthenticatedRoute,
  path: "/settings/sso",
  component: () => (
    <OrgSettingsPageWrapper>
      <Lazy>
        <OrgSettingsPage />
      </Lazy>
    </OrgSettingsPageWrapper>
  ),
});

const settingsOauthRoute = createRoute({
  getParentRoute: () => orgAuthenticatedRoute,
  path: "/settings/oauth",
  component: () => (
    <OrgSettingsPageWrapper>
      <Lazy>
        <OrgSettingsPage />
      </Lazy>
    </OrgSettingsPageWrapper>
  ),
});

const orgAuditLogsRoute = createRoute({
  getParentRoute: () => orgAuthenticatedRoute,
  path: "/audit-logs",
  component: () => (
    <AuditLogsPageWrapper>
      <Lazy>
        <OrgAuditLogsPage />
      </Lazy>
    </AuditLogsPageWrapper>
  ),
});

const settingsAuditRoute = createRoute({
  getParentRoute: () => orgAuthenticatedRoute,
  path: "/settings/audit-logs",
  component: () => <Navigate to="/audit-logs" />,
});

const accountPreferencesRoute = createRoute({
  getParentRoute: () => orgAuthenticatedRoute,
  path: "/account/preferences",
  component: () => (
    <Lazy>
      <AccountPreferencesPage />
    </Lazy>
  ),
});

const settingsFallbackRoute = createRoute({
  getParentRoute: () => orgAuthenticatedRoute,
  path: "/settings",
  component: () => <Navigate to="/settings/general" />,
});

// Legacy fallbacks
const legacyDashboardRoute = createRoute({
  getParentRoute: () => orgAuthenticatedRoute,
  path: "/dashboard",
  component: () => <Navigate to="/projects" />,
});

// ================================================================
// LAYER 2: PROJECT SCOPE ROUTES (TenantProjectLayout)
// ================================================================
const projectAuthenticatedRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/project/$projectId",
  component: () => (
    <ProtectedRoute
      fallback={<AppShellSkeleton />}
      unauthorizedFallback={<ForbiddenError statusCode={403} backUrl="/projects" />}
      sessionExpiredFallback={<SessionExpiredError statusCode={419} loginUrl="/login" />}
    >
      <TenantProjectLayout />
    </ProtectedRoute>
  ),
  errorComponent: RouterErrorComponent,
});

const projectIndexRoute = createRoute({
  getParentRoute: () => projectAuthenticatedRoute,
  path: "/",
  component: () => {
    return (
      <ProjectsPageWrapper>
        <Lazy>
          <ProjectOverviewPage />
        </Lazy>
      </ProjectsPageWrapper>
    );
  },
});

const projectOverviewRoute = createRoute({
  getParentRoute: () => projectAuthenticatedRoute,
  path: "/overview",
  component: () => (
    <ProjectsPageWrapper>
      <Lazy>
        <ProjectOverviewPage />
      </Lazy>
    </ProjectsPageWrapper>
  ),
});

// Infrastructure GIS
const projectTopologyRoute = createRoute({
  getParentRoute: () => projectAuthenticatedRoute,
  path: "/infrastructure/topology",
  component: () => (
    <GisPageWrapper>
      <Lazy>
        <TopologyPage />
      </Lazy>
    </GisPageWrapper>
  ),
});

const projectHeatmapRoute = createRoute({
  getParentRoute: () => projectAuthenticatedRoute,
  path: "/infrastructure/heatmap",
  component: () => (
    <GisPageWrapper>
      <Lazy>
        <HeatmapPage />
      </Lazy>
    </GisPageWrapper>
  ),
});

const projectCanvasRoute = createRoute({
  getParentRoute: () => projectAuthenticatedRoute,
  path: "/infrastructure/canvas",
  component: () => (
    <GisPageWrapper>
      <Lazy>
        <CadWorkspacesPage />
      </Lazy>
    </GisPageWrapper>
  ),
});

const projectCanvasStudioRoute = createRoute({
  getParentRoute: () => projectAuthenticatedRoute,
  path: "/infrastructure/canvas/$workspaceId",
  component: () => (
    <GisPageWrapper>
      <Lazy>
        <CanvasBuilderPage />
      </Lazy>
    </GisPageWrapper>
  ),
});

const projectSplicingRoute = createRoute({
  getParentRoute: () => projectAuthenticatedRoute,
  path: "/infrastructure/splicing",
  component: () => (
    <GisPageWrapper>
      <Lazy>
        <SplicingOtdrPage />
      </Lazy>
    </GisPageWrapper>
  ),
});

const projectIotTelemetryRoute = createRoute({
  getParentRoute: () => projectAuthenticatedRoute,
  path: "/infrastructure/iot-telemetry",
  component: () => (
    <GisPageWrapper>
      <Lazy>
        <IotTelemetryPage />
      </Lazy>
    </GisPageWrapper>
  ),
});

function ProjectInfraRedirect() {
  const { projectId } = useParams({ strict: false }) as { projectId: string };
  return <Navigate to="/project/$projectId/infrastructure/topology" params={{ projectId }} />;
}

const projectInfraFallbackRoute = createRoute({
  getParentRoute: () => projectAuthenticatedRoute,
  path: "/infrastructure",
  component: ProjectInfraRedirect,
});

// Inventory
const projectOdcRoute = createRoute({
  getParentRoute: () => projectAuthenticatedRoute,
  path: "/inventory/odc",
  component: () => (
    <InventoryPageWrapper>
      <Lazy>
        <OdcListPage />
      </Lazy>
    </InventoryPageWrapper>
  ),
});

const projectOdpRoute = createRoute({
  getParentRoute: () => projectAuthenticatedRoute,
  path: "/inventory/odp",
  component: () => (
    <InventoryPageWrapper>
      <Lazy>
        <OdpListPage />
      </Lazy>
    </InventoryPageWrapper>
  ),
});

const projectCableRoute = createRoute({
  getParentRoute: () => projectAuthenticatedRoute,
  path: "/inventory/cable",
  component: () => (
    <InventoryPageWrapper>
      <Lazy>
        <CableListPage />
      </Lazy>
    </InventoryPageWrapper>
  ),
});

const projectPolesRoute = createRoute({
  getParentRoute: () => projectAuthenticatedRoute,
  path: "/inventory/poles",
  component: () => (
    <InventoryPageWrapper>
      <Lazy>
        <PolesListPage />
      </Lazy>
    </InventoryPageWrapper>
  ),
});

const projectClosuresRoute = createRoute({
  getParentRoute: () => projectAuthenticatedRoute,
  path: "/inventory/closures",
  component: () => (
    <InventoryPageWrapper>
      <Lazy>
        <ClosuresListPage />
      </Lazy>
    </InventoryPageWrapper>
  ),
});

const projectHomepassesRoute = createRoute({
  getParentRoute: () => projectAuthenticatedRoute,
  path: "/inventory/homepasses",
  component: () => (
    <InventoryPageWrapper>
      <Lazy>
        <HomepassesListPage />
      </Lazy>
    </InventoryPageWrapper>
  ),
});

const projectZonesRoute = createRoute({
  getParentRoute: () => projectAuthenticatedRoute,
  path: "/inventory/zones",
  component: () => (
    <InventoryPageWrapper>
      <Lazy>
        <CoverageZonesPage />
      </Lazy>
    </InventoryPageWrapper>
  ),
});

function ProjectSubscribersRedirect() {
  const { projectId } = useParams({ strict: false }) as { projectId: string };
  return <Navigate to="/project/$projectId/subscribers" params={{ projectId }} replace />;
}

function ProjectSettingsRolesRedirect() {
  const { projectId } = useParams({ strict: false }) as { projectId: string };
  return <Navigate to="/project/$projectId/settings/roles" params={{ projectId }} replace />;
}

const projectCustomersRoute = createRoute({
  getParentRoute: () => projectAuthenticatedRoute,
  path: "/inventory/customers",
  component: ProjectSubscribersRedirect,
});

const projectBoqRoute = createRoute({
  getParentRoute: () => projectAuthenticatedRoute,
  path: "/inventory/boq",
  component: () => (
    <InventoryPageWrapper>
      <Lazy>
        <BoqGeneratorPage />
      </Lazy>
    </InventoryPageWrapper>
  ),
});

function ProjectInventoryRedirect() {
  const { projectId } = useParams({ strict: false }) as { projectId: string };
  return <Navigate to="/project/$projectId/inventory/odc" params={{ projectId }} />;
}

const projectInventoryFallbackRoute = createRoute({
  getParentRoute: () => projectAuthenticatedRoute,
  path: "/inventory",
  component: ProjectInventoryRedirect,
});

// Core Devices
const projectPopsRoute = createRoute({
  getParentRoute: () => projectAuthenticatedRoute,
  path: "/core/pops",
  component: () => (
    <CorePageWrapper>
      <Lazy>
        <PopListPage />
      </Lazy>
    </CorePageWrapper>
  ),
});

const projectOltRoute = createRoute({
  getParentRoute: () => projectAuthenticatedRoute,
  path: "/core/olt",
  component: () => (
    <CorePageWrapper>
      <Lazy>
        <OltListPage />
      </Lazy>
    </CorePageWrapper>
  ),
});

const projectRoutersRoute = createRoute({
  getParentRoute: () => projectAuthenticatedRoute,
  path: "/core/routers",
  component: () => (
    <CorePageWrapper>
      <Lazy>
        <RoutersListPage />
      </Lazy>
    </CorePageWrapper>
  ),
});

const projectServersRoute = createRoute({
  getParentRoute: () => projectAuthenticatedRoute,
  path: "/core/servers",
  component: () => (
    <CorePageWrapper>
      <Lazy>
        <ServersListPage />
      </Lazy>
    </CorePageWrapper>
  ),
});

function ProjectCoreRedirect() {
  const { projectId } = useParams({ strict: false }) as { projectId: string };
  return <Navigate to="/project/$projectId/core/olt" params={{ projectId }} />;
}

const projectCoreFallbackRoute = createRoute({
  getParentRoute: () => projectAuthenticatedRoute,
  path: "/core",
  component: ProjectCoreRedirect,
});

// Subscribers (Canonical Single Source of Truth) + Legacy /users/* redirects
const projectSubscribersCanonicalRoute = createRoute({
  getParentRoute: () => projectAuthenticatedRoute,
  path: "/subscribers",
  component: () => (
    <SubscribersPageWrapper>
      <Lazy>
        <CustomerDatabasePage />
      </Lazy>
    </SubscribersPageWrapper>
  ),
});

const projectSubscribersRoute = createRoute({
  getParentRoute: () => projectAuthenticatedRoute,
  path: "/users/subscribers",
  component: ProjectSubscribersRedirect,
});

const projectSubscribersProvisioningRoute = createRoute({
  getParentRoute: () => projectAuthenticatedRoute,
  path: "/subscribers/provisioning",
  component: () => (
    <Lazy>
      <OntProvisioningPage />
    </Lazy>
  ),
});

const projectSubscribersSessionsRoute = createRoute({
  getParentRoute: () => projectAuthenticatedRoute,
  path: "/subscribers/sessions",
  component: () => (
    <Lazy>
      <RadiusSessionsPage />
    </Lazy>
  ),
});

const projectUserRolesRoute = createRoute({
  getParentRoute: () => projectAuthenticatedRoute,
  path: "/users/roles",
  component: ProjectSettingsRolesRedirect,
});

const projectUsersFallbackRoute = createRoute({
  getParentRoute: () => projectAuthenticatedRoute,
  path: "/users",
  component: ProjectSubscribersRedirect,
});

// Issues & Maintenance
const projectTicketsRoute = createRoute({
  getParentRoute: () => projectAuthenticatedRoute,
  path: "/issues/tickets",
  component: () => (
    <IssuesPageWrapper>
      <Lazy>
        <TroubleTicketsPage />
      </Lazy>
    </IssuesPageWrapper>
  ),
});

const projectDispatcherRoute = createRoute({
  getParentRoute: () => projectAuthenticatedRoute,
  path: "/issues/dispatcher",
  component: () => (
    <IssuesPageWrapper>
      <Lazy>
        <DispatcherPage />
      </Lazy>
    </IssuesPageWrapper>
  ),
});

const projectOutagesRoute = createRoute({
  getParentRoute: () => projectAuthenticatedRoute,
  path: "/issues/outages",
  component: () => (
    <IssuesPageWrapper>
      <Lazy>
        <OutageRadarSlaPage />
      </Lazy>
    </IssuesPageWrapper>
  ),
});

function ProjectIssuesRedirect() {
  const { projectId } = useParams({ strict: false }) as { projectId: string };
  return <Navigate to="/project/$projectId/issues/tickets" params={{ projectId }} />;
}

const projectIssuesFallbackRoute = createRoute({
  getParentRoute: () => projectAuthenticatedRoute,
  path: "/issues",
  component: ProjectIssuesRedirect,
});

// Project Settings
const projectGeneralSettingsRoute = createRoute({
  getParentRoute: () => projectAuthenticatedRoute,
  path: "/settings/general",
  component: () => (
    <ProjectSettingsPageWrapper>
      <Lazy>
        <ProjectGeneralSettings />
      </Lazy>
    </ProjectSettingsPageWrapper>
  ),
});

const projectMembersRoute = createRoute({
  getParentRoute: () => projectAuthenticatedRoute,
  path: "/settings/members",
  component: () => (
    <ProjectSettingsPageWrapper>
      <Lazy>
        <ProjectMembersPage />
      </Lazy>
    </ProjectSettingsPageWrapper>
  ),
});

const projectSettingsRolesRoute = createRoute({
  getParentRoute: () => projectAuthenticatedRoute,
  path: "/settings/roles",
  component: () => (
    <ProjectSettingsPageWrapper>
      <Lazy>
        <UserRolesPage />
      </Lazy>
    </ProjectSettingsPageWrapper>
  ),
});

const projectImportRoute = createRoute({
  getParentRoute: () => projectAuthenticatedRoute,
  path: "/settings/import",
  component: () => (
    <ProjectSettingsPageWrapper>
      <Lazy>
        <GisDataImportPage />
      </Lazy>
    </ProjectSettingsPageWrapper>
  ),
});

const projectQgisSyncRoute = createRoute({
  getParentRoute: () => projectAuthenticatedRoute,
  path: "/settings/qgis-sync",
  component: () => (
    <ProjectSettingsPageWrapper>
      <Lazy>
        <QgisSyncSettingsPage />
      </Lazy>
    </ProjectSettingsPageWrapper>
  ),
});

// Standalone Project Audit Trail
const projectAuditLogsRoute = createRoute({
  getParentRoute: () => projectAuthenticatedRoute,
  path: "/audit-logs",
  component: () => (
    <ProjectAuditLogsPageWrapper>
      <Lazy>
        <ProjectAuditLogsPage />
      </Lazy>
    </ProjectAuditLogsPageWrapper>
  ),
});

function ProjectSettingsAuditRedirect() {
  const { projectId } = useParams({ strict: false }) as { projectId: string };
  return <Navigate to="/project/$projectId/audit-logs" params={{ projectId }} />;
}

const projectSettingsAuditRoute = createRoute({
  getParentRoute: () => projectAuthenticatedRoute,
  path: "/settings/audit-logs",
  component: ProjectSettingsAuditRedirect,
});

function ProjectSettingsRedirect() {
  const { projectId } = useParams({ strict: false }) as { projectId: string };
  return <Navigate to="/project/$projectId/settings/general" params={{ projectId }} />;
}

const projectSettingsFallbackRoute = createRoute({
  getParentRoute: () => projectAuthenticatedRoute,
  path: "/settings",
  component: ProjectSettingsRedirect,
});

// Legacy redirects (Redirect to projects list when no projectId context)
const legacyMapRoute = createRoute({
  getParentRoute: () => orgAuthenticatedRoute,
  path: "/map",
  component: () => <Navigate to="/projects" />,
});

const legacyCustomersRoute = createRoute({
  getParentRoute: () => orgAuthenticatedRoute,
  path: "/customers",
  component: () => <Navigate to="/projects" />,
});

const legacyInventoryRoute = createRoute({
  getParentRoute: () => orgAuthenticatedRoute,
  path: "/inventory",
  component: () => <Navigate to="/projects" />,
});

const legacyIssuesRoute = createRoute({
  getParentRoute: () => orgAuthenticatedRoute,
  path: "/issues",
  component: () => <Navigate to="/projects" />,
});

// ================================================================
// Assemble Route Trees
// ================================================================
const orgTree = orgAuthenticatedRoute.addChildren([
  rootIndexRoute,
  projectsRoute,
  orgSubscribersRoute,
  orgSalesLeadsRoute,
  orgSubscriberSelfCareRoute,
  orgCustomerBillingRedirectRoute,
  orgServicePlansRoute,
  orgCustomerInvoicesRoute,
  orgCustomerPaymentsRoute,
  orgCustomerBillingSettingsRoute,
  orgRadiusFallbackRoute,
  orgRadiusNasRoute,
  orgRadiusSessionsRoute,
  orgNetworkFallbackRoute,
  orgNetworkIpamRoute,
  orgNetworkVlansRoute,
  orgNetworkUpstreamRoute,
  orgNetworkTr069Route,
  orgNetworkWholesaleFiberRoute,
  orgNetworkEdgeAgentsRoute,
  orgExecutiveAnalyticsRoute,
  orgWarehouseFallbackRoute,
  orgWarehouseInventoryRoute,
  orgWarehouseOntSerialsRoute,
  orgWarehouseMovementsRoute,
  teamRoute,
  teamMembersRoute,
  teamRolesRoute,
  teamActivityRoute,
  integrationsRoute,
  developerRoute,
  developerApiKeysRoute,
  developerWebhooksRoute,
  usageRoute,
  filesRoute,
  usageFilesLegacyRedirectRoute,
  billingRoute,
  billingLicenseRoute,
  billingQuotasRoute,
  billingPlansRoute,
  billingInvoicesRoute,
  billingMarketplaceRoute,
  orgAuditLogsRoute,
  settingsGeneralRoute,
  settingsComplianceRoute,
  settingsAiKnowledgeRoute,
  settingsBrandingRoute,
  settingsSecurityRoute,
  settingsSsoRoute,
  settingsOauthRoute,
  settingsAuditRoute,
  settingsFallbackRoute,
  accountPreferencesRoute,
  legacyDashboardRoute,
  legacyMapRoute,
  legacyCustomersRoute,
  legacyInventoryRoute,
  legacyIssuesRoute,
]);

const projectTree = projectAuthenticatedRoute.addChildren([
  projectIndexRoute,
  projectOverviewRoute,
  projectTopologyRoute,
  projectHeatmapRoute,
  projectCanvasRoute,
  projectCanvasStudioRoute,
  projectSplicingRoute,
  projectIotTelemetryRoute,
  projectInfraFallbackRoute,
  projectOdcRoute,
  projectOdpRoute,
  projectCableRoute,
  projectPolesRoute,
  projectClosuresRoute,
  projectHomepassesRoute,
  projectZonesRoute,
  projectCustomersRoute,
  projectBoqRoute,
  projectInventoryFallbackRoute,
  projectPopsRoute,
  projectOltRoute,
  projectRoutersRoute,
  projectServersRoute,
  projectCoreFallbackRoute,
  projectSubscribersCanonicalRoute,
  projectSubscribersProvisioningRoute,
  projectSubscribersSessionsRoute,
  projectSubscribersRoute,
  projectUserRolesRoute,
  projectUsersFallbackRoute,
  projectTicketsRoute,
  projectDispatcherRoute,
  projectOutagesRoute,
  projectIssuesFallbackRoute,
  projectAuditLogsRoute,
  projectGeneralSettingsRoute,
  projectMembersRoute,
  projectSettingsRolesRoute,
  projectImportRoute,
  projectQgisSyncRoute,
  projectSettingsAuditRoute,
  projectSettingsFallbackRoute,
]);

const routeTree = rootRoute.addChildren([orgTree, projectTree, fieldOpsRoute, loginRoute, resetPasswordRoute, activateRoute, inviteAcceptRoute, publicCoverageRoute, publicInvoicePayRoute, publicSelfCarePortalRoute]);

export const router = createRouter({
  routeTree,
  defaultPreload: "intent",
  defaultPreloadStaleTime: 30000,
  defaultErrorComponent: RouterErrorComponent,
  defaultNotFoundComponent: NotFoundFallback,
});

declare module "@tanstack/react-router" {
  interface Register {
    router: typeof router;
  }
}
