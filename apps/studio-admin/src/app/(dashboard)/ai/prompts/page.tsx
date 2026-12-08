import * as React from "react";
import { useRouter } from "@/lib/navigation-compat";
import { Sparkles, Database, Bot, Plus } from "lucide-react";
import {
  Badge,
  Button,
  ActionTooltip,
  EnterpriseCommandCenterShell,
  EnterpriseToolbar,
} from "@k2net/ui";
import { useTranslation } from "@k2net/i18n";
import { AiPageWrapper } from "@/components/page-guards/ai-page-wrapper";
import { useAiPromptsManagement } from "@/components/ai/prompts/useAiPromptsManagement";
import { PromptsKpiCards } from "@/components/ai/prompts/PromptsKpiCards";
import { TrendingTopicsSection } from "@/components/ai/prompts/TrendingTopicsSection";
import { PromptsManagementTable } from "@/components/ai/prompts/PromptsManagementTable";
import { PromptFormModal } from "@/components/ai/prompts/PromptFormModal";
import { PromptDeleteModal } from "@/components/ai/prompts/PromptDeleteModal";
import { PROMPT_CATEGORIES } from "@/components/ai/prompts/types";

export default function AiPromptsPage() {
  const router = useRouter();
  const { t } = useTranslation();
  const [compactView, setCompactView] = React.useState(false);

  const {
    prompts,
    trending,
    totalQueriesAnalyzed,
    loading,
    trendingLoading,
    selectedCategory,
    setSelectedCategory,
    searchQuery,
    setSearchQuery,
    statusFilter,
    setStatusFilter,
    isModalOpen,
    setIsModalOpen,
    editingPrompt,
    formSubmitting,
    formData,
    setFormData,
    deletePromptId,
    setDeletePromptId,
    isDeleting,
    handleRefresh,
    handleOpenCreateModal,
    handleOpenEditModal,
    handleConvertTrendingToPrompt,
    handleFormSubmit,
    handleTogglePin,
    handleToggleActive,
    handleDeletePrompt,
  } = useAiPromptsManagement();

  const totalPrompts = prompts.length;
  const pinnedCount = prompts.filter((p) => p.is_pinned).length;
  const activeCount = prompts.filter((p) => p.is_active).length;

  const hasActiveFilters = Boolean(
    searchQuery.trim() || selectedCategory !== "ALL" || statusFilter !== "ALL"
  );

  return (
    <AiPageWrapper>
      <EnterpriseCommandCenterShell
        icon={<Sparkles className="h-5 w-5" />}
        title={t("ai.prompts_title")}
        description={t("ai.prompts_subtitle")}
        badge={
          <Badge
            variant="outline"
            className="text-[10px] font-mono px-2 py-0.5 border-primary/30 text-primary bg-primary/10"
          >
            {t("ai.interactive_ideas")}
          </Badge>
        }
        compactView={compactView}
        metaChips={[
          { label: t("ai.prompts_kpi_total"), count: totalPrompts },
          { label: t("common.active"), count: activeCount },
          {
            label: t("ai.prompts_kpi_pinned"),
            count: pinnedCount,
            variant: "muted",
          },
        ]}
        kpiGrid={
          <PromptsKpiCards
            totalPrompts={totalPrompts}
            activeCount={activeCount}
            pinnedCount={pinnedCount}
            totalQueriesAnalyzed={totalQueriesAnalyzed}
            trendingCount={trending.length}
            loading={loading}
          />
        }
        toolbar={
          <EnterpriseToolbar
            searchValue={searchQuery}
            onSearchChange={setSearchQuery}
            searchPlaceholder={t("ai.search_doc_placeholder")}
            clearSearchLabel={t("common.clear_search")}
            hasActiveFilters={hasActiveFilters}
            onResetFilters={() => {
              setSearchQuery("");
              setSelectedCategory("ALL");
              setStatusFilter("ALL");
            }}
            resetLabel={t("common.reset")}
            compactView={compactView}
            onToggleCompactView={() => setCompactView((v) => !v)}
            compactViewLabel={
              compactView
                ? t("common.show_kpi_strip")
                : t("common.hide_kpi_strip")
            }
            onRefresh={handleRefresh}
            isRefreshing={loading}
            refreshLabel={t("common.refresh")}
            filters={
              <>
                <select
                  value={selectedCategory}
                  onChange={(e) => setSelectedCategory(e.target.value)}
                  className="h-7 rounded-md border border-border/80 bg-card px-2.5 text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-primary font-medium cursor-pointer"
                >
                  {PROMPT_CATEGORIES.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.id === "ALL" ? t("common.all") : c.label}
                    </option>
                  ))}
                </select>

                <select
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value)}
                  className="h-7 rounded-md border border-border/80 bg-card px-2.5 text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-primary font-medium cursor-pointer"
                >
                  <option value="ALL">{t("common.all")}</option>
                  <option value="active">{t("common.active")}</option>
                  <option value="pinned">
                    {t("ai.prompts_status_pinned")}
                  </option>
                  <option value="inactive">{t("common.inactive")}</option>
                </select>
              </>
            }
            secondaryActions={
              <>
                <ActionTooltip label={t("ai.back_to_knowledge_base_tooltip")}>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => router.push("/ai")}
                    className="h-7 px-2.5 text-xs font-medium gap-1.5 cursor-pointer"
                  >
                    <Database className="size-3.5" />
                    <span className="hidden xl:inline">
                      {t("ai.back_to_knowledge_base")}
                    </span>
                  </Button>
                </ActionTooltip>

                <ActionTooltip label={t("ai.ai_config_tooltip")}>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => router.push("/ai/config")}
                    className="h-7 px-2.5 text-xs font-medium gap-1.5 cursor-pointer"
                  >
                    <Bot className="size-3.5" />
                    <span className="hidden xl:inline">
                      {t("ai.ai_config_btn")}
                    </span>
                  </Button>
                </ActionTooltip>
              </>
            }
            primaryAction={
              <Button
                size="sm"
                onClick={handleOpenCreateModal}
                className="h-7 px-2.5 text-xs font-medium gap-1.5 cursor-pointer"
              >
                <Plus className="size-3.5" />
                {t("ai.create_prompt")}
              </Button>
            }
          />
        }
      >
        <TrendingTopicsSection
          trending={trending}
          trendingLoading={trendingLoading}
          onConvertTrendingToPrompt={handleConvertTrendingToPrompt}
        />

        <PromptsManagementTable
          prompts={prompts}
          loading={loading}
          onOpenCreateModal={handleOpenCreateModal}
          onOpenEditModal={handleOpenEditModal}
          onTogglePin={handleTogglePin}
          onToggleActive={handleToggleActive}
          onDeletePromptId={setDeletePromptId}
        />
      </EnterpriseCommandCenterShell>

      <PromptFormModal
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        editingPrompt={editingPrompt}
        formData={formData}
        setFormData={setFormData}
        formSubmitting={formSubmitting}
        onSubmit={handleFormSubmit}
      />

      <PromptDeleteModal
        deletePromptId={deletePromptId}
        onClose={() => setDeletePromptId(null)}
        isDeleting={isDeleting}
        onConfirmDelete={handleDeletePrompt}
      />
    </AiPageWrapper>
  );
}
