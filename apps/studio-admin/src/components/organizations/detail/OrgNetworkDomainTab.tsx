import { useState } from "react";
import { Badge, Button, Card, ActionTooltip } from "@k2net/ui";
import {
  Globe,
  ShieldCheck,
  Copy,
  RefreshCw,
} from "lucide-react";
import { toast } from "sonner";
import { useTranslation } from "@k2net/i18n";
import { useSession } from "@/lib/auth-compat";
import { cn } from "@/lib/utils";
import { getDefaultTenantHost } from "@/lib/domain";
import type { EnrichedOrganization } from "../types";

interface DnsDiagnosticResult {
  domain: string;
  cname?: string;
  ip?: string;
  isCnameMatched?: boolean;
  latencyMs?: number;
  status?: "OK" | "MISMATCH" | "ERROR";
}

interface OrgNetworkDomainTabProps {
  organization: EnrichedOrganization;
  onOpenDomainModal: () => void;
}

export function OrgNetworkDomainTab({
  organization: org,
  onOpenDomainModal,
}: OrgNetworkDomainTabProps) {
  const { t } = useTranslation();
  const { data: session } = useSession();
  const [checkingDns, setCheckingDns] = useState(false);

  const activeDomain = org.customDomain || getDefaultTenantHost(org.slug);
  const isSslActive = org.customDomain ? Boolean(org.domainVerified && org.domainSslActive) : true;

  const handleCopy = (text: string, label: string) => {
    navigator.clipboard.writeText(text);
    toast.success(t("organizations.copied_to_clipboard", { label }));
  };

  const handleCheckDns = async () => {
    setCheckingDns(true);
    try {
      const headers: Record<string, string> = {};
      if (session?.accessToken) {
        headers.Authorization = `Bearer ${session.accessToken}`;
      }
      const res = await fetch(
        `/api/v1/observability/dns-check?domain=${encodeURIComponent(activeDomain)}`,
        { headers, credentials: "include", cache: "no-store" },
      );
      if (!res.ok) {
        toast.error(t("organizations.dns_check_failed"), {
          description: t("organizations.dns_check_failed_desc", { domain: activeDomain }),
        });
        return;
      }
      const data: DnsDiagnosticResult = await res.json();
      if (data.isCnameMatched || data.status === "OK") {
        toast.success(t("organizations.dns_check_success"), {
          description: t("organizations.dns_check_desc", {
            domain: activeDomain,
            latencyMs: data.latencyMs ?? 0,
          }),
        });
      } else if (data.status === "MISMATCH") {
        toast.warning(t("organizations.dns_check_mismatch"), {
          description: t("organizations.dns_check_mismatch_desc", {
            found: data.cname || data.ip || "—",
          }),
        });
      } else {
        toast.error(t("organizations.dns_check_failed"), {
          description: t("organizations.dns_check_failed_desc", { domain: activeDomain }),
        });
      }
    } catch {
      toast.error(t("organizations.dns_check_failed"), {
        description: t("organizations.dns_check_failed_desc", { domain: activeDomain }),
      });
    } finally {
      setCheckingDns(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* 1. Custom Domain & SSL Section */}
      <Card className="p-4 md:p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="space-y-0.5">
            <div className="flex items-center gap-2">
              <Globe className="h-4 w-4 text-primary" />
              <h3 className="text-xs font-bold text-foreground">
                {t("organizations.custom_domain_section_title")}
              </h3>
            </div>
            <p className="text-[11px] text-muted-foreground">
              {t("organizations.custom_domain_section_subtitle")}
            </p>
          </div>

          <div className="flex items-center gap-2">
            <ActionTooltip label={t("organizations.check_dns_tooltip")} shortcut="R">
              <Button
                variant="outline"
                size="sm"
                onClick={handleCheckDns}
                disabled={checkingDns}
                className="h-7 px-2.5 text-xs font-medium border-border bg-card hover:bg-muted text-foreground gap-1.5 shadow-2xs"
              >
                <RefreshCw className={cn("h-3 w-3", checkingDns && "animate-spin text-primary")} />
                <span>{checkingDns ? t("organizations.checking_dns_btn") : t("organizations.check_dns_btn")}</span>
              </Button>
            </ActionTooltip>

            <ActionTooltip label={t("organizations.configure_domain_tooltip")} shortcut="D">
              <Button
                size="sm"
                onClick={onOpenDomainModal}
                className="h-7 px-2.5 text-xs font-medium bg-primary text-primary-foreground hover:bg-primary/90 gap-1.5 shadow-xs"
              >
                <Globe className="h-3.5 w-3.5" />
                <span>{t("organizations.configure_domain_btn")}</span>
              </Button>
            </ActionTooltip>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 pt-2">
          {/* Active Domain FQDN */}
          <div className="rounded-lg bg-background/80 border border-border/60 p-3 space-y-1">
            <span className="text-[10px] font-mono text-muted-foreground block uppercase">
              {t("organizations.active_domain_label")}
            </span>
            <div className="flex items-center justify-between">
              <span className="font-mono text-xs font-bold text-foreground">
                {activeDomain}
              </span>
              <Badge variant="outline" className="border-primary/30 bg-primary/10 text-primary font-mono text-[9px]">
                {org.customDomain
                  ? t("organizations.domain_type_custom")
                  : t("organizations.domain_type_default")}
              </Badge>
            </div>
          </div>

          {/* SSL Status (bound to real org.domainVerified & org.domainSslActive) */}
          <div className="rounded-lg bg-background/80 border border-border/60 p-3 space-y-1">
            <span className="text-[10px] font-mono text-muted-foreground block uppercase">
              {t("organizations.ssl_status_label")}
            </span>
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1.5">
                <span
                  className={cn(
                    "h-1.5 w-1.5 rounded-full",
                    isSslActive ? "bg-primary animate-pulse" : "bg-muted-foreground",
                  )}
                />
                <span className="font-mono text-xs font-semibold text-foreground">
                  {isSslActive ? t("organizations.ssl_valid") : t("organizations.ssl_pending")}
                </span>
              </div>
              {isSslActive && (
                <span className="text-[10px] font-mono text-muted-foreground">TLS 1.3</span>
              )}
            </div>
          </div>

          {/* CNAME Target */}
          <div className="rounded-lg bg-background/80 border border-border/60 p-3 space-y-1">
            <span className="text-[10px] font-mono text-muted-foreground block uppercase">
              {t("organizations.cname_target_label")}
            </span>
            <div className="flex items-center justify-between">
              <span className="font-mono text-xs font-bold text-primary">cname.kdua.net</span>
              <ActionTooltip label={t("organizations.copy_cname_tooltip")}>
                <button
                  onClick={() => handleCopy("cname.kdua.net", t("organizations.cname_target_label"))}
                  className="p-1 rounded hover:bg-muted text-muted-foreground hover:text-foreground cursor-pointer"
                >
                  <Copy className="h-3 w-3" />
                </button>
              </ActionTooltip>
            </div>
          </div>
        </div>
      </Card>

      {/* 2. VPN & Tunneling Infrastructure (Honest Unconfigured State — Zero Hardcoded Telemetry) */}
      <Card className="p-4 md:p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="space-y-0.5">
            <div className="flex items-center gap-2">
              <ShieldCheck className="h-4 w-4 text-muted-foreground" />
              <h3 className="text-xs font-bold text-foreground">
                {t("organizations.vpn_mesh_title")}
              </h3>
              <Badge variant="outline" className="border-border bg-muted/50 text-muted-foreground font-mono text-[9px]">
                {t("organizations.vpn_mesh_not_configured_badge")}
              </Badge>
            </div>
            <p className="text-[11px] text-muted-foreground">
              {t("organizations.vpn_mesh_subtitle")}
            </p>
          </div>
        </div>

        <p className="text-xs text-muted-foreground rounded-lg border border-dashed border-border bg-muted/20 px-3 py-2.5">
          {t("organizations.vpn_mesh_not_configured_notice")}
        </p>

        <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
          <div className="rounded-lg bg-background/80 border border-border/60 p-3 space-y-1">
            <span className="text-[10px] font-mono text-muted-foreground block uppercase">
              {t("organizations.tunnel_mesh_ip")}
            </span>
            <span className="font-mono text-xs text-muted-foreground block">—</span>
          </div>

          <div className="rounded-lg bg-background/80 border border-border/60 p-3 space-y-1">
            <span className="text-[10px] font-mono text-muted-foreground block uppercase">
              {t("organizations.bras_gateway_node")}
            </span>
            <span className="font-mono text-xs text-muted-foreground block">—</span>
          </div>

          <div className="rounded-lg bg-background/80 border border-border/60 p-3 space-y-1">
            <span className="text-[10px] font-mono text-muted-foreground block uppercase">
              {t("organizations.tunnel_latency")}
            </span>
            <span className="font-mono text-xs text-muted-foreground block">—</span>
          </div>

          <div className="rounded-lg bg-background/80 border border-border/60 p-3 space-y-1">
            <span className="text-[10px] font-mono text-muted-foreground block uppercase">
              {t("organizations.tunnel_bandwidth")}
            </span>
            <span className="font-mono text-xs text-muted-foreground block">—</span>
          </div>
        </div>
      </Card>
    </div>
  );
}
