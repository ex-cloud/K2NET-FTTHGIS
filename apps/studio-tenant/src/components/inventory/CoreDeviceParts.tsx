import * as React from "react";
import { Router, Server, Trash2 } from "lucide-react";
import {
  Badge,
  Button,
  Card,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  EmptyState,
  Input,
  Label,
  Skeleton,
} from "@k2net/ui";
import { useTranslation } from "@k2net/i18n";

export interface CoreDeviceItem {
  id: string;
  deviceType?: "ROUTER" | "SERVER";
  code?: string;
  name: string;
  ip?: string | null;
  role?: string | null;
  service?: string | null;
  status?: string;
  health?: string | null;
  cpuUsage?: string | null;
  uptime?: string | null;
  cycleTime?: string | null;
  projectId?: string | null;
}

export type CoreDeviceKind = "router" | "server";

export interface CoreDeviceMetaConfig {
  endpoint: string;
  storageKey: string;
  defaultStatus: "ACTIVE" | "RUNNING";
  defaultMeta: string;
  titleKey: string;
  subtitleKey: string;
  addBtnKey: string;
  searchPlaceholderKey: string;
  nameColKey: string;
  metaColKey: string;
  metaPlaceholderKey: string;
  kpiTotalKey: string;
  kpiTotalSubKey: string;
  kpiHealthyKey: string;
  kpiHealthySubKey: string;
  kpiSecondaryKey: string;
  kpiSecondarySubKey: string;
  statusPrimaryKey: string;
  addTitleKey: string;
  addDescKey: string;
  createdToastKey: string;
  deletedToastKey: string;
  deleteTitleKey: string;
  deleteDescKey: string;
  codePlaceholder: string;
  namePlaceholder: string;
}

export const CORE_DEVICE_CONFIG: Record<CoreDeviceKind, CoreDeviceMetaConfig> = {
  router: {
    endpoint: "/api/v1/network/routers",
    storageKey: "k2net:tenant:core-routers:view",
    defaultStatus: "ACTIVE",
    defaultMeta: "CORE",
    titleKey: "inventory.routers_title",
    subtitleKey: "inventory.routers_subtitle",
    addBtnKey: "inventory.add_router",
    searchPlaceholderKey: "inventory.core_router_search_placeholder",
    nameColKey: "inventory.router_name",
    metaColKey: "inventory.core_router_role_label",
    metaPlaceholderKey: "inventory.core_router_role_placeholder",
    kpiTotalKey: "inventory.core_kpi_total_routers",
    kpiTotalSubKey: "inventory.core_kpi_total_routers_sub",
    kpiHealthyKey: "inventory.core_kpi_active_routers",
    kpiHealthySubKey: "inventory.core_kpi_active_routers_sub",
    kpiSecondaryKey: "inventory.core_kpi_bgp_core",
    kpiSecondarySubKey: "inventory.core_kpi_bgp_core_sub",
    statusPrimaryKey: "inventory.core_status_active",
    addTitleKey: "inventory.core_add_router_title",
    addDescKey: "inventory.core_add_router_desc",
    createdToastKey: "inventory.core_router_created",
    deletedToastKey: "inventory.core_router_deleted",
    deleteTitleKey: "inventory.core_router_delete_title",
    deleteDescKey: "inventory.core_router_delete_desc",
    codePlaceholder: "RTR-CORE-01",
    namePlaceholder: "MikroTik CCR2216 Core",
  },
  server: {
    endpoint: "/api/v1/network/servers",
    storageKey: "k2net:tenant:core-servers:view",
    defaultStatus: "RUNNING",
    defaultMeta: "NMS",
    titleKey: "inventory.servers_title",
    subtitleKey: "inventory.servers_subtitle",
    addBtnKey: "inventory.add_server",
    searchPlaceholderKey: "inventory.core_server_search_placeholder",
    nameColKey: "inventory.server_name",
    metaColKey: "inventory.core_server_service_label",
    metaPlaceholderKey: "inventory.core_server_service_placeholder",
    kpiTotalKey: "inventory.core_kpi_total_servers",
    kpiTotalSubKey: "inventory.core_kpi_total_servers_sub",
    kpiHealthyKey: "inventory.core_kpi_running_servers",
    kpiHealthySubKey: "inventory.core_kpi_running_servers_sub",
    kpiSecondaryKey: "inventory.core_kpi_managed_ip",
    kpiSecondarySubKey: "inventory.core_kpi_managed_ip_sub",
    statusPrimaryKey: "inventory.core_status_running",
    addTitleKey: "inventory.core_add_server_title",
    addDescKey: "inventory.core_add_server_desc",
    createdToastKey: "inventory.core_server_created",
    deletedToastKey: "inventory.core_server_deleted",
    deleteTitleKey: "inventory.core_server_delete_title",
    deleteDescKey: "inventory.core_server_delete_desc",
    codePlaceholder: "SRV-RAD-01",
    namePlaceholder: "FreeRADIUS Primary",
  },
};

