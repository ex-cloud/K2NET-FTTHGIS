import * as React from "react";
import { BellRing, ShieldOff, Smartphone } from "lucide-react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  Badge,
  Button,
  Card,
  DataTable,
  DataTableColumnHeader,
  type ColumnDef,
} from "@k2net/ui";
import { useTranslation } from "@k2net/i18n";
import { usePermissions } from "../../hooks/use-permissions";
import {
  fetchRegisteredFieldDevices,
  fetchTenantMobilePolicy,
  fetchTenantOnboardingQrPayload,
  revokeRegisteredFieldDevice,
  sendTestPushToFieldDevice,
  updateTenantMobilePolicy,
  type RegisteredFieldDeviceDto,
  type UpdateTenantFieldNativePolicyRequest,
} from "../../lib/field-ops";
import {
  MobileOnboardingQrPanel,
  MobilePolicyEditorPanel,
  RevokeMobileDeviceDialog,
} from "./TenantMobileSecurityParts";

export function TenantMobileSecurityCard() {
  const { t } = useTranslation();
  const { canAccess } = usePermissions();
  const queryClient = useQueryClient();

  const canManagePolicy = canAccess(["security.policy.manage", "organizations.update"]);
  const canManageDevices = canAccess(["security.policy.manage", "team.manage"]);

  const [revokeTarget, setRevokeTarget] = React.useState<RegisteredFieldDeviceDto | null>(null);

  const { data: policy } = useQuery({
    queryKey: ["tenant-mobile-policy"],
    queryFn: fetchTenantMobilePolicy,
    staleTime: 30_000,
    retry: false,
  });

  const { data: qrPayload, isLoading: isLoadingQr } = useQuery({
    queryKey: ["tenant-mobile-qr"],
    queryFn: fetchTenantOnboardingQrPayload,
    staleTime: 60_000,
    retry: false,
  });

  const { data: devices = [], isLoading: isLoadingDevices } = useQuery({
    queryKey: ["tenant-mobile-devices"],
    queryFn: fetchRegisteredFieldDevices,
    staleTime: 20_000,
    retry: false,
  });

  const savePolicyMutation = useMutation({
    mutationFn: (req: UpdateTenantFieldNativePolicyRequest) => updateTenantMobilePolicy(req),
    onSuccess: () => {
      toast.success(t("fieldOps.mdm_policy_saved"));
      void queryClient.invalidateQueries({ queryKey: ["tenant-mobile-policy"] });
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const testPushMutation = useMutation({
    mutationFn: (deviceId: string) => sendTestPushToFieldDevice(deviceId),
    onSuccess: (res) => {
      toast.success(
        t("fieldOps.mdm_test_push_result", {
          mode: res.mode,
          status: res.status,
          message: res.message,
        })
      );
      if (res.invalidTokensCleaned > 0) {
        void queryClient.invalidateQueries({ queryKey: ["tenant-mobile-devices"] });
      }
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const revokeMutation = useMutation({
    mutationFn: ({ deviceId, reason }: { deviceId: string; reason: string }) =>
      revokeRegisteredFieldDevice(deviceId, reason),
    onSuccess: () => {
      toast.success(t("fieldOps.mdm_revoke_success"));
      setRevokeTarget(null);
      void queryClient.invalidateQueries({ queryKey: ["tenant-mobile-devices"] });
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const columns = React.useMemo<ColumnDef<RegisteredFieldDeviceDto>[]>(
    () => [
      {
        accessorKey: "deviceName",
        header: ({ column }) => (
          <DataTableColumnHeader column={column} title={t("fieldOps.mdm_col_device")} />
        ),
        cell: ({ row }) => {
          const item = row.original;
          return (
            <div className="min-w-0">
              <div className="text-xs font-medium text-foreground truncate max-w-[200px]">
                {item.deviceName}
              </div>
              <div className="text-[10px] font-mono text-muted-foreground truncate max-w-[200px]">
                {item.actorLabel}
              </div>
            </div>
          );
        },
      },
      {
        accessorKey: "platform",
        header: ({ column }) => (
          <DataTableColumnHeader column={column} title={t("fieldOps.mdm_col_platform")} />
        ),
        cell: ({ row }) => {
          const item = row.original;
          return (
            <span className="text-[11px] font-mono text-muted-foreground">
              {item.platform} {item.osVersion || ""} {item.appVersion ? `· v${item.appVersion}` : ""}
            </span>
          );
        },
      },
      {
        accessorKey: "postureStatus",
        header: ({ column }) => (
          <DataTableColumnHeader column={column} title={t("fieldOps.mdm_col_posture")} />
        ),
        cell: ({ row }) => {
          const item = row.original;
          if (item.revokedAt) {
            return (
              <Badge variant="destructive" className="text-[10px] font-mono">
                {t("fieldOps.mdm_badge_revoked")}
              </Badge>
            );
          }
          return (
            <div className="flex flex-wrap items-center gap-1">
              <Badge
                variant={
                  item.postureStatus === "BLOCKED"
                    ? "destructive"
                    : item.postureStatus === "WARNED"
                      ? "secondary"
                      : "outline"
                }
                className="text-[10px] font-mono"
              >
                {item.postureStatus}
              </Badge>
              {item.postureFlags.length > 0 && (
                <span className="text-[10px] font-mono text-muted-foreground">
                  ({item.postureFlags.length})
                </span>
              )}
            </div>
          );
        },
      },
      {
        accessorKey: "hasPushToken",
        header: ({ column }) => (
          <DataTableColumnHeader column={column} title={t("fieldOps.mdm_col_push")} />
        ),
        cell: ({ row }) => (
          <Badge variant="outline" className="text-[10px] font-mono">
            {row.original.hasPushToken
              ? t("fieldOps.mdm_badge_push_ready")
              : t("fieldOps.mdm_badge_push_none")}
          </Badge>
        ),
      },
      {
        accessorKey: "lastSeenAt",
        header: ({ column }) => (
          <DataTableColumnHeader column={column} title={t("fieldOps.mdm_col_last_seen")} />
        ),
        cell: ({ row }) => (
          <span className="text-[11px] font-mono text-muted-foreground">
            {row.original.lastSeenAt ? new Date(row.original.lastSeenAt).toLocaleString() : "—"}
          </span>
        ),
      },
      {
        id: "actions",
        header: () => <span className="sr-only">{t("common.actions")}</span>,
        cell: ({ row }) => {
          const item = row.original;
          if (!canManageDevices || item.revokedAt) return null;
          return (
            <div className="flex items-center justify-end gap-1.5 pr-1 whitespace-nowrap">
              {item.hasPushToken && (
                <Button
                  type="button"
                  size="xs"
                  variant="outline"
                  className="shrink-0"
                  disabled={testPushMutation.isPending}
                  onClick={() => testPushMutation.mutate(item.id)}
                >
                  <BellRing className="size-3 mr-1" />
                  {t("fieldOps.mdm_btn_test_push")}
                </Button>
              )}
              <Button
                type="button"
                size="xs"
                variant="outline"
                className="shrink-0 text-destructive border-destructive/40 hover:bg-destructive/10"
                onClick={() => setRevokeTarget(item)}
              >
                <ShieldOff className="size-3 mr-1" />
                {t("fieldOps.mdm_btn_revoke")}
              </Button>
            </div>
          );
        },
      },
    ],
    [canManageDevices, t, testPushMutation]
  );

  return (
    <>
      <Card className="p-5 border-border/60 bg-card space-y-4 shadow-xs">
        <div className="flex items-start gap-2.5">
          <Smartphone className="size-4 text-foreground shrink-0 mt-0.5" />
          <div className="space-y-0.5">
            <h3 className="text-sm font-semibold text-foreground">{t("fieldOps.mdm_title")}</h3>
            <p className="text-xs text-muted-foreground leading-relaxed">
              {t("fieldOps.mdm_desc")}
            </p>
          </div>
        </div>

        <MobileOnboardingQrPanel qrPayload={qrPayload ?? null} isLoading={isLoadingQr} />

        {policy && (
          <MobilePolicyEditorPanel
            policy={policy}
            canManage={canManagePolicy}
            isSaving={savePolicyMutation.isPending}
            onSave={(req) => savePolicyMutation.mutate(req)}
          />
        )}

        <div className="space-y-2 pt-1">
          <h4 className="text-xs font-semibold text-foreground">
            {t("fieldOps.mdm_devices_title")}
          </h4>
          <DataTable
            columns={columns}
            data={devices}
            isLoading={isLoadingDevices}
            density="compact"
            showPagination={devices.length > 10}
            pageSize={10}
            emptyState={{
              icon: <Smartphone className="size-5 text-muted-foreground" />,
              title: t("fieldOps.mdm_devices_title"),
              description: t("fieldOps.mdm_devices_empty"),
            }}
          />
        </div>
      </Card>

      <RevokeMobileDeviceDialog
        target={revokeTarget}
        isPending={revokeMutation.isPending}
        onClose={() => setRevokeTarget(null)}
        onConfirm={(reason) => {
          if (revokeTarget) {
            revokeMutation.mutate({ deviceId: revokeTarget.id, reason });
          }
        }}
      />
    </>
  );
}
