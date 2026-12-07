import { useState } from "react";
import { Sparkles } from "lucide-react";
import {
  Badge,
  EnterpriseCommandCenterShell,
  useViewMode,
} from "@k2net/ui";
import { useRouter } from "@/lib/navigation-compat";
import { useTranslation } from "@k2net/i18n";
import { AiPageWrapper } from "@/components/page-guards/ai-page-wrapper";
import { useAiKnowledge } from "@/hooks/useAiKnowledge";
import { type AiDocumentItem } from "@/lib/actions/gateways";
import { formatBytes } from "@/components/ai/types";

import { AiKpiCards } from "@/components/ai/ai-kpi-cards";
import { AiKnowledgeToolbar } from "@/components/ai/ai-knowledge-toolbar";
import { AiKnowledgeTable } from "@/components/ai/ai-knowledge-table";
import { AiVectorExplorerModal } from "@/components/ai/ai-vector-explorer-modal";
import { AiEditKnowledgeModal } from "@/components/ai/ai-edit-knowledge-modal";

export default function AiKnowledgePage() {
  const router = useRouter();
  const { t } = useTranslation();
  const {
    documents,
    totalCount,
    totalChunks,
    totalBytes,
    stats,
    statsLoading,
    syncStatus,
    loading: docsLoading,
    loadingMore,
    hasMore,
    selectedCategory,
    setSelectedCategory,
    selectedScope,
    setSelectedScope,
    selectedStatus,
    setSelectedStatus,
    searchQuery,
    setSearchQuery,
    fetchMore,
    refresh,
    approve,
    reject,
    remove,
    syncServerDocs,
    isSyncing,
  } = useAiKnowledge();

  const [compactView, setCompactView] = useState(false);
  const [viewMode, setViewMode] = useViewMode({
    storageKey: "k2net_view_ai_knowledge",
    defaultMode: "table",
    allowedModes: ["table", "card"] as const,
  });

  // Edit Knowledge Modal state
  const [editingDoc, setEditingDoc] = useState<AiDocumentItem | null>(null);

  // Vector Explorer Dialog State
  const [isExplorerOpen, setIsExplorerOpen] = useState(false);

  return (
    <AiPageWrapper>
      <EnterpriseCommandCenterShell
        icon={<Sparkles className="h-5 w-5" />}
        title={t("ai.list_title")}
        description={t("ai.list_subtitle")}
        badge={
          <Badge
            variant="outline"
            className="text-[10px] font-mono px-2 py-0.5 border-primary/30 text-primary bg-primary/10"
          >
            {t("ai.pgvector_dim")}
          </Badge>
        }
        compactView={compactView}
        metaChips={[
          { label: t("ai.doc_list"), count: totalCount },
          { label: t("ai.vector_chunks"), count: totalChunks },
          {
            label: t("ai.file_size"),
            count: formatBytes(totalBytes),
            variant: "muted",
          },
        ]}
        kpiGrid={
          <AiKpiCards
            stats={stats}
            loading={statsLoading}
            onOpenExplorer={() => setIsExplorerOpen(true)}
          />
        }
        toolbar={
          <AiKnowledgeToolbar
            searchQuery={searchQuery}
            setSearchQuery={setSearchQuery}
            selectedCategory={selectedCategory}
            setSelectedCategory={setSelectedCategory}
            selectedScope={selectedScope}
            setSelectedScope={setSelectedScope}
            selectedStatus={selectedStatus}
            setSelectedStatus={setSelectedStatus}
            compactView={compactView}
            onToggleCompactView={() => setCompactView((v) => !v)}
            viewMode={viewMode}
            onViewModeChange={setViewMode}
            docsLoading={docsLoading}
            isSyncing={isSyncing}
            onSyncServerDocs={syncServerDocs}
            onRefresh={refresh}
            onGoToUpload={() => router.push("/ai/add")}
          />
        }
      >
        <AiKnowledgeTable
          documents={documents}
          docsLoading={docsLoading}
          loadingMore={loadingMore}
          hasMore={hasMore}
          searchQuery={searchQuery}
          viewMode={viewMode}
          onEdit={(doc) => setEditingDoc(doc)}
          onApprove={approve}
          onReject={reject}
          onDelete={remove}
          onGoToUpload={() => router.push("/ai/add")}
          onSyncServerDocs={syncServerDocs}
          onRefresh={refresh}
          onFetchMore={fetchMore}
          isSyncing={isSyncing}
          syncStatus={syncStatus}
          onInspectVector={() => setIsExplorerOpen(true)}
          onTestSimulator={(title) => {
            router.push(`/ai/simulator?query=${encodeURIComponent(title)}`);
          }}
        />
      </EnterpriseCommandCenterShell>

      <AiEditKnowledgeModal
        document={editingDoc}
        isOpen={!!editingDoc}
        onClose={() => setEditingDoc(null)}
        onSuccess={refresh}
      />

      <AiVectorExplorerModal
        isOpen={isExplorerOpen}
        setIsOpen={setIsExplorerOpen}
        stats={stats}
        documents={documents}
        onOpenSimulator={() => {
          setIsExplorerOpen(false);
          router.push("/ai/simulator");
        }}
      />
    </AiPageWrapper>
  );
}
