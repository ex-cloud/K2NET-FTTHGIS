import * as React from "react";
import { useTranslation } from "@k2net/i18n";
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
} from "@k2net/ui";
import { Layers, Loader2, MapPin, Radio, Trash2 } from "lucide-react";
import type { InventoryAssetType } from "./AssetDialogs";

export interface OdcRecord {
  id: string;
  code: string;
  name?: string;
  oltId?: string;
  oltName?: string;
  oltCode?: string;
  ponPortId?: string;
  ponPortIndex?: string;
  capacity?: number;
  usedCapacity?: number;
  status?: string;
  healthStatus?: string;
  address?: string;
  lat?: number;
  lng?: number;
  projectId?: string;
}

export interface OdpRecord {
  id: string;
  code: string;
  odcId?: string;
  odcCode?: string;
  odcName?: string;
  totalPort?: number;
  usedPort?: number;
  status?: string;
  healthStatus?: string;
  address?: string;
  lastNote?: string;
  lat?: number;
  lng?: number;
  projectId?: string;
}

export function getInventoryStatusBadgeVariant(
  status?: string
): "default" | "secondary" | "outline" | "destructive" {
  const s = (status || "").toUpperCase();
  if (s === "ACTIVE" || s === "ONLINE" || s === "UP") return "outline";
  if (s === "OFFLINE" || s === "DOWN" || s === "FAULT" || s === "INACTIVE") {
    return "destructive";
  }
  return "secondary";
}

export function InventoryDeleteDialog({
  assetType,
  target,
  isDeleting,
  onClose,
  onConfirm,
}: {
  assetType: InventoryAssetType;
  target: { id: string; code: string; name?: string } | null;
  isDeleting: boolean;
  onClose: () => void;
  onConfirm: () => void;
}) {
  const { t } = useTranslation();
  return (
    <Dialog
      open={Boolean(target)}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent className="sm:max-w-md border-border bg-card">
        <DialogHeader>
          <DialogTitle>
            {t("inventory.inv_delete_title", { type: assetType })}
          </DialogTitle>
          <DialogDescription>
            {target
              ? t("inventory.inv_delete_desc", {
                  type: assetType,
                  name: target.name || target.code,
                  code: target.code,
                })
              : ""}
          </DialogDescription>
        </DialogHeader>
        <DialogFooter className="pt-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={onClose}
            disabled={isDeleting}
          >
            {t("common.cancel")}
          </Button>
          <Button
            type="button"
            variant="destructive"
            size="sm"
            disabled={isDeleting}
            onClick={onConfirm}
            className="gap-1.5"
          >
            {isDeleting && <Loader2 className="size-3.5 animate-spin" />}
            {t("common.delete")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function OdcCardsGrid({
  items,
  isLoading,
  canManage,
  onViewMap,
  onDelete,
  emptyAction,
}: {
  items: OdcRecord[];
  isLoading: boolean;
  canManage: boolean;
  onViewMap: (item: OdcRecord) => void;
  onDelete: (item: OdcRecord) => void;
  emptyAction?: React.ReactNode;
}) {
  const { t } = useTranslation();

  if (isLoading) {
    return (
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3 p-4">
        {[1, 2, 3].map((idx) => (
          <Card key={idx} className="h-44 animate-pulse bg-muted/20 border-border/60" />
        ))}
      </div>
    );
  }

  if (items.length === 0) {
    return (
      <div className="p-8">
        <EmptyState
          icon={<Layers className="size-6 text-muted-foreground/60" />}
          title={t("common.no_results")}
          description={t("inventory.odc_subtitle")}
          action={emptyAction}
        />
      </div>
    );
  }

  return (
    <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3 p-4">
      {items.map((odc) => {
        const totalCap = odc.capacity || 0;
        const usedCap = odc.usedCapacity || 0;
        const pct = totalCap > 0 ? Math.min(100, Math.round((usedCap / totalCap) * 100)) : 0;
        return (
          <Card
            key={odc.id}
            className="border-border/70 bg-card/60 p-4 flex flex-col justify-between gap-3 hover:border-border transition-colors"
          >
            <div className="space-y-2.5">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <Layers className="size-3.5 text-muted-foreground shrink-0" />
                    <span className="font-mono text-xs font-semibold text-foreground truncate">
                      {odc.code}
                    </span>
                  </div>
                  <p className="text-xs text-muted-foreground truncate mt-0.5">
                    {odc.name || "—"}
                  </p>
                </div>
                <Badge
                  variant={getInventoryStatusBadgeVariant(odc.status)}
                  className="text-[10px] font-mono uppercase shrink-0"
                >
                  {odc.status || "PLANNING"}
                </Badge>
              </div>

              <div className="grid grid-cols-2 gap-2 rounded-md border border-border/60 bg-muted/20 p-2.5 text-[11px]">
                <div>
                  <span className="text-muted-foreground block">
                    {t("inventory.connected_olt")}
                  </span>
                  <span className="font-mono font-medium text-foreground">
                    {odc.oltCode || odc.oltName || t("inventory.inv_unassigned")}
                  </span>
                </div>
                <div>
                  <span className="text-muted-foreground block">
                    {t("inventory.odc_capacity")}
                  </span>
                  <span className="font-mono font-medium text-foreground">
                    {usedCap} / {totalCap} {t("inventory.inv_odc_cores_unit")}
                  </span>
                </div>
              </div>

              <div className="space-y-1">
                <div className="flex items-center justify-between text-[11px] text-muted-foreground">
                  <span>{t("inventory.inv_odc_kpi_utilization")}</span>
                  <span className="font-mono">{pct}%</span>
                </div>
                <div className="h-1.5 w-full rounded-full bg-muted overflow-hidden">
                  <div
                    className="h-full rounded-full bg-foreground/80 transition-all"
                    style={{ width: `${pct}%` }}
                  />
                </div>
              </div>
            </div>

            <div className="flex items-center justify-between gap-2 pt-2 border-t border-border/50">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => onViewMap(odc)}
                className="gap-1.5"
              >
                <MapPin className="size-3.5" />
                {t("inventory.view_on_map")}
              </Button>
              {canManage && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => onDelete(odc)}
                  className="text-muted-foreground hover:text-destructive"
                  aria-label={t("common.delete")}
                >
                  <Trash2 className="size-3.5" />
                </Button>
              )}
            </div>
          </Card>
        );
      })}
    </div>
  );
}

