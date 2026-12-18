import * as React from "react";
import { useNavigate, useParams } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Input,
  PageContentShell,
  PageHeader,
  TierQuotaGuard,
} from "@k2net/ui";
import { Check, Copy, Download, ExternalLink, KeyRound, Layers, Loader2, Map as MapIcon, ShieldCheck } from "lucide-react";
import { useTranslation } from "@k2net/i18n";
import { toast } from "sonner";
import { apiClient, getApiAuthToken, getImpersonationSessionId } from "../../../lib/api-client";
import { extractTenantSlug } from "../../../lib/keycloak-config";
import { useTenantSubscription } from "../../../hooks/useTenantSubscription";

interface QgisSyncStatus {
  entitled: boolean;
  packageCode: string;
  featureKey: string;
  projectId: string;
  projectName: string;
  workspaceCount: number;
}

function CopyableEndpointRow({ label, hint, value }: { label: string; hint: string; value: string }) {
  const { t } = useTranslation();
  const [copied, setCopied] = React.useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      toast.success(t("gis.qgis_sync_copied"));
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      toast.error(t("common.error"));
    }
  };

  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-medium text-foreground">{label}</span>
        <span className="text-[11px] text-muted-foreground">{hint}</span>
      </div>
      <div className="flex items-center gap-2">
        <Input readOnly value={value} className="h-8 font-mono text-xs bg-muted/30" />
        <Button type="button" size="sm" variant="outline" onClick={() => void handleCopy()} className="h-7 px-2.5 text-xs font-medium gap-1.5 shrink-0">
          {copied ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
          {copied ? t("common.copied") : t("common.copy")}
        </Button>
      </div>
    </div>
  );
}

