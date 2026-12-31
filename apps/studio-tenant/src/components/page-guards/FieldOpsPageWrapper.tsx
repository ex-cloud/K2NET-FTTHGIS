import * as React from "react";
import { WifiOff } from "lucide-react";
import { ProtectedRoute, useAuth } from "@k2net/auth/client";
import { AppShellSkeleton, Button, Card, CardContent, ForbiddenError, SessionExpiredError } from "@k2net/ui";
import { useTranslation } from "@k2net/i18n";
import { PermissionGuard } from "../../hooks/use-permissions";
import { extractTenantSlug } from "../../lib/keycloak-config";
import { findLatestOfflinePackForTenant } from "../../lib/field-ops";
import { TenantAccessDenied } from "./TenantAccessDenied";

/**
 * Offline-resilient PBAC + Auth guard for `/field` (ADR-0046).
 *
 * - Online: enforces full `<ProtectedRoute>` + `<PermissionGuard permission="field.ops.use">`.
 * - Offline cold reload: when `navigator.onLine === false` and `/api/v1/auth/refresh` cannot
 *   reach the auth server, allows resuming `/field` ONLY if a valid cached Offline Pack
 *   exists in IndexedDB for this exact `tenantSlug` (automatically wiped on Sign Out).
 * - Fail-closed: if offline and no cached pack exists, blocks access without redirecting to
 *   `/login` (avoiding false 404 Workspace Not Found when offline).
 */
export function FieldOpsPageWrapper({ children }: { children: React.ReactNode }) {
  const { t } = useTranslation();
  const { initialized, authenticated } = useAuth();
  const [isOnline, setIsOnline] = React.useState<boolean>(() =>
    typeof navigator === "undefined" ? true : navigator.onLine !== false
  );
  const [offlineCacheStatus, setOfflineCacheStatus] = React.useState<
    "idle" | "checking" | "available" | "missing"
  >("idle");
  const resumedOfflineRef = React.useRef(false);

  React.useEffect(() => {
    const onOnline = () => {
      setIsOnline(true);
      // If /field booted while offline (auth refresh skipped), reload once online so
      // KeycloakProvider silently restores the session from HttpOnly cookie and auto-syncs.
      if (resumedOfflineRef.current && !authenticated) {
        window.location.reload();
      }
    };
    const onOffline = () => setIsOnline(false);
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    return () => {
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
    };
  }, [authenticated]);

  React.useEffect(() => {
    if (authenticated || isOnline) {
      setOfflineCacheStatus("idle");
      return;
    }
    let active = true;
    setOfflineCacheStatus("checking");
    void findLatestOfflinePackForTenant(extractTenantSlug())
      .then((found) => {
        if (!active) return;
        if (found) {
          resumedOfflineRef.current = true;
          setOfflineCacheStatus("available");
        } else {
          setOfflineCacheStatus("missing");
        }
      })
      .catch(() => {
        if (!active) return;
        setOfflineCacheStatus("missing");
      });
    return () => {
      active = false;
    };
  }, [authenticated, isOnline]);

  // Offline cold-reload path: never redirect to /login while offline!
  if (!isOnline && !authenticated) {
    if (!initialized || offlineCacheStatus === "idle" || offlineCacheStatus === "checking") {
      return <AppShellSkeleton />;
    }
    if (offlineCacheStatus === "available") {
      return <>{children}</>;
    }
    return (
      <div className="min-h-screen bg-background text-foreground flex items-center justify-center p-6">
        <Card className="max-w-md w-full">
          <CardContent className="py-10 px-6 text-center space-y-3">
            <WifiOff className="size-8 mx-auto text-muted-foreground" />
            <h2 className="text-sm font-semibold">{t("fieldOps.status_offline")}</h2>
            <p className="text-xs text-muted-foreground">
              {t("fieldOps.pack_not_downloaded")}
            </p>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => window.location.reload()}
            >
              {t("fieldOps.sync_btn_retry")}
            </Button>
          </CardContent>
        </Card>
      </div>
    );
  }

  // Standard strict online auth + PBAC path
  return (
    <ProtectedRoute
      fallback={<AppShellSkeleton />}
      unauthorizedFallback={<ForbiddenError statusCode={403} backUrl="/projects" />}
      sessionExpiredFallback={<SessionExpiredError statusCode={419} loginUrl="/login" />}
    >
      <PermissionGuard
        permission="field.ops.use"
        fallback={
          <TenantAccessDenied
            title={t("security.access_denied")}
            description={t("fieldOps.entitlement_locked_desc")}
            requiredPermission="field.ops.use"
          />
        }
      >
        {children}
      </PermissionGuard>
    </ProtectedRoute>
  );
}
