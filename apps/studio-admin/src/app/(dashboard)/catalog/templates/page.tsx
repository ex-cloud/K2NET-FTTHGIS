import * as React from "react";
import {
  Button,
  EnterpriseCommandCenterShell,
  EnterpriseToolbar,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  type EnterpriseCommandCenterMetaChip,
} from "@k2net/ui";
import { useTranslation } from "@k2net/i18n";
import { MessageSquare, PlusCircle } from "lucide-react";
import {
  useMessageTemplates,
  useDeleteMessageTemplate,
  type MessageTemplate,
} from "@/hooks/useMessageTemplates";
import { TemplateKpiCards } from "@/components/templates/TemplateKpiCards";
import { MessageTemplatesTable } from "@/components/templates/MessageTemplatesTable";
import { EditMessageTemplateModal } from "@/components/templates/EditMessageTemplateModal";
import { PreviewTemplateModal } from "@/components/templates/PreviewTemplateModal";
import { DeleteTemplateConfirmDialog } from "@/components/templates/DeleteTemplateConfirmDialog";

export default function MessageTemplatesPage() {
  const { t } = useTranslation();
  const { data: templates = [], isLoading, refetch, isFetching } = useMessageTemplates();
  const deleteMutation = useDeleteMessageTemplate();

  const [search, setSearch] = React.useState<string>("");
  const [channelFilter, setChannelFilter] = React.useState<string>("ALL");
  const [categoryFilter, setCategoryFilter] = React.useState<string>("ALL");
  const [compactView, setCompactView] = React.useState<boolean>(false);

  const [selectedTemplate, setSelectedTemplate] = React.useState<MessageTemplate | null>(null);
  const [editModalOpen, setEditModalOpen] = React.useState<boolean>(false);
  const [previewModalOpen, setPreviewModalOpen] = React.useState<boolean>(false);
  const [deleteDialogOpen, setDeleteDialogOpen] = React.useState<boolean>(false);

  const filteredTemplates = React.useMemo(() => {
    const q = search.trim().toLowerCase();
    return templates.filter((tpl) => {
      const matchSearch =
        !q ||
        tpl.code.toLowerCase().includes(q) ||
        tpl.name.toLowerCase().includes(q) ||
        Boolean(tpl.subjectTemplate?.toLowerCase().includes(q));
      const matchChannel = channelFilter === "ALL" || tpl.channel === channelFilter;
      const matchCategory = categoryFilter === "ALL" || tpl.category === categoryFilter;
      return matchSearch && matchChannel && matchCategory;
    });
  }, [templates, search, channelFilter, categoryFilter]);

  const activeCount = React.useMemo(
    () => templates.filter((tpl) => tpl.active).length,
    [templates]
  );

  const metaChips = React.useMemo<EnterpriseCommandCenterMetaChip[]>(
    () => [
      { label: t("billing.templates_kpi_total"), count: templates.length },
      { label: t("billing.templates_kpi_active"), count: activeCount },
    ],
    [t, templates.length, activeCount]
  );

  const hasActiveFilters =
    search.trim() !== "" || channelFilter !== "ALL" || categoryFilter !== "ALL";

  const handleCreateNew = () => {
    setSelectedTemplate(null);
    setEditModalOpen(true);
  };

  const handleEdit = (tpl: MessageTemplate) => {
    setSelectedTemplate(tpl);
    setEditModalOpen(true);
  };

  const handlePreview = (tpl: MessageTemplate) => {
    setSelectedTemplate(tpl);
    setPreviewModalOpen(true);
  };

  const handleDeletePrompt = (tpl: MessageTemplate) => {
    setSelectedTemplate(tpl);
    setDeleteDialogOpen(true);
  };

  const handleConfirmDelete = async (id: string) => {
    await deleteMutation.mutateAsync(id);
  };

  return (
    <>
      <EnterpriseCommandCenterShell
        title={t("nav.message_templates")}
        description={t("billing.templates_subtitle")}
        icon={<MessageSquare className="h-5 w-5 text-primary" />}
        metaChips={metaChips}
        compactView={compactView}
        kpiGrid={<TemplateKpiCards templates={templates} loading={isLoading} />}
        toolbar={
          <EnterpriseToolbar
            searchValue={search}
            onSearchChange={setSearch}
            searchPlaceholder={t("billing.templates_search_placeholder")}
            clearSearchLabel={t("common.clear_search")}
            filters={
              <>
                <Select value={channelFilter} onValueChange={setChannelFilter}>
                  <SelectTrigger className="h-7 text-xs w-[140px] bg-card border-border/80">
                    <SelectValue placeholder={t("billing.templates_filter_all_channels")} />
                  </SelectTrigger>
                  <SelectContent className="bg-popover border-border text-foreground text-xs">
                    <SelectItem value="ALL">{t("billing.templates_filter_all_channels")}</SelectItem>
                    <SelectItem value="EMAIL">Email</SelectItem>
                    <SelectItem value="WHATSAPP">WhatsApp</SelectItem>
                    <SelectItem value="SMS">SMS</SelectItem>
                  </SelectContent>
                </Select>

                <Select value={categoryFilter} onValueChange={setCategoryFilter}>
                  <SelectTrigger className="h-7 text-xs w-[145px] bg-card border-border/80">
                    <SelectValue placeholder={t("billing.templates_filter_all_categories")} />
                  </SelectTrigger>
                  <SelectContent className="bg-popover border-border text-foreground text-xs">
                    <SelectItem value="ALL">{t("billing.templates_filter_all_categories")}</SelectItem>
                    <SelectItem value="DUNNING">Dunning</SelectItem>
                    <SelectItem value="BILLING">Billing</SelectItem>
                    <SelectItem value="SYSTEM">System</SelectItem>
                  </SelectContent>
                </Select>
              </>
            }
            hasActiveFilters={hasActiveFilters}
            onResetFilters={() => {
              setSearch("");
              setChannelFilter("ALL");
              setCategoryFilter("ALL");
            }}
            resetLabel={t("common.reset")}
            compactView={compactView}
            onToggleCompactView={() => setCompactView((prev) => !prev)}
            compactViewLabel={
              compactView ? t("common.show_kpi_strip") : t("common.hide_kpi_strip")
            }
            onRefresh={() => refetch()}
            isRefreshing={isFetching}
            refreshLabel={t("common.refresh")}
            primaryAction={
              <Button
                type="button"
                variant="default"
                size="sm"
                onClick={handleCreateNew}
                className="gap-1.5 text-xs font-medium shrink-0"
              >
                <PlusCircle className="size-3.5" />
                <span>{t("billing.templates_create_btn")}</span>
              </Button>
            }
          />
        }
      >
        <MessageTemplatesTable
          templates={filteredTemplates}
          loading={isLoading}
          onPreview={handlePreview}
          onEdit={handleEdit}
          onDelete={handleDeletePrompt}
        />
      </EnterpriseCommandCenterShell>

      {/* Modals & Dialogs */}
      <EditMessageTemplateModal
        template={selectedTemplate}
        open={editModalOpen}
        onOpenChange={setEditModalOpen}
        onSuccess={() => refetch()}
      />

      <PreviewTemplateModal
        template={selectedTemplate}
        open={previewModalOpen}
        onOpenChange={setPreviewModalOpen}
      />

      <DeleteTemplateConfirmDialog
        template={selectedTemplate}
        open={deleteDialogOpen}
        onOpenChange={setDeleteDialogOpen}
        onConfirm={handleConfirmDelete}
        isSubmitting={deleteMutation.isPending}
      />
    </>
  );
}
