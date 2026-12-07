import * as React from "react";
import { Plus, Upload } from "lucide-react";
import { Button, ActionTooltip } from "@k2net/ui";
import { useTranslation } from "@k2net/i18n";
import { usePermissions } from "@/hooks/use-permissions";

interface OrgToolbarActionsProps {
  onNewOrganization: () => void;
  onImportBackup?: () => void;
}

export function OrgToolbarActions({
  onNewOrganization,
  onImportBackup,
}: OrgToolbarActionsProps) {
  const { t } = useTranslation();
  const { canAccess } = usePermissions();
  const canCreateOrg = canAccess(["system.organizations.create", "system.tenants.create"]);

  return (
    <>
      {onImportBackup && (
        <ActionTooltip
          label={canCreateOrg ? t("organizations.import_backup") : t("security.access_denied_org")}
        >
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={onImportBackup}
            disabled={!canCreateOrg}
            className="border-border/80 bg-card hover:bg-accent text-foreground shadow-xs disabled:opacity-50"
          >
            <Upload className="size-3.5 text-primary" />
            <span>{t("organizations.import_backup")}</span>
          </Button>
        </ActionTooltip>
      )}

      <ActionTooltip
        label={canCreateOrg ? t("organizations.create_org_btn") : t("security.access_denied_org")}
        shortcut={canCreateOrg ? "N" : undefined}
      >
        <Button
          type="button"
          size="sm"
          onClick={onNewOrganization}
          disabled={!canCreateOrg}
          className="shadow-xs disabled:opacity-50"
        >
          <Plus className="size-3.5" />
          <span>{t("organizations.create_org_btn")}</span>
        </Button>
      </ActionTooltip>
    </>
  );
}
