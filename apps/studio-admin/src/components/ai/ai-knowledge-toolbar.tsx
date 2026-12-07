import React from "react";
import {
  FolderSync,
  Plus,
  Filter,
  ChevronDown,
  Check,
  ShieldCheck,
  Clock,
  Loader2,
} from "lucide-react";
import {
  Button,
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
  ActionTooltip,
  EnterpriseToolbar,
} from "@k2net/ui";
import { cn } from "@/lib/utils";
import { usePermissions } from "@/hooks/use-permissions";
import { useTranslation } from "@k2net/i18n";
import {
  CATEGORIES,
  KNOWLEDGE_SCOPES,
  STATUS_ITEMS,
  type KnowledgeStatus,
} from "./types";

interface CategoryDropdownProps {
  selectedCategory: string;
  setSelectedCategory: (cat: string) => void;
}

function ToolbarCategoryDropdown({
  selectedCategory,
  setSelectedCategory,
}: CategoryDropdownProps) {
  const { t } = useTranslation();

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          className={cn(
            "inline-flex items-center gap-1.5 px-2.5 text-xs border rounded-md font-medium h-7 transition-colors cursor-pointer outline-hidden shrink-0",
            selectedCategory !== "ALL"
              ? "bg-primary/10 text-primary border-primary/40 shadow-2xs"
              : "bg-card border-border/80 hover:bg-muted/40 text-foreground"
          )}
        >
          <Filter className="size-3.5 text-muted-foreground" />
          <span>
            {CATEGORIES.find((c) => c.id === selectedCategory)?.label ||
              t("common.all")}
          </span>
          <ChevronDown className="size-3 opacity-60" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="start"
        className="bg-popover border border-border shadow-lg rounded-xl p-1.5 min-w-60 z-50"
      >
        <p className="text-[10px] font-bold text-muted-foreground uppercase tracking-wider px-2 py-1.5">
          {t("ai.filter_category")}
        </p>
        <div className="space-y-0.5">
          {CATEGORIES.map((cat) => (
            <DropdownMenuItem
              key={cat.id}
              onClick={() => setSelectedCategory(cat.id)}
              className={cn(
                "flex items-center justify-between text-xs py-1.5 px-2 rounded-lg cursor-pointer transition-colors",
                selectedCategory === cat.id
                  ? "bg-primary/10 text-primary font-semibold"
                  : "text-foreground hover:bg-muted/50"
              )}
            >
              <span>{cat.label}</span>
              {selectedCategory === cat.id && (
                <Check className="size-3.5 text-primary shrink-0" />
              )}
            </DropdownMenuItem>
          ))}
        </div>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

interface ScopeDropdownProps {
  selectedScope: string;
  setSelectedScope: (scope: string) => void;
}

function ToolbarScopeDropdown({
  selectedScope,
  setSelectedScope,
}: ScopeDropdownProps) {
  const { t } = useTranslation();

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          className={cn(
            "inline-flex items-center gap-1.5 px-2.5 text-xs border rounded-md font-medium h-7 transition-colors cursor-pointer outline-hidden shrink-0",
            selectedScope !== "ALL"
              ? "bg-primary/10 text-primary border-primary/40 shadow-2xs"
              : "bg-card border-border/80 hover:bg-muted/40 text-foreground"
          )}
        >
          <ShieldCheck className="size-3.5 text-muted-foreground" />
          <span>
            {selectedScope === "ALL"
              ? t("ai.scope_all")
              : KNOWLEDGE_SCOPES.find((s) => s.id === selectedScope)
                  ?.shortLabel || selectedScope}
          </span>
          <ChevronDown className="size-3 opacity-60" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="start"
        className="bg-popover border border-border shadow-lg rounded-xl p-1.5 min-w-64 z-50"
      >
        <p className="text-[10px] font-bold text-muted-foreground uppercase tracking-wider px-2 py-1.5">
          {t("ai.filter_scope")}
        </p>
        <div className="space-y-0.5">
          <DropdownMenuItem
            onClick={() => setSelectedScope("ALL")}
            className={cn(
              "flex items-center justify-between text-xs py-1.5 px-2 rounded-lg cursor-pointer transition-colors",
              selectedScope === "ALL"
                ? "bg-primary/10 text-primary font-semibold"
                : "text-foreground hover:bg-muted/50"
            )}
          >
            <span>{t("ai.scope_all")}</span>
            {selectedScope === "ALL" && (
              <Check className="size-3.5 text-primary shrink-0" />
            )}
          </DropdownMenuItem>

          {KNOWLEDGE_SCOPES.map((sc) => {
            const Icon = sc.icon;
            return (
              <DropdownMenuItem
                key={sc.id}
                onClick={() => setSelectedScope(sc.id)}
                className={cn(
                  "flex items-center justify-between text-xs py-1.5 px-2 rounded-lg cursor-pointer transition-colors",
                  selectedScope === sc.id
                    ? "bg-primary/10 text-primary font-semibold"
                    : "text-foreground hover:bg-muted/50"
                )}
              >
                <div className="flex items-center gap-2">
                  <Icon className={`size-3.5 ${sc.color}`} />
                  <span>{sc.shortLabel}</span>
                </div>
                {selectedScope === sc.id && (
                  <Check className="size-3.5 text-primary shrink-0" />
                )}
              </DropdownMenuItem>
            );
          })}
        </div>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

interface StatusDropdownProps {
  selectedStatus: string;
  setSelectedStatus: (status: string) => void;
}

function ToolbarStatusDropdown({
  selectedStatus,
  setSelectedStatus,
}: StatusDropdownProps) {
  const { t } = useTranslation();

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          className={cn(
            "inline-flex items-center gap-1.5 px-2.5 text-xs border rounded-md font-medium h-7 transition-colors cursor-pointer outline-hidden shrink-0",
            selectedStatus !== "ALL"
              ? "bg-primary/10 text-primary border-primary/40 shadow-2xs"
              : "bg-card border-border/80 hover:bg-muted/40 text-foreground"
          )}
        >
          <Clock className="size-3.5 text-muted-foreground" />
          <span>
            {selectedStatus === "ALL"
              ? t("common.all")
              : STATUS_ITEMS[selectedStatus as KnowledgeStatus]?.label ||
                selectedStatus}
          </span>
          <ChevronDown className="size-3 opacity-60" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="start"
        className="bg-popover border border-border shadow-lg rounded-xl p-1.5 min-w-56 z-50"
      >
        <p className="text-[10px] font-bold text-muted-foreground uppercase tracking-wider px-2 py-1.5">
          {t("ai.filter_status")}
        </p>
        <div className="space-y-0.5">
          <DropdownMenuItem
            onClick={() => setSelectedStatus("ALL")}
            className={cn(
              "flex items-center justify-between text-xs py-1.5 px-2 rounded-lg cursor-pointer transition-colors",
              selectedStatus === "ALL"
                ? "bg-primary/10 text-primary font-semibold"
                : "text-foreground hover:bg-muted/50"
            )}
          >
            <span>{t("common.all")}</span>
            {selectedStatus === "ALL" && (
              <Check className="size-3.5 text-primary shrink-0" />
            )}
          </DropdownMenuItem>

          {(["INDEXED", "PENDING_REVIEW", "DRAFT", "REJECTED"] as KnowledgeStatus[]).map(
            (st) => {
              const meta = STATUS_ITEMS[st];
              const Icon = meta.icon;
              return (
                <DropdownMenuItem
                  key={st}
                  onClick={() => setSelectedStatus(st)}
                  className={cn(
                    "flex items-center justify-between text-xs py-1.5 px-2 rounded-lg cursor-pointer transition-colors",
                    selectedStatus === st
                      ? "bg-primary/10 text-primary font-semibold"
                      : "text-foreground hover:bg-muted/50"
                  )}
                >
                  <div className="flex items-center gap-2">
                    <Icon className={`size-3.5 ${meta.color}`} />
                    <span>{meta.label}</span>
                  </div>
                  {selectedStatus === st && (
                    <Check className="size-3.5 text-primary shrink-0" />
                  )}
                </DropdownMenuItem>
              );
            }
          )}
        </div>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export interface AiKnowledgeToolbarProps {
  searchQuery: string;
  setSearchQuery: (query: string) => void;
  selectedCategory: string;
  setSelectedCategory: (cat: string) => void;
  selectedScope?: string;
  setSelectedScope?: (scope: string) => void;
  selectedStatus?: string;
  setSelectedStatus?: (status: string) => void;
  compactView: boolean;
  onToggleCompactView: () => void;
  viewMode: "table" | "card";
  onViewModeChange: (mode: "table" | "card") => void;
  docsLoading: boolean;
  isSyncing?: boolean;
  onSyncServerDocs: () => void;
  onRefresh: () => void;
  onGoToUpload: () => void;
}

export function AiKnowledgeToolbar({
  searchQuery,
  setSearchQuery,
  selectedCategory,
  setSelectedCategory,
  selectedScope = "ALL",
  setSelectedScope,
  selectedStatus = "ALL",
  setSelectedStatus,
  compactView,
  onToggleCompactView,
  viewMode,
  onViewModeChange,
  docsLoading,
  isSyncing = false,
  onSyncServerDocs,
  onRefresh,
  onGoToUpload,
}: AiKnowledgeToolbarProps) {
  const { t } = useTranslation();
  const { canAccess } = usePermissions();
  const canManage = canAccess("system.ai.manage");

  const hasActiveFilters = Boolean(
    searchQuery.trim() ||
      selectedCategory !== "ALL" ||
      selectedScope !== "ALL" ||
      selectedStatus !== "ALL"
  );

  const handleReset = () => {
    setSearchQuery("");
    setSelectedCategory("ALL");
    setSelectedScope?.("ALL");
    setSelectedStatus?.("ALL");
  };

  return (
    <EnterpriseToolbar
      searchValue={searchQuery}
      onSearchChange={setSearchQuery}
      searchPlaceholder={t("ai.search_doc_placeholder")}
      clearSearchLabel={t("common.clear_search")}
      hasActiveFilters={hasActiveFilters}
      onResetFilters={handleReset}
      resetLabel={t("common.reset")}
      compactView={compactView}
      onToggleCompactView={onToggleCompactView}
      compactViewLabel={
        compactView ? t("common.show_kpi_strip") : t("common.hide_kpi_strip")
      }
      viewMode={viewMode}
      onViewModeChange={onViewModeChange}
      viewModes={["table", "card"] as const}
      viewModeLabels={{
        table: t("common.view_mode_table"),
        card: t("common.view_mode_card"),
      }}
      onRefresh={onRefresh}
      isRefreshing={docsLoading}
      refreshLabel={t("ai.refresh_pgvector")}
      filters={
        <>
          <ToolbarCategoryDropdown
            selectedCategory={selectedCategory}
            setSelectedCategory={setSelectedCategory}
          />

          {setSelectedScope && (
            <ToolbarScopeDropdown
              selectedScope={selectedScope}
              setSelectedScope={setSelectedScope}
            />
          )}

          {setSelectedStatus && (
            <ToolbarStatusDropdown
              selectedStatus={selectedStatus}
              setSelectedStatus={setSelectedStatus}
            />
          )}
        </>
      }
      secondaryActions={
        <ActionTooltip
          label={
            !canManage
              ? t("ai.read_only_manage_tooltip")
              : isSyncing
              ? t("ai.syncing_server")
              : t("ai.sync_server_dir")
          }
          shortcut={canManage ? "S" : undefined}
        >
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={onSyncServerDocs}
            disabled={isSyncing || !canManage}
            className="h-7 px-2.5 text-xs font-medium gap-1.5 cursor-pointer"
          >
            {isSyncing ? (
              <Loader2 className="size-3.5 animate-spin text-primary" />
            ) : (
              <FolderSync className="size-3.5" />
            )}
            <span className="hidden xl:inline">{t("ai.sync_server_dir")}</span>
          </Button>
        </ActionTooltip>
      }
      primaryAction={
        <ActionTooltip
          label={
            !canManage
              ? t("ai.read_only_manage_tooltip")
              : t("ai.add_knowledge_btn")
          }
          shortcut={canManage ? "C" : undefined}
        >
          <Button
            type="button"
            size="sm"
            onClick={onGoToUpload}
            disabled={!canManage}
            className="h-7 px-2.5 text-xs font-medium gap-1.5 cursor-pointer"
          >
            <Plus className="size-3.5" />
            {t("ai.add_document")}
          </Button>
        </ActionTooltip>
      }
    />
  );
}
