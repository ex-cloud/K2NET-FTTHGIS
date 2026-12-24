import * as React from "react";
import { useTranslation } from "@k2net/i18n";
import { useNavigate } from "@tanstack/react-router";
import {
  Button,
  DataTable,
  DataTableServerPagination,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  EnterpriseCommandCenterShell,
  EnterpriseToolbar,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@k2net/ui";
import { BrainCircuit, FilePlus2, FlaskConical, RefreshCw, Sliders, Sparkles } from "lucide-react";
import { toast } from "sonner";
import { useProjects } from "../../hooks/useProjects";
import {
  createTenantManualSop,
  deleteTenantKnowledgeDoc,
  fetchTenantKnowledgeConfig,
  fetchTenantKnowledgeDocs,
  testTenantKnowledgeRetrieval,
  triggerTenantKnowledgeSync,
  updateTenantKnowledgeConfig,
  type TenantKnowledgeConfigDto,
  type TenantKnowledgeDocDto,
  type TenantKnowledgeDocPage,
} from "../../components/ai/tenantAiApi";
import {
  AddManualSopModal,
  AiKnowledgeKpiStrip,
  AutomationSwitchesPanel,
  buildKnowledgeDocumentColumns,
  LiveRetrievalTesterPanel,
} from "./AiKnowledgeHubParts";

type ActiveTab = "documents" | "automation" | "tester";
type ConfigBoolKey =
  | "auto_index_file_manager"
  | "auto_index_compliance"
  | "auto_index_topology"
  | "auto_index_incidents"
  | "enable_live_tools"
  | "enable_dlp_redaction";

export function AiKnowledgeHubPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { projects = [] } = useProjects();

  const [activeTab, setActiveTab] = React.useState<ActiveTab>("documents");
  const [config, setConfig] = React.useState<TenantKnowledgeConfigDto | null>(null);
  const [docsPage, setDocsPage] = React.useState<TenantKnowledgeDocPage>({
    content: [],
    totalElements: 0,
    page: 0,
    size: 15,
    totalPages: 1,
  });
  const [loading, setLoading] = React.useState(true);
  const [syncing, setSyncing] = React.useState(false);
  const [savingConfig, setSavingConfig] = React.useState(false);
  const [sourceFilter, setSourceFilter] = React.useState("ALL");
  const [projectFilter, setProjectFilter] = React.useState("ALL");
  const [search, setSearch] = React.useState("");
  const [page, setPage] = React.useState(0);
  const [pageSize, setPageSize] = React.useState(15);
  const [sopModalOpen, setSopModalOpen] = React.useState(false);
  const [deleteTarget, setDeleteTarget] = React.useState<TenantKnowledgeDocDto | null>(null);

  const loadData = React.useCallback(async () => {
    setLoading(true);
    try {
      const [cfg, docs] = await Promise.all([
        fetchTenantKnowledgeConfig(),
        fetchTenantKnowledgeDocs({ sourceType: sourceFilter, projectId: projectFilter, search, page, size: pageSize }),
      ]);
      setConfig(cfg);
      setDocsPage(docs);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to load AI Knowledge Hub");
    } finally {
      setLoading(false);
    }
  }, [page, pageSize, projectFilter, search, sourceFilter]);

  React.useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleSyncNow = async () => {
    setSyncing(true);
    try {
      await triggerTenantKnowledgeSync();
      toast.success(t("ai.tenant_hub_toast_sync_ok"));
      await loadData();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Sync failed");
    } finally {
      setSyncing(false);
    }
  };

  const handleToggleConfig = async (key: ConfigBoolKey, value: boolean) => {
    setSavingConfig(true);
    try {
      const updated = await updateTenantKnowledgeConfig({ [key]: value });
      setConfig(updated);
      toast.success(t("ai.tenant_hub_toast_cfg_ok"));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to update settings");
    } finally {
      setSavingConfig(false);
    }
  };

  const handleCreateSop = async (payload: { title: string; category: string; content: string }) => {
    await createTenantManualSop(payload);
    toast.success(t("ai.tenant_hub_toast_sop_ok"));
    await loadData();
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    try {
      await deleteTenantKnowledgeDoc(deleteTarget.id);
      toast.success(t("ai.tenant_hub_toast_delete_ok"));
      setDeleteTarget(null);
      await loadData();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Delete failed");
    }
  };

  const columns = React.useMemo(
    () =>
      buildKnowledgeDocumentColumns(
        (key) => t(key as never),
        (url) => void navigate({ to: url as never }),
        (doc) => setDeleteTarget(doc)
      ),
    [navigate, t]
  );

  const isDocsTab = activeTab === "documents";

  return (
    <>
      <EnterpriseCommandCenterShell
        icon={<BrainCircuit className="size-5" />}
        title={t("ai.tenant_hub_title")}
        description={t("ai.tenant_hub_subtitle")}
        actions={
          <div className="flex items-center gap-2">
            <Button size="sm" variant="outline" onClick={() => setSopModalOpen(true)}>
              <FilePlus2 className="size-3.5 mr-1.5" />
              {t("ai.tenant_hub_add_sop")}
            </Button>
            <Button size="sm" onClick={() => void handleSyncNow()} disabled={syncing}>
              <RefreshCw className={`size-3.5 mr-1.5 ${syncing ? "animate-spin" : ""}`} />
              {syncing ? t("ai.tenant_hub_syncing") : t("ai.tenant_hub_sync_now")}
            </Button>
          </div>
        }
        kpiGrid={<AiKnowledgeKpiStrip config={config} />}
        toolbar={
          <EnterpriseToolbar
            searchValue={isDocsTab ? search : undefined}
            onSearchChange={isDocsTab ? (val) => { setSearch(val); setPage(0); } : undefined}
            searchPlaceholder={t("ai.tenant_hub_search_placeholder")}
            filters={
              <div className="flex flex-wrap items-center gap-1.5">
                <div className="inline-flex items-center rounded-md border border-border bg-muted/40 p-0.5">
                  <Button size="sm" variant={isDocsTab ? "secondary" : "ghost"} onClick={() => setActiveTab("documents")} className="h-6 px-2.5 text-xs">
                    <Sparkles className="size-3.5 mr-1" />
                    {t("ai.tenant_hub_tab_documents")}
                  </Button>
                  <Button size="sm" variant={activeTab === "automation" ? "secondary" : "ghost"} onClick={() => setActiveTab("automation")} className="h-6 px-2.5 text-xs">
                    <Sliders className="size-3.5 mr-1" />
                    {t("ai.tenant_hub_tab_automation")}
                  </Button>
                  <Button size="sm" variant={activeTab === "tester" ? "secondary" : "ghost"} onClick={() => setActiveTab("tester")} className="h-6 px-2.5 text-xs">
                    <FlaskConical className="size-3.5 mr-1" />
                    {t("ai.tenant_hub_tab_tester")}
                  </Button>
                </div>

                {isDocsTab && (
                  <>
                    <Select value={sourceFilter} onValueChange={(v) => { setSourceFilter(v); setPage(0); }}>
                      <SelectTrigger className="w-40 h-7 text-xs">
                        <SelectValue placeholder={t("ai.tenant_hub_filter_all_sources")} />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="ALL">{t("ai.tenant_hub_filter_all_sources")}</SelectItem>
                        <SelectItem value="BASE_KNOWLEDGE">Global Base</SelectItem>
                        <SelectItem value="FILE_MANAGER">File Vault</SelectItem>
                        <SelectItem value="COMPLIANCE_DOC">Compliance KYC</SelectItem>
                        <SelectItem value="TOPOLOGY_SNAPSHOT">Topology Snapshot</SelectItem>
                        <SelectItem value="INCIDENT_MEMORY">Incident Memory</SelectItem>
                        <SelectItem value="MANUAL">Manual SOP</SelectItem>
                      </SelectContent>
                    </Select>

                    <Select value={projectFilter} onValueChange={(v) => { setProjectFilter(v); setPage(0); }}>
                      <SelectTrigger className="w-44 h-7 text-xs">
                        <SelectValue placeholder={t("ai.tenant_hub_filter_all_projects")} />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="ALL">{t("ai.tenant_hub_filter_all_projects")}</SelectItem>
                        {projects.map((p) => (
                          <SelectItem key={p.id} value={p.id}>{p.name}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </>
                )}
              </div>
            }
            onRefresh={() => void loadData()}
          />
        }
        footer={
          isDocsTab ? (
            <DataTableServerPagination
              pageIndex={docsPage.page}
              pageSize={docsPage.size}
              totalRows={docsPage.totalElements}
              pageCount={docsPage.totalPages}
              isLoading={loading}
              onPageChange={setPage}
              onPageSizeChange={(nextSize) => { setPageSize(nextSize); setPage(0); }}
            />
          ) : undefined
        }
      >
        {isDocsTab && (
          <DataTable
            columns={columns}
            data={docsPage.content}
            isLoading={loading}
            density="compact"
            showPagination={false}
            className="border-0 rounded-none"
            emptyState={{
              title: t("ai.tenant_hub_empty_title"),
              description: t("ai.tenant_hub_empty_desc"),
            }}
          />
        )}

        {activeTab === "automation" && config && (
          <AutomationSwitchesPanel config={config} isSaving={savingConfig} onToggle={handleToggleConfig} />
        )}

        {activeTab === "tester" && (
          <LiveRetrievalTesterPanel
            projects={projects.map((p) => ({ id: p.id, name: p.name }))}
            onRunTest={(q, pid) => testTenantKnowledgeRetrieval({ query: q, project_id: pid })}
          />
        )}
      </EnterpriseCommandCenterShell>

      <AddManualSopModal open={sopModalOpen} onOpenChange={setSopModalOpen} onSubmit={handleCreateSop} />

      <Dialog open={Boolean(deleteTarget)} onOpenChange={(o) => !o && setDeleteTarget(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{t("ai.tenant_hub_delete_confirm_title")}</DialogTitle>
            <DialogDescription>{t("ai.tenant_hub_delete_confirm_desc")}</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button size="sm" variant="outline" onClick={() => setDeleteTarget(null)}>{t("common.cancel")}</Button>
            <Button size="sm" variant="destructive" onClick={() => void handleConfirmDelete()}>{t("common.delete")}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
