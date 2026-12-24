import * as React from "react";
import { useTranslation } from "@k2net/i18n";
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  DataTableColumnHeader,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  EnterpriseKpiGrid,
  Input,
  Label,
  RichKpiCard,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Switch,
  Textarea,
  type ColumnDef,
} from "@k2net/ui";
import {
  BrainCircuit,
  Database,
  ExternalLink,
  FileText,
  Gauge,
  HardDrive,
  Loader2,
  Play,
  ShieldCheck,
  Trash2,
} from "lucide-react";
import type {
  RetrievalTestResultDto,
  TenantKnowledgeConfigDto,
  TenantKnowledgeDocDto,
} from "../../components/ai/tenantAiApi";

export function AiKnowledgeKpiStrip({ config }: { config: TenantKnowledgeConfigDto | null }) {
  const { t } = useTranslation();
  const globalDocs = config?.stats.global_base_docs ?? 0;
  const tenantDocs = config?.stats.tenant_docs ?? 0;
  const autoDocs = config?.stats.auto_indexed_docs ?? 0;
  const chunks = config?.stats.tenant_chunks ?? 0;
  const usedToday = config?.quota.used_today ?? 0;
  const dailyLimit = config?.quota.daily_limit ?? 30;
  const remaining = config?.quota.remaining ?? 0;
  const tier = config?.plan_tier ?? "FREE";
  const maxDocs = config?.max_indexed_documents ?? 25;

  return (
    <EnterpriseKpiGrid columns={4}>
      <RichKpiCard
        title={t("ai.tenant_hub_kpi_docs")}
        value={String(globalDocs + tenantDocs)}
        description={t("ai.tenant_hub_kpi_docs_sub", { global: globalDocs, tenant: tenantDocs })}
        icon={<BrainCircuit className="size-4" />}
      />
      <RichKpiCard
        title={t("ai.tenant_hub_kpi_auto")}
        value={String(autoDocs)}
        description={t("ai.tenant_hub_kpi_auto_sub", { chunks })}
        icon={<Database className="size-4" />}
      />
      <RichKpiCard
        title={t("ai.tenant_hub_kpi_quota_daily")}
        value={`${usedToday} / ${dailyLimit}`}
        description={t("ai.tenant_hub_kpi_quota_daily_sub", { remaining, tier })}
        icon={<Gauge className="size-4" />}
      />
      <RichKpiCard
        title={t("ai.tenant_hub_kpi_quota_docs")}
        value={`${tenantDocs} / ${maxDocs}`}
        description={t("ai.tenant_hub_kpi_quota_docs_sub", { tier })}
        icon={<HardDrive className="size-4" />}
      />
    </EnterpriseKpiGrid>
  );
}