async function downloadAuthenticatedZip(endpoint: string, filename: string) {
  const headers: Record<string, string> = {};
  const token = getApiAuthToken();
  if (token) headers.Authorization = `Bearer ${token}`;
  const slug = extractTenantSlug();
  if (slug) headers["X-Tenant-ID"] = slug;
  const imp = getImpersonationSessionId();
  if (imp) headers["X-Impersonation-Session-Id"] = imp;

  const res = await fetch(endpoint, { credentials: "include", headers });
  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as { message?: string } | null;
    throw new Error(body?.message || `Download failed (HTTP ${res.status}).`);
  }
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export function QgisSyncSettingsPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const params = useParams({ strict: false }) as { projectId?: string };
  const projectId = params?.projectId || "";
  const { tier } = useTenantSubscription();
  const [downloading, setDownloading] = React.useState<"plugin" | "styles" | null>(null);

  const { data: status, isLoading } = useQuery<QgisSyncStatus>({
    queryKey: ["qgis-sync-status", projectId],
    queryFn: () => apiClient<QgisSyncStatus>(`/api/v1/network/qgis/status?projectId=${encodeURIComponent(projectId)}`),
    enabled: Boolean(projectId),
  });

  const origin = typeof window !== "undefined" ? window.location.origin : "https://ops.kdua.net";
  const ogcUrl = `${origin}/api/v1/ogc/projects/${projectId}`;
  const mvtUrl = `${origin}/api/v1/network/mvt/{z}/{x}/{y}?projectId=${projectId}`;
  const isEntitled = Boolean(status?.entitled);

  const handleDownload = async (kind: "plugin" | "styles") => {
    setDownloading(kind);
    try {
      if (kind === "plugin") {
        await downloadAuthenticatedZip("/api/v1/network/qgis/plugin-bundle.zip", "k2net_sync.zip");
        toast.success(t("gis.qgis_sync_plugin_downloaded"));
      } else {
        await downloadAuthenticatedZip("/api/v1/network/qgis/styles.zip", "k2net_qgis_styles.zip");
        toast.success(t("gis.qgis_sync_styles_downloaded"));
      }
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : t("common.error"));
    } finally {
      setDownloading(null);
    }
  };

  return (
    <div className="flex flex-col h-full bg-background">
      <PageHeader
        breadcrumbs={[
          { label: t("nav.projects"), href: "/projects" },
          { label: t("nav.project_settings"), href: `/project/${projectId}/settings` },
          { label: t("nav.project_qgis_sync") },
        ]}
        title={t("gis.qgis_sync_title")}
        badge={
          <Badge variant="outline" className="font-mono text-[10px] font-medium">
            {status?.packageCode || "PKG_QGIS_DESKTOP_SYNC"}
          </Badge>
        }
        actions={
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => void navigate({ to: "/developer/api-keys" })}
            className="h-7 px-2.5 text-xs font-medium gap-1.5"
          >
            <KeyRound className="size-3.5" />
            {t("gis.qgis_sync_open_api_keys")}
          </Button>
        }
      />

      <PageContentShell className="space-y-4">
        <p className="text-xs text-muted-foreground">{t("gis.qgis_sync_desc")}</p>
        {isLoading ? (
          <div className="flex items-center justify-center py-16 text-xs text-muted-foreground gap-2">
            <Loader2 className="size-4 animate-spin" />
            {t("common.loading")}
          </div>
        ) : (
          <TierQuotaGuard
            featureName={t("gis.qgis_sync_title")}
            featureDescription={t("gis.qgis_sync_upgrade_desc")}
            isAllowed={isEntitled}
            requiredTier="pro"
            currentTier={tier}
            onUpgradeClick={() => void navigate({ to: "/billing/marketplace" })}
          >
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {/* Level 2: OGC API - Features & MVT */}
              <Card className="border-border bg-card">
                <CardHeader className="pb-3">
                  <CardTitle className="text-sm font-semibold flex items-center gap-2">
                    <Layers className="size-4 text-primary" />
                    {t("gis.qgis_sync_ogc_card_title")}
                  </CardTitle>
                  <CardDescription className="text-xs">{t("gis.qgis_sync_ogc_card_desc")}</CardDescription>
                </CardHeader>
                <CardContent className="space-y-3">
                  <CopyableEndpointRow label="OGC API - Features (WFS 3.0)" hint="Read-Only Live" value={ogcUrl} />
                  <CopyableEndpointRow label="Vector Tiles (MVT)" hint="Read-Only Live" value={mvtUrl} />
                  <div className="rounded-md border border-border bg-muted/20 p-2.5 text-[11px] text-muted-foreground flex items-start gap-2">
                    <ShieldCheck className="size-4 text-primary shrink-0 mt-0.5" />
                    <span>{t("gis.qgis_sync_security_note")}</span>
                  </div>
                </CardContent>
              </Card>

              {/* Level 3: Official PyQGIS Plugin */}
              <Card className="border-border bg-card">
                <CardHeader className="pb-3">
                  <CardTitle className="text-sm font-semibold flex items-center gap-2">
                    <MapIcon className="size-4 text-primary" />
                    {t("gis.qgis_sync_plugin_card_title")}
                  </CardTitle>
                  <CardDescription className="text-xs">{t("gis.qgis_sync_plugin_card_desc")}</CardDescription>
                </CardHeader>
                <CardContent className="space-y-3">
                  <div className="flex flex-wrap gap-2">
                    <Button
                      type="button"
                      size="sm"
                      disabled={downloading !== null}
                      onClick={() => void handleDownload("plugin")}
                      className="h-7 px-2.5 text-xs font-medium gap-1.5"
                    >
                      {downloading === "plugin" ? <Loader2 className="size-3.5 animate-spin" /> : <Download className="size-3.5" />}
                      {t("gis.qgis_sync_download_plugin")}
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={downloading !== null}
                      onClick={() => void handleDownload("styles")}
                      className="h-7 px-2.5 text-xs font-medium gap-1.5"
                    >
                      {downloading === "styles" ? <Loader2 className="size-3.5 animate-spin" /> : <Download className="size-3.5" />}
                      {t("gis.qgis_sync_download_styles")}
                    </Button>
                  </div>
                  <p className="text-[11px] text-muted-foreground">{t("gis.qgis_sync_plugin_compat")}</p>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    onClick={() => void navigate({ to: "/project/$projectId/infrastructure/canvas", params: { projectId } })}
                    className="h-7 px-2 text-xs font-medium gap-1.5"
                  >
                    <ExternalLink className="size-3.5" />
                    {t("gis.qgis_sync_open_studio")}
                  </Button>
                </CardContent>
              </Card>
            </div>

            {/* Step-by-step guide */}
            <Card className="border-border bg-card">
              <CardHeader className="pb-2">
                <CardTitle className="text-sm font-semibold">{t("gis.qgis_sync_guide_title")}</CardTitle>
              </CardHeader>
              <CardContent>
                <ol className="list-decimal list-inside space-y-1.5 text-xs text-muted-foreground leading-relaxed">
                  <li>{t("gis.qgis_sync_step_1")}</li>
                  <li>{t("gis.qgis_sync_step_2")}</li>
                  <li>{t("gis.qgis_sync_step_3")}</li>
                  <li>{t("gis.qgis_sync_step_4")}</li>
                  <li>{t("gis.qgis_sync_step_5")}</li>
                </ol>
              </CardContent>
            </Card>
          </TierQuotaGuard>
        )}
      </PageContentShell>
    </div>
  );
}
