import * as React from "react";
import { useRouter } from "@/lib/navigation-compat";
import { FileCode, Plus, Database } from "lucide-react";
import {
  Badge,
  Button,
  ActionTooltip,
  EnterpriseCommandCenterShell,
  EnterpriseToolbar,
  useViewMode,
} from "@k2net/ui";
import { useTranslation } from "@k2net/i18n";
import { AiPageWrapper } from "@/components/page-guards/ai-page-wrapper";
import { AiTemplatesTab } from "@/components/ai/ai-templates-tab";
import {
  KNOWLEDGE_TEMPLATES,
  type KnowledgeTemplateItem,
} from "@/components/ai/types";

export default function AiTemplatesPage() {
  const router = useRouter();
  const { t } = useTranslation();

  const [searchQuery, setSearchQuery] = React.useState("");
  const [selectedCategory, setSelectedCategory] = React.useState("ALL");

  const [viewMode, setViewMode] = useViewMode({
    storageKey: "k2net_view_ai_templates",
    defaultMode: "card",
    allowedModes: ["card", "table"] as const,
  });

  const categories = React.useMemo(
    () => Array.from(new Set(KNOWLEDGE_TEMPLATES.map((tItem) => tItem.category))),
    []
  );

  const filteredTemplates = React.useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return KNOWLEDGE_TEMPLATES.filter((item) => {
      if (selectedCategory !== "ALL" && item.category !== selectedCategory) {
        return false;
      }
      if (!q) return true;
      return (
        item.title.toLowerCase().includes(q) ||
        item.description.toLowerCase().includes(q) ||
        item.category.toLowerCase().includes(q)
      );
    });
  }, [searchQuery, selectedCategory]);

  const handleUseTemplate = (template: KnowledgeTemplateItem) => {
    router.push(`/ai/add?template=${encodeURIComponent(template.title)}`);
  };

  const hasActiveFilters = Boolean(
    searchQuery.trim() || selectedCategory !== "ALL"
  );

  return (
    <AiPageWrapper>
      <EnterpriseCommandCenterShell
        icon={<FileCode className="h-5 w-5" />}
        title={t("ai.templates_title")}
        description={t("ai.templates_subtitle")}
        badge={
          <Badge
            variant="outline"
            className="text-[10px] font-mono px-2 py-0.5 border-border text-muted-foreground"
          >
            {t("ai.hardware_standards")}
          </Badge>
        }
        metaChips={[
          {
            label: t("ai.templates_count_badge", {
              count: KNOWLEDGE_TEMPLATES.length,
            }),
            count: KNOWLEDGE_TEMPLATES.length,
          },
          {
            label: t("common.category"),
            count: categories.length,
            variant: "muted",
          },
        ]}
        toolbar={
          <EnterpriseToolbar
            searchValue={searchQuery}
            onSearchChange={setSearchQuery}
            searchPlaceholder={t("ai.templates_search_placeholder")}
            clearSearchLabel={t("common.clear_search")}
            hasActiveFilters={hasActiveFilters}
            onResetFilters={() => {
              setSearchQuery("");
              setSelectedCategory("ALL");
            }}
            resetLabel={t("common.reset")}
            viewMode={viewMode}
            onViewModeChange={setViewMode}
            viewModes={["card", "table"] as const}
            viewModeLabels={{
              card: t("common.view_mode_card"),
              table: t("common.view_mode_table"),
            }}
            filters={
              <select
                value={selectedCategory}
                onChange={(e) => setSelectedCategory(e.target.value)}
                className="h-7 rounded-md border border-border/80 bg-card px-2.5 text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-primary font-medium cursor-pointer"
              >
                <option value="ALL">{t("common.all")}</option>
                {categories.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
            }
            secondaryActions={
              <ActionTooltip label={t("ai.back_to_ai_docs")}>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => router.push("/ai")}
                  className="h-7 px-2.5 text-xs font-medium gap-1.5 cursor-pointer"
                >
                  <Database className="size-3.5" />
                  {t("ai.doc_list")}
                </Button>
              </ActionTooltip>
            }
            primaryAction={
              <ActionTooltip label={t("ai.write_new_sop_tooltip")} shortcut="N">
                <Button
                  size="sm"
                  onClick={() => router.push("/ai/add")}
                  className="h-7 px-2.5 text-xs font-medium gap-1.5 cursor-pointer"
                >
                  <Plus className="size-3.5" />
                  {t("ai.write_new_sop")}
                </Button>
              </ActionTooltip>
            }
          />
        }
      >
        <AiTemplatesTab
          templates={filteredTemplates}
          viewMode={viewMode}
          onUseTemplate={handleUseTemplate}
        />
      </EnterpriseCommandCenterShell>
    </AiPageWrapper>
  );
}
