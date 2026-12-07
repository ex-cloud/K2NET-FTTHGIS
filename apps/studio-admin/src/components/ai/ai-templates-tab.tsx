import React, { useState, useMemo } from "react";
import type { ColumnDef } from "@tanstack/react-table";
import { FileCode, Copy, Check, ArrowRight } from "lucide-react";
import {
  Card,
  Button,
  Badge,
  DataTable,
  DataTableColumnHeader,
} from "@k2net/ui";
import { useTranslation } from "@k2net/i18n";
import { toast } from "sonner";
import { type KnowledgeTemplateItem } from "./types";

interface AiTemplatesTabProps {
  templates: KnowledgeTemplateItem[];
  viewMode: "card" | "table";
  onUseTemplate: (template: KnowledgeTemplateItem) => void;
}

export function AiTemplatesTab({
  templates,
  viewMode,
  onUseTemplate,
}: AiTemplatesTabProps) {
  const { t } = useTranslation();
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const handleCopyMarkdown = React.useCallback(
    (template: KnowledgeTemplateItem) => {
      navigator.clipboard.writeText(template.content);
      setCopiedId(template.id);
      toast.success(
        t("ai.template_copied_clipboard", { title: template.title })
      );
      setTimeout(() => setCopiedId(null), 2000);
    },
    [t]
  );

  const columns = useMemo<ColumnDef<KnowledgeTemplateItem>[]>(
    () => [
      {
        accessorKey: "title",
        header: ({ column }) => (
          <DataTableColumnHeader
            column={column}
            title={t("ai.templates_col_title")}
          />
        ),
        cell: ({ row }) => {
          const tmpl = row.original;
          const Icon = tmpl.icon;
          return (
            <div className="flex items-center gap-2.5 min-w-[220px]">
              <div className="w-7 h-7 rounded-md bg-primary/10 text-primary flex items-center justify-center shrink-0">
                <Icon className="size-3.5" />
              </div>
              <span className="text-xs font-semibold text-foreground">
                {tmpl.title}
              </span>
            </div>
          );
        },
      },
      {
        accessorKey: "category",
        header: ({ column }) => (
          <DataTableColumnHeader
            column={column}
            title={t("ai.templates_col_category")}
          />
        ),
        cell: ({ row }) => (
          <Badge
            variant="outline"
            className="text-[10px] font-mono border-border text-muted-foreground"
          >
            {row.original.category}
          </Badge>
        ),
      },
      {
        accessorKey: "description",
        header: () => <span>{t("ai.templates_col_description")}</span>,
        cell: ({ row }) => (
          <p className="text-xs text-muted-foreground line-clamp-2 max-w-md">
            {row.original.description}
          </p>
        ),
      },
      {
        id: "actions",
        header: () => <div className="text-right">{t("common.actions")}</div>,
        cell: ({ row }) => {
          const tmpl = row.original;
          return (
            <div className="flex items-center justify-end gap-1.5">
              <Button
                variant="ghost"
                size="xs"
                onClick={() => handleCopyMarkdown(tmpl)}
                className="h-6 px-2 text-[11px] gap-1 text-muted-foreground hover:text-foreground cursor-pointer"
              >
                {copiedId === tmpl.id ? (
                  <Check className="size-3 text-primary" />
                ) : (
                  <Copy className="size-3" />
                )}
                {copiedId === tmpl.id ? t("common.copied") : t("common.copy")}
              </Button>
              <Button
                size="xs"
                onClick={() => onUseTemplate(tmpl)}
                className="h-6 px-2 text-[11px] gap-1 cursor-pointer"
              >
                <span>{t("common.apply")}</span>
                <ArrowRight className="size-3" />
              </Button>
            </div>
          );
        },
      },
    ],
    [t, copiedId, handleCopyMarkdown, onUseTemplate]
  );

  if (viewMode === "table") {
    return (
      <DataTable
        columns={columns}
        data={templates}
        density="compact"
        showPagination
        pageSize={10}
        containerClassName="border-0 rounded-none shadow-none bg-transparent"
        emptyState={{
          icon: <FileCode className="size-8 text-muted-foreground/50" />,
          title: t("common.no_results"),
        }}
      />
    );
  }

  if (templates.length === 0) {
    return (
      <div className="p-12 text-center flex flex-col items-center justify-center gap-2">
        <FileCode className="size-8 text-muted-foreground/50" />
        <p className="text-sm font-semibold text-foreground">
          {t("common.no_results")}
        </p>
      </div>
    );
  }

  return (
    <div className="p-4 md:p-6 grid grid-cols-1 md:grid-cols-2 gap-4">
      {templates.map((tmpl) => (
        <Card
          key={tmpl.id}
          glowingEffect
          className="p-4 rounded-xl border-border bg-card hover:border-primary/40 transition-all flex flex-col justify-between space-y-4"
        >
          <div className="space-y-2">
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-md bg-primary/10 text-primary flex items-center justify-center shrink-0">
                  <tmpl.icon className="size-4" />
                </div>
                <div>
                  <h4 className="text-xs font-bold text-foreground leading-tight">
                    {tmpl.title}
                  </h4>
                  <span className="text-[10px] text-muted-foreground font-mono">
                    {t("ai.category_label", { category: tmpl.category })}
                  </span>
                </div>
              </div>
            </div>
            <p className="text-xs text-muted-foreground leading-relaxed">
              {tmpl.description}
            </p>
          </div>

          <div className="flex items-center justify-between pt-2 border-t border-border/60">
            <Button
              variant="ghost"
              size="sm"
              onClick={() => handleCopyMarkdown(tmpl)}
              className="h-7 px-2.5 text-xs gap-1.5 text-muted-foreground hover:text-foreground cursor-pointer"
            >
              {copiedId === tmpl.id ? (
                <Check className="size-3.5 text-primary" />
              ) : (
                <Copy className="size-3.5" />
              )}
              {copiedId === tmpl.id ? t("common.copied") : t("common.copy")}
            </Button>

            <Button
              size="sm"
              onClick={() => onUseTemplate(tmpl)}
              className="h-7 px-2.5 text-xs gap-1.5 cursor-pointer"
            >
              <span>{t("common.apply")}</span>
              <ArrowRight className="size-3.5" />
            </Button>
          </div>
        </Card>
      ))}
    </div>
  );
}
