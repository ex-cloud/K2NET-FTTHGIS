import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import {
  AlertTriangle,
  Download,
  ExternalLink,
  FileCheck2,
  Gauge,
  Image as ImageIcon,
  Loader2,
  MapPin,
  Package,
  QrCode,
  RefreshCw,
} from "lucide-react";
import {
  Badge,
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@k2net/ui";
import { toast } from "sonner";
import { useTranslation } from "@k2net/i18n";
import {
  downloadFieldSignoffBaaPdf,
  fetchFieldTaskSummary,
  regenerateFieldSignoffBaa,
  type FieldCustomerSignoffDto,
  type FieldTaskSummaryDto,
  type FieldWorkLogDto,
  type FieldWorkOrderMaterialDto,
} from "../../lib/field-ops";
import { getApiAuthToken, getImpersonationSessionId } from "../../lib/api-client";
import { extractTenantSlug } from "../../lib/keycloak-config";

interface FieldWorkLogsDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  projectId: string;
  taskId: string | null;
  taskTitle: string;
}

type NocDrawerTab = "logs" | "bom" | "esign";

function AuthenticatedFieldPhoto({ objectKey, alt }: { objectKey: string; alt: string }) {
  const { t } = useTranslation();
  const [blobUrl, setBlobUrl] = React.useState<string | null>(null);
  const [loading, setLoading] = React.useState(true);

  React.useEffect(() => {
    let active = true;
    let createdUrl: string | null = null;
    const headers: Record<string, string> = {};
    const token = getApiAuthToken();
    if (token) headers["Authorization"] = `Bearer ${token}`;
    const imp = getImpersonationSessionId();
    if (imp) headers["X-Impersonation-Session-Id"] = imp;
    const slug = extractTenantSlug();
    if (slug && slug !== "__invalid_reserved__") headers["X-Tenant-Slug"] = slug;

    setLoading(true);
    fetch(`/api/v1/network/cad/annotations/photo?key=${encodeURIComponent(objectKey)}`, {
      headers,
    })
      .then((res) => (res.ok ? res.blob() : null))
      .then((blob) => {
        if (!active || !blob) return;
        createdUrl = URL.createObjectURL(blob);
        setBlobUrl(createdUrl);
      })
      .catch(() => {})
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
      if (createdUrl) URL.revokeObjectURL(createdUrl);
    };
  }, [objectKey]);

  if (loading) {
    return (
      <div className="flex items-center gap-1.5 text-[11px] text-muted-foreground py-2">
        <Loader2 className="size-3.5 animate-spin" />
        <span>{t("fieldOps.noc_logs_photo_loading")}</span>
      </div>
    );
  }

  if (!blobUrl) {
    return (
      <div className="flex items-center gap-1.5 text-[11px] font-mono text-muted-foreground">
        <ImageIcon className="size-3.5" />
        <span className="truncate">{objectKey}</span>
      </div>
    );
  }

  return (
    <a href={blobUrl} target="_blank" rel="noopener noreferrer" className="block mt-1.5">
      <img
        src={blobUrl}
        alt={alt}
        className="w-full max-h-48 object-contain rounded-md border border-border bg-background hover:opacity-95 transition-opacity"
      />
    </a>
  );
}

function getOpticalQualityMeta(dbm: number): {
  labelKey:
    | "fieldOps.wo_optical_critical"
    | "fieldOps.wo_optical_warning"
    | "fieldOps.wo_optical_optimal";
  variant: "destructive" | "secondary" | "outline";
} {
  if (dbm < -25) return { labelKey: "fieldOps.wo_optical_critical", variant: "destructive" };
  if (dbm < -22) return { labelKey: "fieldOps.wo_optical_warning", variant: "secondary" };
  return { labelKey: "fieldOps.wo_optical_optimal", variant: "outline" };
}