export function resolveDeviceStatus(item: CoreDeviceItem, defaultStatus: string): string {
  return (item.status || item.health || defaultStatus).toUpperCase();
}

export function isDeviceHealthy(statusUpper: string): boolean {
  return statusUpper === "ACTIVE" || statusUpper === "RUNNING" || statusUpper === "ONLINE";
}

export function CoreDeviceCardGrid({
  kind,
  items,
  isLoading,
  canManage,
  emptyAction,
  onRequestDelete,
}: {
  kind: CoreDeviceKind;
  items: CoreDeviceItem[];
  isLoading: boolean;
  canManage: boolean;
  emptyAction?: React.ReactNode;
  onRequestDelete: (item: CoreDeviceItem) => void;
}) {
  const { t } = useTranslation();
  const cfg = CORE_DEVICE_CONFIG[kind];
  const Icon = kind === "router" ? Router : Server;

  if (isLoading) {
    return (
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3.5 p-4">
        {Array.from({ length: 6 }).map((_, idx) => (
          <Skeleton key={idx} className="h-40 w-full rounded-xl" />
        ))}
      </div>
    );
  }

  if (items.length === 0) {
    return (
      <div className="p-6">
        <EmptyState
          icon={<Icon className="size-6 text-muted-foreground/70" />}
          title={t("common.no_results")}
          description={t(cfg.subtitleKey)}
          action={emptyAction}
        />
      </div>
    );
  }

  return (
    <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3.5 p-4">
      {items.map((item) => {
        const statusVal = resolveDeviceStatus(item, cfg.defaultStatus);
        const healthy = isDeviceHealthy(statusVal);
        const metaValue =
          kind === "router"
            ? item.role || cfg.defaultMeta
            : item.service || cfg.defaultMeta;

        return (
          <Card
            key={item.id}
            className="flex flex-col justify-between p-4 border-border/80 bg-card hover:border-border transition-colors shadow-2xs space-y-3"
          >
            <div className="space-y-2.5">
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-border/80 bg-muted/40 text-foreground">
                    <Icon className="size-4" />
                  </div>
                  <div className="min-w-0">
                    <h3 className="text-xs font-semibold text-foreground truncate">
                      {item.name}
                    </h3>
                    <span className="text-[11px] font-mono text-muted-foreground block truncate">
                      {item.code || "—"}
                    </span>
                  </div>
                </div>
                <Badge
                  variant="outline"
                  className={
                    healthy
                      ? "text-[10px] font-mono h-5 px-1.5 bg-primary/10 text-primary border-primary/20 shrink-0"
                      : "text-[10px] font-mono h-5 px-1.5 bg-muted/40 text-muted-foreground border-border shrink-0"
                  }
                >
                  {statusVal}
                </Badge>
              </div>

              <div className="grid grid-cols-2 gap-2 text-[11px]">
                <div className="rounded-md border border-border/60 bg-muted/20 px-2.5 py-1.5">
                  <div className="text-[10px] text-muted-foreground">
                    {t("inventory.ip_address")}
                  </div>
                  <div className="font-mono font-medium text-foreground truncate">
                    {item.ip || "—"}
                  </div>
                </div>
                <div className="rounded-md border border-border/60 bg-muted/20 px-2.5 py-1.5">
                  <div className="text-[10px] text-muted-foreground">
                    {t(cfg.metaColKey)}
                  </div>
                  <div className="font-mono font-medium text-foreground truncate">
                    {metaValue}
                  </div>
                </div>
              </div>
            </div>

            {canManage && (
              <div className="pt-2.5 border-t border-border/60 flex justify-end">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => onRequestDelete(item)}
                  className="h-7 px-2.5 text-xs gap-1 text-destructive hover:bg-destructive/10 hover:text-destructive border-border/80 cursor-pointer"
                >
                  <Trash2 className="size-3.5" />
                  <span>{t("common.delete")}</span>
                </Button>
              </div>
            )}
          </Card>
        );
      })}
    </div>
  );
}

