import * as React from "react";
import { EnterpriseKpiGrid, RichKpiCard, Skeleton } from "@k2net/ui";
import { useTranslation } from "@k2net/i18n";
import { MessageSquare, Mail, Smartphone, CheckCircle2 } from "lucide-react";
import type { MessageTemplate } from "@/hooks/useMessageTemplates";

interface TemplateKpiCardsProps {
  templates: MessageTemplate[];
  loading?: boolean;
}

export function TemplateKpiCards({ templates, loading }: TemplateKpiCardsProps) {
  const { t } = useTranslation();

  const total = templates.length;
  const emailCount = templates.filter(
    (tpl) => tpl.channel === "EMAIL" || tpl.channel === "ALL"
  ).length;
  const waCount = templates.filter(
    (tpl) => tpl.channel === "WHATSAPP" || tpl.channel === "ALL"
  ).length;
  const activeCount = templates.filter((tpl) => tpl.active).length;

  const emailPct = total > 0 ? Math.round((emailCount / total) * 100) : 0;
  const waPct = total > 0 ? Math.round((waCount / total) * 100) : 0;
  const activePct = total > 0 ? Math.round((activeCount / total) * 100) : 0;

  return (
    <EnterpriseKpiGrid columns={4}>
      <RichKpiCard
        title={t("billing.templates_kpi_total")}
        value={loading ? <Skeleton className="h-7 w-12" /> : total}
        subValue={loading ? undefined : `${activePct}% ${t("common.active")}`}
        description={t("billing.templates_kpi_total_desc")}
        icon={<MessageSquare className="h-3.5 w-3.5" />}
      />

      <RichKpiCard
        title={t("billing.templates_kpi_email")}
        value={loading ? <Skeleton className="h-7 w-12" /> : emailCount}
        subValue={loading ? undefined : `${emailPct}%`}
        description={t("billing.templates_kpi_email_desc")}
        icon={<Mail className="h-3.5 w-3.5" />}
      />

      <RichKpiCard
        title={t("billing.templates_kpi_whatsapp")}
        value={loading ? <Skeleton className="h-7 w-12" /> : waCount}
        subValue={loading ? undefined : `${waPct}%`}
        description={t("billing.templates_kpi_whatsapp_desc")}
        icon={<Smartphone className="h-3.5 w-3.5" />}
      />

      <RichKpiCard
        title={t("billing.templates_kpi_active_steps")}
        value={loading ? <Skeleton className="h-7 w-12" /> : activeCount}
        subValue={loading ? undefined : `${activeCount} / ${total}`}
        description={t("billing.templates_kpi_active_steps_desc")}
        icon={<CheckCircle2 className="h-3.5 w-3.5 text-primary" />}
      />
    </EnterpriseKpiGrid>
  );
}
