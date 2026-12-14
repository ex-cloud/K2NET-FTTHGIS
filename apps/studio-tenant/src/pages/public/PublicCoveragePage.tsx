import * as React from "react";
import { useParams } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "@k2net/i18n";
import {
  Badge,
  Button,
  Card,
  Input,
  Label,
} from "@k2net/ui";
import { CheckCircle2, Loader2, MapPin, ShieldAlert, Signal } from "lucide-react";
import { toast } from "sonner";
import type { FeasibilityResult } from "../project/inventory/HomepassModals";

interface PublicWidgetInfo {
  orgSlug: string;
  orgName: string;
  enabled: boolean;
}

export function PublicCoveragePage() {
  const { t } = useTranslation();
  const params = useParams({ strict: false }) as { orgSlug?: string };
  const orgSlug = params?.orgSlug || "";

  const [lat, setLat] = React.useState("");
  const [lng, setLng] = React.useState("");
  const [address, setAddress] = React.useState("");
  const [leadName, setLeadName] = React.useState("");
  const [leadPhone, setLeadPhone] = React.useState("");
  const [isChecking, setIsChecking] = React.useState(false);
  const [result, setResult] = React.useState<FeasibilityResult | null>(null);

  const { data: info, isLoading } = useQuery<PublicWidgetInfo>({
    queryKey: ["public-coverage-widget-info", orgSlug],
    enabled: Boolean(orgSlug),
    queryFn: async () => {
      const res = await fetch(`/api/v1/public/coverage-check/${encodeURIComponent(orgSlug)}`);
      if (!res.ok) throw new Error("Failed");
      return res.json() as Promise<PublicWidgetInfo>;
    },
  });

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!lat || !lng) return;
    setIsChecking(true);
    try {
      const saveAsHomepass = Boolean(leadName.trim() && leadPhone.trim());
      const res = await fetch(`/api/v1/public/coverage-check/${encodeURIComponent(orgSlug)}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          lat: Number.parseFloat(lat),
          lng: Number.parseFloat(lng),
          address: address.trim() || undefined,
          leadName: leadName.trim() || undefined,
          leadPhone: leadPhone.trim() || undefined,
          saveAsHomepass,
        }),
      });
      if (!res.ok) {
        const msg = await res.text();
        throw new Error(msg || t("common.error_occurred"));
      }
      const json = (await res.json()) as FeasibilityResult;
      setResult(json);
      if (json.savedHomepassId) {
        toast.success(t("inventory.homepass_created"));
      }
    } catch (err: unknown) {
      toast.error((err as Error)?.message || t("common.error_occurred"));
    } finally {
      setIsChecking(false);
    }
  };

  return (
    <div className="min-h-screen bg-background text-foreground flex items-center justify-center p-6">
      <Card className="w-full max-w-lg p-6 border-border bg-card space-y-4">
        <div className="space-y-1">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <MapPin className="size-4 text-primary" />
              <h1 className="text-base font-semibold text-foreground">{t("gis.public_cov_title")}</h1>
            </div>
            {info?.orgName && (
              <Badge variant="outline" className="text-[10px] font-mono">
                {info.orgName}
              </Badge>
            )}
          </div>
          <p className="text-xs text-muted-foreground">{t("gis.public_cov_subtitle")}</p>
        </div>

        {isLoading ? (
          <div className="py-8 flex justify-center">
            <Loader2 className="size-5 animate-spin text-muted-foreground" />
          </div>
        ) : info && !info.enabled ? (
          <div className="p-4 rounded-lg border border-border bg-muted/20 flex items-center gap-3 text-xs text-muted-foreground">
            <ShieldAlert className="size-4 shrink-0 text-destructive" />
            <span>{t("gis.public_cov_disabled")}</span>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-3">
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label className="text-xs">{t("inventory.latitude")}</Label>
                <Input
                  type="number"
                  step="0.000001"
                  value={lat}
                  onChange={(e) => setLat(e.target.value)}
                  placeholder="-6.917500"
                  className="h-8 text-xs font-mono"
                  required
                />
              </div>
              <div className="space-y-1">
                <Label className="text-xs">{t("inventory.longitude")}</Label>
                <Input
                  type="number"
                  step="0.000001"
                  value={lng}
                  onChange={(e) => setLng(e.target.value)}
                  placeholder="107.619100"
                  className="h-8 text-xs font-mono"
                  required
                />
              </div>
            </div>

            <div className="space-y-1">
              <Label className="text-xs">{t("inventory.address")}</Label>
              <Input value={address} onChange={(e) => setAddress(e.target.value)} className="h-8 text-xs" />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label className="text-xs">{t("inventory.homepass_lead_name")}</Label>
                <Input value={leadName} onChange={(e) => setLeadName(e.target.value)} className="h-8 text-xs" />
              </div>
              <div className="space-y-1">
                <Label className="text-xs">{t("inventory.homepass_lead_phone")}</Label>
                <Input value={leadPhone} onChange={(e) => setLeadPhone(e.target.value)} className="h-8 text-xs font-mono" />
              </div>
            </div>

            <Button type="submit" size="sm" disabled={isChecking} className="w-full h-8 text-xs font-medium gap-1.5">
              {isChecking ? <Loader2 className="size-3.5 animate-spin" /> : <Signal className="size-3.5" />}
              {leadName.trim() && leadPhone.trim() ? t("gis.public_cov_submit_lead") : t("gis.public_cov_check_btn")}
            </Button>
          </form>
        )}

        {result && (
          <Card className="p-3 border-border bg-muted/20 space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="font-mono text-xs font-semibold inline-flex items-center gap-1.5">
                <CheckCircle2 className="size-3.5 text-primary" />
                {result.nearestOdpCode || "—"} ({result.distanceMeters ?? 0} m)
              </span>
              <Badge variant={result.feasibilityStatus === "FEASIBLE" ? "default" : "destructive"} className="text-[10px] font-mono">
                {result.feasibilityStatus}
              </Badge>
            </div>
            <div className="text-[11px] font-mono text-muted-foreground">
              Free Ports: {result.freePorts ?? 0}/{result.totalPorts ?? 0} · Est. Rx: {result.estimatedRxDbm ?? "-"} dBm
            </div>
          </Card>
        )}
      </Card>
    </div>
  );
}
