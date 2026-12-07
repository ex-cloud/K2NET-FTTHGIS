import * as React from "react";
import { Badge, Button, Card, CardGridSkeleton, EmptyState } from "@k2net/ui";
import { useTranslation } from "@k2net/i18n";
import { Boxes, Eye, Server, Shield } from "lucide-react";
import type { PlatformModuleItem } from "@/hooks/usePlatformModules";

interface ModuleDirectoryCardsProps {
  modules: PlatformModuleItem[];
  isLoading: boolean;
  onInspect: (mod: PlatformModuleItem) => void;
}

function getStatusBadgeClass(status: string): string {
  switch (status) {
    case "ACTIVE":
      return "bg-primary/10 text-primary border-primary/30";
    case "MAINTENANCE":
      return "bg-amber-500/10 text-amber-500 border-amber-500/30";
    case "DISABLED":
    case "DEPRECATED":
      return "bg-destructive/10 text-destructive border-destructive/30";
    default:
      return "bg-muted text-muted-foreground border-border";
  }
}

export function ModuleDirectoryCards({
  modules,
  isLoading,
  onInspect,
}: ModuleDirectoryCardsProps) {
  const { t } = useTranslation();

  if (isLoading) {
    return (
      <div className="p-4 md:p-6">
        <CardGridSkeleton />
      </div>
    );
  }

  if (modules.length === 0) {
    return (
      <div className="p-8">
        <EmptyState
          icon={<Boxes className="size-8 text-muted-foreground/50" />}
          title={t("modules.empty_search_title")}
          description={t("modules.empty_search_desc")}
        />
      </div>
    );
  }

  return (
    <div className="p-4 md:p-6 grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
      {modules.map((mod) => {
        const permCount = mod.permissions?.length ?? mod.permissionsCount ?? 0;
        return (
          <Card
            key={mod.code}
            glowingEffect
            onClick={() => onInspect(mod)}
            className="p-4 flex flex-col justify-between gap-3 bg-card/70 border-border hover:border-primary/40 transition-colors cursor-pointer"
          >
            <div className="space-y-2.5">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className="font-mono text-xs font-semibold text-foreground px-1.5 py-0.5 rounded bg-muted border border-border/80">
                      {mod.code}
                    </span>
                    <Badge variant="outline" className="text-[10px] font-mono">
                      {mod.scope}
                    </Badge>
                  </div>
                  <h3 className="text-sm font-semibold text-foreground mt-1.5 truncate">
                    {mod.name}
                  </h3>
                </div>

                <Badge
                  variant="outline"
                  className={`text-[10px] font-mono shrink-0 ${getStatusBadgeClass(mod.status)}`}
                >
                  {mod.status}
                </Badge>
              </div>

              {mod.description && (
                <p className="text-xs text-muted-foreground line-clamp-2">
                  {mod.description}
                </p>
              )}
            </div>

            <div className="pt-2.5 border-t border-border/60 flex items-center justify-between gap-2 text-[11px] text-muted-foreground">
              <div className="flex items-center gap-3 min-w-0">
                <span className="inline-flex items-center gap-1 font-mono truncate">
                  <Server className="size-3 shrink-0 text-muted-foreground/80" />
                  <span className="truncate">{mod.serviceTarget || "backend:9090"}</span>
                </span>
                <span className="inline-flex items-center gap-1 font-mono shrink-0">
                  <Shield className="size-3 text-primary" />
                  <span>{permCount}</span>
                </span>
              </div>

              <Button
                type="button"
                variant="ghost"
                size="xs"
                onClick={(e) => {
                  e.stopPropagation();
                  onInspect(mod);
                }}
                className="shrink-0 gap-1"
              >
                <Eye className="size-3" />
                <span>{t("modules.action_inspect")}</span>
              </Button>
            </div>
          </Card>
        );
      })}
    </div>
  );
}
