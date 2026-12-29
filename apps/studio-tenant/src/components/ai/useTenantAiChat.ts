import * as React from "react";
import { toast } from "sonner";
import type {
  ActiveContextBadge,
  AgentSafeAction,
  AiQuotaInfo,
  ChatMessage,
  DocumentSource,
  EphemeralChatAttachment,
  MentionResourceItem,
  SlashCommandItem,
  StoredChatSession,
} from "@k2net/ui";
import { usePermissions } from "../../hooks/use-permissions";
import { useProjects } from "../../hooks/useProjects";
import {
  deleteAiSession,
  fetchAiSessionMessages,
  fetchAiSessions,
  fetchTenantKnowledgeConfig,
  parseAiEphemeralAttachment,
  searchAiMentionResources,
  streamTenantAiChat,
  submitAiFeedback,
} from "./tenantAiApi";
import {
  buildChatStreamBody,
  buildQuickIdeasForPage,
  buildSlashCommands,
  detectRouteContext,
  executeAgentSafeAction,
  mapSessionMessagesToUi,
  normalizeTenantDeepLink,
  uploadAttachmentToVault,
  upsertSessionInList,
  upsertTraceStep,
} from "./tenantAiHelpers";

export function useTenantAiChat(selectedModel = "gemini-2.5-flash") {
  const { canAccess } = usePermissions();
  const { projects = [] } = useProjects();

  const [messages, setMessages] = React.useState<ChatMessage[]>([]);
  const [input, setInput] = React.useState("");
  const [isTyping, setIsTyping] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [sessions, setSessions] = React.useState<StoredChatSession[]>([]);
  const [activeSessionId, setActiveSessionId] = React.useState<string | null>(null);
  const [mentions, setMentions] = React.useState<MentionResourceItem[]>([]);
  const [attachments, setAttachments] = React.useState<EphemeralChatAttachment[]>([]);
  const [isUploadingAttachment, setIsUploadingAttachment] = React.useState(false);
  const [quota, setQuota] = React.useState<AiQuotaInfo | null>(null);
  const [manualProjectId, setManualProjectId] = React.useState<string | null>(null);

  const abortRef = React.useRef<AbortController | null>(null);
  const routeCtx = detectRouteContext();
  const effectiveProjectId = manualProjectId ?? routeCtx.projectId;
  const activeProject = projects.find((p) => p.id === effectiveProjectId);

  const canUseAi = canAccess("ai.copilot.use");
  const canViewBilling = canAccess("billing.view") || canAccess("subscribers.billing.view");
  const canSaveVault = canAccess("storage.files.upload");

  React.useEffect(() => {
    if (!canUseAi) return;
    let cancelled = false;
    void Promise.all([
      fetchAiSessions().catch(() => []),
      fetchTenantKnowledgeConfig().catch(() => null),
    ]).then(([sessRows, cfg]) => {
      if (cancelled) return;
      setSessions(
        sessRows.map((s) => ({
          id: s.id,
          title: s.title,
          createdAt: s.created_at,
          updatedAt: s.updated_at,
          messageCount: s.message_count ?? 0,
          messages: [],
        }))
      );
      if (cfg?.quota) setQuota(cfg.quota);
    });
    return () => { cancelled = true; };
  }, [canUseAi]);

  const greeting = React.useMemo(() => {
    const h = new Date().getHours();
    return h < 12 ? "Good morning." : h < 18 ? "Good afternoon." : "Good evening.";
  }, []);

  const quickIdeas = React.useMemo(() => buildQuickIdeasForPage(routeCtx.pagePath), [routeCtx.pagePath]);
  const slashCommands = React.useMemo(() => buildSlashCommands(canViewBilling, projects), [canViewBilling, projects]);

  const activeContextBadges = React.useMemo<ActiveContextBadge[]>(() => {
    const list: ActiveContextBadge[] = [];
    if (activeProject) {
      list.push({ id: `proj-${activeProject.id}`, label: activeProject.name, kind: "project", removable: Boolean(manualProjectId), onRemove: manualProjectId ? () => setManualProjectId(null) : undefined });
    }
    list.push({ id: "page-ctx", label: routeCtx.pageLabel, kind: "page" });
    return list;
  }, [activeProject, manualProjectId, routeCtx.pageLabel]);

  const patchAiMsg = React.useCallback((id: string, fn: (m: ChatMessage) => ChatMessage) => {
    setMessages((prev) => prev.map((m) => (m.id === id ? fn(m) : m)));
  }, []);

  const handleStop = React.useCallback(() => {
    abortRef.current?.abort();
    abortRef.current = null;
    setIsTyping(false);
    setMessages((prev) => prev.map((m) => (m.isStreaming ? { ...m, isStreaming: false } : m)));
  }, []);

  const handleSend = React.useCallback(async (textToSend?: string) => {
    const content = (textToSend ?? input).trim();
    if ((!content && attachments.length === 0) || isTyping) return;
    setError(null);
    const userText = content || `Analisis lampiran: ${attachments.map((a) => a.fileName).join(", ")}`;
    const sessionId = activeSessionId || crypto.randomUUID();
    if (!activeSessionId) setActiveSessionId(sessionId);
    const nowStr = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
    const aiMsgId = `ai-${Date.now() + 1}`;
    const body = buildChatStreamBody({ sessionId, userText, projectId: effectiveProjectId, pagePath: routeCtx.pagePath, selectedModel, messages, mentions, attachments });

    setMessages((prev) => [
      ...prev,
      { id: `user-${Date.now()}`, role: "user", sender: "user", text: userText, content: userText, timestamp: nowStr },
      { id: aiMsgId, role: "assistant", sender: "assistant", text: "", content: "", timestamp: nowStr, isStreaming: true, thinkingStage: "Memverifikasi PBAC & konteks...", traceSteps: [], sources: [] },
    ]);
    setInput("");
    setAttachments([]);
    setIsTyping(true);
    const ctrl = new AbortController();
    abortRef.current = ctrl;

    try {
      await streamTenantAiChat(
        body,
        {
          onTrace: (step) => patchAiMsg(aiMsgId, (m) => ({ ...m, traceSteps: upsertTraceStep(m.traceSteps || [], step) })),
          onStatus: (_s, msg) => patchAiMsg(aiMsgId, (m) => ({ ...m, thinkingStage: msg })),
          onSources: (sources) => patchAiMsg(aiMsgId, (m) => ({ ...m, sources })),
          onToken: (tok) => patchAiMsg(aiMsgId, (m) => ({ ...m, content: (m.content || "") + tok, text: (m.text || "") + tok })),
          onActions: (actions) => patchAiMsg(aiMsgId, (m) => ({ ...m, actions })),
          onFollowUps: (followUps) => patchAiMsg(aiMsgId, (m) => ({ ...m, followUps })),
          onQuota: (q) => setQuota(q),
          onUsage: (latencyMs, cacheHit) => patchAiMsg(aiMsgId, (m) => ({ ...m, latencyMs, cacheHit })),
          onError: (errMsg) => {
            setError(errMsg);
            setMessages((prev) => prev.filter((m) => m.id !== aiMsgId || Boolean(m.content)));
          },
        },
        ctrl.signal
      );
      setSessions((prev) => upsertSessionInList(prev, sessionId, userText));
    } catch (err) {
      if ((err as Error)?.name !== "AbortError") {
        setError(err instanceof Error ? err.message : "Gagal terhubung ke AI Gateway.");
        setMessages((prev) => prev.filter((m) => m.id !== aiMsgId || Boolean(m.content)));
      }
    } finally {
      abortRef.current = null;
      setIsTyping(false);
      patchAiMsg(aiMsgId, (m) => ({ ...m, isStreaming: false }));
    }
  }, [activeSessionId, attachments, effectiveProjectId, input, isTyping, mentions, messages, patchAiMsg, routeCtx.pagePath, selectedModel]);

  const handleAttachFile = React.useCallback(async (file: File) => {
    if (file.size > 5 * 1024 * 1024) { toast.error("Ukuran lampiran chat maksimal 5 MB."); return; }
    setIsUploadingAttachment(true);
    try {
      const parsed = await parseAiEphemeralAttachment(file);
      setAttachments((prev) => [...prev.slice(-2), { id: `att-${Date.now()}`, fileName: parsed.file_name, contentType: parsed.content_type, sizeBytes: parsed.size_bytes, extractedText: parsed.extracted_text, dlpRedactions: parsed.dlp_redactions, rawFile: file }]);
      toast.success(parsed.dlp_redactions > 0 ? `Lampiran siap (${parsed.dlp_redactions} data sensitif disamarkan DLP).` : `Lampiran ${parsed.file_name} siap dianalisis.`);
    } catch (err) { toast.error(err instanceof Error ? err.message : "Gagal membaca berkas lampiran."); }
    finally { setIsUploadingAttachment(false); }
  }, []);

  const handleSaveAttachmentToVault = React.useCallback(async (att: EphemeralChatAttachment) => {
    if (!canSaveVault) { toast.error("Izin storage.files.upload diperlukan."); return; }
    try {
      await uploadAttachmentToVault(att, effectiveProjectId);
      setAttachments((prev) => prev.map((a) => (a.id === att.id ? { ...a, savedToVault: true } : a)));
      toast.success(`${att.fileName} disimpan ke Vault & dijadwalkan untuk pengindeksan AI.`);
    } catch (err) { toast.error(err instanceof Error ? err.message : "Gagal menyimpan berkas ke Vault."); }
  }, [canSaveVault, effectiveProjectId]);

  const handleNewChat = React.useCallback(() => {
    handleStop(); setMessages([]); setActiveSessionId(null); setInput(""); setError(null); setMentions([]); setAttachments([]);
  }, [handleStop]);

  const handleLoadSession = React.useCallback(async (sessionId: string) => {
    handleStop(); setActiveSessionId(sessionId); setError(null);
    try { setMessages(mapSessionMessagesToUi(await fetchAiSessionMessages(sessionId))); }
    catch (err) { toast.error(err instanceof Error ? err.message : "Gagal memuat riwayat sesi."); }
  }, [handleStop]);

  const handleDeleteSession = React.useCallback(async (sessionId: string) => {
    try { await deleteAiSession(sessionId); setSessions((prev) => prev.filter((s) => s.id !== sessionId)); if (activeSessionId === sessionId) handleNewChat(); }
    catch (err) { toast.error(err instanceof Error ? err.message : "Gagal menghapus sesi."); }
  }, [activeSessionId, handleNewChat]);

  return {
    canUseAi, messages, input, setInput, isTyping, error, greeting, quickIdeas, sessions, activeSessionId, activeContextBadges, mentions, slashCommands, attachments, isUploadingAttachment, quota, canSaveVault,
    handleSend, handleStop, handleNewChat, handleLoadSession, handleDeleteSession, handleAttachFile, handleSaveAttachmentToVault,
    handleCopy: (_id: string, text: string) => { void navigator.clipboard.writeText(text); toast.success("Jawaban disalin."); },
    handleFeedback: (messageId: string, type: "like" | "dislike") => { void submitAiFeedback({ session_id: activeSessionId, message_id: messageId, feedback_type: type }); toast.success("Terima kasih atas masukan Anda."); },
    handleSearchMentions: (q: string) => searchAiMentionResources(q, effectiveProjectId),
    handleSelectMention: (item: MentionResourceItem) => {
      if (item.type === "project") {
        setManualProjectId(item.id);
        return;
      }
      setMentions((prev) => (prev.some((m) => m.id === item.id && m.type === item.type) ? prev : [...prev, item]));
    },
    handleRemoveMention: (id: string) => setMentions((prev) => prev.filter((m) => m.id !== id)),
    handleSelectSlashCommand: (cmd: SlashCommandItem) => { if (cmd.projectId) { setManualProjectId(cmd.projectId); toast.info(`Konteks AI difokuskan ke proyek ${cmd.label}`); } },
    handleRemoveAttachment: (id: string) => setAttachments((prev) => prev.filter((a) => a.id !== id)),
    handleExecuteAction: (action: AgentSafeAction, msg: ChatMessage, onNav?: (url: string) => void) => executeAgentSafeAction(action, msg, effectiveProjectId, onNav),
    handleNavigateSource: (src: DocumentSource, onNav?: (url: string) => void) => {
      if (src.deep_link_url && onNav) onNav(normalizeTenantDeepLink(src.deep_link_url));
    },
  };
}
