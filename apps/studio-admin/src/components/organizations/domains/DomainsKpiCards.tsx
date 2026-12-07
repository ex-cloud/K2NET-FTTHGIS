import { Globe, Lock, ShieldCheck, Terminal, Copy } from "lucide-react";
import { EnterpriseKpiGrid, RichKpiCard } from "@k2net/ui";
import { useTranslation } from "@k2net/i18n";
import type { EnrichedOrganization } from "../types";

interface DomainsKpiCardsProps {
  organizations: EnrichedOrganization[];
  onCopy: (text: string, label: string) => void;
}

export function DomainsKpiCards({ organizations, onCopy }: DomainsKpiCardsProps) {
  const { t } = useTranslation();
  const customDomainsCount = organizations.filter((o) => Boolean(o.customDomain)).length;
  const totalOrgs = organizations.length;
  const customPct = totalOrgs > 0 ? Math.round((customDomainsCount / totalOrgs) * 100) : 0;

  return (
    <EnterpriseKpiGrid columns={4}>
      <RichKpiCard
        title={t("organizations.domains_kpi_custom")}
        value={customDomainsCount}
        subValue={`${customPct}%`}
        description={t("organizations.domains_kpi_custom_desc")}
        icon={<Globe className="h-3.5 w-3.5 text-primary" />}
      />

      <RichKpiCard
        title={t("organizations.domains_kpi_subdomains")}
        value={totalOrgs}
        subValue="*.kdua.net"
        description={t("organizations.domains_kpi_subdomains_desc")}
        icon={<Lock className="h-3.5 w-3.5" />}
      />

      <RichKpiCard
        title={t("organizations.domains_kpi_ssl")}
        value="TLS 1.3"
        subValue="ACME"
        description={t("organizations.domains_kpi_ssl_desc")}
        icon={<ShieldCheck className="h-3.5 w-3.5 text-primary" />}
      />

      <RichKpiCard
        title={t("organizations.domains_kpi_cname")}
        value={<span className="text-lg text-primary">cname.kdua.net</span>}
        subValue={
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onCopy("cname.kdua.net", "CNAME Target");
            }}
            className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded hover:bg-muted text-muted-foreground hover:text-foreground cursor-pointer"
            title={t("common.copy")}
          >
            <Copy className="h-3 w-3" />
          </button>
        }
        description={t("organizations.domains_kpi_cname_desc")}
        icon={<Terminal className="h-3.5 w-3.5" />}
      />
    </EnterpriseKpiGrid>
  );
}
