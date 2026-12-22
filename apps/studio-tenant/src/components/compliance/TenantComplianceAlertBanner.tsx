import * as React from "react";
import { Link } from "@tanstack/react-router";
import { AlertTriangle, ArrowRight, X } from "lucide-react";
import { Button } from "@k2net/ui";
import { useTranslation } from "@k2net/i18n";
import { usePermissions } from "../../hooks/use-permissions";
import { useTenantCompliance } from "./useTenantCompliance";

/**
 * Subtle, non-blocking topbar alert shown ONLY to tenant operators with `org.compliance.upload`
 * when >= 1 mandatory B2B compliance document requires revision or has expired.
 */
export function TenantComplianceAlertBanner() {
  const { t } = useTranslation();
  const { canAccess } = usePermissions();
  const canUpload = canAccess("org.compliance.upload");
  const [dismissed, setDismissed] = React.useState(false);

  const { summary } = useTenantCompliance(canUpload && !dismissed);

  if (!canUpload || dismissed || !summary) return null;
  const urgentCount = (summary.revisionRequiredCount ?? 0) + (summary.expiredCount ?? 0);
  if (urgentCount <= 0) return null;

  return (
    <div className="shrink-0 border-b border-destructive/30 bg-destructive/10 px-4 py-1.5 flex items-center justify-between gap-3 text-xs">
      <div className="flex items-center gap-2 min-w-0 text-destructive">
        <AlertTriangle className="size-3.5 shrink-0" />
        <span className="font-medium truncate">
          {t("workspace.kyc_banner_action_required", { count: urgentCount })}
        </span>
      </div>
      <div className="flex items-center gap-1.5 shrink-0">
        <Button asChild size="xs" variant="outline" className="gap-1 border-destructive/40 text-destructive hover:text-destructive">
          <Link to="/settings/compliance">
            {t("workspace.kyc_banner_cta")}
            <ArrowRight className="size-3" />
          </Link>
        </Button>
        <Button
          type="button"
          size="xs"
          variant="ghost"
          onClick={() => setDismissed(true)}
          aria-label={t("common.close")}
          className="text-destructive hover:text-destructive"
        >
          <X className="size-3" />
        </Button>
      </div>
    </div>
  );
}
