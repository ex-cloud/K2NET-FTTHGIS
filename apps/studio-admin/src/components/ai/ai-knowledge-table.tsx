import React, { useState, useRef, useEffect } from "react";
import {
  useReactTable,
  getCoreRowModel,
  getSortedRowModel,
  type SortingState,
} from "@tanstack/react-table";
import {
  BrainCircuit,
  Edit2,
  FlaskConical,
  FolderSync,
  Loader2,
  Trash2,
  CheckCircle2,
  Database,
} from "lucide-react";
import { Badge, Button, Card } from "@k2net/ui";
import { useTranslation } from "@k2net/i18n";
import {
  type AiDocumentItem,
  type ServerSyncStatus,
} from "@/lib/actions/gateways";
import { AiUnindexedFilesModal } from "./ai-unindexed-files-modal";
import { AiServerFilePreviewModal } from "./ai-server-file-preview-modal";
import { AiServerFileRejectModal } from "./ai-server-file-reject-modal";
import { useKnowledgeColumns } from "./knowledge/useKnowledgeColumns";
import { useServerFileActions } from "./knowledge/useServerFileActions";
import { KnowledgeTableHeader } from "./knowledge/KnowledgeTableHeader";
import { KnowledgeTableBody } from "./knowledge/KnowledgeTableBody";
import {
  CATEGORIES,
  KNOWLEDGE_SCOPES,
  STATUS_ITEMS,
  formatBytes,
  type KnowledgeStatus,
} from "./types";

interface AiKnowledgeTableProps {
  documents: AiDocumentItem[];
  docsLoading: boolean;
  loadingMore?: boolean;
  hasMore?: boolean;
  searchQuery: string;
  viewMode: "table" | "card";
  onEdit?: (doc: AiDocumentItem) => void;
  onApprove?: (id: string, title: string) => void;
  onReject?: (id: string, title: string) => void;
  onDelete: (id: string, title: string) => void;
  onGoToUpload: () => void;
  onSyncServerDocs: () => void;
  onRefresh: () => void;
  onFetchMore?: () => void;
  isSyncing?: boolean;
  syncStatus?: ServerSyncStatus | null;
  onInspectVector?: (doc: AiDocumentItem) => void;
  onTestSimulator?: (title: string) => void;
}