export function CoreDeviceFormDialog({
  kind,
  open,
  onOpenChange,
  isSubmitting,
  onSubmit,
}: {
  kind: CoreDeviceKind;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  isSubmitting: boolean;
  onSubmit: (values: { code: string; name: string; ip: string; meta: string }) => void;
}) {
  const { t } = useTranslation();
  const cfg = CORE_DEVICE_CONFIG[kind];
  const [code, setCode] = React.useState("");
  const [name, setName] = React.useState("");
  const [ip, setIp] = React.useState("");
  const [meta, setMeta] = React.useState("");
  const [formError, setFormError] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (!open) {
      setCode("");
      setName("");
      setIp("");
      setMeta("");
      setFormError(null);
    }
  }, [open]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md border-border bg-card">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!name.trim()) {
              setFormError(t("inventory.core_name_required"));
              return;
            }
            setFormError(null);
            onSubmit({ code: code.trim(), name: name.trim(), ip: ip.trim(), meta: meta.trim() });
          }}
          className="space-y-4"
        >
          <DialogHeader>
            <DialogTitle>{t(cfg.addTitleKey)}</DialogTitle>
            <DialogDescription>{t(cfg.addDescKey)}</DialogDescription>
          </DialogHeader>
          {formError && <p className="text-xs text-destructive font-medium">{formError}</p>}
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="core-code" className="text-xs">
                {t("inventory.core_device_code_label")}
              </Label>
              <Input
                id="core-code"
                value={code}
                onChange={(e) => setCode(e.target.value)}
                placeholder={cfg.codePlaceholder}
                className="h-8 text-xs font-mono"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="core-ip" className="text-xs">
                {t("inventory.core_device_ip_label")}
              </Label>
              <Input
                id="core-ip"
                value={ip}
                onChange={(e) => setIp(e.target.value)}
                placeholder="10.10.0.1"
                className="h-8 text-xs font-mono"
              />
            </div>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="core-name" className="text-xs">
              {t("inventory.core_device_name_label")}
            </Label>
            <Input
              id="core-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={cfg.namePlaceholder}
              className="h-8 text-xs"
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="core-meta" className="text-xs">
              {t(cfg.metaColKey)}
            </Label>
            <Input
              id="core-meta"
              value={meta}
              onChange={(e) => setMeta(e.target.value)}
              placeholder={t(cfg.metaPlaceholderKey)}
              className="h-8 text-xs"
            />
          </div>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => onOpenChange(false)}
              className="h-7 px-2.5 text-xs cursor-pointer"
            >
              {t("common.cancel")}
            </Button>
            <Button
              type="submit"
              size="sm"
              disabled={isSubmitting}
              className="h-7 px-2.5 text-xs cursor-pointer"
            >
              {isSubmitting ? t("inventory.saving") : t("inventory.save_asset")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function CoreDeviceDeleteDialog({
  kind,
  device,
  onClose,
  isPending,
  onConfirm,
}: {
  kind: CoreDeviceKind;
  device: CoreDeviceItem | null;
  onClose: () => void;
  isPending: boolean;
  onConfirm: (id: string) => void;
}) {
  const { t } = useTranslation();
  const cfg = CORE_DEVICE_CONFIG[kind];
  return (
    <Dialog open={Boolean(device)} onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="sm:max-w-md border-border bg-card">
        <DialogHeader>
          <DialogTitle>{t(cfg.deleteTitleKey)}</DialogTitle>
          <DialogDescription>
            {device ? t(cfg.deleteDescKey, { name: device.name }) : ""}
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={onClose}
            className="h-7 px-2.5 text-xs cursor-pointer"
          >
            {t("common.cancel")}
          </Button>
          <Button
            type="button"
            variant="destructive"
            size="sm"
            disabled={isPending}
            onClick={() => { if (device) onConfirm(device.id); }}
            className="h-7 px-2.5 text-xs cursor-pointer"
          >
            {isPending ? t("common.processing") : t("common.delete")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
