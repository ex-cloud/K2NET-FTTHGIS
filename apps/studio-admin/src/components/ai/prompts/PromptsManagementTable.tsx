import React from "react";
import type { ColumnDef } from "@tanstack/react-table";
import { Search, Plus, Pin, Edit2, Trash2, Zap, Sparkles } from "lucide-react";
import {
  Badge,
  Button,
  Input,
  DataTable,
  DataTableColumnHeader,
} from "@k2net/ui";
import { useTranslation } from "@k2net/i18n";
import { cn } from "@/lib/utils";
import type { SuggestedPromptItem } from "@/lib/actions/gateways";
import { AVAILABLE_ICONS, PROMPT_CATEGORIES } from "./types";

interface PromptsManagementTableProps {
  prompts: SuggestedPromptItem[];
  loading: boolean;
  searchQuery: string;
  setSearchQuery: (q: string) => void;
  selectedCategory: string;
  setSelectedCategory: (c: string) => void;
  statusFilter: string;
  setStatusFilter: (s: string) => void;
  onOpenCreateModal: () => void;
  onOpenEditModal: (item: SuggestedPromptItem) => void;
  onTogglePin: (item: SuggestedPromptItem) => void;
  onToggleActive: (item: SuggestedPromptItem) => void;
  onDeletePromptId: (id: string) => void;
}

