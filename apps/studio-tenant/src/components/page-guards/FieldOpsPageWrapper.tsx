import { type ReactNode } from "react";
import { useTranslation } from "@k2net/i18n";
import { PermissionGuard } from "../../hooks/use-permissions";
import { TenantAccessDenied } from "./TenantAccessDenied";

export function FieldOpsPageWrapper({ children }: { children: ReactNode }) {
  const { t } = useTranslation();
  return (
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
  );
}