export function AiKnowledgeTable({
  documents,
  docsLoading,
  loadingMore = false,
  hasMore = false,
  searchQuery,
  viewMode,
  onEdit,
  onApprove,
  onReject,
  onDelete,
  onGoToUpload,
  onSyncServerDocs,
  onRefresh,
  onFetchMore,
  isSyncing = false,
  syncStatus,
  onInspectVector,
  onTestSimulator,
}: AiKnowledgeTableProps) {
  const { t } = useTranslation();
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [sorting, setSorting] = useState<SortingState>([]);
  const [isUnindexedModalOpen, setIsUnindexedModalOpen] = useState(false);

  const observerRef = useRef<IntersectionObserver | null>(null);
  const sentinelRef = useRef<HTMLDivElement | null>(null);
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);

  const {
    previewData,
    setPreviewData,
    previewLoadingPath,
    actionLoadingPath,
    rejectDialogOpen,
    setRejectDialogOpen,
    fileToReject,
    rejectReason,
    setRejectReason,
    isRejecting,
    handlePreviewServerFile,
    handleRejectClick,
    handleConfirmReject,
    handleIndexSingle,
  } = useServerFileActions(onRefresh);

  const handleCopy = (text: string, id: string) => {
    navigator.clipboard.writeText(text);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 2000);
  };

  useEffect(() => {
    if (observerRef.current) observerRef.current.disconnect();

    const rootEl = scrollContainerRef.current;
    observerRef.current = new IntersectionObserver(
      (entries) => {
        if (
          entries[0]?.isIntersecting &&
          hasMore &&
          !loadingMore &&
          !docsLoading &&
          onFetchMore
        ) {
          onFetchMore();
        }
      },
      {
        root: rootEl || null,
        rootMargin: "150px",
        threshold: 0.1,
      }
    );

    if (sentinelRef.current) {
      observerRef.current.observe(sentinelRef.current);
    }

    return () => {
      if (observerRef.current) observerRef.current.disconnect();
    };
  }, [hasMore, loadingMore, docsLoading, onFetchMore, viewMode]);

  const columns = useKnowledgeColumns({
    copiedId,
    handleCopy,
    onEdit,
    onApprove,
    onDelete,
  });

  const table = useReactTable({
    data: documents,
    columns,
    state: { sorting },
    onSortingChange: setSorting,
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
  });

  return (
    <div className="flex flex-col flex-1 min-h-0">
      {/* Unindexed Server Files Notification Banner */}
      {syncStatus && syncStatus.unindexed_count > 0 && (
        <div className="mx-4 md:mx-6 mt-4 bg-amber-500/10 border border-amber-500/30 dark:border-amber-500/20 rounded-xl p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start sm:items-center gap-3">
            <div className="w-8 h-8 rounded-md bg-amber-500/15 border border-amber-500/30 flex items-center justify-center text-amber-600 dark:text-amber-400 shrink-0">
              <FolderSync className="size-4" />
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-xs font-bold text-foreground">
                  {t("ai.unindexed_server_banner_title", {
                    count: syncStatus.unindexed_count,
                  })}
                </span>
                <Badge
                  variant="outline"
                  className="text-[10px] bg-amber-500/15 border-amber-500/30 text-amber-600 dark:text-amber-400 font-mono py-0"
                >
                  {t("ai.unindexed_badge", { count: syncStatus.unindexed_count })}
                </Badge>
              </div>
              <p className="text-[11px] text-muted-foreground mt-0.5">
                {t("ai.unindexed_server_banner_desc")}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 self-end sm:self-center shrink-0">
            <Button
              variant="outline"
              size="sm"
              onClick={() => setIsUnindexedModalOpen(true)}
              className="h-7 px-2.5 text-xs cursor-pointer"
            >
              {t("ai.view_files_count_btn", {
                count: syncStatus.unindexed_count,
              })}
            </Button>
            <Button
              size="sm"
              onClick={onSyncServerDocs}
              disabled={isSyncing}
              className="h-7 px-2.5 text-xs gap-1.5 cursor-pointer"
            >
              {isSyncing ? (
                <Loader2 className="size-3.5 animate-spin" />
              ) : (
                <FolderSync className="size-3.5" />
              )}
              {isSyncing ? t("ai.syncing_server") : t("ai.sync_server_dir")}
            </Button>
          </div>
        </div>
      )}

      <div className="relative flex-1 min-h-0 flex flex-col">
        <div className="absolute top-0 left-0 right-0 h-[1px] overflow-hidden z-30 pointer-events-none">
          <div
            className={`h-full w-1/4 bg-gradient-to-r from-transparent via-primary/80 to-transparent transition-opacity duration-300 will-change-transform ${
              docsLoading || loadingMore || isSyncing
                ? "animate-shimmer-line opacity-100"
                : "opacity-0"
            }`}
          />
        </div>

        {viewMode === "card" ? (
          <div
            ref={scrollContainerRef}
            className="flex-1 overflow-y-auto custom-scrollbar p-4 md:p-6"
          >
            {docsLoading ? (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                {[1, 2, 3, 4, 5, 6].map((idx) => (
                  <Card
                    key={idx}
                    className="p-4 h-44 animate-pulse bg-muted/20 border-border"
                  />
                ))}
              </div>
            ) : documents.length === 0 ? (
              <div className="py-12 text-center flex flex-col items-center justify-center gap-2">
                <Database className="size-8 text-muted-foreground/50" />
                <p className="text-sm font-semibold text-foreground">
                  {t("common.no_results")}
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                {documents.map((doc) => {
                  const statusMeta =
                    STATUS_ITEMS[(doc.status as KnowledgeStatus) || "INDEXED"] ||
                    STATUS_ITEMS.INDEXED;
                  const scopeMeta = KNOWLEDGE_SCOPES.find(
                    (s) => s.id === doc.scope
                  );
                  const categoryMeta = CATEGORIES.find(
                    (c) => c.id === doc.category
                  );

                  return (
                    <Card
                      key={doc.id}
                      glowingEffect
                      className="p-4 flex flex-col justify-between gap-3 bg-card border-border hover:border-primary/40 transition-colors"
                    >
                      <div className="space-y-2">
                        <div className="flex items-start justify-between gap-2">
                          <h3 className="text-xs font-bold text-foreground line-clamp-2 leading-snug">
                            {doc.title}
                          </h3>
                          <Badge
                            variant="outline"
                            className={`text-[10px] font-mono shrink-0 ${statusMeta.badge}`}
                          >
                            {statusMeta.label}
                          </Badge>
                        </div>

                        <div className="flex flex-wrap items-center gap-1.5">
                          <Badge
                            variant="outline"
                            className="text-[10px] font-mono border-border text-muted-foreground"
                          >
                            {categoryMeta?.label || doc.category}
                          </Badge>
                          {scopeMeta && (
                            <Badge
                              variant="outline"
                              className="text-[10px] font-mono border-border text-foreground/80"
                            >
                              {scopeMeta.shortLabel}
                            </Badge>
                          )}
                        </div>
                      </div>

                      <div className="pt-2 border-t border-border/60 flex items-center justify-between text-[11px] font-mono text-muted-foreground">
                        <span>
                          {t("ai.chunks_count", {
                            count: doc.chunk_count ?? 0,
                          })}
                        </span>
                        <span>{formatBytes(doc.file_size_bytes || 0)}</span>
                      </div>

                      <div className="pt-2 border-t border-border/60 flex items-center justify-between gap-1">
                        <div className="flex items-center gap-1">
                          {onTestSimulator && (
                            <Button
                              size="xs"
                              variant="outline"
                              onClick={() => onTestSimulator(doc.title)}
                              className="h-6 px-2 text-[11px] gap-1 cursor-pointer"
                            >
                              <FlaskConical className="size-3" />
                              RAG
                            </Button>
                          )}
                          {onInspectVector && (
                            <Button
                              size="xs"
                              variant="ghost"
                              onClick={() => onInspectVector(doc)}
                              className="h-6 px-1.5 text-muted-foreground hover:text-foreground cursor-pointer"
                              title={t("ai.vector_chunks")}
                            >
                              <BrainCircuit className="size-3" />
                            </Button>
                          )}
                          {onEdit && (
                            <Button
                              size="xs"
                              variant="ghost"
                              onClick={() => onEdit(doc)}
                              className="h-6 px-1.5 text-muted-foreground hover:text-foreground cursor-pointer"
                              title={t("common.edit")}
                            >
                              <Edit2 className="size-3" />
                            </Button>
                          )}
                          {doc.status === "PENDING_REVIEW" && onApprove && (
                            <Button
                              size="xs"
                              variant="ghost"
                              onClick={() => onApprove(doc.id, doc.title)}
                              className="h-6 px-1.5 text-primary cursor-pointer"
                              title={t("ai.save_and_publish")}
                            >
                              <CheckCircle2 className="size-3" />
                            </Button>
                          )}
                        </div>

                        <Button
                          size="xs"
                          variant="ghost"
                          onClick={() => onDelete(doc.id, doc.title)}
                          className="h-6 px-1.5 text-muted-foreground hover:text-destructive hover:bg-destructive/10 cursor-pointer"
                          title={t("common.delete")}
                        >
                          <Trash2 className="size-3" />
                        </Button>
                      </div>
                    </Card>
                  );
                })}
              </div>
            )}

            <div ref={sentinelRef} className="h-4" />
            {loadingMore && (
              <div className="py-3 text-center text-xs text-muted-foreground flex items-center justify-center gap-1.5">
                <Loader2 className="size-3.5 animate-spin text-primary" />
                {t("ai.loading_next_docs")}
              </div>
            )}
          </div>
        ) : (
          <div
            ref={scrollContainerRef}
            className="flex-1 overflow-auto custom-scrollbar-thin"
          >
            <div className="min-w-[1300px] flex flex-col">
              <KnowledgeTableHeader headerGroups={table.getHeaderGroups()} />

              <KnowledgeTableBody
                table={table}
                documents={documents}
                docsLoading={docsLoading}
                loadingMore={loadingMore}
                hasMore={hasMore}
                searchQuery={searchQuery}
                isSyncing={isSyncing}
                sentinelRef={sentinelRef}
                onEdit={onEdit}
                onApprove={onApprove}
                onReject={onReject}
                onDelete={onDelete}
                onInspectVector={onInspectVector}
                onTestSimulator={onTestSimulator}
                onGoToUpload={onGoToUpload}
                onSyncServerDocs={onSyncServerDocs}
              />
            </div>
          </div>
        )}
      </div>

      <AiUnindexedFilesModal
        open={isUnindexedModalOpen}
        onOpenChange={setIsUnindexedModalOpen}
        syncStatus={syncStatus}
        isSyncing={isSyncing}
        onSyncServerDocs={onSyncServerDocs}
        onPreview={handlePreviewServerFile}
        previewLoadingPath={previewLoadingPath}
        actionLoadingPath={actionLoadingPath}
        onReject={handleRejectClick}
        onIndexSingle={handleIndexSingle}
      />

      <AiServerFilePreviewModal
        previewData={previewData}
        onClose={() => setPreviewData(null)}
        actionLoadingPath={actionLoadingPath}
        onReject={handleRejectClick}
        onIndexSingle={handleIndexSingle}
      />

      <AiServerFileRejectModal
        open={rejectDialogOpen}
        onOpenChange={setRejectDialogOpen}
        fileToReject={fileToReject}
        rejectReason={rejectReason}
        setRejectReason={setRejectReason}
        isRejecting={isRejecting}
        onConfirmReject={handleConfirmReject}
      />
    </div>
  );
}