export function PromptsManagementTable({
  prompts,
  loading,
  searchQuery,
  setSearchQuery,
  selectedCategory,
  setSelectedCategory,
  statusFilter,
  setStatusFilter,
  onOpenCreateModal,
  onOpenEditModal,
  onTogglePin,
  onToggleActive,
  onDeletePromptId,
}: PromptsManagementTableProps) {
  const { t } = useTranslation();

  const columns = React.useMemo<ColumnDef<SuggestedPromptItem>[]>(
    () => [
      {
        id: "icon",
        header: () => <div className="text-center w-10">Ikon</div>,
        cell: ({ row }) => {
          const item = row.original;
          const IconComp = AVAILABLE_ICONS.find((ic) => ic.id === item.icon)?.icon || Zap;
          return (
            <div className="w-7 h-7 mx-auto rounded-md bg-primary/10 text-primary flex items-center justify-center shadow-xs">
              <IconComp className="w-3.5 h-3.5" />
            </div>
          );
        },
      },
      {
        accessorKey: "title",
        header: ({ column }) => (
          <DataTableColumnHeader column={column} title={t("ai.doc_title")} />
        ),
        cell: ({ row }) => {
          const item = row.original;
          return (
            <div className="max-w-sm">
              <div className="flex items-center gap-1.5 flex-wrap">
                <span className="font-bold text-foreground">{item.title}</span>
                {item.is_pinned && (
                  <Badge
                    variant="outline"
                    className="text-[9px] font-mono px-1 py-0 text-amber-500 border-amber-500/30 bg-amber-500/10"
                  >
                    Pinned
                  </Badge>
                )}
                {item.is_trending && (
                  <Badge
                    variant="outline"
                    className="text-[9px] font-mono px-1 py-0 text-primary border-primary/30 bg-primary/10"
                  >
                    Trending
                  </Badge>
                )}
              </div>
              <p className="text-[11px] text-muted-foreground line-clamp-1 mt-0.5">
                {item.description || item.prompt}
              </p>
            </div>
          );
        },
      },
      {
        accessorKey: "category",
        header: ({ column }) => (
          <DataTableColumnHeader column={column} title={t("ai.prompt_category")} />
        ),
        cell: ({ row }) => (
          <Badge
            variant="outline"
            className="text-[10px] font-mono border-border text-foreground/75 dark:text-muted-foreground"
          >
            {row.original.category}
          </Badge>
        ),
      },
      {
        accessorKey: "target_role",
        header: ({ column }) => (
          <DataTableColumnHeader column={column} title={t("ai.doc_scope")} />
        ),
        cell: ({ row }) => (
          <Badge
            variant="outline"
            className="text-[10px] font-mono border-border text-foreground/75 dark:text-muted-foreground"
          >
            {row.original.target_role}
          </Badge>
        ),
      },
      {
        accessorKey: "is_pinned",
        header: () => <div className="text-center">Pin</div>,
        cell: ({ row }) => {
          const item = row.original;
          return (
            <div className="flex justify-center">
              <Button
                type="button"
                variant="outline"
                size="xs"
                onClick={() => onTogglePin(item)}
                className={cn(
                  "h-6 w-6 p-0 cursor-pointer",
                  item.is_pinned
                    ? "bg-amber-500/15 border-amber-500/40 text-amber-500 hover:bg-amber-500/25"
                    : "bg-background border-border text-muted-foreground hover:text-foreground"
                )}
                title={item.is_pinned ? t("ai.unpin") : t("ai.pin")}
              >
                <Pin className="size-3" />
              </Button>
            </div>
          );
        },
      },
      {
        accessorKey: "usage_count",
        header: ({ column }) => (
          <div className="flex justify-center">
            <DataTableColumnHeader column={column} title={t("ai.prompt_clicks")} />
          </div>
        ),
        cell: ({ row }) => (
          <div className="text-center font-mono text-[11px]">
            <span className="px-2 py-0.5 rounded-full bg-muted/60 text-foreground font-semibold">
              {row.original.usage_count}x
            </span>
          </div>
        ),
      },
      {
        accessorKey: "is_active",
        header: () => <div className="text-center">{t("common.status")}</div>,
        cell: ({ row }) => {
          const item = row.original;
          return (
            <div className="flex justify-center">
              <Button
                type="button"
                variant="outline"
                size="xs"
                onClick={() => onToggleActive(item)}
                className={cn(
                  "h-6 px-2 text-[10px] font-mono rounded-full font-bold cursor-pointer",
                  item.is_active
                    ? "bg-primary/10 border-primary/30 text-primary hover:bg-primary/20"
                    : "bg-muted border-border text-muted-foreground hover:bg-muted/80"
                )}
              >
                {item.is_active ? t("common.active") : t("common.inactive")}
              </Button>
            </div>
          );
        },
      },
      {
        id: "actions",
        header: () => <div className="text-right">{t("common.actions")}</div>,
        cell: ({ row }) => {
          const item = row.original;
          return (
            <div className="flex items-center justify-end gap-1">
              <Button
                type="button"
                variant="ghost"
                size="xs"
                onClick={() => onOpenEditModal(item)}
                className="h-6 px-2 text-[11px] text-muted-foreground hover:text-foreground cursor-pointer"
                title={t("ai.edit_prompt")}
              >
                <Edit2 className="size-3" />
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="xs"
                onClick={() => onDeletePromptId(item.id)}
                className="h-6 px-2 text-[11px] text-muted-foreground hover:text-destructive hover:bg-destructive/10 cursor-pointer"
                title={t("common.delete")}
              >
                <Trash2 className="size-3" />
              </Button>
            </div>
          );
        },
      },
    ],
    [t, onTogglePin, onToggleActive, onOpenEditModal, onDeletePromptId]
  );

  return (
    <div className="rounded-xl border border-border/80 bg-card text-card-foreground shadow-xs overflow-hidden">
      {/* Table Toolbar */}
      <div className="p-4 border-b border-border/70 flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2 flex-1">
          <div className="relative w-full sm:w-64">
            <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
            <Input
              type="text"
              placeholder={t("ai.search_doc_placeholder")}
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="text-xs h-7 pl-8 font-mono bg-background border-border"
            />
          </div>

          <select
            value={selectedCategory}
            onChange={(e) => setSelectedCategory(e.target.value)}
            className="text-xs h-7 px-2.5 rounded-md bg-background border border-border text-foreground font-mono cursor-pointer outline-hidden"
          >
            {PROMPT_CATEGORIES.map((c) => (
              <option key={c.id} value={c.id}>
                {c.label}
              </option>
            ))}
          </select>

          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="text-xs h-7 px-2.5 rounded-md bg-background border border-border text-foreground font-mono cursor-pointer outline-hidden"
          >
            <option value="ALL">{t("common.all")}</option>
            <option value="active">{t("common.active")}</option>
            <option value="pinned">Pinned</option>
            <option value="inactive">{t("common.inactive")}</option>
          </select>
        </div>

        <Button
          size="sm"
          onClick={onOpenCreateModal}
          className="text-xs gap-1.5 font-medium px-2.5 h-7 bg-primary text-primary-foreground cursor-pointer shrink-0 shadow-xs"
        >
          <Plus className="size-3.5" />
          <span>{t("ai.create_prompt")}</span>
        </Button>
      </div>

      {/* Table Content */}
      <DataTable
        columns={columns}
        data={prompts}
        isLoading={loading}
        density="compact"
        showPagination
        pageSize={10}
        containerClassName="border-0 rounded-none shadow-none bg-transparent"
        emptyState={{
          icon: <Sparkles className="size-8 text-muted-foreground/50" />,
          title: t("common.no_results"),
          action: (
            <Button
              variant="outline"
              size="sm"
              onClick={onOpenCreateModal}
              className="h-7 px-2.5 text-xs gap-1.5"
            >
              <Plus className="size-3.5" />
              <span>{t("ai.create_prompt")}</span>
            </Button>
          ),
        }}
      />
    </div>
  );
}