export function OdpCardsGrid({
  items,
  isLoading,
  canManage,
  onViewMap,
  onDelete,
  emptyAction,
}: {
  items: OdpRecord[];
  isLoading: boolean;
  canManage: boolean;
  onViewMap: (item: OdpRecord) => void;
  onDelete: (item: OdpRecord) => void;
  emptyAction?: React.ReactNode;
}) {
  const { t } = useTranslation();

  if (isLoading) {
    return (
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3 p-4">
        {[1, 2, 3].map((idx) => (
          <Card key={idx} className="h-44 animate-pulse bg-muted/20 border-border/60" />
        ))}
      </div>
    );
  }

  if (items.length === 0) {
    return (
      <div className="p-8">
        <EmptyState
          icon={<Radio className="size-6 text-muted-foreground/60" />}
          title={t("common.no_results")}
          description={t("inventory.odp_subtitle")}
          action={emptyAction}
        />
      </div>
    );
  }

  return (
    <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3 p-4">
      {items.map((odp) => {
        const total = odp.totalPort || 0;
        const used = odp.usedPort || 0;
        const pct = total > 0 ? Math.min(100, Math.round((used / total) * 100)) : 0;
        return (
          <Card
            key={odp.id}
            className="border-border/70 bg-card/60 p-4 flex flex-col justify-between gap-3 hover:border-border transition-colors"
          >
            <div className="space-y-2.5">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <Radio className="size-3.5 text-muted-foreground shrink-0" />
                    <span className="font-mono text-xs font-semibold text-foreground truncate">
                      {odp.code}
                    </span>
                  </div>
                  <p className="text-xs text-muted-foreground truncate mt-0.5">
                    {odp.address || odp.lastNote || "—"}
                  </p>
                </div>
                <Badge
                  variant={getInventoryStatusBadgeVariant(odp.status)}
                  className="text-[10px] font-mono uppercase shrink-0"
                >
                  {odp.status || "PLANNING"}
                </Badge>
              </div>

              <div className="grid grid-cols-2 gap-2 rounded-md border border-border/60 bg-muted/20 p-2.5 text-[11px]">
                <div>
                  <span className="text-muted-foreground block">
                    {t("inventory.parent_odc")}
                  </span>
                  <span className="font-mono font-medium text-foreground">
                    {odp.odcCode || odp.odcName || t("inventory.inv_unassigned")}
                  </span>
                </div>
                <div>
                  <span className="text-muted-foreground block">
                    {t("inventory.port_capacity")}
                  </span>
                  <span className="font-mono font-medium text-foreground">
                    {used} / {total} {t("inventory.inv_odp_ports_unit")}
                  </span>
                </div>
              </div>

              <div className="space-y-1">
                <div className="flex items-center justify-between text-[11px] text-muted-foreground">
                  <span>{t("inventory.inv_odp_kpi_occupancy")}</span>
                  <span className="font-mono">{pct}%</span>
                </div>
                <div className="h-1.5 w-full rounded-full bg-muted overflow-hidden">
                  <div
                    className="h-full rounded-full bg-foreground/80 transition-all"
                    style={{ width: `${pct}%` }}
                  />
                </div>
              </div>
            </div>

            <div className="flex items-center justify-between gap-2 pt-2 border-t border-border/50">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => onViewMap(odp)}
                className="gap-1.5"
              >
                <MapPin className="size-3.5" />
                {t("inventory.view_on_map")}
              </Button>
              {canManage && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => onDelete(odp)}
                  className="text-muted-foreground hover:text-destructive"
                  aria-label={t("common.delete")}
                >
                  <Trash2 className="size-3.5" />
                </Button>
              )}
            </div>
          </Card>
        );
      })}
    </div>
  );
}
