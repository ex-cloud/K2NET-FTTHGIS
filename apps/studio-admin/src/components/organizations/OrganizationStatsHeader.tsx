import * as React from "react";
import type { EnterpriseCommandCenterMetaChip } from "@k2net/ui";
import { useTranslation } from "@k2net/i18n";
import type { EnrichedOrganization } from "./types";

export function useOrganizationMetaChips(
  organizations: EnrichedOrganization[]
): EnterpriseCommandCenterMetaChip[] {
  const { t } = useTranslation();

  return React.useMemo(() => {
    const activeCount = organizations.filter((o) => o.status === "ACTIVE").length;
    const provisioningCount = organizations.filter(
      (o) => o.status === "PROVISIONING"
    ).length;
    const suspendedCount = organizations.filter(
      (o) => o.status === "SUSPENDED" || o.status === "OVERDUE"
    ).length;

    return [
      { label: t("organizations.active_orgs"), count: activeCount },
      { label: t("organizations.provisioning"), count: provisioningCount },
      {
        label: t("organizations.suspended"),
        count: suspendedCount,
        variant: suspendedCount > 0 ? "destructive" : "muted",
      },
      { label: t("organizations.total"), count: organizations.length },
    ];
  }, [organizations, t]);
}
