import * as React from "react";
import { Filter, ChevronDown } from "lucide-react";
import {
  Button,
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
} from "@k2net/ui";
import { useTranslation } from "@k2net/i18n";
import { cn } from "@/lib/utils";

interface OrgToolbarFiltersProps {
  statusFilter: string;
  setStatusFilter: (v: string) => void;
  planFilter: string;
  setPlanFilter: (v: string) => void;
}

export function OrgToolbarFilters({
  statusFilter,
  setStatusFilter,
  planFilter,
  setPlanFilter,
}: OrgToolbarFiltersProps) {
  const { t } = useTranslation();

  return (
    <>
      {/* Status Filter */}
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            variant="outline"
            size="sm"
            className={cn(
              "font-normal border-border/80 gap-1.5 bg-card hover:bg-accent",
              statusFilter !== "ALL" && "border-primary/50 text-primary bg-primary/5"
            )}
          >
            <Filter className="size-3 text-muted-foreground" />
            <span>
              {t("organizations.status")}:{" "}
              <strong className="font-medium">
                {statusFilter === "ALL" ? t("common.all") : statusFilter}
              </strong>
            </span>
            <ChevronDown className="size-3 text-muted-foreground opacity-60" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent
          align="start"
          className="w-44 text-xs bg-popover/95 backdrop-blur-xl border-border/80 rounded-md"
        >
          <DropdownMenuItem onClick={() => setStatusFilter("ALL")} className="cursor-pointer">
            {t("organizations.all_statuses")}
          </DropdownMenuItem>
          <DropdownMenuItem onClick={() => setStatusFilter("ACTIVE")} className="cursor-pointer">
            🟢 {t("organizations.active_only")}
          </DropdownMenuItem>
          <DropdownMenuItem onClick={() => setStatusFilter("TRIAL")} className="cursor-pointer">
            🔵 {t("organizations.trial_only")}
          </DropdownMenuItem>
          <DropdownMenuItem onClick={() => setStatusFilter("PROVISIONING")} className="cursor-pointer">
            🟡 {t("organizations.provisioning_only")}
          </DropdownMenuItem>
          <DropdownMenuItem
            onClick={() => setStatusFilter("SUSPENDED")}
            className="cursor-pointer text-destructive"
          >
            🔴 {t("organizations.suspended_only")}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>

      {/* Plan Filter */}
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            variant="outline"
            size="sm"
            className={cn(
              "font-normal border-border/80 gap-1.5 bg-card hover:bg-accent",
              planFilter !== "ALL" && "border-primary/50 text-primary bg-primary/5"
            )}
          >
            <span>
              {t("organizations.plan_tier")}:{" "}
              <strong className="font-medium">
                {planFilter === "ALL" ? t("common.all") : planFilter}
              </strong>
            </span>
            <ChevronDown className="size-3 text-muted-foreground opacity-60" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent
          align="start"
          className="w-40 text-xs bg-popover/95 backdrop-blur-xl border-border/80 rounded-md"
        >
          <DropdownMenuItem onClick={() => setPlanFilter("ALL")} className="cursor-pointer">
            {t("organizations.all_plans")}
          </DropdownMenuItem>
          <DropdownMenuItem onClick={() => setPlanFilter("Free")} className="cursor-pointer">
            {t("billing.free_trial")}
          </DropdownMenuItem>
          <DropdownMenuItem onClick={() => setPlanFilter("Starter")} className="cursor-pointer">
            {t("billing.starter")}
          </DropdownMenuItem>
          <DropdownMenuItem onClick={() => setPlanFilter("Professional")} className="cursor-pointer">
            {t("billing.pro")}
          </DropdownMenuItem>
          <DropdownMenuItem onClick={() => setPlanFilter("Enterprise")} className="cursor-pointer">
            {t("billing.enterprise")}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </>
  );
}