export function buildKnowledgeDocumentColumns(
  t: (key: string) => string,
  onNavigate: (url: string) => void,
  onRequestDelete: (doc: TenantKnowledgeDocDto) => void
): ColumnDef<TenantKnowledgeDocDto>[] {
  return [
    {
      accessorKey: "title",
      header: ({ column }) => (
        <DataTableColumnHeader column={column} title={t("ai.tenant_hub_col_document")} />
      ),
      cell: ({ row }) => {
        const doc = row.original;
        return (
          <div className="min-w-0 space-y-0.5">
            <div className="font-medium text-xs text-foreground truncate max-w-[320px]">{doc.title}</div>
            <div className="flex items-center gap-1.5 text-[10px] text-muted-foreground font-mono">
              <Badge variant="outline" className="text-[10px] font-mono h-4 px-1.5">{doc.source_type}</Badge>
              <span>{doc.category}</span>
            </div>
          </div>
        );
      },
    },
    {
      id: "scope_pbac",
      header: t("ai.tenant_hub_col_scope"),
      cell: ({ row }) => {
        const doc = row.original;
        return (
          <div className="flex flex-wrap items-center gap-1">
            <Badge variant="secondary" className="text-[10px] font-mono">
              {doc.scope === "GLOBAL" ? "GLOBAL BASE" : doc.project_name || "ORG-WIDE"}
            </Badge>
            {doc.required_permission && (
              <Badge variant="outline" className="text-[10px] font-mono">
                <ShieldCheck className="size-2.5 mr-1" />
                {doc.required_permission}
              </Badge>
            )}
          </div>
        );
      },
    },
    {
      accessorKey: "chunk_count",
      header: t("ai.tenant_hub_col_chunks"),
      cell: ({ row }) => (
        <div className="text-xs font-mono text-muted-foreground">
          {row.original.chunk_count} chunks
          {row.original.embedding_pending && (
            <Badge variant="outline" className="ml-1.5 text-[10px]">BM25-Pending</Badge>
          )}
        </div>
      ),
    },
    {
      accessorKey: "status",
      header: t("ai.tenant_hub_col_status"),
      cell: ({ row }) => (
        <div className="space-y-0.5">
          <Badge variant={row.original.status === "INDEXED" ? "default" : "secondary"} className="text-[10px]">
            {row.original.status}
          </Badge>
          {row.original.last_synced_at && (
            <div className="text-[10px] text-muted-foreground font-mono">
              {new Date(row.original.last_synced_at).toLocaleDateString()}
            </div>
          )}
        </div>
      ),
    },
    {
      id: "actions",
      header: t("ai.tenant_hub_col_actions"),
      cell: ({ row }) => {
        const doc = row.original;
        return (
          <div className="flex items-center justify-end gap-1">
            {doc.deep_link_url && (
              <Button size="xs" variant="ghost" onClick={() => onNavigate(doc.deep_link_url!)}>
                <ExternalLink className="size-3" />
              </Button>
            )}
            {doc.scope !== "GLOBAL" && (
              <Button size="xs" variant="ghost" onClick={() => onRequestDelete(doc)}>
                <Trash2 className="size-3 text-destructive" />
              </Button>
            )}
          </div>
        );
      },
    },
  ];
}

interface AutomationSwitchesPanelProps {
  config: TenantKnowledgeConfigDto;
  isSaving: boolean;
  onToggle: (
    key:
      | "auto_index_file_manager"
      | "auto_index_compliance"
      | "auto_index_topology"
      | "auto_index_incidents"
      | "enable_live_tools"
      | "enable_dlp_redaction",
    value: boolean
  ) => void;
}

export function AutomationSwitchesPanel({
  config,
  isSaving,
  onToggle,
}: AutomationSwitchesPanelProps) {
  const { t } = useTranslation();

  const items: Array<{
    key:
      | "auto_index_file_manager"
      | "auto_index_compliance"
      | "auto_index_topology"
      | "auto_index_incidents"
      | "enable_live_tools"
      | "enable_dlp_redaction";
    title: string;
    desc: string;
    checked: boolean;
  }> = [
    {
      key: "auto_index_file_manager",
      title: t("ai.tenant_hub_cfg_file_manager"),
      desc: t("ai.tenant_hub_cfg_file_manager_desc"),
      checked: config.auto_index_file_manager,
    },
    {
      key: "auto_index_compliance",
      title: t("ai.tenant_hub_cfg_compliance"),
      desc: t("ai.tenant_hub_cfg_compliance_desc"),
      checked: config.auto_index_compliance,
    },
    {
      key: "auto_index_topology",
      title: t("ai.tenant_hub_cfg_topology"),
      desc: t("ai.tenant_hub_cfg_topology_desc"),
      checked: config.auto_index_topology,
    },
    {
      key: "auto_index_incidents",
      title: t("ai.tenant_hub_cfg_incidents"),
      desc: t("ai.tenant_hub_cfg_incidents_desc"),
      checked: config.auto_index_incidents,
    },
    {
      key: "enable_live_tools",
      title: t("ai.tenant_hub_cfg_live_tools"),
      desc: t("ai.tenant_hub_cfg_live_tools_desc"),
      checked: config.enable_live_tools,
    },
    {
      key: "enable_dlp_redaction",
      title: t("ai.tenant_hub_cfg_dlp"),
      desc: t("ai.tenant_hub_cfg_dlp_desc"),
      checked: config.enable_dlp_redaction,
    },
  ];

  return (
    <div className="p-4 grid grid-cols-1 md:grid-cols-2 gap-3">
      {items.map((item) => (
        <Card key={item.key} className="border-border bg-card">
          <CardContent className="p-4 flex items-start justify-between gap-4">
            <div className="space-y-1 min-w-0">
              <div className="text-sm font-medium text-foreground">{item.title}</div>
              <p className="text-xs text-muted-foreground leading-relaxed">{item.desc}</p>
            </div>
            <Switch
              checked={item.checked}
              disabled={isSaving}
              onCheckedChange={(val) => onToggle(item.key, val)}
            />
          </CardContent>
        </Card>
      ))}
    </div>
  );
}

