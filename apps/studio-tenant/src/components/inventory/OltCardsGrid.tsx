import { Activity, Server, Trash2 } from "lucide-react";
import { Badge, Button, Card, EmptyState, Skeleton } from "@k2net/ui";
import { useTranslation } from "@k2net/i18n";

export interface OltItem {
  id: string;
  code: string;
  name: string;
  vendor?: string;
  brand?: string;
  model?: string;
  ipAddress?: string;
  snmpCommunity?: string;
  snmpPort?: number;
  popId?: string;
  popCode?: string;
  popName?: string;
  ponPortsTotal?: number;
  ponPortsUsed?: number;
  cardCount?: number;
  activeOntTotal?: number;
  status?: string;
  healthStatus?: string;
  projectId?: string;
  lat?: number;
  lng?: number;
  address?: string;
}

interface OltCardsGridProps {
  items: OltItem[];
  isLoading: boolean;
  canManage: boolean;
  emptyAction?: React.ReactNode;
  onInspectTelemetry: (olt: OltItem) => void;
  onRequestDelete: (olt: OltItem) => void;
}

export function OltCardsGrid({
  items,
  isLoading,
  canManage,
  emptyAction,
  onInspectTelemetry,
  onRequestDelete,
}: OltCardsGridProps) {
  const { t } = useTranslation();

  if (isLoading) {
    return (
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3.5 p-4">
        {Array.from({ length: 6 }).map((_, idx) => (
          <Skeleton key={idx} className="h-44 w-full rounded-xl" />
        ))}
      </div>
    );
  }

  if (items.length === 0) {
    return (
      <div className="p-6">
        <EmptyState
          icon={<Server className="size-6 text-muted-foreground/70" />}
          title={t("common.no_results")}
          description={t("inventory.olt_subtitle")}
          action={emptyAction}
        />
      </div>
    );
  }

  return (
    <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3.5 p-4">
      {items.map((olt) => {
        const statusUpper = (olt.status || "ACTIVE").toUpperCase();
        const isHealthy = statusUpper === "ACTIVE" || statusUpper === "ONLINE";

        return (
          <Card
            key={olt.id}
            className="flex flex-col justify-between p-4 border-border/80 bg-card hover:border-border transition-colors shadow-2xs space-y-3"
          >
            <div className="space-y-2.5">
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-border/80 bg-muted/40 text-foreground">
                    <Server className="size-4" />
                  </div>
                  <div className="min-w-0">
                    <h3 className="text-xs font-semibold text-foreground truncate">
                      {olt.name || olt.code}
                    </h3>
                    <span className="text-[11px] font-mono text-muted-foreground block truncate">
                      {olt.code}
                    </span>
                  </div>
                </div>
                <Badge
                  variant="outline"
                  className={
                    isHealthy
                      ? "text-[10px] font-mono h-5 px-1.5 bg-primary/10 text-primary border-primary/20 shrink-0"
                      : "text-[10px] font-mono h-5 px-1.5 bg-muted/40 text-muted-foreground border-border shrink-0"
                  }
                >
                  {statusUpper}
                </Badge>
              </div>

              <div className="grid grid-cols-2 gap-2 pt-1 text-[11px]">
                <div className="rounded-md border border-border/60 bg-muted/20 px-2.5 py-1.5">
                  <div className="text-[10px] text-muted-foreground">
                    {t("inventory.ip_address")}
                  </div>
                  <div className="font-mono font-medium text-foreground truncate">
                    {olt.ipAddress || "—"}
                  </div>
                </div>
                <div className="rounded-md border border-border/60 bg-muted/20 px-2.5 py-1.5">
                  <div className="text-[10px] text-muted-foreground">
                    {t("inventory.pon_ports")}
                  </div>
                  <div className="font-mono font-medium text-foreground">
                    {olt.ponPortsUsed ?? 0} / {olt.ponPortsTotal ?? 0}
                  </div>
                </div>
              </div>
            </div>

            <div className="pt-2.5 border-t border-border/60 flex items-center justify-between gap-1.5">
              <span className="text-[11px] text-muted-foreground truncate">
                {olt.brand || olt.model || olt.address || "GPON / EPON"}
              </span>
              <div className="flex items-center gap-1.5 shrink-0">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => onInspectTelemetry(olt)}
                  className="h-7 px-2.5 text-xs gap-1 cursor-pointer"
                >
                  <Activity className="size-3.5" />
                  <span>{t("inventory.btn_telemetry")}</span>
                </Button>
                {canManage && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => onRequestDelete(olt)}
                    aria-label={t("common.delete")}
                    className="h-7 px-2 text-xs text-destructive hover:bg-destructive/10 hover:text-destructive border-border/80 cursor-pointer"
                  >
                    <Trash2 className="size-3.5" />
                  </Button>
                )}
              </div>
            </div>
          </Card>
        );
      })}
    </div>
  );
}
