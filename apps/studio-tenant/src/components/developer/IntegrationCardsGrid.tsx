import { ExternalLink, Plug, ShieldCheck } from "lucide-react";
import { Badge, Button, Card, EmptyState } from "@k2net/ui";
import { useTranslation } from "@k2net/i18n";
import type { IntegrationItem } from "./integrations-catalog";

interface IntegrationCardsGridProps {
  items: IntegrationItem[];
  onAction: (item: IntegrationItem) => void;
}

export function IntegrationCardsGrid({
  items,
  onAction,
}: IntegrationCardsGridProps) {
  const { t } = useTranslation();

  if (items.length === 0) {
    return (
      <div className="p-6">
        <EmptyState
          icon={<Plug className="size-6 text-muted-foreground/60" />}
          title={t("settings.developer.integrations_empty")}
        />
      </div>
    );
  }

  return (
    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 p-4">
      {items.map((item) => {
        const Icon = item.icon;
        return (
          <Card
            key={item.id}
            className="flex flex-col justify-between p-4 border-border/80 bg-card hover:border-border transition-all shadow-2xs space-y-3"
          >
            <div className="space-y-2.5">
              <div className="flex items-start justify-between gap-2">
                <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-muted/40 text-foreground border border-border/80">
                  <Icon className="h-4 w-4" />
                </div>
                <Badge
                  variant="outline"
                  className={
                    item.statusGroup === "ACTIVE"
                      ? "text-[10px] font-mono px-2 py-0.5 bg-primary/10 text-primary border-primary/20"
                      : "text-[10px] font-mono px-2 py-0.5 border-border/80 bg-muted/30 text-muted-foreground"
                  }
                >
                  {item.statusLabel}
                </Badge>
              </div>
              <div>
                <h3 className="text-sm font-semibold text-foreground">
                  {item.title}
                </h3>
                <span className="text-[10px] font-mono text-muted-foreground block mt-0.5">
                  {item.category} · Port {item.port}
                </span>
              </div>
              <p className="text-xs text-muted-foreground leading-relaxed min-h-[36px]">
                {item.description}
              </p>
            </div>
            <div className="pt-3 border-t border-border/60 flex items-center justify-between">
              <span className="text-[11px] text-muted-foreground font-mono truncate max-w-[150px]">
                {item.protocol}
              </span>
              <Button
                variant="outline"
                size="sm"
                onClick={() => onAction(item)}
                className="h-7 px-2.5 text-xs font-medium gap-1.5 border-border/80 text-foreground hover:bg-muted cursor-pointer"
              >
                {item.route ? (
                  <>
                    <span>{t("common.open")}</span>
                    <ExternalLink className="size-3.5" />
                  </>
                ) : (
                  <>
                    <ShieldCheck className="size-3.5" />
                    <span>{t("common.details")}</span>
                  </>
                )}
              </Button>
            </div>
          </Card>
        );
      })}
    </div>
  );
}