interface LiveRetrievalTesterPanelProps {
  projects: Array<{ id: string; name: string }>;
  onRunTest: (query: string, projectId: string | null) => Promise<RetrievalTestResultDto>;
}

export function LiveRetrievalTesterPanel({ projects, onRunTest }: LiveRetrievalTesterPanelProps) {
  const { t } = useTranslation();
  const [query, setQuery] = React.useState("");
  const [projectId, setProjectId] = React.useState("ALL");
  const [loading, setLoading] = React.useState(false);
  const [result, setResult] = React.useState<RetrievalTestResultDto | null>(null);
  const [err, setErr] = React.useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!query.trim() || loading) return;
    setLoading(true);
    setErr(null);
    try {
      const res = await onRunTest(query.trim(), projectId === "ALL" ? null : projectId);
      setResult(res);
    } catch (error) {
      setErr(error instanceof Error ? error.message : "Failed to run test.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="p-4 space-y-4">
      <form onSubmit={handleSubmit} className="flex flex-col sm:flex-row gap-2">
        <Input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={t("ai.tenant_hub_tester_placeholder")}
          className="flex-1 h-8 text-xs"
        />
        <Select value={projectId} onValueChange={setProjectId}>
          <SelectTrigger className="w-full sm:w-52 h-8 text-xs">
            <SelectValue placeholder={t("ai.tenant_hub_filter_all_projects")} />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="ALL">{t("ai.tenant_hub_filter_all_projects")}</SelectItem>
            {projects.map((p) => (
              <SelectItem key={p.id} value={p.id}>
                {p.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Button type="submit" size="sm" disabled={loading || !query.trim()}>
          {loading ? <Loader2 className="size-3.5 animate-spin mr-1.5" /> : <Play className="size-3.5 mr-1.5" />}
          {t("ai.tenant_hub_tester_run")}
        </Button>
      </form>

      {err && (
        <div className="p-3 rounded-lg border border-destructive/30 bg-destructive/10 text-xs text-destructive">
          {err}
        </div>
      )}

      {result && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <Card className="border-border bg-card">
            <CardHeader className="py-3 px-4 border-b border-border/60">
              <CardTitle className="text-xs font-semibold flex items-center gap-2">
                <FileText className="size-3.5 text-muted-foreground" />
                <span>
                  {t("ai.tenant_hub_tester_chunks_heading")} ({result.chunks_matched.length})
                </span>
              </CardTitle>
            </CardHeader>
            <CardContent className="p-3 space-y-2 max-h-96 overflow-y-auto">
              {result.chunks_matched.length === 0 ? (
                <p className="text-xs text-muted-foreground py-4 text-center">
                  No matching chunks found for this query &amp; caller PBAC scope.
                </p>
              ) : (
                result.chunks_matched.map((ch, idx) => (
                  <div key={`${ch.document_id}-${idx}`} className="p-2.5 rounded-lg border border-border bg-background space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-medium text-foreground truncate">{ch.title}</span>
                      <div className="flex items-center gap-1 shrink-0">
                        <Badge variant="outline" className="text-[10px] font-mono">
                          {ch.source_type || ch.scope}
                        </Badge>
                        {ch.required_permission && (
                          <Badge variant="secondary" className="text-[10px] font-mono">
                            <ShieldCheck className="size-2.5 mr-1" />
                            {ch.required_permission}
                          </Badge>
                        )}
                      </div>
                    </div>
                    <p className="text-[11px] text-muted-foreground line-clamp-3">{ch.content_preview}</p>
                    <div className="text-[10px] font-mono text-muted-foreground">
                      method={ch.search_method || "hybrid"} · score={ch.similarity_score ?? 0}
                    </div>
                  </div>
                ))
              )}
            </CardContent>
          </Card>

          <Card className="border-border bg-card">
            <CardHeader className="py-3 px-4 border-b border-border/60">
              <CardTitle className="text-xs font-semibold flex items-center gap-2">
                <Database className="size-3.5 text-muted-foreground" />
                <span>
                  {t("ai.tenant_hub_tester_tools_heading")} ({result.live_tools_triggered.length})
                </span>
              </CardTitle>
            </CardHeader>
            <CardContent className="p-3 space-y-2 max-h-96 overflow-y-auto">
              {result.live_tools_triggered.length === 0 ? (
                <p className="text-xs text-muted-foreground py-4 text-center">
                  No Live Read-Only DB tool triggered (pure RAG query).
                </p>
              ) : (
                result.live_tools_triggered.map((tool, idx) => (
                  <div key={`${tool.tool}-${idx}`} className="p-2.5 rounded-lg border border-border bg-background space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-mono font-medium text-foreground">{tool.tool}</span>
                      <Badge variant={tool.status === "OK" ? "default" : "destructive"} className="text-[10px]">
                        {tool.status}
                      </Badge>
                    </div>
                    {tool.required_permission && (
                      <div className="text-[10px] font-mono text-muted-foreground">
                        PBAC required: {tool.required_permission}
                      </div>
                    )}
                    {tool.summary_preview && (
                      <pre className="text-[11px] text-muted-foreground whitespace-pre-wrap font-mono bg-muted/40 p-2 rounded">
                        {tool.summary_preview}
                      </pre>
                    )}
                  </div>
                ))
              )}
            </CardContent>
          </Card>
        </div>
      )}
    </div>
  );
}

interface AddManualSopModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSubmit: (payload: { title: string; category: string; content: string }) => Promise<void>;
}

export function AddManualSopModal({ open, onOpenChange, onSubmit }: AddManualSopModalProps) {
  const { t } = useTranslation();
  const [title, setTitle] = React.useState("");
  const [category, setCategory] = React.useState("TROUBLESHOOTING");
  const [content, setContent] = React.useState("");
  const [saving, setSaving] = React.useState(false);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || content.trim().length < 20 || saving) return;
    setSaving(true);
    try {
      await onSubmit({ title: title.trim(), category, content: content.trim() });
      setTitle("");
      setContent("");
      onOpenChange(false);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{t("ai.tenant_hub_modal_sop_title")}</DialogTitle>
          <DialogDescription>{t("ai.tenant_hub_subtitle")}</DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSave} className="space-y-3">
          <div className="space-y-1.5">
            <Label className="text-xs">{t("ai.tenant_hub_modal_sop_name")}</Label>
            <Input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. SOP Splicing & Redaman ODP Cluster Utara"
              required
            />
          </div>
          <div className="space-y-1.5">
            <Label className="text-xs">{t("ai.tenant_hub_modal_sop_category")}</Label>
            <Select value={category} onValueChange={setCategory}>
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="TROUBLESHOOTING">TROUBLESHOOTING</SelectItem>
                <SelectItem value="GIS_MANUAL">GIS_MANUAL</SelectItem>
                <SelectItem value="NETWORK_CONFIG">NETWORK_CONFIG</SelectItem>
                <SelectItem value="GENERAL">GENERAL</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label className="text-xs">{t("ai.tenant_hub_modal_sop_content")}</Label>
            <Textarea
              rows={8}
              value={content}
              onChange={(e) => setContent(e.target.value)}
              placeholder="# Standard Operating Procedure..."
              required
            />
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" size="sm" onClick={() => onOpenChange(false)}>
              {t("common.cancel")}
            </Button>
            <Button type="submit" size="sm" disabled={saving || !title.trim() || content.trim().length < 20}>
              {saving && <Loader2 className="size-3.5 animate-spin mr-1.5" />}
              {t("ai.tenant_hub_modal_sop_submit")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