function FieldWorkLogCard({ item }: { item: FieldWorkLogDto }) {
  const { t } = useTranslation();
  const hasGps = item.latitude !== null && item.longitude !== null;
  const opticalMeta =
    item.opticalRxDbm !== null ? getOpticalQualityMeta(item.opticalRxDbm) : null;

  return (
    <div className="rounded-lg border border-border bg-card p-3 space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <Badge variant="outline" className="text-[10px] font-mono">
            {item.actionType}
          </Badge>
          <Badge
            variant={item.syncStatus === "CONFLICT_PRESERVED" ? "destructive" : "secondary"}
            className="text-[10px] font-mono"
          >
            {item.syncStatus}
          </Badge>
          {item.geofenceWarning && (
            <Badge variant="destructive" className="text-[10px] gap-1 font-mono">
              <AlertTriangle className="size-3" />
              {Math.round(item.distanceToTargetMeters ?? 0)}m
            </Badge>
          )}
          {!item.geofenceWarning && item.distanceToTargetMeters !== null && (
            <Badge variant="outline" className="text-[10px] font-mono">
              {Math.round(item.distanceToTargetMeters)}m
            </Badge>
          )}
        </div>
        <span className="text-[10px] font-mono text-muted-foreground">
          {t("fieldOps.noc_logs_recorded")}: {new Date(item.deviceRecordedAt).toLocaleString()}
        </span>
      </div>

      <div className="flex flex-wrap items-center gap-2 text-xs">
        {hasGps && (
          <div className="flex items-center gap-1.5">
            <MapPin className="size-3.5 text-muted-foreground" />
            <span className="font-mono text-[11px] text-foreground">
              {item.latitude!.toFixed(6)}, {item.longitude!.toFixed(6)}
              {item.gpsAccuracyMeters !== null ? ` (±${Math.round(item.gpsAccuracyMeters)}m)` : ""}
            </span>
            <Button
              type="button"
              size="xs"
              variant="outline"
              onClick={() =>
                window.open(
                  `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${item.latitude},${item.longitude}`)}`,
                  "_blank",
                  "noopener,noreferrer"
                )
              }
            >
              <ExternalLink className="size-3 mr-1" />
              {t("fieldOps.noc_logs_open_map")}
            </Button>
          </div>
        )}

        {item.opticalRxDbm !== null && opticalMeta && (
          <div className="flex items-center gap-1.5">
            <Badge variant="outline" className="text-[11px] font-mono gap-1">
              <Gauge className="size-3" />
              {item.opticalRxDbm.toFixed(2)} dBm
            </Badge>
            <Badge variant={opticalMeta.variant} className="text-[10px]">
              {t(opticalMeta.labelKey)}
            </Badge>
          </div>
        )}

        {item.ontSerialNumber && (
          <Badge variant="outline" className="text-[11px] font-mono gap-1">
            <QrCode className="size-3" />
            {item.ontSerialNumber}
          </Badge>
        )}
      </div>

      {item.notes && (
        <p className="text-xs text-muted-foreground whitespace-pre-wrap">{item.notes}</p>
      )}

      {item.photoObjectKey && (
        <AuthenticatedFieldPhoto
          objectKey={item.photoObjectKey}
          alt={t("fieldOps.noc_evidence_alt", { action: item.actionType })}
        />
      )}

      <p className="text-[10px] font-mono text-muted-foreground">
        {t("fieldOps.noc_logs_synced")}: {new Date(item.syncedAt).toLocaleString()} · ID{" "}
        {item.clientMutationId.slice(0, 8)}
      </p>
    </div>
  );
}

function MaterialBomSection({
  materials,
  totalCost,
}: {
  materials: FieldWorkOrderMaterialDto[];
  totalCost: number;
}) {
  const { t, formatCurrency } = useTranslation();

  if (materials.length === 0) {
    return (
      <div className="py-10 text-center space-y-2">
        <Package className="size-7 mx-auto text-muted-foreground/60" />
        <p className="text-xs text-muted-foreground">{t("fieldOps.noc_bom_empty")}</p>
      </div>
    );
  }

  return (
    <div className="space-y-2.5">
      <div className="rounded-lg border border-border bg-muted/30 px-3 py-2 flex items-center justify-between text-xs">
        <span className="font-medium text-muted-foreground">{t("fieldOps.bom_total_cogs")}</span>
        <Badge variant="secondary" className="font-mono text-xs">
          {formatCurrency(Number(totalCost || 0))}
        </Badge>
      </div>

      {materials.map((m) => (
        <div key={m.id} className="rounded-lg border border-border bg-card p-3 space-y-1">
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <p className="text-xs font-semibold text-foreground truncate">{m.itemName}</p>
              <p className="text-[11px] font-mono text-muted-foreground">
                {m.itemSku} · {m.quantityUsed} {m.unit} × {formatCurrency(Number(m.unitCostIdr || 0))}
              </p>
            </div>
            <Badge variant="outline" className="font-mono text-[11px] shrink-0">
              {formatCurrency(Number(m.totalCostIdr || 0))}
            </Badge>
          </div>
          {m.notes && <p className="text-[11px] text-muted-foreground">{m.notes}</p>}
          <p className="text-[10px] font-mono text-muted-foreground">
            {new Date(m.recordedAt).toLocaleString()}
          </p>
        </div>
      ))}
    </div>
  );
}

function SignoffBaaSection({
  signoffs,
  onRefetch,
}: {
  signoffs: FieldCustomerSignoffDto[];
  onRefetch: () => void;
}) {
  const { t } = useTranslation();
  const [busyId, setBusyId] = React.useState<string | null>(null);

  const handleDownload = async (signoffId: string) => {
    setBusyId(signoffId);
    try {
      const { blob, fileName } = await downloadFieldSignoffBaaPdf(signoffId);
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = fileName;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t("common.error_occurred"));
    } finally {
      setBusyId(null);
    }
  };

  const handleRegenerate = async (signoffId: string) => {
    setBusyId(signoffId);
    try {
      await regenerateFieldSignoffBaa(signoffId);
      toast.success(t("fieldOps.noc_baa_regenerated_ok"));
      onRefetch();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t("common.error_occurred"));
    } finally {
      setBusyId(null);
    }
  };

  if (signoffs.length === 0) {
    return (
      <div className="py-10 text-center space-y-2">
        <FileCheck2 className="size-7 mx-auto text-muted-foreground/60" />
        <p className="text-xs text-muted-foreground">{t("fieldOps.noc_esign_empty")}</p>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {signoffs.map((s) => {
        const busy = busyId === s.id;
        return (
          <div key={s.id} className="rounded-lg border border-border bg-card p-3 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <span className="text-xs font-semibold text-foreground">{s.signerName}</span>
                <Badge variant="outline" className="text-[10px] font-mono">
                  {s.signerRelation}
                </Badge>
              </div>
              <span className="text-[10px] font-mono text-muted-foreground">
                {new Date(s.signedAt).toLocaleString()}
              </span>
            </div>

            {s.signatureObjectKey && (
              <AuthenticatedFieldPhoto
                objectKey={s.signatureObjectKey}
                alt={t("fieldOps.noc_signature_alt", { signer: s.signerName })}
              />
            )}

            <p className="text-[10px] font-mono text-muted-foreground break-all">
              {t("fieldOps.noc_baa_sha_label")}: {s.signatureSha256}
            </p>
            {s.notes && <p className="text-xs text-muted-foreground">{s.notes}</p>}

            <div className="flex flex-wrap items-center gap-1.5 pt-1">
              {s.baaPdfObjectKey && (
                <Button
                  type="button"
                  size="xs"
                  variant="default"
                  disabled={busy}
                  onClick={() => void handleDownload(s.id)}
                >
                  {busy ? (
                    <Loader2 className="size-3 mr-1 animate-spin" />
                  ) : (
                    <Download className="size-3 mr-1" />
                  )}
                  {t("fieldOps.noc_baa_download")}
                </Button>
              )}
              <Button
                type="button"
                size="xs"
                variant="outline"
                disabled={busy}
                onClick={() => void handleRegenerate(s.id)}
              >
                <RefreshCw className={`size-3 mr-1 ${busy ? "animate-spin" : ""}`} />
                {t("fieldOps.noc_baa_regenerate")}
              </Button>
            </div>
          </div>
        );
      })}
    </div>
  );
}

export function FieldWorkLogsDialog({
  open,
  onOpenChange,
  projectId,
  taskId,
  taskTitle,
}: FieldWorkLogsDialogProps) {
  const { t } = useTranslation();
  const [activeTab, setActiveTab] = React.useState<NocDrawerTab>("logs");

  React.useEffect(() => {
    setActiveTab("logs");
  }, [taskId, open]);

  const summaryQuery = useQuery<FieldTaskSummaryDto>({
    queryKey: ["field-task-summary", projectId, taskId],
    queryFn: () => fetchFieldTaskSummary(taskId!),
    enabled: Boolean(open && taskId),
    staleTime: 15_000,
  });

  const logs = summaryQuery.data?.workLogs ?? [];
  const materials = summaryQuery.data?.materials ?? [];
  const signoffs = summaryQuery.data?.signoffs ?? [];
  const totalMaterialCost = summaryQuery.data?.totalMaterialCostIdr ?? 0;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-xl max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <div className="flex items-start justify-between gap-2 pr-6">
            <div>
              <DialogTitle className="text-sm font-semibold">
                {t("fieldOps.noc_logs_title")}
              </DialogTitle>
              <DialogDescription className="text-xs mt-0.5">
                {taskTitle} · {t("fieldOps.noc_logs_desc")}
              </DialogDescription>
            </div>
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={summaryQuery.isFetching}
              onClick={() => void summaryQuery.refetch()}
            >
              <RefreshCw
                className={`size-3.5 ${summaryQuery.isFetching ? "animate-spin" : ""}`}
              />
            </Button>
          </div>
        </DialogHeader>

        {/* Sub-Tabs: Field Logs | Material BoM | e-Sign & BAA */}
        <div className="flex flex-wrap items-center gap-1.5 border-b border-border pb-2.5">
          <Button
            type="button"
            size="xs"
            variant={activeTab === "logs" ? "default" : "outline"}
            onClick={() => setActiveTab("logs")}
          >
            {t("fieldOps.noc_tab_logs", { count: logs.length })}
          </Button>
          <Button
            type="button"
            size="xs"
            variant={activeTab === "bom" ? "default" : "outline"}
            onClick={() => setActiveTab("bom")}
          >
            {t("fieldOps.noc_tab_bom", { count: materials.length })}
          </Button>
          <Button
            type="button"
            size="xs"
            variant={activeTab === "esign" ? "default" : "outline"}
            onClick={() => setActiveTab("esign")}
          >
            {t("fieldOps.noc_tab_esign", { count: signoffs.length })}
          </Button>
        </div>

        <div className="space-y-2.5 py-1">
          {summaryQuery.isLoading ? (
            <div className="py-10 flex items-center justify-center gap-2 text-xs text-muted-foreground">
              <Loader2 className="size-4 animate-spin" />
              <span>{t("common.loading")}</span>
            </div>
          ) : activeTab === "logs" ? (
            logs.length === 0 ? (
              <div className="py-10 text-center space-y-2">
                <MapPin className="size-7 mx-auto text-muted-foreground/60" />
                <p className="text-xs text-muted-foreground">{t("fieldOps.noc_logs_empty")}</p>
              </div>
            ) : (
              logs.map((item) => <FieldWorkLogCard key={item.id} item={item} />)
            )
          ) : activeTab === "bom" ? (
            <MaterialBomSection materials={materials} totalCost={totalMaterialCost} />
          ) : (
            <SignoffBaaSection
              signoffs={signoffs}
              onRefetch={() => void summaryQuery.refetch()}
            />
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
